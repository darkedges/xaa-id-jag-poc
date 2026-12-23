package com.darkedges.xaa.resourceas.grant;

import com.darkedges.xaa.resourceas.config.ResourceAsProperties;
import com.darkedges.xaa.resourceas.config.TrustRegistry;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2ErrorCodes;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2AccessTokenAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2ClientAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;


/**
 * Processes {@link JwtBearerGrantAuthenticationToken} requests.
 * <p>
 * Implements the Resource AS side of draft-ietf-oauth-identity-assertion-authz-grant §4.4:
 * <ol>
 *   <li>Verifies the assertion's signature using the trusted IDP's JWKS</li>
 *   <li>Validates all required ID-JAG claims per §4.4.1:
 *     <ul>
 *       <li>{@code typ} header = {@code oauth-id-jag+jwt}</li>
 *       <li>{@code iss} = trusted IDP issuer</li>
 *       <li>{@code aud} contains this server's issuer URI</li>
 *       <li>{@code client_id} = authenticated client's client_id</li>
 *       <li>{@code jti}, {@code sub}, {@code exp}, {@code iat} present and valid</li>
 *     </ul>
 *   </li>
 *   <li>Issues a standard OAuth 2.0 Bearer access token signed with this server's own key</li>
 * </ol>
 */
public class JwtBearerGrantAuthenticationProvider implements AuthenticationProvider {

    private static final String EXPECTED_TYP = "oauth-id-jag+jwt";

    private final JwtDecoder idpJwtDecoder;
    private final JwtEncoder jwtEncoder;
    private final ResourceAsProperties props;
    private final TrustRegistry trustRegistry;


    public JwtBearerGrantAuthenticationProvider(
            JwtDecoder idpJwtDecoder,
            JwtEncoder jwtEncoder,
            ResourceAsProperties props,
            TrustRegistry trustRegistry) {
        this.idpJwtDecoder = idpJwtDecoder;
        this.jwtEncoder = jwtEncoder;
        this.props = props;
        this.trustRegistry = trustRegistry;
    }

    @Override
    public Authentication authenticate(Authentication authentication) throws AuthenticationException {
        JwtBearerGrantAuthenticationToken grantAuth = (JwtBearerGrantAuthenticationToken) authentication;

        // 1. Ensure the client is authenticated
        Authentication clientPrincipal = grantAuth.getClientPrincipal();
        if (!(clientPrincipal instanceof OAuth2ClientAuthenticationToken clientAuth)
                || !clientAuth.isAuthenticated()) {
            throw new OAuth2AuthenticationException(OAuth2ErrorCodes.INVALID_CLIENT);
        }
        RegisteredClient registeredClient = clientAuth.getRegisteredClient();
        if (registeredClient == null || !registeredClient.getAuthorizationGrantTypes().contains(
                new org.springframework.security.oauth2.core.AuthorizationGrantType(
                        "urn:ietf:params:oauth:grant-type:jwt-bearer"))) {
            throw new OAuth2AuthenticationException(OAuth2ErrorCodes.UNAUTHORIZED_CLIENT);
        }

        // 2. Decode assertion - validates signature against IDP's JWKS and checks exp/nbf
        Jwt idJag;
        try {
            idJag = idpJwtDecoder.decode(grantAuth.getAssertion());
        } catch (JwtException e) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT, "Invalid assertion: " + e.getMessage(), null));
        }

        // 3. Validate typ header = oauth-id-jag+jwt  (§4.4.1 / RFC 8725 §3.11)
        Object typ = idJag.getHeaders().get("typ");
        if (!EXPECTED_TYP.equals(typ)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT,
                    "typ header must be oauth-id-jag+jwt, got: " + typ, null));
        }

        // 4. Validate iss = a trusted IDP issuer (checked against the dynamic TrustRegistry)
        String iss = idJag.getIssuer() != null ? idJag.getIssuer().toString() : null;
        if (iss == null || !trustRegistry.isTrusted(iss)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT, "Untrusted issuer: " + iss, null));
        }

        // This client's own policy: whose assertions it may bring, and further down for what.
        ResourceAsProperties.Client policy = props.client(registeredClient.getClientId());
        if (policy == null || !policy.mayUseIssuer(iss)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT, "This client may not use assertions from " + iss, null));
        }

        // 5. Validate aud contains this server's issuer URI
        List<String> aud = idJag.getAudience();
        if (aud == null || !aud.contains(props.getIssuer())) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT,
                    "ID-JAG aud does not include this server's issuer: " + props.getIssuer(), null));
        }

        // 6. Validate client_id claim matches authenticated client (§4.4.1)
        String clientIdClaim = idJag.getClaimAsString("client_id");
        if (!registeredClient.getClientId().equals(clientIdClaim)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT,
                    "ID-JAG client_id claim '" + clientIdClaim
                            + "' does not match authenticated client '"
                            + registeredClient.getClientId() + "'", null));
        }

        // Draft-04 permits reuse of an unexpired ID-JAG by the bound client.
        String jti = idJag.getId();
        Instant now = Instant.now();
        if (!StringUtils.hasText(jti) || !StringUtils.hasText(idJag.getSubject())
                || idJag.getIssuedAt() == null || idJag.getExpiresAt() == null
                || idJag.getIssuedAt().isAfter(now.plusSeconds(60))
                || !idJag.getExpiresAt().isAfter(now)
                || !idJag.getExpiresAt().isAfter(idJag.getIssuedAt())) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT,
                    "Missing or invalid required ID-JAG claims", null));
        }

        // This PoC supports a single resource and scope-based authorization only.
        // Fail closed for unsupported structured authorization instead of ignoring it.
        if (idJag.hasClaim("authorization_details") || idJag.hasClaim("cnf")) {
            throw new OAuth2AuthenticationException(OAuth2ErrorCodes.INVALID_GRANT);
        }
        Object resourceClaim = idJag.getClaims().get("resource");
        ResourceAsProperties.Resource allowed = resourceClaim == null || resourceClaim instanceof String
                ? policy.resource((String) resourceClaim) : null;
        if (allowed == null) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    "invalid_target", "This client may not use that resource", null));
        }
        String resource = allowed.uri();

        // 8. Extract identity information from the ID-JAG
        String sub = idJag.getSubject();
        String email = idJag.getClaimAsString("email");
        String scopeStr = idJag.getClaimAsString("scope");
        Set<String> scopes = StringUtils.hasText(scopeStr)
                ? new java.util.LinkedHashSet<>(List.of(scopeStr.trim().split("\\s+")))
                : Collections.emptySet();
        if (!allowed.scopes().containsAll(scopes)) {
            throw new OAuth2AuthenticationException(OAuth2ErrorCodes.INVALID_SCOPE);
        }
        scopeStr = String.join(" ", scopes);

        // Who is acting for the user, when the identity provider says so. Passed on, so the resource can tell the two apart.
        Object actor = idJag.getClaims().get("act");
        if (actor != null && !isActor(actor, 0)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(OAuth2ErrorCodes.INVALID_GRANT, "Malformed act claim", null));
        }

        // 9. Issue a standard access token signed with this server's own key
        Instant expiresAt = now.plusSeconds(300);

        JwsHeader jwsHeader = JwsHeader.with(SignatureAlgorithm.RS256).type("at+jwt").build();

        JwtClaimsSet.Builder claimsBuilder = JwtClaimsSet.builder()
                .id(UUID.randomUUID().toString())
                .issuer(props.getIssuer())                             // iss = Resource AS
                .subject(sub)                                          // sub = user from ID-JAG
                .audience(List.of(resource))
                .issuedAt(now)
                .expiresAt(expiresAt)
                .claim("scope", StringUtils.hasText(scopeStr) ? scopeStr : "");

        if (StringUtils.hasText(email)) {
            claimsBuilder.claim("email", email);
        }
        claimsBuilder.claim("client_id", registeredClient.getClientId());
        if (actor != null) {
            claimsBuilder.claim("act", actor);
        }

        Jwt accessJwt = jwtEncoder.encode(JwtEncoderParameters.from(jwsHeader, claimsBuilder.build()));

        OAuth2AccessToken accessToken = new OAuth2AccessToken(
                OAuth2AccessToken.TokenType.BEARER,
                accessJwt.getTokenValue(),
                now,
                expiresAt,
                scopes);

        return new OAuth2AccessTokenAuthenticationToken(
                registeredClient, clientPrincipal, accessToken, null, java.util.Map.of("resource", resource));
    }

    /** RFC 8693 section 4.1: an object with the actor's {@code sub}, and perhaps the actor before it. */
    private static boolean isActor(Object value, int depth) {
        return depth < 5 && value instanceof Map<?, ?> actor && actor.get("sub") instanceof String sub && StringUtils.hasText(sub)
                && (!actor.containsKey("act") || isActor(actor.get("act"), depth + 1));
    }

    @Override
    public boolean supports(Class<?> authentication) {
        return JwtBearerGrantAuthenticationToken.class.isAssignableFrom(authentication);
    }
}
