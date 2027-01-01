{{/*
Common labels applied to every resource.
*/}}
{{- define "verifywise.labels" -}}
app: verifywise
app.kubernetes.io/name: verifywise
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version | replace "+" "_" }}
{{- end -}}

{{/*
Selector labels — a stable subset used in matchLabels / service selectors.
Must NOT include anything that can change on upgrade.
*/}}
{{- define "verifywise.selectorLabels" -}}
app: verifywise
app.kubernetes.io/name: verifywise
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{/*
Name of the Secret pods should reference — either the one the chart creates,
or the caller-provided existingSecret.
*/}}
{{- define "verifywise.secretName" -}}
{{- if .Values.secrets.existingSecret -}}
{{ .Values.secrets.existingSecret }}
{{- else -}}
verifywise-secrets
{{- end -}}
{{- end -}}

{{/*
Image tag applied to the app services (backend/worker/frontend/aiGateway/evalServer).
Precedence: explicit .Values.images.tag > Chart.AppVersion.
Leaving tag empty in values.yaml is the recommended default — upgrading the
chart then automatically upgrades the images, no --set required.
*/}}
{{- define "verifywise.imageTag" -}}
{{- default .Chart.AppVersion .Values.images.tag -}}
{{- end -}}

{{/*
Database and encryption env the log export job needs, same sources as the
backend deployment.
*/}}
{{- define "verifywise.logExportDbEnv" -}}
- name: NODE_ENV
  valueFrom:
    configMapKeyRef: { name: verifywise-config, key: NODE_ENV }
- name: DB_HOST
  valueFrom:
    configMapKeyRef: { name: verifywise-config, key: DB_HOST }
- name: DB_PORT
  valueFrom:
    configMapKeyRef: { name: verifywise-config, key: DB_PORT }
- name: DB_SSL
  valueFrom:
    configMapKeyRef: { name: verifywise-config, key: DB_SSL }
{{- with include "verifywise.databaseSslEnv" . }}
{{ . }}
{{- end }}
- name: DB_USER
  valueFrom:
    secretKeyRef: { name: {{ include "verifywise.secretName" . }}, key: DB_USER }
- name: DB_PASSWORD
  valueFrom:
    secretKeyRef: { name: {{ include "verifywise.secretName" . }}, key: DB_PASSWORD }
- name: DB_NAME
  valueFrom:
    secretKeyRef: { name: {{ include "verifywise.secretName" . }}, key: DB_NAME }
- name: ENCRYPTION_KEY
  valueFrom:
    secretKeyRef: { name: {{ include "verifywise.secretName" . }}, key: ENCRYPTION_KEY }
{{- end }}

{{/*
External database settings, checked. Empty when the chart runs its own
PostgreSQL. A release upgraded with --reuse-values may not have the block.
*/}}
{{- define "verifywise.externalDatabase" -}}
{{- $db := .Values.externalDatabase | default dict -}}
{{- if $db.enabled -}}
{{- $sslMode := $db.sslMode | default "require" -}}
{{- if not $db.host -}}
{{- fail "externalDatabase.host is required when externalDatabase.enabled is true" -}}
{{- end -}}
{{- if not (has $sslMode (list "disable" "require" "verify-ca" "verify-full")) -}}
{{- fail "externalDatabase.sslMode must be disable, require, verify-ca or verify-full" -}}
{{- end -}}
{{- if and (eq $sslMode "verify-ca") (not $db.caSecretName) -}}
{{- fail "externalDatabase.sslMode verify-ca needs externalDatabase.caSecretName" -}}
{{- end -}}
{{- if and .Values.secrets.create (not .Values.secrets.db.password) -}}
{{- fail "externalDatabase needs the password of its user: set secrets.db.password, or use secrets.existingSecret with secrets.create=false" -}}
{{- end -}}
host: {{ $db.host | quote }}
port: {{ $db.port | default 5432 | toString | quote }}
sslMode: {{ $sslMode | quote }}
caSecretName: {{ $db.caSecretName | default "" | quote }}
caSecretKey: {{ $db.caSecretKey | default "server-ca.pem" | quote }}
{{- end -}}
{{- end -}}

{{/*
SSL env of every container that opens the database. Empty with the chart's own
PostgreSQL.
*/}}
{{- define "verifywise.databaseSslEnv" -}}
{{- $db := include "verifywise.externalDatabase" . | fromYaml -}}
{{- if $db.host -}}
- name: DB_SSL_MODE
  valueFrom:
    configMapKeyRef: { name: verifywise-config, key: DB_SSL_MODE }
{{- if $db.caSecretName }}
- name: DB_SSL_CA_FILE
  value: /etc/verifywise/database-ca/ca.pem
{{- end }}
{{- end -}}
{{- end -}}

{{/*
The mount and the volume of the external database's CA certificate. Empty when
no caSecretName is set.
*/}}
{{- define "verifywise.databaseCaMount" -}}
{{- if (include "verifywise.externalDatabase" . | fromYaml).caSecretName -}}
- name: database-ca
  mountPath: /etc/verifywise/database-ca
  readOnly: true
{{- end -}}
{{- end -}}

{{- define "verifywise.databaseCaVolume" -}}
{{- $db := include "verifywise.externalDatabase" . | fromYaml -}}
{{- if $db.caSecretName -}}
- name: database-ca
  secret:
    secretName: {{ $db.caSecretName | quote }}
    items:
    - key: {{ $db.caSecretKey | quote }}
      path: ca.pem
{{- end -}}
{{- end -}}

{{/*
Pod annotation that restarts the pods when the external database changes: they
read its address from the ConfigMap only when they start. The password is left
out: a hash of it here could be used to guess it.
*/}}
{{- define "verifywise.databaseAnnotations" -}}
{{- with include "verifywise.externalDatabase" . -}}
annotations:
  checksum/external-database: {{ printf "%s%s" . (omit $.Values.secrets.db "password" | toJson) | sha256sum }}
{{- end -}}
{{- end -}}
