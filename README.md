# XAA ID-JAG Proof of Concept

A proof-of-concept implementation of the Identity Assertion JWT Authorization Grant (ID-JAG), combining RFC 8693 Token Exchange and RFC 7523 JWT Authorization Grant to enable cross-domain identity propagation without exposing user credentials to downstream services.

## Overview

For the Kong OSS MCP deployment, see [Kong setup and verification](kong/README.md).
It adds a DB-less Kong gateway with JWT validation in the MCP application, explicit
resource/scope policy, and a private backend. Run it using `compose.kong.yml` together
with the base Compose file.

The flow allows a client application to exchange an ID Token issued by a trusted Identity Provider (IDP) for an access token scoped to a downstream Resource Authorization Server, which in turn issues a token accepted by the Resource Server. The web application provides a step-by-step walkthrough of this exchange.

### Grant Flow Summary

```text
User (Browser)
  |
  | 1. PKCE Authorization Code flow
  v
IDP Server  (idp.xaa.darkedges.com)
  |
  | 2. ID Token issued, containing subject identity
  v
App Web  (app.xaa.darkedges.com)
  |
  | 3. Token Exchange (RFC 8693) using ID Token as subject_token
  v
Resource AS  (auth.xaa.darkedges.com)
  |
  | 4. JWT Bearer Grant (RFC 7523) using ID-JAG assertion
  v
Resource Server  (api.xaa.darkedges.com)
  |
  | 5. Protected API response
  v
App Web (displayed to user)
```

## Services

| Service           | Description                                                                         | Default Port |
| ----------------- | ----------------------------------------------------------------------------------- | ------------ |
| `idp-server`      | Identity Provider. Issues ID Tokens via PKCE. Built on Spring Authorization Server. | 9000         |
| `resource-as`     | Resource Authorization Server. Accepts ID-JAG token exchange, issues access tokens. | 9001         |
| `resource-server` | Protected API. Validates tokens from Resource AS, exposes `/api/v1/*` endpoints.    | 9002         |
| `app-web`         | Next.js web application. Drives the four-step demo UI.                              | 9003         |
| `mcp-app`         | Dedicated MCP server exposing `https://mcp.xaa.darkedges.com/mcp`.                  | 9004         |
| `nginx`           | Reverse proxy. Routes by hostname across all services on port 80.                   | 8081         |

## Requirements

- Docker Desktop 4.x with BuildKit enabled
- PowerShell or bash
- For local development without Docker: Java 21, Maven 3.9, Node.js 22

## Running Locally with Docker Compose

```powershell
docker compose up
```

All services start with pre-configured credentials. The application is available at `http://localhost:8081` (nginx) or directly at `http://localhost:9003` (app-web).

Add the following entries to your hosts file if accessing via hostname:

```text
127.0.0.1  idp.xaa.darkedges.com
127.0.0.1  auth.xaa.darkedges.com
127.0.0.1  api.xaa.darkedges.com
127.0.0.1  app.xaa.darkedges.com
127.0.0.1  app.xaa.darkedges.com
```

## Building Images

Images are tagged with a repository prefix and version tag controlled by environment variables.

```powershell
$env:DOCKER_REPO = 'darkedges'
$env:IMAGE_TAG   = 'v1.0.0'
docker compose build
```

This produces:

- `darkedges/xaa-nginx:v1.0.0`
- `darkedges/xaa-idp-server:v1.0.0`
- `darkedges/xaa-resource-as:v1.0.0`
- `darkedges/xaa-resource-server:v1.0.0`
- `darkedges/xaa-app-web:v1.0.0`

Maven builds use a BuildKit cache mount for `~/.m2` and npm builds cache `~/.npm`, so subsequent builds are significantly faster.

## Pushing Images

```powershell
docker compose push
```

## Kubernetes Deployment (Helm)

A Helm chart is provided under `helm/xaa-id-jag/`.

```powershell
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag `
  --namespace xaa-id-jag `
  --create-namespace `
  --set image.tag=v1.0.0
```

### Private Registry

If the images are stored in a private registry, supply pull credentials.

Using an existing Kubernetes secret:

```powershell
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag `
  --set "imagePullSecrets[0]=my-registry-secret"
```

Letting Helm create the secret from a base64-encoded dockerconfigjson:

```powershell
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag `
  --set registrySecret.create=true `
  --set registrySecret.name=xaa-registry `
  --set registrySecret.dockerconfigjson=<base64-encoded-config>
```

## Whose ID-JAGs are accepted

The Resource AS accepts ID-JAGs from the demo's own identity provider and, when `ACME_IDP_ISSUER` is set (see [Acme](#acme)), from that one. The
list is fixed: it is read from the settings at startup, and nothing changes it while it runs. The Resource Server and the MCP server accept only
the Resource AS's own tokens.

- **Kubernetes:** `make deploy` sets it from `local.mk`. `make check` shows that the public pages answer as they should.
- **An earlier version** had an administrator page with a token and a saved list. The first `make deploy` of this one deletes the volume that held
  the list, and `make remove-trust-token` deletes the secret `xaa-trust-admin`.

## Project Structure

```text
.
├── app-web/            Next.js demo application (TypeScript, App Router)
├── idp-server/         Spring Authorization Server - Identity Provider
├── resource-as/        Spring Authorization Server - Resource Authorization Server
├── resource-server/    Spring Boot - Protected Resource API
├── nginx/              Nginx reverse proxy configuration
├── helm/               Helm chart for Kubernetes deployment
├── docker-compose.yml  Local orchestration
└── pom.xml             Maven multi-module parent
```

## Default Credentials

| Principal       | Value                            |
| --------------- | -------------------------------- |
| Demo user       | any email address, any six digits |
| IDP client      | `xaa-client` / `secret`          |
| Resource client | `xaa-resource-client` / `secret` |

These client secrets are for Docker Compose only. `make deploy` makes random ones in the Kubernetes secret `xaa-client-secrets`.

## Acme

A second company, to show one organisation's agents using another's tools. It has three MCP servers behind Kong:

| Server | Address | Tools | Scopes |
| --- | --- | --- | --- |
| Acme CRM | `/crm/mcp` | `find_customers`, `get_customer` | `crm.read` |
| Acme Tickets | `/tickets/mcp` | `list_tickets`, `get_ticket`, `create_ticket`, `add_comment` | `tickets.read`, `tickets.write` |
| Internal Services | `/services/mcp` | `lookup_supplier` | `services.read` |

Who may use what is the list `resource-as.clients` in `resource-as/src/main/resources/application.yml`. Each client has its own secret, its own
servers and scopes, and one identity provider whose ID-JAGs it may bring. `finance-tools-gateway` may use the CRM and Tickets,
`invoice-review-agent` only Internal Services. The ID-JAG's `client_id` must be the client that redeems it. When the ID-JAG has an `act` claim it is
passed on, so a ticket says who opened it and which agent did it for them.

The identity provider is set in `local.mk`, which is not committed. Until then nobody can use these servers:

```make
ACME_IDP_ISSUER := https://authstack.example/<environment id>/as
```

`make copy-client-secret KEY=FINANCE_TOOLS_GATEWAY_SECRET` puts a client's secret on the clipboard. The data is made up, and is lost at a restart.

## MCP Resource URI (Step 4)

Step 4 accepts MCP-style resource URIs in the endpoint selector.

Examples:

- `todo0://todos`
- `todo0://todos/completed`
- `todo0://todos/incomplete`
- `todo0://todos/stats`

In the demo API route (`/api/demo/resource-data`), these URIs are resolved to the resource server endpoints under `/api/v1/*`.

The MCP endpoint is served by the separate `mcp-app` service at `https://mcp.xaa.darkedges.com/mcp`.

## Key Standards Implemented

- [RFC 8693](https://datatracker.ietf.org/doc/html/rfc8693) - OAuth 2.0 Token Exchange
- [RFC 7523](https://datatracker.ietf.org/doc/html/rfc7523) - JWT Profile for OAuth 2.0 Authorization Grants
- [RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636) - PKCE for OAuth 2.0
- [draft-ietf-oauth-identity-assertion-authz-grant](https://datatracker.ietf.org/doc/draft-ietf-oauth-identity-assertion-authz-grant/) - ID-JAG
