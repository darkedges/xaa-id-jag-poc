# Kong MCP resource server for XAA

Status: initial design and review findings. A Kong OSS implementation is now available;
see [setup, security contract and limitations](kong/README.md). The findings below
describe the original baseline, not the current implementation. This is not a
conformance certification.

## Target architecture

Use the existing IdP and Resource AS for the two grants. Expose the public MCP resource through Kong at `https://mcp.xaa.darkedges.com/mcp`.

```mermaid
sequenceDiagram
    participant C as Requesting app / MCP client
    participant I as Enterprise IdP
    participant A as Resource AS
    participant K as Kong MCP resource server
    participant B as Private backend
    C->>I: Authenticate with OIDC + PKCE
    I-->>C: ID token
    C->>I: Token exchange: ID token, audience, resource, scope
    I-->>C: ID-JAG
    C->>A: JWT bearer grant: assertion + client authentication
    A-->>C: MCP access token
    C->>K: MCP request + access token
    K->>K: Validate token and authorize operation
    K->>B: Authorized backend operation
    B-->>C: Result through Kong
```

This separation follows the [Auth0 XAA flow](https://auth0.com/docs/ai-agents-mcp/cross-app-access). The client performs both exchanges; accepting an ID-JAG at the MCP endpoint is not the intended resource-access flow.

| Value | Proposed identifier |
| --- | --- |
| ID-JAG audience | `https://auth.xaa.darkedges.com` |
| Requested resource | `https://mcp.xaa.darkedges.com/mcp` |
| Access-token issuer | `https://auth.xaa.darkedges.com` |
| Access-token audience | `https://mcp.xaa.darkedges.com/mcp` |
| MCP resource URI inside requests | `todo0://todos` and existing variants |

The OAuth resource identifier and the application's `todo0://` resource URIs serve different purposes. Internal Docker URLs locate services; they should not replace canonical public identifiers in token claims.

## Kong deployment options

The edition and installed version determine the implementation:

* **AI Gateway Enterprise:** AI MCP OAuth2 provides the resource-server authentication boundary. AI MCP Proxy can expose REST operations as MCP tools, or proxy the existing MCP server. Kong documents JWKS validation starting with Gateway 3.14; the OAuth2 plugin is currently marked Tech Preview and requires an AI license. Use `listener` or `passthrough-listener` with this authentication plugin, following the version-specific configuration. See [AI MCP OAuth2](https://developer.konghq.com/plugins/ai-mcp-oauth2/) and [MCP gateway capabilities](https://developer.konghq.com/mcp/).
* **Kong OSS:** proxy the existing MCP application and implement complete access-token validation, discovery, and operation authorization in that application or an explicitly integrated authorization component. Installing a reverse proxy alone does not implement the resource-server security contract.

For this repository, preserving `mcp-app` initially keeps its resources, prompts, and tool interface. REST-to-MCP conversion is a separate migration with client-visible interface changes.

## Findings from the existing code

| Location | Finding | Required implementation work |
| --- | --- | --- |
| `mcp-app/server.js` | Attempts an ID-JAG exchange after backend 401/403, with MCP-owned client credentials | Remove this fallback from the protected-resource path; the requesting client redeems the assertion |
| `mcp-app/server.js` | Discovery/list handlers bypass token validation; sessions retain a mutable bearer token | Authenticate each protected HTTP request; bind sessions to authenticated identity; avoid shared mutable credentials during concurrent requests |
| `resource-as/.../JwtBearerGrantAuthenticationProvider.java` | Hard-coded API audience; resource claim ignored | Add configured resource policy and issue the approved MCP audience |
| Same provider | Copies assertion scope directly | Apply local client/resource/user authorization policy and return granted authorization data |
| Same provider | Required subject and timestamps are not explicitly required; JTI set grows indefinitely | Validate required claims, establish an explicit reuse policy, and bound any replay state |
| `idp-server/.../TokenExchangeAuthenticationProvider.java` | Resource and scope are copied; client mapping is keyed only by target AS | Add policy keyed by requesting client and target relationship, including permitted resources and scopes |
| `resource-server/.../TrustedIssuersRegistry.java` | Imports IdP trust into resource access validation; disables JWT type checking and checks timestamps without audience validation | Separate assertion-issuer trust from access-token issuer trust; validate intended audience and token type |
| `docker-compose.yml` | Publishes backend ports and browser-visible client secrets | Define a private backend network for the Kong deployment and keep confidential credentials in server-side configuration |

These are code-inspection findings, not executed exploit tests or an exhaustive audit.

## Draft-04 alignment

Use [draft-04](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-identity-assertion-authz-grant-04) as the pinned target. At the Resource AS, verify signature, trusted issuer, required claims, audience and authenticated client binding. Resolve the asserted identity into the local principal. Apply local policy to resource, scope and any authorization details; return granted values. Do not advertise unsupported capabilities. Review the current unconditional one-use JTI rule: section 4.4.3 allows resubmission of an unexpired ID-JAG. A stricter deployment policy must be explicit rather than described as universally required by the draft.

## Backend authorization boundary

Do not forward an MCP-audience token to an independently protected API as its credential. Choose an explicit backend contract:

1. Treat the backend as a private implementation of the Kong resource. Authenticate the Kong-to-backend connection, overwrite caller-supplied identity headers, and enforce operation scopes against validated identity. Prevent direct backend access.
2. Keep the API as a separate OAuth resource and acquire a separate, correctly audience-bound downstream credential through a defined delegation flow.

For the first integration, the private-backend contract is simpler. It still requires backend security changes; removing the Authorization header alone will break the current Spring API.

Publish protected resource metadata at `/.well-known/oauth-protected-resource/mcp`, identifying the canonical MCP resource and Resource AS. Return an appropriate bearer challenge on authentication failure. Enforce scopes for each operation, including the URI argument to `todo.read`; authentication of the shared `/mcp` route is insufficient. Validate authorization on every request, including session traffic. See [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).

## Implementation sequence and acceptance criteria

1. Add negative grant-provider tests and implement resource, identity and scope policy. Preserve existing API behavior through explicit resource configuration.
2. Implement the selected Kong integration, metadata and private backend contract in a separate Compose overlay. Add Helm support once the local flow passes.
3. Change the demo client to request the MCP resource and call Kong using the Resource AS access token. Keep token-endpoint credentials server-side.
4. Exercise the real grant flow through Kong: initialize, list, read, stream and close. Verify wrong issuer/audience, expired tokens, invalid signatures, ID tokens and ID-JAGs are rejected at the resource boundary. Verify insufficient scope blocks the corresponding operation and direct backend access is blocked.
5. Verify JWKS rotation, missing-key failures, session identity changes, concurrent requests, spoofed headers and discovery responses. Record the tested Kong version, license/plugin availability and test results.

Implementation depends on the selected Kong edition/version. This document deliberately contains no unverified deployable plugin configuration.
