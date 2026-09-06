# Kong OSS MCP demo

This deployment uses Kong OSS 3.9.1 in DB-less mode. Kong routes MCP traffic; the Node MCP application validates Resource AS access tokens using JWKS and enforces resource scopes. No Enterprise plugins or license are required.

## Start

Docker Compose 2.24.4 or later is required for the overlay tags.

```powershell
docker compose -p xaa-kong-oss -f docker-compose.yml -f compose.kong.yml up -d --build
```

| Endpoint | Local URL |
| --- | --- |
| Demo application | http://localhost:19003 |
| Kong MCP | http://localhost:18000/mcp |
| Protected resource metadata | http://localhost:18000/.well-known/oauth-protected-resource/mcp |
| IdP | http://localhost:19000 |
| Resource AS | http://localhost:19001 |

Select MCP mode before requesting the ID-JAG. Fresh sessions default to MCP; clear an older saved demo session if it retained REST mode. Run the login and both grant steps before calling the resource. Changing scopes or resources requires obtaining a new grant and access token.

The local transport addresses deliberately differ from the configured canonical identifiers:

* IdP issuer: `https://idp.xaa.darkedges.com`
* Resource AS issuer and ID-JAG audience: `https://auth.xaa.darkedges.com`
* MCP resource and access-token audience: `https://mcp.xaa.darkedges.com/mcp`

This is a loopback development setup. An external MCP client using the advertised HTTPS metadata needs those canonical names routed through a TLS reverse proxy. Do not change audience validation to accept arbitrary hostnames to make discovery work locally.

## Security contract

The client redeems an ID token at the IdP and the resulting ID-JAG at the Resource AS. It sends only the resulting access token to Kong. The demo BFF calls the token endpoints with server-side credentials; `/api/config/public` does not return secrets.

The Node application verifies RS256 signatures, issuer, audience, `at+jwt` type, required claims and expiry. Every MCP HTTP request requires authentication. A session ID is bound to issuer, subject and client, and never substitutes for a token. Resource reads and `todo.read` tool calls require the scope for their URI. JWT validation failures return HTTP 401 with discovery information; insufficient scopes return HTTP 403.

The Spring backend is a private implementation of the **same MCP resource** in this overlay. It independently verifies the same Resource AS token and MCP audience, then enforces operation scopes. It is not a separately audience-bound downstream OAuth API in this deployment. Its port and the Node port are not published. Kong's Admin API is disabled, and the legacy nginx service is not started. REST mode is available in the legacy deployment, not through this overlay's private backend.

Resource access no longer derives trust from the legacy IdP registry. The legacy resource-server trust administration code remains for compatibility but does not control this access-token decoder.

The grant implementation has an explicit single demo client policy and allows the four todo scopes. Resource AS resources are configured through `resource-as.allowed-resources` and `resource-as.default-resource`; the IdP's demo allowlist must agree. Tokens last five minutes. An unexpired ID-JAG may be redeemed again by its authenticated bound client. Unsupported rich authorization and sender-constrained assertions fail closed at the Resource AS.

## Verify

```powershell
node scripts/test-kong-flow.mjs
node scripts/test-pkce-kong-flow.mjs
cd mcp-app
npm ci
npm test
```

The flow script uses the existing development-only `/test/id-token` endpoint, then performs both real grants and an MCP read through Kong. It checks assertion reuse, rejection of ID tokens and ID-JAGs at MCP, discovery, and scope denial. It never prints credentials or tokens. The HTTP unit suite covers forged signatures, issuer/audience/type/expiry failures, discovery, URI scope checks and session identity binding. Java provider tests cover scope policy and invalid assertion claims.

The PKCE script exercises the actual login and authorization-code flow, followed by Steps 2 and 3 through the web BFF and an MCP read through Kong. It covers ID tokens without a JOSE `typ` header, unlike the development token endpoint.

This does not certify full draft-04 conformance. Tenant-specific account resolution, persistent signing keys, broader identity assertion formats, rich authorization, sender constraint, and distributed session handling remain outside this single-client PoC. The existing development ID-token endpoint and default passwords are for local testing. The automated checks do not test the browser popup UI or an external MCP client's HTTPS discovery.

To stop the demo without deleting its volume:

```powershell
docker compose -p xaa-kong-oss -f docker-compose.yml -f compose.kong.yml down
```
