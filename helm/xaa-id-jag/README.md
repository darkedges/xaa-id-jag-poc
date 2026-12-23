# XAA ID-JAG with Kong OSS

Chart version 0.2.0 deploys the IdP, Resource AS, web demo, Kong OSS, MCP application and private Spring backend. Use images built from the Kong OSS implementation on this branch; older images do not implement the same token-validation contract.

```text
TLS ingress -> Kong OSS -> MCP app -> private Spring backend
```

Kong runs DB-less with a mounted declarative ConfigMap and no Admin API. Its configuration checksum triggers a rollout when routing changes. Startup, readiness and liveness probes use Kong's status listener, which is not exposed by its Service. Application deployments have TCP readiness probes.

## Prerequisites

- Kubernetes with an Ingress controller; defaults target ingress-nginx.
- A CNI that enforces NetworkPolicy for the default backend restrictions.
- Images built from this branch and available to the cluster.
- DNS and TLS for the configured public hosts. TLS terminates at ingress; internal connections use HTTP in this PoC.

## Install or upgrade

Build and push all five application images with a unique tag using the repository's Docker Compose workflow. Kong uses the public `kong:3.9.1` OSS image, matching the local demo.

```bash
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag \
  --namespace xaa-id-jag --create-namespace \
  --set services.idp-server.image.tag=kong-oss-v1 \
  --set services.resource-as.image.tag=kong-oss-v1 \
  --set services.resource-server.image.tag=kong-oss-v1 \
  --set services.app-web.image.tag=kong-oss-v1 \
  --set services.mcp-app.image.tag=kong-oss-v1 \
  -f deployment-values.yaml
```

Replace `kong-oss-v1` with the tag you actually published. Example `deployment-values.yaml`:

```yaml
imagePullSecrets: [darkedges-registry]
ingress:
  tls:
    - secretName: xaa-tls
      hosts:
        - idp.xaa.darkedges.com
        - auth.xaa.darkedges.com
        - app.xaa.darkedges.com
        - mcp.xaa.darkedges.com
```

For an upgrade from 0.1.0, merge your custom values into the new defaults. Remove public `resource-server` paths from `ingress.hostRules` and set `ingressApiTodosRewrite.enabled: false`. Avoid reusing the old values wholesale: they contain fixed internal URLs and obsolete ingress routes. Rendering fails if a public backend path or REST rewrite remains while Kong is enabled. Helm upgrades remove the previous rewrite Ingress when disabled.

## Routing and authorization

The MCP host exposes `/mcp` and `/.well-known/oauth-protected-resource` (including its `/mcp` suffix). Ingress entries naming `mcp-app` are routed to Kong when `kong.enabled` is true. Proxy buffering is disabled for streaming.

All Services are ClusterIP. NetworkPolicies permit only Kong pods to reach MCP pods and only MCP pods to reach the Spring backend, within this release and namespace. Policies do not restrict outbound traffic. Enforcement depends on the CNI; other additive policies can also grant access. No default public API ingress exists.

The Node application validates the Resource AS access token and operation scopes. The private Spring backend validates that same token as part of the same MCP resource. The IdP and Resource AS retain the two-grant flow; Kong does not redeem ID-JAGs.

`identity` centralizes issuer/resource identifiers and the public application URL. Internal URLs are generated from service names and ports, so `fullnameOverride` works without rewriting environment values. Per-service `env` entries override generated defaults.

Changing public domains also requires updating ingress hosts/TLS, registered IdP redirect URIs, audience-to-client mapping, resource allowlists and demo resource selection. Changing `identity` alone does not rewrite those application policies. Defaults match the current PoC.

The web app receives token-endpoint credentials only server-side. MCP receives no grant client credentials. Applications still use development defaults when no credentials are configured; this chart is not a production credential-provisioning system.

## Customization

- `kong.image`, `kong.replicaCount`, `kong.servicePort`, `kong.resources`: gateway settings.
- `services.<name>.image`, `.resources`, `.env`, `.envFrom`: application configuration.
- `networkPolicy.enabled: false`: omit policies if isolation is implemented elsewhere.
- `kong.enabled: false`: route ingress directly to the authenticated MCP app and omit Kong-specific backend policies. This does not enable REST mode.
- `persistence.resourceAsTrustRegistry`: existing claim, mount path and storage settings. The generated trust-store path follows the mount path.
- `namespace.name`: set this to the namespace passed to Helm. Existing naming behavior is preserved; use distinct `fullnameOverride` values for multiple installations in one namespace.

Example Secret reference for server-side web credentials:

```yaml
services:
  app-web:
    envFrom:
      - secretRef:
          name: xaa-client-credentials
```

The Secret may provide `IDP_CLIENT_SECRET` and `RESOURCE_CLIENT_SECRET`, matching the registered clients. Those server registrations currently use demo credentials; changing this Secret alone does not rotate them. Explicit `env` takes precedence over `envFrom`.

Private image pulls support `imagePullSecrets`, or `registrySecret.create: true` with `--set-file registrySecret.dockerconfigjson=/path/to/config.json` (raw JSON, not base64).

Keep the MCP app, IdP and Resource AS at one replica for this PoC: sessions and signing keys are not distributed. See [the Kong runbook](../../kong/README.md) for remaining implementation limitations.

## Validate

```powershell
helm lint helm/xaa-id-jag
./scripts/test-helm.ps1
helm template xaa-id-jag helm/xaa-id-jag -f deployment-values.yaml
```

Render checks cover gateway routing, private-backend defaults, generated URLs with custom names/ports, Secret references, persistence and optional modes. They do not deploy resources or verify the cluster's CNI, ingress controller or certificates.
