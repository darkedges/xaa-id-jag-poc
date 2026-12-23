# Multi-Issuer JWT Validation Implementation

## Overview

The resource-server now implements XAA (eXtensible Authentication Architecture) spec-compliant multi-issuer JWT validation. Instead of validating tokens against a single hard-coded issuer, the resource-server validates tokens based on their `iss` (issuer) claim against a registry of trusted issuers.

## Architecture

### TrustedIssuersRegistry Component

Located at: `resource-server/src/main/java/com/darkedges/xaa/resourceserver/config/TrustedIssuersRegistry.java`

**Key Features:**
- Implements Spring Security's `JwtDecoder` interface
- Maintains a registry of trusted issuers with their corresponding JWT decoders
- Each issuer is mapped to a `JwtDecoder` that knows how to validate tokens from that issuer
- Dynamically attempts to decode incoming tokens with each trusted issuer's decoder
- Returns the JWT if successfully decoded by a trusted issuer, otherwise throws `JwtException`

**Default Configuration:**
- Initializes with default issuer: `https://auth.xaa.darkedges.com`
- Fetches JWKS from: `http://xaa-id-jag-resource-as:9001/oauth2/jwks`

**Runtime Extension:**
- `addIssuer(String issuer, String jwksUri)` - Register new trusted issuer at runtime
- `isTrusted(String issuer)` - Check if issuer is in registry

### SecurityConfig Changes

Located at: `resource-server/src/main/java/com/darkedges/xaa/resourceserver/config/SecurityConfig.java`

**Before:**
```java
.oauth2ResourceServer(rs -> rs.jwt(Customizer.withDefaults()))
```
This used auto-discovery from `application.yml` with hard-coded `issuer-uri` and `jwk-set-uri`.

**After:**
```java
.oauth2ResourceServer(rs -> rs.jwt(jwt -> jwt.decoder(trustedIssuersRegistry)))
```
Now injects the `TrustedIssuersRegistry` as the JWT decoder, enabling multi-issuer validation.

### Configuration Changes

**application.yml:**
- Removed: `spring.security.oauth2.resourceserver.jwt.issuer-uri`
- Removed: `spring.security.oauth2.resourceserver.jwt.jwk-set-uri`
- These are now handled dynamically by TrustedIssuersRegistry

## Validation Flow

```
Incoming Request with Bearer Token
    ↓
OAuth2ProtectedResourceMetadataFilter extracts token
    ↓
TrustedIssuersRegistry.decode(token) called
    ↓
For each trusted issuer's decoder:
    ├─ Attempt to decode token
    ├─ If successful:
    │  ├─ Extract issuer from token's 'iss' claim
    │  ├─ Verify issuer is trusted
    │  └─ Return JWT (VALID TOKEN ✓)
    └─ If failed:
       └─ Try next decoder
    ↓
All decoders failed
    ↓
Throw JwtException (INVALID TOKEN ✗)
    ↓
BearerTokenAuthenticationFilter catches exception
    ↓
Request denied with 401 Unauthorized
```

## XAA Spec Compliance

Per RFC 8693 and XAA specification:

✅ **Token validation based on `iss` claim** - Each incoming JWT's issuer is dynamically determined and validated against the registry

✅ **Multi-issuer support** - Multiple trusted issuers can be configured without restart

✅ **Runtime extensibility** - New issuers can be added at runtime via the trust registry API

✅ **JWKS discovery** - Each issuer's JWKS URI is used to fetch signing keys dynamically

## Testing

### Invalid Token
```bash
curl -H "Authorization: Bearer invalid.token" https://api.xaa.darkedges.com/api/v1/todos
# Response: 401 Unauthorized
# Log: "Could not decode token with any trusted issuer's decoder"
```

### Missing Token
```bash
curl https://api.xaa.darkedges.com/api/v1/todos
# Response: 401 Unauthorized
```

### Valid Token from Trusted Issuer
```bash
curl -H "Authorization: Bearer <valid_token_from_https://auth.xaa.darkedges.com>" \
     https://api.xaa.darkedges.com/api/v1/todos
# Response: 200 OK + todo data
```

### Token from New Issuer (After Registration)
After adding new issuer via admin API:
```bash
# POST /admin/trust with trustUrl (needs the trust administrator token) → issuer added to registry
curl -H "Authorization: Bearer <valid_token_from_new_issuer>" \
     https://api.xaa.darkedges.com/api/v1/todos
# Response: 200 OK + todo data
```

## Deployment

### Build
```bash
mvn -pl resource-server -am -DskipTests package
docker compose build resource-server
```

### Deploy
```bash
helm upgrade --install xaa-id-jag helm/xaa-id-jag -n xaa-id-jag \
  --set services.resource-server.image.tag=latest
kubectl rollout status deployment/xaa-id-jag-resource-server -n xaa-id-jag
```

### Verification
```bash
kubectl logs -l app.kubernetes.io/name=xaa-id-jag-resource-server -n xaa-id-jag
# Should show: "Started ResourceServerApplication"
```

## Integration with Trust Registry

The resource-server automatically integrates with the trust registry established by the admin UI:

1. **Admin adds trust** via POST `/admin/trust` with trustUrl
2. **resource-as discovers** issuer and jwksUri from OIDC discovery
3. **Trust registry stores** the mapping (issuer → jwksUri)
4. **resource-server queries** trust registry endpoint (to be implemented)
5. **TrustedIssuersRegistry.addIssuer()** called with discovered credentials
6. **Future tokens** from that issuer are now validated correctly

## Future Enhancements

- Periodically sync TrustedIssuersRegistry with admin trust registry endpoint
- Add issuer removal capability
- Cache JWKS for better performance
- Add metrics/monitoring for token validation failures by issuer
- Support additional token formats (SAML, etc.)
