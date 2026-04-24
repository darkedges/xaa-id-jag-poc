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
