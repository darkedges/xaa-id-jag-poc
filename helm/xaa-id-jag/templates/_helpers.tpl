{{- define "xaa-id-jag.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "xaa-id-jag.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- include "xaa-id-jag.name" . -}}
{{- end -}}
{{- end -}}

{{- define "xaa-id-jag.labels" -}}
app.kubernetes.io/name: {{ include "xaa-id-jag.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version | replace "+" "_" }}
{{- end -}}

{{- define "xaa-id-jag.serviceName" -}}
{{- $root := .root -}}
{{- $name := .name -}}
{{- printf "%s-%s" (include "xaa-id-jag.fullname" $root) $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Internal service URLs follow fullnameOverride and configured service ports. */}}
{{- define "xaa-id-jag.environment" -}}
{{- $root := .root -}}
{{- $urls := dict -}}
{{- range $name, $svc := $root.Values.services -}}
{{- $_ := set $urls $name (printf "http://%s:%v" (include "xaa-id-jag.serviceName" (dict "root" $root "name" $name)) $svc.servicePort) -}}
{{- end -}}
{{- $env := dict -}}
{{- $identity := $root.Values.identity -}}
{{- if eq .name "idp-server" -}}
{{- $_ := set $env "IDP_ISSUER" $identity.idpIssuer -}}
{{- else if eq .name "resource-as" -}}
{{- $_ := set $env "RESOURCE_AS_ISSUER" $identity.resourceAsIssuer -}}
{{- $_ := set $env "RESOURCE_AS_TRUSTED_IDP_ISSUER" $identity.idpIssuer -}}
{{- $_ := set $env "RESOURCE_AS_TRUSTED_IDP_JWKS_URI" (printf "%s/oauth2/jwks" (index $urls "idp-server")) -}}
{{- $_ := set $env "RESOURCE_AS_TRUST_STORE_FILE" (printf "%s/trust-registry.json" $root.Values.persistence.resourceAsTrustRegistry.mountPath) -}}
{{- $_ := set $env "ACME_IDP_ISSUER" $identity.acmeIdpIssuer -}}
{{- if $identity.acmeIdpIssuer -}}
{{- $_ := set $env "ACME_IDP_JWKS_URI" (default (printf "%s/jwks" $identity.acmeIdpIssuer) $identity.acmeIdpJwksUri) -}}
{{- end -}}
{{- $_ := set $env "ACME_CRM_RESOURCE" (printf "%s/crm/mcp" $identity.acmeUrl) -}}
{{- $_ := set $env "ACME_TICKETS_RESOURCE" (printf "%s/tickets/mcp" $identity.acmeUrl) -}}
{{- $_ := set $env "ACME_SERVICES_RESOURCE" (printf "%s/services/mcp" $identity.acmeUrl) -}}
{{- else if hasPrefix "acme-" .name -}}
{{- $_ := set $env "ACME_SERVER" (trimPrefix "acme-" .name) -}}
{{- $_ := set $env "MCP_RESOURCE" (printf "%s/%s/mcp" $identity.acmeUrl (trimPrefix "acme-" .name)) -}}
{{- $_ := set $env "RESOURCE_AS_ISSUER" $identity.resourceAsIssuer -}}
{{- $_ := set $env "RESOURCE_AS_JWKS_URI" (printf "%s/oauth2/jwks" (index $urls "resource-as")) -}}
{{- else if eq .name "resource-server" -}}
{{- $_ := set $env "RESOURCE_SERVER_ISSUER" $identity.resourceAsIssuer -}}
{{- $_ := set $env "RESOURCE_SERVER_AUDIENCE" $identity.mcpResource -}}
{{- $_ := set $env "RESOURCE_AS_BASE_URL" (index $urls "resource-as") -}}
{{- $_ := set $env "RESOURCE_AS_DEFAULT_JWKS_URI" (printf "%s/oauth2/jwks" (index $urls "resource-as")) -}}
{{- else if eq .name "mcp-app" -}}
{{- $_ := set $env "RESOURCE_SERVER_URL" (index $urls "resource-server") -}}
{{- $_ := set $env "RESOURCE_AS_URL" (index $urls "resource-as") -}}
{{- $_ := set $env "RESOURCE_AS_ISSUER" $identity.resourceAsIssuer -}}
{{- $_ := set $env "RESOURCE_AS_JWKS_URI" (printf "%s/oauth2/jwks" (index $urls "resource-as")) -}}
{{- $_ := set $env "MCP_RESOURCE" $identity.mcpResource -}}
{{- $_ := set $env "CORS_ALLOW_ORIGINS" $identity.appUrl -}}
{{- else if eq .name "app-web" -}}
{{- $_ := set $env "IDP_URL" (index $urls "idp-server") -}}
{{- $_ := set $env "RESOURCE_AS_URL" (index $urls "resource-as") -}}
{{- $_ := set $env "RESOURCE_SERVER_URL" (index $urls "resource-server") -}}
{{- $mcpUrl := index $urls "mcp-app" -}}
{{- if $root.Values.kong.enabled -}}
{{- $mcpUrl = printf "http://%s:%v" (include "xaa-id-jag.serviceName" (dict "root" $root "name" "kong")) $root.Values.kong.servicePort -}}
{{- end -}}
{{- $_ := set $env "MCP_URL" $mcpUrl -}}
{{- $_ := set $env "RESOURCE_AS_ISSUER" $identity.resourceAsIssuer -}}
{{- $_ := set $env "NEXT_PUBLIC_IDP_URL" $identity.idpIssuer -}}
{{- $_ := set $env "NEXT_PUBLIC_RESOURCE_AS_URL" $identity.resourceAsIssuer -}}
{{- $_ := set $env "NEXT_PUBLIC_RESOURCE_AS_ISSUER" $identity.resourceAsIssuer -}}
{{- $_ := set $env "NEXT_PUBLIC_MCP_URL" $identity.mcpResource -}}
{{- $_ := set $env "NEXT_PUBLIC_APP_URL" $identity.appUrl -}}
{{- end -}}
{{- toYaml (mergeOverwrite $env (default dict .service.env)) -}}
{{- end -}}

{{/* Which client secrets a service needs, separated by spaces. */}}
{{- define "xaa-id-jag.clientSecretKeys" -}}
{{- if eq . "idp-server" -}}IDP_CLIENT_SECRET
{{- else if eq . "resource-as" -}}RESOURCE_CLIENT_SECRET FINANCE_TOOLS_GATEWAY_SECRET INVOICE_REVIEW_AGENT_SECRET
{{- else if eq . "app-web" -}}IDP_CLIENT_SECRET RESOURCE_CLIENT_SECRET
{{- end -}}
{{- end -}}
