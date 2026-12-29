# Configuration Reference

Complete reference for all VerifyWise configuration options.

---

## Environment variables

All configuration is managed through environment variables. Create a `.env` file in the project root.

---

## Core settings

### Application mode

| Variable   | Description                                    | Default       | Required |
| ---------- | ---------------------------------------------- | ------------- | -------- |
| `NODE_ENV` | Environment mode (`development`, `production`) | `development` | Yes      |

```bash
NODE_ENV=production
```

Demo data is not controlled by an environment variable. An Admin seeds it from
the app — the setup prompt shown on first login offers "Add demo data", which
calls `POST /api/autoDrivers`. The same endpoint backs the CLI seeder
(`cd Servers && npm run seed:demo -- --org <id> --with-use-cases`).

---

## Network configuration

### Ports

| Variable         | Description              | Default | Required |
| ---------------- | ------------------------ | ------- | -------- |
| `BACKEND_PORT`   | Backend API port         | `3000`  | Yes      |
| `FRONTEND_PORT`  | Frontend web server port | `8080`  | Yes      |
| `LLM_EVALS_PORT` | Evaluation server port   | `8000`  | No       |

### URLs

| Variable               | Description                                                                                                                                                                                                                                                                    | Default                 | Required |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- | -------- |
| `BACKEND_URL`          | Full URL to backend API                                                                                                                                                                                                                                                        | `http://localhost:3000` | Yes      |
| `FRONTEND_URL`         | Full URL to frontend                                                                                                                                                                                                                                                           | `http://localhost:8080` | Yes      |
| `API_PUBLIC_URL`       | Public address of the API, when it is not served under `FRONTEND_URL` (e.g. `https://api.example.com`). Used for the AI Detection GitHub webhook URL; when unset, that URL is built from the app's API address or `FRONTEND_URL`                                               | —                       | No       |
| `HOST`                 | Hostname the app is served from, when it is not the one in `FRONTEND_URL`. Pages on either may call the API (CORS). Usually left unset                                                                                                                                         | —                       | No       |
| `CORS_ALLOW_LOCALHOST` | `true` also accepts browser requests from pages on `localhost`, `127.0.0.1` and `::1` in production when the deployment has its own domain. Only for access through a local port forward; see the [security hardening guide](./SECURITY_HARDENING_GUIDE.md#cors-configuration) | off                     | No       |

```bash
BACKEND_PORT=3000
FRONTEND_PORT=8080
BACKEND_URL=https://api.example.com
FRONTEND_URL=https://app.example.com
```

---

## Database configuration

### PostgreSQL

| Variable        | Description                  | Default      | Required |
| --------------- | ---------------------------- | ------------ | -------- |
| `DB_HOST`       | PostgreSQL hostname          | `localhost`  | Yes      |
| `DB_PORT`       | PostgreSQL port              | `5432`       | Yes      |
| `DB_NAME`       | Database name                | `verifywise` | Yes      |
| `DB_USER`       | Database username            | -            | Yes      |
| `DB_PASSWORD`   | Database password            | -            | Yes      |
| `DB_SSL`        | Enable SSL connection        | `false`      | No       |
| `LOCAL_DB_PORT` | Host port for Docker mapping | `5433`       | No       |

```bash
DB_HOST=postgres.internal
DB_PORT=5432
DB_NAME=verifywise
DB_USER=verifywise_app
DB_PASSWORD=secure_password_here
DB_SSL=true
```

### Redis

| Variable     | Description               | Default                | Required |
| ------------ | ------------------------- | ---------------------- | -------- |
| `REDIS_HOST` | Redis hostname            | `redis`                | No       |
| `REDIS_PORT` | Redis port                | `6379`                 | No       |
| `REDIS_URL`  | Full Redis connection URL | `redis://redis:6379/0` | No       |

```bash
REDIS_URL=redis://redis.internal:6379/0
```

The backend's rate limits count in Redis, so every replica shares one count
per client and a restart does not reset it.

| Variable           | Description                                                                                                                                                                                                                                                                                                                                                                                                                                              | Default                                               | Required |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------- |
| `RATE_LIMIT_STORE` | Where the backend's rate limits count: `redis` or `memory`. `memory` counts per process and forgets on restart, so it is accepted only when `NODE_ENV` is `development`, `test` or `local`; anywhere else it is refused (logged) and Redis is used. When Redis cannot answer, the login, password, email and paid-AI limits answer 503 and the high-volume ones (the global ceiling, health, webhooks, `/v1`, MRM ingestion, files) let requests through | `memory` in development/test/local, `redis` otherwise | No       |

---

## File storage

File bytes are stored by a provider selected with `STORAGE_PROVIDER`. See the
[File Storage Migration Guide](./FILE_STORAGE_MIGRATION.md) for behavior,
switching, and backup guidance.

| Variable                    | Description                                                                                                                | Default                                     | Required       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------- |
| `STORAGE_PROVIDER`          | `local` (bytes in the `files.content` database column) or `s3` (S3-compatible object storage)                              | `local`                                     | No             |
| `S3_BUCKET`                 | Target bucket                                                                                                              | -                                           | Yes, when `s3` |
| `S3_ENDPOINT`               | Custom S3-compatible endpoint (MinIO, Wasabi, R2). Omit for AWS S3                                                         | -                                           | No             |
| `S3_REGION`                 | Bucket/signing region                                                                                                      | `us-east-1`                                 | No             |
| `S3_ACCESS_KEY_ID`          | Static access key; must be set together with `S3_SECRET_ACCESS_KEY`, or both unset to use the default AWS credential chain | -                                           | No             |
| `S3_SECRET_ACCESS_KEY`      | Static secret key (pair rule above)                                                                                        | -                                           | No             |
| `S3_FORCE_PATH_STYLE`       | `true`/`false`; most S3-compatible providers need path-style                                                               | `true` when `S3_ENDPOINT` set, else `false` | No             |
| `S3_KEY_PREFIX`             | Key prefix for stored objects                                                                                              | `files/`                                    | No             |
| `S3_SIGNED_URL_TTL_SECONDS` | Presigned URL lifetime (positive integer)                                                                                  | `900`                                       | No             |

```bash
STORAGE_PROVIDER=s3
S3_BUCKET=verifywise-files
S3_ENDPOINT=http://minio:9000
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=change-me
```

---

## Authentication

### JWT tokens

| Variable                     | Description                                                               | Default | Required |
| ---------------------------- | ------------------------------------------------------------------------- | ------- | -------- |
| `JWT_SECRET`                 | Secret for signing access tokens                                          | -       | Yes      |
| `REFRESH_TOKEN_SECRET`       | Secret for signing refresh tokens                                         | -       | Yes      |
| `MFA_ENFORCEMENT_ENABLED`    | Require Admins to enroll in TOTP MFA                                      | `false` | No       |
| `MFA_ENFORCEMENT_GRACE_DAYS` | Grace period (days) for Admins to enroll after MFA enforcement is enabled | `7`     | No       |

**Security requirements:**

- Minimum 64 characters (hex format recommended)
- Unique per environment
- Never share between applications

```bash
# Generate with: openssl rand -hex 64
JWT_SECRET=a1b2c3d4e5f6...64_hex_characters
REFRESH_TOKEN_SECRET=f6e5d4c3b2a1...64_hex_characters
```

### Token lifetimes (hardcoded)

| Token type    | Lifetime | Notes                        |
| ------------- | -------- | ---------------------------- |
| Access token  | 1 hour   | Sent in Authorization header |
| Refresh token | 30 days  | Stored in HTTP-only cookie   |

---

## Encryption

### Data encryption

| Variable               | Description                       | Default       | Required           |
| ---------------------- | --------------------------------- | ------------- | ------------------ |
| `ENCRYPTION_KEY`       | Key for encrypting sensitive data | -             | Yes, in production |
| `ENCRYPTION_ALGORITHM` | Encryption algorithm              | `aes-256-cbc` | No                 |
| `ENCRYPTION_PASSWORD`  | Legacy encryption password        | -             | No                 |

**Used for:**

- LLM API key storage
- Integration credentials

```bash
# Generate with: openssl rand -base64 32
ENCRYPTION_KEY=your-32-character-encryption-key
```

**Warning:** Changing `ENCRYPTION_KEY` after data is encrypted will make that data unreadable. You must re-save any encrypted credentials after changing this value.

**Required in production.** With `NODE_ENV=production` (the backend Docker image sets it) the backend and the worker refuse to start when `ENCRYPTION_KEY` is unset or blank. Outside production a built-in development key is used when it is empty.

**Upgrading an install that ran without a key.** Its stored credentials (extension settings, LLM API keys, GitHub tokens) were encrypted with the old built-in default. To keep them readable, set exactly that value first:

```bash
ENCRYPTION_KEY=default-key-change-this-in-production-32chars!!
```

Write it without quotes. `install.sh` passes quotes to the backend as part of the key, so a quoted value would not match.

Then rotate to a new random key and re-save each credential. This affects Docker Compose installs whose `.env` has `ENCRYPTION_KEY=` with no value. Helm and Ansible already generate a key: the chart uses `secrets.encryptionKey`, else the value in its existing Secret, else a random 32-character key, and Ansible's `install.yml` generates one. The Helm chart and the raw Kubernetes manifests now also pass `ENCRYPTION_KEY` to the worker, from the same Secret as the backend; before, the worker used the built-in default.

---

### Restricted store of original prompts

Set on the AI Gateway only. No other service reads these variables. Off unless a key is set and an organization switches the store on. Set the gateway to 2 CPUs and 2 GiB per worker process before you add the key; see "Restricted store of original prompts" in the [production deployment guide](PRODUCTION_DEPLOYMENT_GUIDE.md#restricted-store-of-original-prompts).

| Variable                    | Description                                                                                                                                                                                                                                                                                                                        | Default | Required                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------- |
| `RAW_PROMPT_ENCRYPTION_KEY` | Key that encrypts original prompts: exactly 32 random bytes in base64 (`openssl rand -base64 32`), not the same as `ENCRYPTION_KEY`. It is never padded, defaulted or generated. A value that does not meet this counts as not set, and the gateway logs why at startup. **A lost key means the prompts written with it are gone** | unset   | To use the store                                                    |
| `RAW_PROMPT_PREVIOUS_KEYS`  | Older keys, comma separated, used for reading only. An entry that is not 32 bytes in base64 is skipped and logged                                                                                                                                                                                                                  | unset   | After a key change, while prompts written with the old key are kept |

- Helm: `aiGateway.rawPromptStore.secretName` names a Secret you create; `keyName` (default `raw-prompt-encryption-key`) and `previousKeysName` name its entries. The chart never creates the Secret.
- Docker Compose: put the variables in `./.env.gateway`, and add `-f docker-compose.raw-prompts.yml` after the other Compose files. It gives them to `ai_gateway` only. `install.sh` adds it when `.env.gateway` exists.
- With a key set, the gateway also limits what the LiteLLM and OpenAI libraries log (see the deployment guide).

---

## Multi-tenancy

| Variable                | Description              | Default | Required |
| ----------------------- | ------------------------ | ------- | -------- |
| `MULTI_TENANCY_ENABLED` | Enable multi-tenant mode | `false` | No       |

When enabled:

- Each organization gets a separate PostgreSQL schema
- Tenant context is derived from JWT token
- Data is isolated between organizations

```bash
MULTI_TENANCY_ENABLED=true
```

---

## Shadow AI syslog listener

A TCP listener for proxy logs, off by default. Full behaviour is in
[Shadow AI syslog listener](../technical/infrastructure/shadow-ai-syslog.md).

| Variable                           | Description                       | Default | Required                  |
| ---------------------------------- | --------------------------------- | ------- | ------------------------- |
| `SHADOW_AI_SYSLOG_ENABLED`         | Start the listener                | off     | No                        |
| `SHADOW_AI_SYSLOG_PORT`            | TCP port                          | `6514`  | No                        |
| `SHADOW_AI_SYSLOG_TLS_CERT_FILE`   | PEM certificate path              | unset   | With the key file         |
| `SHADOW_AI_SYSLOG_TLS_KEY_FILE`    | PEM private key path              | unset   | With the certificate file |
| `SHADOW_AI_SYSLOG_ALLOW_PLAINTEXT` | Accept plain TCP                  | off     | Only if no certificate    |
| `SHADOW_AI_SYSLOG_ALLOW_IP_ONLY`   | Match key-less lines by sender IP | off     | No                        |

- Booleans are on only for the string `true`.
- Without a certificate and key, the listener starts only when
  `SHADOW_AI_SYSLOG_ALLOW_PLAINTEXT=true`.
- `SHADOW_AI_SYSLOG_ALLOW_IP_ONLY=true` is refused when `MULTI_TENANCY_ENABLED=true`.
- The listener is TCP only. Publish the port yourself (Compose `ports`, a Helm
  `shadowAiSyslog` Service, or a load balancer).

```bash
SHADOW_AI_SYSLOG_ENABLED=true
SHADOW_AI_SYSLOG_TLS_CERT_FILE=/certs/syslog.crt
SHADOW_AI_SYSLOG_TLS_KEY_FILE=/certs/syslog.key
```

---

## Locked copy of logs

An optional nightly copy of the sealed AI Gateway logs and the audit ledger into a bucket you own that has a retention lock (GCS Bucket Lock or S3 Object Lock). Off by default. See "Locked copy of logs" in the [production deployment guide](PRODUCTION_DEPLOYMENT_GUIDE.md).

| Variable                        | Description                                                                                                                             | Default  | Required     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------ |
| `LOG_EXPORT_ENABLED`            | Show the copy status in the app and the gateway. Also turns on the cleanup hold: gateway log and audit ledger cleanup wait for the copy | off      | No           |
| `LOG_EXPORT_BUCKET_URL`         | Target bucket, `gs://bucket[/prefix]` or `s3://bucket[/prefix]`                                                                         | unset    | When enabled |
| `LOG_EXPORT_MAX_SEALS`          | Most seals copied per run; the rest follow on later runs                                                                                | `20000`  | No           |
| `LOG_EXPORT_MAX_LEDGER_ENTRIES` | Most audit ledger entries copied per run, across organizations; the rest follow on later runs                                           | `200000` | No           |

- Set `LOG_EXPORT_ENABLED=true` to turn the copy on; `true` is the documented value. The backend, worker and AI Gateway also read `1`, `on`, `t`, `y` and `yes` (any case) as on, and everything else as off.
- Set `LOG_EXPORT_ENABLED` and `LOG_EXPORT_BUCKET_URL` on the backend, the worker and the AI Gateway (the worker runs the audit ledger cleanup).
- The copy job reads the same database variables as the backend. The bucket has no key in any variable: the job uses the pod's service account (GKE Workload Identity or EKS IRSA) or the host's cloud identity.
- On Helm these map to `logExport.enabled`, `logExport.bucketUrl`, `logExport.maxSealsPerRun` and `logExport.maxLedgerEntriesPerRun`.
- Helm only: `logExport.activeDeadlineSeconds` (default `21600`, 6 hours) stops a run that takes longer. Kubernetes counts it as failed, but the app records no failure for it; the Audit ledger page shows its 36-hour "no copy" warning instead. The job runs one at a time, so without it a hung upload would block every later run. Raise it if a large first copy needs more time.

```bash
LOG_EXPORT_ENABLED=true
LOG_EXPORT_BUCKET_URL=gs://my-company-verifywise-logs/prod
```

---

## SIEM export

An optional job that sends the audit events of every organization on the deployment to the SIEM of whoever runs it. Off by default. See "Send audit events to your SIEM" in the [production deployment guide](PRODUCTION_DEPLOYMENT_GUIDE.md).

| Variable                          | Description                                                                                                                                                                                               | Default  | Required |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------- |
| `SIEM_EXPORT_ENABLED`             | Turn the export on. Required on the backend (schedules the job), the worker (runs it) and the AI Gateway (shows the status). With it on the worker only, no job is scheduled and nothing reports an error | off      | No       |
| `SIEM_EXPORT_STDOUT`              | Write one JSON line per event to the worker's stdout                                                                                                                                                      | `true`   | No       |
| `SIEM_EXPORT_OTLP_ENDPOINT`       | OTLP logs endpoint, for example `http://otel-collector:4318`. Empty: no OTLP output                                                                                                                       | unset    | No       |
| `SIEM_EXPORT_OTLP_HEADERS`        | Headers for the OTLP endpoint, `name=value,name2=value2`. Treat it as a secret                                                                                                                            | unset    | No       |
| `SIEM_EXPORT_INCLUDE_PROMPTS`     | Send prompts as stored, after the organization's guardrail masking                                                                                                                                        | off      | No       |
| `SIEM_EXPORT_LAG_SECONDS`         | Wait this long before sending a row. Set the same value on the AI Gateway, which counts an event as waiting only once it is older than this                                                               | `120`    | No       |
| `SIEM_EXPORT_MAX_ROWS_PER_SOURCE` | Most rows sent per organization and source, per run                                                                                                                                                       | `2000`   | No       |
| `SIEM_EXPORT_MAX_ROWS_PER_RUN`    | Most rows sent per run, across everything                                                                                                                                                                 | `20000`  | No       |
| `SIEM_EXPORT_MAX_SECONDS_PER_RUN` | Stop a run after this many seconds; the rest follow on the next run                                                                                                                                       | `45`     | No       |
| `SIEM_EXPORT_START_FROM`          | Where the first run starts: `newest` (only events after the switch) or `beginning`                                                                                                                        | `newest` | No       |

- The worker reads all ten variables. The AI Gateway reads `SIEM_EXPORT_ENABLED`, `SIEM_EXPORT_STDOUT`, `SIEM_EXPORT_INCLUDE_PROMPTS`, `SIEM_EXPORT_LAG_SECONDS` and `SIEM_EXPORT_OTLP` (`true` when an OTLP endpoint is set). The backend reads `SIEM_EXPORT_ENABLED` to schedule the job.
- Under Helm the backend gets only `SIEM_EXPORT_ENABLED`, so a wrong value elsewhere (an OTLP endpoint that is not a URL, a lag that is not a number) does not stop the job from being scheduled. The worker checks the settings on every run and logs `SIEM export failed: <reason>`; the worker log is the only place that error shows.
- With the export on, at least one output is needed: `SIEM_EXPORT_STDOUT=true` or an OTLP endpoint.
- On Helm these map to the `siemExport` values (`enabled`, `stdout`, `otlpEndpoint`, `otlpHeaders`, `includePrompts`, `lagSeconds`, `maxRowsPerSource`, `maxRowsPerRun`, `maxSecondsPerRun`, `startFrom`). The chart stores `otlpHeaders` in its secret as `SIEM_EXPORT_OTLP_HEADERS`, and the worker reads it from there.
- Every organization on the deployment is exported to the same place. Use it only on a deployment that serves one customer.

```bash
SIEM_EXPORT_ENABLED=true
SIEM_EXPORT_STDOUT=true
```

---

## Email configuration

### Provider selection

| Variable         | Description            | Options                                                              | Required |
| ---------------- | ---------------------- | -------------------------------------------------------------------- | -------- |
| `EMAIL_PROVIDER` | Email service provider | `resend`, `smtp`, `exchange-online`, `exchange-onprem`, `amazon-ses` | Yes      |
| `EMAIL_ID`       | Sender email address   | -                                                                    | Yes      |

### Resend (default)

```bash
EMAIL_PROVIDER=resend
EMAIL_ID=noreply@example.com
RESEND_API_KEY=re_xxxxxxxxxxxxx
```

### Generic SMTP

```bash
EMAIL_PROVIDER=smtp
EMAIL_ID=noreply@example.com
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=smtp_user
SMTP_PASS=smtp_password
SMTP_SECURE=false
```

### Exchange Online (Office 365)

```bash
EMAIL_PROVIDER=exchange-online
EMAIL_ID=noreply@company.onmicrosoft.com
EXCHANGE_ONLINE_USER=noreply@company.onmicrosoft.com
EXCHANGE_ONLINE_PASS=app_password_here
EXCHANGE_ONLINE_TENANT_ID=optional_tenant_id
```

### Exchange On-Premises

```bash
EMAIL_PROVIDER=exchange-onprem
EMAIL_ID=noreply@company.com
EXCHANGE_ONPREM_HOST=mail.company.com
EXCHANGE_ONPREM_PORT=587
EXCHANGE_ONPREM_USER=username
EXCHANGE_ONPREM_PASS=password
EXCHANGE_ONPREM_DOMAIN=COMPANY
EXCHANGE_ONPREM_SECURE=false
```

### Amazon SES

```bash
EMAIL_PROVIDER=amazon-ses
EMAIL_ID=noreply@example.com
AWS_SES_REGION=us-east-1
AWS_SES_ACCESS_KEY_ID=AKIAXXXXXXXX
AWS_SES_SECRET_ACCESS_KEY=secret_key_here
AWS_SES_API_VERSION=2010-12-01
SES_CONFIGURATION_SET=optional_config_set
```

---

## Integrations

### Slack

| Variable                 | Description               | Required              |
| ------------------------ | ------------------------- | --------------------- |
| `SLACK_CLIENT_ID`        | Slack OAuth client ID     | For Slack integration |
| `SLACK_CLIENT_SECRET`    | Slack OAuth client secret | For Slack integration |
| `SLACK_URL`              | Slack OAuth URL           | No (has default)      |
| `SLACK_API_URL`          | Slack API URL             | No (has default)      |
| `SLACK_USER_OAUTH_TOKEN` | User OAuth token          | For Slack integration |
| `SLACK_BOT_TOKEN`        | Bot token                 | For Slack integration |

```bash
SLACK_CLIENT_ID=123456789.123456789
SLACK_CLIENT_SECRET=abcdef123456
SLACK_USER_OAUTH_TOKEN=xoxp-...
SLACK_BOT_TOKEN=xoxb-...
```

### Extension outbound requests

MLflow, Azure AI Foundry, Jira Assets and Jira incidents call the address an Admin configures. Loopback, link-local (including the cloud metadata service at 169.254.169.254), unspecified and cloud metadata addresses are always refused, checked against the addresses a host name resolves to, and redirects are not followed. Private networks are allowed by default, because on-prem MLflow and Jira servers usually live on them. Details: [Extensions, outbound requests](../technical/infrastructure/extensions.md#outbound-requests).

| Variable                          | Description                                                                                                                                                               | Default | Required |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------- |
| `OUTBOUND_BLOCK_PRIVATE_NETWORKS` | `true` also refuses 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10 and `fc00::/7`. Use it on hosted deployments where extensions should only reach the internet | off     | No       |
| `OUTBOUND_ALLOW_LOOPBACK`         | `true` allows loopback addresses (only loopback, never link-local or metadata) for local development and tests. Never set it on a shared deployment                       | off     | No       |

### Copilot usage

Connects an organization to its Microsoft 365 tenant. It is available to every organization. The deployment can supply one Microsoft Entra app registration that you own as the default for all of them; without it, an Admin of each organization adds the organization's own app registration on the Copilot usage settings page. It sends the text of the prompts it checks to the provider of the LLM key the organization chooses, and does not store that text. Details: [Extensions, Copilot usage](../technical/infrastructure/extensions.md#copilot-usage).

| Variable                               | Description                                                                                                                                                                                                                                                                                                                                                             | Required                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `COPILOT_USAGE_CLIENT_ID`              | Application (client) ID of the Entra app registration                                                                                                                                                                                                                                                                                                                   | No (the three credentials work as a set) |
| `COPILOT_USAGE_CERTIFICATE`            | The app's public certificate, PEM                                                                                                                                                                                                                                                                                                                                       | No (the three credentials work as a set) |
| `COPILOT_USAGE_PRIVATE_KEY`            | The certificate's private key, PEM, without a passphrase                                                                                                                                                                                                                                                                                                                | No (the three credentials work as a set) |
| `COPILOT_USAGE_HASH_KEY`               | A random secret for the keyed hashes that stand for people and prompts. When set, it becomes each organization's key the first time that organization needs one; when not set, each organization gets its own random key. After that the stored key is used and changing this variable has no effect, so people and prompts keep matching across processes and restarts | No                                       |
| `COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS` | Comma-separated organization ids whose Admins may read recent prompts of the chosen teams live from Microsoft. Nothing is stored. Only for a test tenant; never list a customer organization. There is no wildcard. It adds the Prompts tab for those organizations                                                                                                     | No                                       |

- Every organization sees Copilot usage in the catalog and an Admin can enable it, whatever is set here.
- With the first three set, they are the default for every organization. An organization that saves its own app registration uses that instead.
- If any of the first three is missing or blank, the deployment has no default: the settings page then shows the Admin a form for the organization's own client ID, certificate and private key (stored encrypted, never shown again), and connecting fails until one is saved. The values are read on every request, but the backend only sees a changed environment after it restarts.
- If the certificate or key is not valid PEM, or does not match the certificate registered in Entra, the connect step fails and nothing is stored.
- Write a PEM value on one line, with a literal `\n` between its lines. The server turns each `\n` back into a line break.

```bash
COPILOT_USAGE_CLIENT_ID=00000000-0000-0000-0000-000000000000
COPILOT_USAGE_CERTIFICATE="-----BEGIN CERTIFICATE-----\nMIIC...\n-----END CERTIFICATE-----"
COPILOT_USAGE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----"
# Optional. Seeds each organization's key the first time one is needed; later changes have no effect.
COPILOT_USAGE_HASH_KEY=<output of: openssl rand -hex 32>
```

Set the ones you use on the backend and, with the same values, on the worker, which runs the syncs. `docker-compose.yml` passes only the variables it lists to each container, so uncomment the Copilot usage block of both, or use an env file as `docker-compose.prod.yml` does. The Ansible templates, the Kubernetes manifests and the Helm chart do not pass these variables yet.

#### Entra app registration

Create one app registration for the deployment, in your own Microsoft Entra tenant. An organization that has no default available follows the same steps for its own app registration, with its Admin entering the client ID, certificate and private key on the Copilot usage settings page (the page shows the redirect URI to copy). While Microsoft 365 is connected the Admin can replace the organization's certificate and key (to renew it) but not change its client ID or remove it.

1. **Supported account types:** accounts in any organizational directory (multi-tenant). Each customer organization consents to it in its own tenant.
2. **Credential:** upload the public certificate under Certificates. Do not create a client secret: the app signs in with the certificate only.
3. **Redirect URI** (Web): `<FRONTEND_URL>/extensions/copilot-usage/callback`, for example `https://app.example.com/extensions/copilot-usage/callback`. The same address is used for the administrator sign-in and for the consent step, so register it once. It must match `FRONTEND_URL` exactly.
4. **API permissions**, all three as application permissions (not delegated) on Microsoft Graph:
   - `AiEnterpriseInteraction.Read.All`
   - `GroupMember.ReadBasic.All`
   - `User.ReadBasic.All`

   Do not grant them in your own tenant on the customers' behalf. Each customer's Global Administrator or Privileged Role Administrator grants them when connecting.

5. **Administrator role claim** (required). The connect step reads the `wids` claim of the sign-in ID token to confirm that the person is a Global Administrator or Privileged Role Administrator. Set the app registration up to send it, in one of two ways:
   - Portal: **Token configuration**, **Add groups claim**, select **Directory roles**, then **Save**.
   - Manifest: set `"groupMembershipClaims": "DirectoryRole"`. `"All"` also works, but it adds security groups and distribution lists, which Copilot usage does not need.

   Without the claim every sign-in is refused with the error `not_admin`, and even a Global Administrator reads "Sign in with a Global Administrator or Privileged Role Administrator account of your Microsoft 365 organization". If that happens to a real administrator, check this step first.

   Microsoft documents that `groupMembershipClaims` controls `wids` in its [access token claims reference](https://learn.microsoft.com/en-us/entra/identity-platform/access-token-claims-reference), and the portal and manifest steps in [optional claims](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims). That the ID token then carries `wids` too has not been confirmed on a real tenant yet.

#### Proxy logs

Microsoft returns to the callback page with a one-time sign-in code and state in the query string. Any proxy in front of the app must not write the query of `/extensions/copilot-usage/callback` to its logs. The frontend container's `Clients/nginx.conf` already does this: the callback location has no access log, and the page's `Referrer-Policy` is `strict-origin` there so the address is not sent on as a referrer. A host proxy, the Ansible nginx template, the Kubernetes and Helm ingress and the sample configurations in the guides do not do this by themselves. Turn off access logging for that path, or strip the query from the logged address, and check that a load balancer or CDN does the same.

### AI Gateway

The backend and the EvalServer call the AI Gateway's internal API with a shared key. Set the same value on the backend, the AI Gateway and the EvalServer, including any separate worker process or container (it runs the daily retention job). Both sides trim surrounding whitespace, and a whitespace-only value counts as not set.

| Variable                         | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Required                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `AI_GATEWAY_URL`                 | Internal URL of the AI Gateway, used for every gateway call and the `/health` check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | No (default `http://127.0.0.1:8100`)                     |
| `AI_GATEWAY_INTERNAL_KEY`        | Shared secret sent as `x-internal-key` from the backend and the EvalServer to the AI Gateway. Set the same value in `Servers/.env`, the AI Gateway's environment and the EvalServer's environment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Yes, when the AI Gateway runs; always for the EvalServer |
| `MCP_AUDIT_RETENTION_DAYS`       | Default number of days to keep Agent Control logs for organizations that have not set their own period in **Settings > Data retention**. Zero or less keeps logs indefinitely for those organizations                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | No (default `30`)                                        |
| `MCP_AUDIT_RETENTION_MIN_DAYS`   | Shortest period an organization may set for Agent Control logs. Not applied to `MCP_AUDIT_RETENTION_DAYS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | No (default `7`)                                         |
| `GUARDRAILS_PRELOAD_PII`         | Set on the AI Gateway. Loads the PII detection engine (Presidio and its spaCy model) in the background when the gateway starts, so the first PII guardrail scan does not wait for it. Set to `false` to load it on first use instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No (default `true`)                                      |
| `LLM_REQUEST_TIMEOUT_SECONDS`    | Set on the AI Gateway. Longest wait for an LLM provider, in seconds. For a non-streamed chat completion or an embeddings call it covers the whole call; for a streamed response, the wait for the response to start and for each next chunk. A call that runs out of time ends with HTTP 504 on `/v1` (after the fallback endpoint, if one is set). Because the provider may still bill a call that was cut off, its estimated cost stays counted against the budget and is logged as an estimate. Must be greater than 0. Keep it below the `/v1` read timeout of your reverse proxy (300 seconds in the bundled nginx): otherwise the proxy gives up first, the client never sees the gateway's 504, and a fallback endpoint has no time left to answer                                                                                                                                                                                        | No (default `240`)                                       |
| `AI_GATEWAY_WORKERS`             | Set on the AI Gateway. Number of gateway processes in the container. One process uses one CPU core, so more workers raise throughput on a host with spare cores. Each worker loads its own PII detection engine and opens its own database pool, so memory and connections grow with it. On Kubernetes prefer more replicas (`replicas.aiGateway`, or `aiGateway.autoscaling` in the Helm chart)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | No (default `1`)                                         |
| `MCP_ARGUMENT_CHECK_WORKERS`     | Set on the AI Gateway. Worker processes each gateway process starts to check the arguments of Agent Control (MCP proxy) tool calls against the tool's input schema. Each worker uses about 25 MB of memory. Each check has a hard limit of 2 seconds; after a check for a tool times out, that tool's calls are refused for 30 seconds without using a worker. One organization holds at most all but one of the workers at a time, so other organizations still get one; with a value of `1` no such sharing is possible, so keep at least `2` on a gateway shared by several organizations. A call whose check cannot get a free worker within 10 seconds is refused with JSON-RPC error `-32603` "Argument check unavailable, try again later". A value that is not a whole number of at least 1 falls back to the default. Rolling back gateway migration `a0023` deactivates MCP servers that are not approved and removes tool-role limits | No (default `2`)                                         |
| `RATE_LIMIT_FAIL_MODE`           | Set on the AI Gateway. What the per-endpoint, per-key and per-agent rate limits do when Redis cannot answer: `closed` refuses the request with HTTP 503 and `Retry-After: 10`; `open` lets it through uncounted. The Agent Control hook always refuses (`deny`), whatever this says. Any other value stops the gateway at startup                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No (default `closed`)                                    |
| `AI_GATEWAY_QUOTA_TIERS`         | Set on the AI Gateway. Monthly AI spend ceilings per organization, as JSON of tier name to US dollars, for example `{"standard": 500, "enterprise": 5000}`. An organization's own budget applies as well but cannot raise its ceiling. A request that would pass the ceiling gets HTTP 402. Spend starts from zero each calendar month. Empty turns quotas off. Assign a tier to an organization in SQL: `INSERT INTO verifywise.ai_gateway_org_quotas (organization_id, tier) VALUES (12, 'enterprise') ON CONFLICT (organization_id) DO UPDATE SET tier = EXCLUDED.tier` (a `monthly_ceiling_usd` on that row overrides the tier). Each ceiling must be a positive number, or the gateway does not start                                                                                                                                                                                                                                       | No (default empty)                                       |
| `LOG_SEAL_ANCHOR_DATABASE_URL`   | Set on the AI Gateway. A second PostgreSQL database, for example `postgresql://gateway_anchor:<password>@anchor-host:5432/log_seals`, that keeps a copy of every seal of the gateway's spend, guardrail and Agent Control logs, so a rewrite of the logs and their seals in the main database is still detected. Set it up with `AIGateway/scripts/log_seal_anchor.sql`, run as a different role than the one in the URL: the gateway's role may only insert and read. Use a separate server or account that the main database's administrators cannot change. Empty: seals stay in the main database only                                                                                                                                                                                                                                                                                                                                       | No (default empty)                                       |
| `AI_GATEWAY_DEFAULT_QUOTA_TIER`  | Set on the AI Gateway. The tier of an organization that has none assigned. Must be one of `AI_GATEWAY_QUOTA_TIERS`. Empty: such an organization's spend is counted but not capped                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No (default empty)                                       |
| `VERTEX_SERVER_IDENTITY_ENABLED` | Set on the AI Gateway. `true` lets Admins (and custom roles with the LLM keys permission) add a Google Vertex AI provider key without a service account key; the gateway then calls Google with its own Google Cloud identity. With it on, the same roles in every organization on the deployment can call Vertex AI as the gateway, so use it only on a deployment with one organization. Turning it off stops the keys that have no service account key. Helm: `aiGateway.vertexServerIdentity`. See [Google Vertex AI without a stored key](PRODUCTION_DEPLOYMENT_GUIDE.md#google-vertex-ai-without-a-stored-key)                                                                                                                                                                                                                                                                                                                             | No (default `false`)                                     |
| `DB_POOL_SIZE`                   | Set on the AI Gateway. Database connections each gateway process keeps open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No (default `5`)                                         |
| `DB_MAX_OVERFLOW`                | Set on the AI Gateway. Extra connections each gateway process may open under load. The gateway can hold workers × replicas × (`DB_POOL_SIZE` + `DB_MAX_OVERFLOW`) connections in all; keep that under the database's `max_connections`, with room for the backend                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No (default `10`)                                        |
| `LOOKUP_CACHE_TTL_SECONDS`       | Set on the AI Gateway. How long, in seconds, a gateway process may reuse a virtual key, an endpoint or an organization's guardrail configuration it has read, instead of querying the database on every request. A change made in VerifyWise (revoking a key, deactivating an endpoint, editing a guardrail) takes effect on the next request on every worker and replica, whatever this value is: the gateway raises a version counter in Redis that each request checks. The period bounds the two cases where that counter is not raised: a row edited directly in the database, and a change saved by a gateway process that could not reach Redis at that moment (it logs an error). A virtual key with a budget is always read from the database. Without Redis the gateway reads the database on every request. `0` turns the cache off                                                                                                   | No (default `30`)                                        |
| `SPEND_LOG_ASYNC`                | Set on the AI Gateway. `true` writes the spend row of a `/v1` call, and releases its budget reservation, after the response is sent; calls that finish together are stored in one transaction. A call from an organization with a hard budget limit, or made with a virtual key that has a budget, is still written before its response, so the limit is checked against up-to-date spend on the next call. A normal stop writes what is queued first. A gateway process that is killed loses the calls it had not written yet: their spend rows are missing, and their budget reservations stay counted as spent until the budget is next reset. Set `false` if every call must be recorded before its response is returned                                                                                                                                                                                                                     | No (default `true`)                                      |

To measure what a setup can carry, see `AIGateway/scripts/loadtest/README.md`.

The default is the IPv4 loopback address. If the AI Gateway listens only on the IPv6 loopback (`::1`), set `AI_GATEWAY_URL=http://[::1]:8100`.

```bash
# Generate once and set on the backend, the AI Gateway and the EvalServer
AI_GATEWAY_INTERNAL_KEY=$(openssl rand -hex 32)
```

What happens when the key is missing or does not match:

- **AI Gateway:** refuses to start when `AI_GATEWAY_INTERNAL_KEY` is empty or a placeholder.
- **EvalServer:** refuses to start when `AI_GATEWAY_INTERNAL_KEY` is empty or a placeholder, because it runs every cloud model (tested models, judges, scorers, Arena, report summaries) through the AI Gateway. It also needs `AI_GATEWAY_URL` when the gateway is not on its own host, and `ENCRYPTION_KEY` (the backend's value) to read stored gateway keys for report summaries. On Helm with `secrets.existingSecret`, that Secret must contain both `AI_GATEWAY_INTERNAL_KEY` and `ENCRYPTION_KEY`, or the eval-server pod will not start.
- **Every internal route:** the gateway checks this key on all `/internal/*` calls from the backend and fails closed. The key is checked before the request body is validated against the route's schema, but after the body is read and decoded as JSON, so a request whose body is not valid JSON gets 422 even without the key. A missing or wrong key gets 401 with code `internal_key_rejected`. With no key configured every internal route answers 503 with code `internal_key_not_configured`. That is defence in depth, since the gateway refuses to start without a key.
- **Backend and worker:** each logs one startup warning when `AI_GATEWAY_INTERNAL_KEY` is not set and the gateway is in use: `AI_GATEWAY_URL` is set, or a gateway answers `/health` at the default address within 2 seconds. The daily retention job also logs a refusal once per run.
- **Log retention:** when the gateway refuses the daily purge over the key, the retention job records the guardrail and spend log cleanups as failed, and **Settings > Data retention** shows "Purge refused: internal key not configured" (key missing on either side) or "Purge refused: internal key rejected" (keys differ) in the Last cleanup column. No logs are deleted until the key is fixed.

### BrandFetch (frontend)

| Variable                  | Description                          | Required |
| ------------------------- | ------------------------------------ | -------- |
| `VITE_BRANDFETCH_API_KEY` | BrandFetch API key for logo fetching | No       |

```bash
VITE_BRANDFETCH_API_KEY=bf_xxxxxxxxxx
```

### Vendor research agent

An agent researches a vendor on the open web and proposes risks for the vendor risk register. A person accepts or dismisses each one; nothing is added to the register on its own. The agent runs on the organization's own LLM key, which an Admin adds in the LLM Keys section of **Settings → API Keys**, and needs no other account or key. Without an LLM key, vendor research reports "not set up" and nothing runs. All seven variables are optional.

The server needs outbound HTTPS only while a run researches a vendor: to the search of the run (`api.gdeltproject.org`, the GDELT news index, used for every research key except an Anthropic one, whose Claude web search goes through the LLM provider host that is already listed for the LLM keys), to `services.nvd.nist.gov`, `haveibeenpwned.com`, `www.sec.gov`, `data.sec.gov` and `api.gleif.org` (the public databases a run asks by the vendor's name or key, unless `VENDOR_RESEARCH_RECORDS` is `false`), to the status page of the vendor (the public websites `status.<domain>`, `<brand>.statuspage.io` and `<brand>status.com`, guessed from the vendor's domain and asked for `robots.txt` and `/history.atom`; also off with `VENDOR_RESEARCH_RECORDS=false`) and to public websites (the pages the agent reads: those on any host a search returns, and the vendor's own site). The NVD, the SEC and GLEIF are asked through the vendor risk database, which keeps each answer of the NVD for 6 hours, each answer of the SEC for 1 hour and each answer of GLEIF for 24 hours, for every organization; `data.sec.gov` and `www.sec.gov` are asked with a User-Agent that names the contact `tech@verifywise.ai`. The workers share the request limits of the NVD, the SEC and GLEIF through the application's Redis.

**The official lists are not downloaded.** The vendor risk database holds copies of 31 public lists (the CISA catalog of known exploited vulnerabilities, the OFAC, UK, EU and Canadian sanctions lists, the US Consolidated Screening List, the critical records of the CVE Program, MITRE ATLAS, the NHTSA, FDA, FTC, CMA, MHRA and Colombian SIC lists, the California breach list, AI incident, hallucination and algorithm registers, and others; `Servers/data/vrdb/manifest.json` names them). Each release ships them as files in `Servers/data/vrdb/`, inside the image, and the worker loads them into the database when it starts: a list whose file did not change since the last start is not written again. The server makes no request for them, so they work the same on a host without internet access. They are as current as the release: each record says the day its list was taken ("As of …"), and a list older than 60 days is reported as out of date. Maintainers refresh the files before a release with `npm run vrdb:bundle` (see [Vendors](../technical/domains/vendors.md#vendor-risk-database)). Two more lists are built but stay off until a maintainer opens their gates in the code (`Servers/services/vendorResearch/vrdb/gates.ts`): the UN Security Council Consolidated List, which waits for the written permission of the UN, and the AI Incident Database, which waits for its operator's written confirmation or the product owner's written acceptance of a licence risk.

Requests are made directly from the process that runs the job, in the backend container or in the worker container (see below): the page guard reads no proxy setting and resolves public host names itself, so a network whose only way out is a proxy is not supported. Without internet access, a run that finds no database record and whose calls the web never answers fails with "The run stopped because the web could not be reached"; a run that has database records, the bundled lists included, is analysed from them and completes. Every request names the bot (`VerifyWiseResearchBot`), and pages are read only as far as each site's `robots.txt` allows.

| Variable                                  | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Default                    | Required |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | -------- |
| `VENDOR_RESEARCH_AUTO_RUN`                | Research a vendor automatically after it is created. Only `false` turns it off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `true`                     | No       |
| `VENDOR_RESEARCH_MANUAL_COOLDOWN_MINUTES` | Minutes before the same vendor can be researched again by hand. `0` means no wait                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `10`                       | No       |
| `VENDOR_RESEARCH_DAILY_RUN_CAP`           | Research runs one organization may start in a rolling 24 hours, automatic and manual together                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `50`                       | No       |
| `VENDOR_RESEARCH_WORKER_CONCURRENCY`      | Research runs one worker process carries out at the same time. Set it on the backend and on the worker, since both containers run a worker process                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `5`                        | No       |
| `VENDOR_RESEARCH_HEADLESS`                | Open a page that only a script can build in a headless Chromium so its text can be read. Only `true` turns it on. Set it on the backend and on the worker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `false`                    | No       |
| `VENDOR_RESEARCH_RECORDS`                 | Look the vendor up in public records: the vendor risk database (the 31 lists the release ships, loaded at start; nothing is downloaded) and, during a run, the National Vulnerability Database, Have I Been Pwned, the filings of the SEC, the LEI records of GLEIF and the incident history on its status page. Only `false` turns it off: the lists are then neither loaded nor looked up, and a run asks none of those databases. Set it on the worker and on the backend                                                                                                                                                                                                                  | `true`                     | No       |
| `VENDOR_RESEARCH_PDF_MAX_GROWTH_MB`       | How much the worker process may grow, in MiB, while it reads one PDF; a read that takes it further is ended. A positive whole number; any other value is ignored, with one line in the log. Unset, it is 30% of the memory limit of the container (cgroup v2 `memory.max`, else cgroup v1), between 64 and 1,024 MiB, so 153 MiB in a 512Mi pod (the backend and the worker pods of the Kubernetes manifests and the Helm chart both have that limit), and 1,024 MiB with no limit. Keep it well below the free memory of the container: a worker process also runs every other queue, and in the backend container it shares the limit with the API. Set it on the backend and on the worker | 30% of the container limit | No       |

```bash
VENDOR_RESEARCH_AUTO_RUN=true
VENDOR_RESEARCH_MANUAL_COOLDOWN_MINUTES=10
VENDOR_RESEARCH_DAILY_RUN_CAP=50
VENDOR_RESEARCH_WORKER_CONCURRENCY=5
VENDOR_RESEARCH_HEADLESS=false
VENDOR_RESEARCH_RECORDS=true
```

The values above are the defaults; set them only to change a default. The API process of the backend reads the first three, and `VENDOR_RESEARCH_RECORDS` when it starts: it queues the load of the bundled lists while the records are on. A worker process reads `VENDOR_RESEARCH_WORKER_CONCURRENCY`, `VENDOR_RESEARCH_HEADLESS`, `VENDOR_RESEARCH_RECORDS` and `VENDOR_RESEARCH_PDF_MAX_GROWTH_MB` (at its first PDF), and `VENDOR_RESEARCH_DAILY_RUN_CAP` for the hourly scheduled scan, which starts runs, and none of the others; it carries out the load and the runs, and checks the switch again before the load. **Both containers run a worker.** The image's command (`Servers/start.sh`) starts `node dist/jobs/worker.js` in the background beside the API, so the backend container runs a worker process of its own, and so does the backend of the development stack (`npm run watch` starts the API and the worker). Every deployment from the image (`docker-compose.yml`, `docker-compose.prod.yml`, `kubernetes/`, the Helm chart) therefore has at least two worker processes, one in each backend replica (the Kubernetes manifests and the Helm chart run two) and one in the worker container. Any of them may take a research run, the hourly scan or the load of the lists. So set all seven variables to the same value on the backend and on the worker, and give both containers the outbound internet access above: a container that cannot reach the web fails the runs it happens to take. A value set only on the worker applies only to the jobs the worker container takes; `VENDOR_RESEARCH_RECORDS=false` set only on the backend queues no load, while a run the worker container takes still asks the public databases. The Kubernetes manifests, the Helm chart and the Ansible template do not set the vendor research variables, so all seven take their defaults unless you add them to the environment of both deployments there; `docker-compose.prod.yml` and the Ansible template hand the same `.env.prod` to both containers. Whether the backend container should stop starting a worker when a separate worker is deployed is an open decision; today it always starts one.

**The headless browser.** Some sites send an almost empty page and build their text in the browser. By default the agent reports such a page as one that needs JavaScript and goes on. With `VENDOR_RESEARCH_HEADLESS=true` it opens the page in Chromium instead, with no network access of its own except what the guard answers (WebRTC is taken out of every page and every frame it makes, and Chromium is started with `--webrtc-ip-handling-policy=disable_non_proxied_udp` and with `--disable-site-isolation-trials`, so that a sandboxed frame does not escape that; Chromium also resolves no name, which is what stops TURN over TCP): every request the page makes is answered by the same guard as any other request of the agent (address policy, `robots.txt`, redirects, size and time limits) and is refused unless it is a `GET` for a script or for the data of a script. At most two pages are rendered at once in a process, each for at most 20 seconds, each read cut to 2 MiB of HTML inside the browser, with the JavaScript heap of a page capped at 256 MB, and the browser is closed after a minute without use. One browser serves the runs of every organization in a process, but each page gets a context of its own, closed when its render ends (in a probe on Chrome 157 a page did not share its renderer process with another render either). `--disable-site-isolation-trials` has a cost: in Chrome 157 a page can crash its own renderer with it. Such a render, like any page whose renderer crashes (its JavaScript heap past the cap too), ends at once with nothing, the page is reported as one that needs JavaScript, and the browser and the other renders go on. The memory that Chromium itself uses for a page (its nodes, its text, typed arrays) is not capped, so leave the worker and backend containers room above their usual use when you turn it on. The published image already contains Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, as for the PDF reports); on a host without it the first page logs one warning, and pages that need a script are reported as before. As root Chromium cannot keep its own sandbox, so a process that runs as root never starts it: pages that need a script are then reported as with headless off, and the log says why once. The published image runs as root, so the setting takes effect only where the backend and the worker run as an unprivileged user. See [Web research toolkit](../technical/infrastructure/web-research.md#rendering-a-page-that-a-script-builds). See [Vendors](../technical/domains/vendors.md#configuration) for details and [Web research toolkit](../technical/infrastructure/web-research.md) for the page guard and the search engines.

---

## Evaluation server

Configuration for the Python-based evaluation service.

| Variable         | Description              | Default                   | Required |
| ---------------- | ------------------------ | ------------------------- | -------- |
| `LLM_EVALS_URL`  | URL to evaluation server | `http://eval_server:8000` | No       |
| `LLM_EVALS_PORT` | Evaluation server port   | `8000`                    | No       |

The evaluation server also requires database access:

```bash
# In EvalServer/.env
DB_USER=postgres
DB_PASSWORD=password
DB_HOST=localhost
DB_PORT=5432
DB_NAME=verifywise
BACKEND_URL=http://localhost:3000
REDIS_URL=redis://localhost:6379/0
```

---

## Error tracking transport

External error tracking uses self-hosted **GlitchTip** on the observability VM (Sentry envelope protocol) and a custom Winston transport (`Servers/utils/logger/errorTrackingTransport.ts`). It is disabled by default. Deploy the optional stack with `docker compose -f docker-compose.observability.yml --profile error-tracking up -d`; decisions and rollout steps are in `docs/technical/error-tracking-transport-decision.md`.

| Variable                                                                               | Default                    | Purpose                                                                                                |
| -------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `ERROR_TRACKING_ENABLED`                                                               | `false` (unset)            | Set to `true` to enable sending error-level events                                                     |
| `ERROR_TRACKING_DSN`                                                                   | empty                      | GlitchTip/Sentry DSN (`scheme://publicKey@host/projectId`); used to derive envelope URL and public key |
| `ERROR_TRACKING_INGEST_URL`                                                            | derived from DSN           | Explicit envelope URL; set to `https://<obs-host>/sentry/api/<id>/envelope/` for JWT ingress           |
| `ERROR_TRACKING_PUBLIC_KEY`                                                            | DSN public key             | Sentry `sentry_key` public key override                                                                |
| `ERROR_TRACKING_TOKEN`                                                                 | empty                      | RS256 JWT bearer token sent as `Authorization: Bearer` to the JWT-authenticated ingress                |
| `ERROR_TRACKING_ENVIRONMENT`                                                           | `NODE_ENV` or `production` | Environment tag on events                                                                              |
| `ERROR_TRACKING_RELEASE`                                                               | `APP_VERSION` or unset     | Release tag on events                                                                                  |
| `ERROR_TRACKING_QUEUE_MAX` / `ERROR_TRACKING_BATCH_SIZE` / `ERROR_TRACKING_TIMEOUT_MS` | `200` / `20` / `3000`      | Bounded in-memory queue, batch concurrency, HTTP timeout ms                                            |

Compose settings (`GLITCHTIP_SECRET_KEY`, `GLITCHTIP_DB_USER`, `GLITCHTIP_DB_PASSWORD`, `GLITCHTIP_DATABASE_URL`, `GLITCHTIP_DOMAIN`, `GLITCHTIP_ALLOWED_HOSTS`, `GLITCHTIP_LOCAL_PORT`) are documented in `docker-compose.observability.yml`; all have non-failing local defaults and must be overridden with strong secrets for production. `GLITCHTIP_DATABASE_URL` can override the assembled Postgres URL if credentials contain URL-special characters.

## Logging

Configuration for server logging (self-hosted deployments only).

| Variable             | Description                                           | Default | Required |
| -------------------- | ----------------------------------------------------- | ------- | -------- |
| `LOG_RETENTION_DAYS` | Number of days to keep daily-rotated server log files | `14`    | No       |

Server logs are rotated daily and stored in the tenant log directory. The `LOG_RETENTION_DAYS` setting controls how many days of log files are retained before older files are automatically deleted.

```bash
# Keep server logs for 30 days
LOG_RETENTION_DAYS=30
```

**Notes:**

- Must be a whole number >= 1
- Invalid values (0, negative, decimals, non-numeric) fall back to the default of 14 days
- Intended for self-hosted deployments, where you control the environment
- Each daily file also rolls over to a new file when it reaches 10 MB; retention counts days, not files

---

## Docker Compose variables

These variables are used by Docker Compose for service configuration.

### Service dependencies

| Service     | Depends on        | Health check               |
| ----------- | ----------------- | -------------------------- |
| backend     | postgresdb, redis | pg_isready, redis-cli ping |
| frontend    | backend           | -                          |
| worker      | postgresdb, redis | pg_isready, redis-cli ping |
| eval_server | backend, redis    | -                          |

### Volume mounts

| Volume       | Purpose                 | Container path           |
| ------------ | ----------------------- | ------------------------ |
| db           | PostgreSQL data         | /var/lib/postgresql/data |
| eval_uploads | Evaluation file uploads | /app/data/uploads        |

---

## Security recommendations

### Production checklist

| Setting                | Development | Production                                      |
| ---------------------- | ----------- | ----------------------------------------------- |
| `NODE_ENV`             | development | production                                      |
| `JWT_SECRET`           | Any value   | 64+ hex characters                              |
| `REFRESH_TOKEN_SECRET` | Any value   | 64+ hex characters                              |
| `ENCRYPTION_KEY`       | Optional    | Required (the server does not start without it) |
| `DB_PASSWORD`          | Simple      | Strong (16+ chars)                              |
| `DB_SSL`               | false       | true                                            |
| URLs                   | localhost   | HTTPS domains                                   |

### Secret generation

```bash
# JWT secrets (64 hex characters = 256 bits)
openssl rand -hex 64

# Encryption key (32 characters minimum)
openssl rand -base64 32

# Database password
openssl rand -base64 24
```

---

## Example configurations

### Development

```bash
NODE_ENV=development

BACKEND_PORT=3000
FRONTEND_PORT=8080
BACKEND_URL=http://localhost:3000
FRONTEND_URL=http://localhost:8080

DB_HOST=localhost
DB_PORT=5432
DB_NAME=verifywise
DB_USER=postgres
DB_PASSWORD=postgres
DB_SSL=false

REDIS_URL=redis://localhost:6379/0

JWT_SECRET=dev_jwt_secret_not_for_production
REFRESH_TOKEN_SECRET=dev_refresh_secret_not_for_production

EMAIL_PROVIDER=resend
EMAIL_ID=dev@example.com

# Local development only: lets extensions reach MLflow or Jira on localhost
OUTBOUND_ALLOW_LOOPBACK=true
```

### Production

```bash
NODE_ENV=production

BACKEND_PORT=3000
FRONTEND_PORT=8080
BACKEND_URL=https://api.verifywise.example.com
FRONTEND_URL=https://verifywise.example.com

DB_HOST=postgres.internal.example.com
DB_PORT=5432
DB_NAME=verifywise
DB_USER=verifywise_app
DB_PASSWORD=<strong-generated-password>
DB_SSL=true

REDIS_URL=redis://redis.internal.example.com:6379/0

JWT_SECRET=<64-hex-characters>
REFRESH_TOKEN_SECRET=<64-hex-characters>
ENCRYPTION_KEY=<32-character-key>

EMAIL_PROVIDER=amazon-ses
EMAIL_ID=noreply@verifywise.example.com
AWS_SES_REGION=us-east-1
AWS_SES_ACCESS_KEY_ID=<access-key>
AWS_SES_SECRET_ACCESS_KEY=<secret-key>

MULTI_TENANCY_ENABLED=true
```

---

## Troubleshooting

### Common configuration errors

**Invalid JWT_SECRET:**

```
Error: secretOrPrivateKey must have a value
```

Solution: Ensure `JWT_SECRET` is set and not empty.

**Missing ENCRYPTION_KEY:**

```
Error: ENCRYPTION_KEY must be set in production.
```

Solution: Set `ENCRYPTION_KEY` for the backend and the worker. If the install ran without one before, use the old default first. See [Data encryption](#data-encryption).

**Database connection failed:**

```
Error: ECONNREFUSED 127.0.0.1:5432
```

Solution: Verify `DB_HOST` and `DB_PORT` are correct. Check if PostgreSQL is running.

**Redis connection failed:**

```
Error: Redis connection to redis://localhost:6379 failed
```

Solution: Verify Redis is running and `REDIS_URL` is correct.

**Data retention shows "Purge refused: internal key not configured" or "...rejected":**
The daily cleanup of AI Gateway guardrail and spend logs was refused by the gateway. Solution: set the same `AI_GATEWAY_INTERNAL_KEY` on the backend and the AI Gateway, then restart both. See [AI Gateway](#ai-gateway).

**Email sending failed:**

```
Error: Invalid login credentials
```

Solution: Verify email provider credentials are correct. For Exchange Online, ensure you're using an app password if MFA is enabled.

---

## Additional resources

- [Security Hardening Guide](./SECURITY_HARDENING_GUIDE.md)
- [Production Deployment Guide](./PRODUCTION_DEPLOYMENT_GUIDE.md)
- [Authentication Architecture](../technical/architecture/authentication.md)
