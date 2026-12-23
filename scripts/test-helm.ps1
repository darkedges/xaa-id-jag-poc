$ErrorActionPreference = 'Stop'
$chart = Join-Path $PSScriptRoot '../helm/xaa-id-jag'

function Render([string[]] $helmOptions) {
    $result = & helm template verify $chart @helmOptions 2>&1
    if ($LASTEXITCODE -ne 0) { throw ($result -join "`n") }
    return $result -join "`n"
}
function Require-Match([string] $text, [string] $pattern) {
    if ($text -notmatch $pattern) { throw "Missing rendered invariant: $pattern" }
}
function Reject-Match([string] $text, [string] $pattern) {
    if ($text -match $pattern) { throw "Unexpected rendered configuration: $pattern" }
}

$default = Render @()
if ([regex]::Matches($default, '(?m)^kind: Deployment$').Count -ne 9) { throw 'Expected nine deployments' }
if ([regex]::Matches($default, '(?m)^kind: NetworkPolicy$').Count -ne 5) { throw 'Expected five backend policies' }
Reject-Match $default 'NEXT_PUBLIC_\w*SECRET'
Reject-Match $default '- name: \w+_SECRET\s+value:'
if ([regex]::Matches($default, '- name: FINANCE_TOOLS_GATEWAY_SECRET').Count -ne 1) { throw "Only the Resource AS may hold Acme's client secrets" }
Require-Match $default 'value: "https://mcp.xaa.darkedges.com/tickets/mcp"'
Require-Match $default 'paths: \["/crm/mcp", "/.well-known/oauth-protected-resource/crm/mcp"\]'
Reject-Match (Render @('--set', 'clientSecrets.existingSecret=')) '- name: \w+_SECRET'
Require-Match (Render @('--set', 'identity.acmeIdpIssuer=https://idp.example/as')) 'value: "https://idp.example/as/jwks"'
if ([regex]::Matches($default, 'TRUST_ADMIN_TOKEN').Count -ne 1) { throw 'Only the Resource AS may hold the trust token' }
Require-Match $default 'path: /status/ready'

$ingress = Render @('--show-only', 'templates/ingress.yaml')
Require-Match $ingress 'name: xaa-id-jag-kong'
Require-Match $ingress 'path: /.well-known/oauth-protected-resource'
Reject-Match $ingress 'name: xaa-id-jag-(mcp-app|resource-server|acme-\w+)'

$custom = Render @('--set', 'fullnameOverride=custom', '--set', 'namespace.name=isolated',
    '--set', 'services.resource-as.servicePort=9443', '--set', 'kong.servicePort=8080',
    '--set', 'services.app-web.envFrom[0].secretRef.name=client-secrets',
    '--set', 'services.mcp-app.env.CORS_ALLOW_ORIGINS=https://override.example',
    '--set', 'persistence.resourceAsTrustRegistry.mountPath=/custom-data',
    '--set', 'persistence.resourceAsTrustRegistry.existingClaim=existing-trust',
    '--set', 'imagePullSecrets[0]=private-images')
Require-Match $custom 'http://custom-resource-as:9443/oauth2/jwks'
Require-Match $custom 'http://custom-kong:8080'
Require-Match $custom 'namespace: isolated'
Require-Match $custom 'name: client-secrets'
Require-Match $custom 'https://override.example'
Require-Match $custom '/custom-data/trust-registry.json'
Require-Match $custom 'claimName: existing-trust'
Require-Match $custom 'name: private-images'
Reject-Match $custom 'http://xaa-id-jag-'

$direct = Render @('--set', 'kong.enabled=false')
Reject-Match $direct 'kind: NetworkPolicy|name: xaa-id-jag-kong'
Require-Match $direct 'name: xaa-id-jag-mcp-app'

$headless = Render @('--set', 'ingress.enabled=false', '--set', 'networkPolicy.enabled=false',
    '--set', 'persistence.resourceAsTrustRegistry.enabled=false')
Reject-Match $headless 'kind: Ingress|kind: NetworkPolicy|kind: PersistentVolumeClaim'

# Upgrading with an old REST ingress configuration must fail rather than expose the backend.
$oldPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$null = & helm template verify $chart --set ingressApiTodosRewrite.enabled=true 2>&1
$code = $LASTEXITCODE
$ErrorActionPreference = $oldPreference
if ($code -eq 0) { throw 'Expected rejection of public backend rewrite' }
Write-Output 'PASS: default, custom names/ports, secret refs, persistence, direct mode and private-backend guard'
