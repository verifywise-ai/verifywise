# Production Deployment Guide

This guide covers deploying VerifyWise in a production environment using Docker Compose.

---

## Prerequisites

### System requirements

| Component | Minimum | Recommended |
|-----------|---------|-------------|
| CPU | 2 cores | 4 cores |
| RAM | 4 GB | 8 GB |
| Storage | 20 GB | 50 GB SSD |
| OS | Ubuntu 22.04 LTS | Ubuntu 22.04 LTS |

### Software requirements

- Docker Engine 24.0+
- Docker Compose v2.20+
- Git (for cloning repository)

### Network requirements

- Public IP or domain name
- Ports 80 and 443 accessible
- Outbound HTTPS access (for container pulls)

---

## Deployment steps

### 1. Prepare the server

```bash
# Update system packages
sudo apt update && sudo apt upgrade -y

# Install Docker
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER

# Install Docker Compose
sudo apt install docker-compose-plugin -y

# Verify installation
docker --version
docker compose version
```

### 2. Clone the repository

```bash
# Clone VerifyWise
git clone https://github.com/bluewave-labs/verifywise.git
cd verifywise

# Checkout specific version (recommended for production)
git checkout v1.0.0  # Replace with desired version
```

### 3. Configure environment

```bash
# Copy production environment template
cp .env.prod .env

# Edit configuration
nano .env
```

**Required configuration changes:**

```bash
# Generate and set unique secrets
JWT_SECRET=$(openssl rand -hex 64)
REFRESH_TOKEN_SECRET=$(openssl rand -hex 64)
# Required: the backend and worker do not start without it. Upgrading an
# install that ran without one? See CONFIGURATION_REFERENCE.md, Data encryption.
ENCRYPTION_KEY=$(openssl rand -base64 32)

# Set strong database password
DB_PASSWORD=<your-secure-password>

# Configure URLs for your domain
FRONTEND_URL=https://your-domain.com
BACKEND_URL=https://your-domain.com/api

# Set email configuration
EMAIL_PROVIDER=<your-provider>
EMAIL_ID=noreply@your-domain.com
```

See [Configuration Reference](./CONFIGURATION_REFERENCE.md) for all options.

### 4. Deploy services

```bash
# Pull latest images
docker compose pull

# Start services in detached mode
docker compose up -d

# Verify all services are running
docker compose ps
```

**Expected output:**

```
NAME                    STATUS              PORTS
verifywise-backend-1    Up (healthy)        0.0.0.0:3000->3000/tcp
verifywise-frontend-1   Up                  0.0.0.0:8080->80/tcp
verifywise-postgresdb-1 Up (healthy)        5432/tcp
verifywise-redis-1      Up (healthy)        6379/tcp
verifywise-worker-1     Up
verifywise-eval_server-1 Up                 8000/tcp
```

### 5. Configure reverse proxy

Set up nginx as a reverse proxy for TLS termination:

```bash
# Install nginx
sudo apt install nginx -y

# Install certbot for SSL certificates
sudo apt install certbot python3-certbot-nginx -y
```

**Create nginx configuration:**

```bash
sudo nano /etc/nginx/sites-available/verifywise
```

```nginx
# "Connection: upgrade" only for WebSocket requests (the vw_ prefix avoids a
# clash with a $connection_upgrade map another site may define)
map $http_upgrade $vw_connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;

    # SSL certificates (managed by certbot)
    ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;

    # SSL configuration
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256;
    ssl_prefer_server_ciphers off;

    # Security headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;

    # Frontend
    location / {
        proxy_pass http://localhost:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Backend API
    location ^~ /api/ {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;

        # WebSocket support (if needed)
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $vw_connection_upgrade;

        # JSON errors, not nginx's HTML pages
        error_page 502 503 = @api_unavailable;
        error_page 504 = @api_timeout;
    }

    # AI Gateway API for virtual keys (OpenAI-compatible, base URL https://<host>/v1)
    location ^~ /v1/ {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_connect_timeout 5s;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Stream responses as they arrive and allow slow model calls
        proxy_buffering off;
        proxy_read_timeout 300s;
        client_max_body_size 10m;

        # JSON errors, not nginx's HTML pages
        error_page 413 = @v1_too_large;
        error_page 502 503 = @v1_unavailable;
        error_page 504 = @v1_timeout;
    }

    # A 504 with no connect time means the backend never accepted the
    # connection: report it as unavailable, not as a slow request
    location @api_unavailable {
        default_type application/json;
        return 503 '{"message":"VerifyWise is unavailable, please retry shortly"}';
    }

    location @api_timeout {
        default_type application/json;
        if ($upstream_connect_time ~ "^-(, -)*$") {
            return 503 '{"message":"VerifyWise is unavailable, please retry shortly"}';
        }
        return 504 '{"message":"VerifyWise did not respond in time"}';
    }

    location @v1_too_large {
        default_type application/json;
        return 413 '{"detail":"Request body is larger than 10 MB"}';
    }

    location @v1_unavailable {
        default_type application/json;
        return 503 '{"detail":"VerifyWise is unavailable, please retry shortly"}';
    }

    location @v1_timeout {
        default_type application/json;
        if ($upstream_connect_time ~ "^-(, -)*$") {
            return 503 '{"detail":"VerifyWise is unavailable, please retry shortly"}';
        }
        return 504 '{"detail":"The AI Gateway request timed out"}';
    }
}
```

If your proxy sends `/api` or `/v1` to the frontend instead (for example a single
`location /`), the frontend container forwards them to the backend at
`VW_BACKEND_URL`. The image default is `http://backend:3000`, and
`docker-compose.yml` sets it from `BACKEND_PORT`. Set it on the frontend service
if your backend has another name or port. Give scheme, host and port only, with
no path: the container refuses to start otherwise.

The frontend takes the client address from your proxy's `X-Forwarded-For` when
the request comes from an address in `VW_TRUSTED_PROXIES` (space-separated
addresses or CIDRs). The image leaves it empty, and `docker-compose.yml` sets it
to private networks because the frontend port is only bound to `127.0.0.1`. If
you publish the frontend port yourself, set it to your proxy's address only.
Without it, every client behind your proxy shares the proxy's address for the
backend's rate limits.

The frontend sends a Content-Security-Policy that lets the browser call its own
address, any HTTPS address, and HTTP on `localhost` or `127.0.0.1`. If you build
the frontend with `VITE_APP_API_BASE_URL` set to a plain HTTP address on another
host, list that address in `VW_CSP_CONNECT_SRC` on the frontend service, for
example `http://192.168.1.10:3000`. Without it the browser blocks every API call
and nobody can sign in. Separate several addresses with spaces. Use a host name
or an IPv4 address, since browsers ignore IPv6 addresses in this header, and
give no path: the container refuses to start otherwise.

If you edit the proxy config by hand, check these, because each one breaks
something without an obvious error:

- **No Referer or browser-only checks on `/api` or `/v1`.** MCP clients
  (`/api/mcp`), webhooks (`/api/webhooks`), shadow AI ingestion
  (`/api/v1/shadow-ai`) and SDKs send no browser `Referer`, and a header the
  client sets is no access control.
- **`/api` and `/v1` both send `X-Forwarded-For`, `X-Real-IP` and
  `X-Forwarded-Proto`.** The backend trusts one proxy hop and rate-limits login
  and password reset by client IP. Without these headers every user shares
  one limit, and audit records show the proxy's address.
- **`/v1` sets `proxy_http_version 1.1`**, or streamed model responses are
  buffered.
- **The TLS server sends `Strict-Transport-Security`.** The frontend container
  leaves HSTS to this proxy.
- **`/api` and `/v1` return JSON errors, not an HTML error page.** API
  clients (SDKs, MCP clients, webhook senders) parse JSON. A server-level
  `error_page ... /upgrade.html` applies to them too unless the location sets
  its own, as in the sample above and the Ansible template
  (`ansible/templates/verifywise-nginx.conf.j2`).

**Enable and test:**

```bash
# Enable site
sudo ln -s /etc/nginx/sites-available/verifywise /etc/nginx/sites-enabled/

# Test configuration
sudo nginx -t

# Obtain SSL certificate
sudo certbot --nginx -d your-domain.com

# Reload nginx
sudo systemctl reload nginx
```

### 6. Verify deployment

```bash
# Check backend is responding (any authenticated endpoint)
curl -I https://your-domain.com/api/users

# Check frontend loads
curl -I https://your-domain.com

# Check the AI Gateway API is routed: expect 401 {"detail":"Virtual key not found"}.
# A 503 or an HTML page means /v1 does not reach the backend.
curl -s -w " %{http_code}\n" https://your-domain.com/v1/models -H "Authorization: Bearer sk-vw-invalid"

# View logs for any errors
docker compose logs -f --tail=100

# Check database connectivity
docker compose exec backend node -e "const {sequelize} = require('./dist/database/db'); sequelize.authenticate().then(() => console.log('DB OK')).catch(e => console.error(e))"
```

Check `curl -fsS http://localhost:3000/health/ready` (see [Health monitoring](#health-monitoring)), plus Docker health checks and logs.

---

## Architecture overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         Internet                                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Nginx (TLS Termination)                       │
│                         Port 443                                 │
└─────────────────────────────────────────────────────────────────┘
                    │                    │
                    ▼                    ▼
        ┌───────────────────┐  ┌───────────────────┐
        │     Frontend      │  │      Backend      │
        │    (React SPA)    │  │    (Express.js)   │
        │     Port 8080     │  │     Port 3000     │
        └───────────────────┘  └───────────────────┘
                                         │
        ┌────────────────────────────────┼────────────────────────┐
        │                                │                        │
        ▼                                ▼                        ▼
┌───────────────┐              ┌───────────────┐         ┌───────────────┐
│   PostgreSQL  │              │     Redis     │         │  Eval Server  │
│   Port 5432   │              │   Port 6379   │         │   Port 8000   │
└───────────────┘              └───────────────┘         └───────────────┘
        │
        ▼
┌───────────────┐
│    Worker     │
│ (Background)  │
└───────────────┘
```

### Service descriptions

| Service | Purpose | Image |
|---------|---------|-------|
| frontend | React SPA web interface | verifywise-frontend |
| backend | Express.js REST API | verifywise-backend |
| worker | Background job processor | verifywise-backend |
| postgresdb | PostgreSQL 16 database | postgres:16.8 |
| redis | Redis 7 for caching/queues | redis:7 |
| eval_server | Python evaluation service | verifywise-eval-server |

---

## Multi-tenancy configuration

VerifyWise supports multi-tenant deployments with shared-schema isolation:

```bash
# Enable multi-tenancy
MULTI_TENANCY_ENABLED=true
```

When enabled:
- All data lives in a single `verifywise` PostgreSQL schema
- Data is isolated between organizations via `organization_id` columns
- Organization context is derived from JWT token (`req.organizationId`)

---

## Database management

### Initial setup

The database schema is automatically created on first startup. The backend service handles migrations.

### Manual migrations

```bash
# Run pending migrations
docker compose exec backend npm run migrate-db
```

Note: Migrations run automatically on service startup via the `start` script. Manual rollback is not supported via npm scripts - use Sequelize CLI directly if needed:

```bash
docker compose exec backend npx sequelize db:migrate:undo
```

### Use an external PostgreSQL database

The Helm chart can use a PostgreSQL server you run or rent, such as Google Cloud SQL or Amazon RDS, instead of starting its own. The cluster must reach the server by host name or IP address. For Cloud SQL, that means a private IP address on the cluster's network. The chart does not run the Cloud SQL Auth Proxy and signs in with a user and password, not with IAM.

1. Create a database and a user that owns it. VerifyWise creates its own schema and tables there, so the user must own the database. It does not have to be a superuser.

   ```sql
   CREATE ROLE verifywise LOGIN PASSWORD 'choose-a-password';
   GRANT verifywise TO CURRENT_USER;
   CREATE DATABASE verifywise OWNER verifywise;
   ```

2. Put the server's CA certificate in a Secret in the release's namespace. Cloud SQL offers it as `server-ca.pem` on the instance's Connections page.

   ```bash
   kubectl create secret generic verifywise-db-ca -n verifywise --from-file=server-ca.pem
   ```

3. Set the values and install or upgrade:

   ```yaml
   externalDatabase:
     enabled: true
     host: 10.20.0.3
     port: 5432
     sslMode: verify-ca
     caSecretName: verifywise-db-ca
   secrets:
     db:
       user: verifywise
       password: choose-a-password
       name: verifywise
   ```

   With `secrets.create=false`, put `DB_USER`, `DB_PASSWORD` and `DB_NAME` in your own Secret instead of `secrets.db`.

   The pods read the password when they start. After changing only the password, restart them: `kubectl rollout restart deployment backend worker ai-gateway eval-server -n verifywise`.

`sslMode` is `require` unless you change it: the connection is encrypted, but the server's certificate is not checked, so someone who can intercept the traffic could pose as the database. In production, use a mode that checks it. Use `verify-ca` when the certificate does not name the address you connect to, which is common with a Cloud SQL private IP address. Use `verify-full` when it does.

Each service keeps its own pool of connections. Make sure the server's connection limit covers all pods, including the most AI Gateway pods autoscaling may start.

#### Move the data of an existing release

Switching does not copy any data. If the release was installed before the shared schema existed, start it once on its present version and check that the backend log says the data migration is complete: finishing that migration takes a superuser, which most managed databases do not offer.

1. Save the present database login, because the upgrade replaces it. With your own Secret (`secrets.existingSecret`), use its name here and save the login before you edit it.

   ```bash
   for key in DB_USER DB_PASSWORD DB_NAME; do
     printf '%s=' "$key"
     kubectl get secret verifywise-secrets -n verifywise -o jsonpath="{.data.$key}" | base64 -d
     echo
   done
   ```

2. Stop VerifyWise, so that nothing is written during the copy. If the AI Gateway autoscales, delete its autoscaler first (`kubectl delete hpa ai-gateway -n verifywise`); the upgrade creates it again.

   ```bash
   kubectl scale deployment backend worker ai-gateway eval-server -n verifywise --replicas=0
   ```

3. Copy the data:

   ```bash
   kubectl exec -n verifywise deploy/postgresdb -- \
     sh -c 'pg_dump -U "$POSTGRES_USER" -Fc --no-owner --no-acl "$POSTGRES_DB"' > verifywise.dump

   pg_restore --no-owner --no-acl --exit-on-error \
     -h 10.20.0.3 -U verifywise -d verifywise verifywise.dump
   ```

4. Only if a tool renders the chart without access to the cluster, such as Argo CD: set `persistence.postgres.keepVolume` to `true` together with the values above. Without it, a tool that prunes deletes the old volume.

5. Upgrade with the values above and check that your data is there.

6. If the AI Gateway autoscales, start it again. The autoscaler does not start a deployment that was scaled to 0:

   ```bash
   kubectl scale deployment ai-gateway -n verifywise --replicas=1
   ```

The upgrade removes the old PostgreSQL pod and keeps its volume, `postgres-pvc`. To go back, set `externalDatabase.enabled` to `false` and put the login you saved in step 1 back in `secrets.db`, or in your own Secret. With `secrets.db`, the password must be set: left empty, the chart keeps the one of the external database, which the old database refuses. Anything written after the switch stays in the external database.

### Connection poolers and the AI Gateway

The AI Gateway checks MCP tool definitions every 10 minutes and holds a Postgres session advisory lock on a dedicated connection, so that only one gateway process runs the check at a time. A pooler in transaction mode (for example PgBouncer) between the gateway and Postgres breaks that lock. Connect the gateway to the database directly, or use session pooling.

### Database backup

```bash
# Create backup
docker compose exec postgresdb pg_dump -U $DB_USER $DB_NAME > backup.sql

# Restore backup
cat backup.sql | docker compose exec -T postgresdb psql -U $DB_USER $DB_NAME
```

### Scheduled backups

Create a cron job for automated backups:

```bash
# Edit crontab
crontab -e

# Add daily backup at 2 AM
0 2 * * * cd /path/to/verifywise && docker compose exec -T postgresdb pg_dump -U postgres verifywise | gzip > /backups/verifywise-$(date +\%Y\%m\%d).sql.gz
```

---

## Locked copy of logs

VerifyWise can copy its sealed AI Gateway logs and the audit ledger to a bucket you own once a night. If the bucket has a retention lock, the copies cannot be changed or deleted by anyone, including whoever runs VerifyWise, until the retention period ends. The copy only adds objects. It never replaces or deletes one, and an object that is already in the bucket is left as it is, after its size is checked against the exported file.

Each run has three steps: export the new files from the database, upload them, and record the result. Progress only moves forward after the upload has been checked, so a failed night is retried in full the next night. The error shows in the app.

### Prepare the bucket

1. Create a bucket and turn on its retention lock: Bucket Lock with a retention policy on GCS, or Object Lock on S3 (create the bucket with Object Lock and set a default retention in **Compliance** mode; Governance mode can be bypassed by users who hold the bypass permission, so it does not give the same guarantee). Pick a retention period that fits your records policy; it cannot be shortened after you lock it.
2. Give the identity that runs the job permission to create objects and read their metadata, and nothing else. On GCS that is `storage.objects.create` and `storage.objects.get` (and `storage.objects.list` for the exists check). On S3 it is `s3:PutObject` and `s3:GetObject`.

### Kubernetes (Helm)

With GKE Workload Identity, bind a Google service account to a Kubernetes service account, then enable the job:

```bash
helm upgrade --install verifywise ./kubernetes/helm/verifywise \
  --set logExport.enabled=true \
  --set logExport.bucketUrl=gs://my-company-verifywise-logs/prod \
  --set logExport.createServiceAccount=true \
  --set 'logExport.serviceAccountAnnotations.iam\.gke\.io/gcp-service-account=log-copy@my-project.iam.gserviceaccount.com'
```

For S3 on EKS use `s3://bucket/prefix` and the `eks.amazonaws.com/role-arn` annotation. Or point `logExport.serviceAccountName` at a service account you already manage.

The chart adds a CronJob named `log-export` (schedule `30 2 * * *` by default, one run at a time) and sets `LOG_EXPORT_ENABLED` and `LOG_EXPORT_BUCKET_URL` on the backend, worker and AI Gateway. Run the AI Gateway migrations (a0024 or later) before you turn the switch on; otherwise the audit ledger cleanup fails, safely, and deletes nothing. No bucket credential is stored in values or Secrets. Check a run with `kubectl get jobs` and `kubectl logs job/<name> -c record`.

### Docker Compose

Compose has no scheduler, so run the copy from the host, for example from its cron. Set `LOG_EXPORT_ENABLED=true` and `LOG_EXPORT_BUCKET_URL` in your env file first. Then save the script for your provider (for example as `/usr/local/bin/verifywise-locked-copy`), set the three values at its top, and run it once a night. Do not split it into separate steps: the copy is recorded only after every file is in the bucket and checked, and that record is what lets cleanup delete rows.

Each script does what the Helm job's upload step does (`kubernetes/helm/verifywise/templates/log-export-cronjob.yaml`, `upload.sh`): it empties the scratch folder and exports, uploads every data file without replacing an object, checks the size of every object against the local file (also objects an earlier run already put there), makes sure every file named in `manifest.json` was uploaded, uploads the manifest last, and only then records the copy. On any failure it records the step that failed (`export`, `upload`, `verify_upload` or `record`), so it shows in the app, and exits with a non-zero code. Progress does not move, and the next run tries again.

GCS (uses the host's `gcloud` login):

```sh
#!/bin/sh
set -eu

COMPOSE_DIR=/opt/verifywise                  # folder with your docker-compose.yml
EXPORT_DIR=/var/lib/verifywise-export        # scratch folder, emptied every run
BUCKET_URL=gs://my-company-verifywise-logs/prod

LIST="$(mktemp)"
trap 'rm -f "$LIST" "$LIST".*' EXIT

vw() {
  (cd "$COMPOSE_DIR" && docker compose run --rm -T -v "$EXPORT_DIR:/export" backend "$@")
}

# Records the failed step so it shows in the app, then stops. Progress does not move.
fail() {
  echo "locked copy stopped at step: $1" >&2
  vw node dist/scripts/recordLogExport.js --failed "$1" || true
  exit 1
}

# Never replaces an object. An object that is already there (from an earlier
# run that failed later) is kept, and its size must still match the local file.
export CLOUDSDK_STORAGE_PARALLEL_COMPOSITE_UPLOAD_ENABLED=False
base="${BUCKET_URL%/}"
put() {
  url="$base/$1"
  if ! gcloud storage ls "$url" > /dev/null 2>&1; then
    gcloud storage cp --no-clobber "$EXPORT_DIR/$1" "$url" > /dev/null || fail upload
  fi
  want="$(wc -c < "$EXPORT_DIR/$1" | tr -d ' ')"
  got="$(gcloud storage objects describe "$url" --format='value(size)')" || fail verify_upload
  [ "$got" = "$want" ] || fail verify_upload
}

# 1. Empty the scratch folder, then export into it.
mkdir -p "$EXPORT_DIR" || fail export
find "$EXPORT_DIR" -mindepth 1 -delete || fail export
vw node dist/scripts/exportSealedLogs.js --out /export || fail export

cd "$EXPORT_DIR"
set -- runs/*/manifest.json
[ "$#" -eq 1 ] && [ -f "$1" ] || fail export
MANIFEST="$1"
find . -type f | sed 's|^\./||' | grep -v '/manifest\.json$' | sort > "$LIST.data" || fail upload

# 2. Upload and size-check every data file.
while IFS= read -r f; do
  [ -n "$f" ] || continue
  put "$f"
done < "$LIST.data"

# Every file the manifest names must have been uploaded and checked above.
grep -o '"path": *"[^"]*"' "$MANIFEST" | sed 's/^"path": *"//; s/"$//' > "$LIST.paths"
while IFS= read -r path; do
  [ -n "$path" ] || continue
  grep -qxF -- "$path" "$LIST.data" || fail verify_upload
done < "$LIST.paths"

# The manifest goes last: a manifest in the bucket means the run's files are there.
put "$MANIFEST"

# 3. Record the copy. Only now can cleanup delete the copied rows.
vw node dist/scripts/recordLogExport.js --manifest "/export/$MANIFEST" || fail record
```

S3 (uses the host's AWS credentials):

```sh
#!/bin/sh
set -eu

COMPOSE_DIR=/opt/verifywise                  # folder with your docker-compose.yml
EXPORT_DIR=/var/lib/verifywise-export        # scratch folder, emptied every run
BUCKET_URL=s3://my-company-verifywise-logs/prod

LIST="$(mktemp)"
trap 'rm -f "$LIST" "$LIST".*' EXIT

vw() {
  (cd "$COMPOSE_DIR" && docker compose run --rm -T -v "$EXPORT_DIR:/export" backend "$@")
}

# Records the failed step so it shows in the app, then stops. Progress does not move.
fail() {
  echo "locked copy stopped at step: $1" >&2
  vw node dist/scripts/recordLogExport.js --failed "$1" || true
  exit 1
}

# Never replaces an object: --if-none-match '*' refuses to write over one, and
# a 412 (PreconditionFailed) means it is already there from an earlier run. Its
# size must still match the local file.
rest="${BUCKET_URL#s3://}"
rest="${rest%/}"
bucket="${rest%%/*}"
prefix=""
case "$rest" in
  */*) prefix="${rest#*/}/" ;;
esac
put() {
  objkey="$prefix$1"
  if ! out="$(aws s3api put-object --bucket "$bucket" --key "$objkey" \
      --body "$EXPORT_DIR/$1" --if-none-match '*' 2>&1)"; then
    case "$out" in
      *PreconditionFailed*|*"(412)"*) ;;
      *) fail upload ;;
    esac
  fi
  want="$(wc -c < "$EXPORT_DIR/$1" | tr -d ' ')"
  got="$(aws s3api head-object --bucket "$bucket" --key "$objkey" \
      --query ContentLength --output text)" || fail verify_upload
  [ "$got" = "$want" ] || fail verify_upload
}

# 1. Empty the scratch folder, then export into it.
mkdir -p "$EXPORT_DIR" || fail export
find "$EXPORT_DIR" -mindepth 1 -delete || fail export
vw node dist/scripts/exportSealedLogs.js --out /export || fail export

cd "$EXPORT_DIR"
set -- runs/*/manifest.json
[ "$#" -eq 1 ] && [ -f "$1" ] || fail export
MANIFEST="$1"
find . -type f | sed 's|^\./||' | grep -v '/manifest\.json$' | sort > "$LIST.data" || fail upload

# 2. Upload and size-check every data file.
while IFS= read -r f; do
  [ -n "$f" ] || continue
  put "$f"
done < "$LIST.data"

# Every file the manifest names must have been uploaded and checked above.
grep -o '"path": *"[^"]*"' "$MANIFEST" | sed 's/^"path": *"//; s/"$//' > "$LIST.paths"
while IFS= read -r path; do
  [ -n "$path" ] || continue
  grep -qxF -- "$path" "$LIST.data" || fail verify_upload
done < "$LIST.paths"

# The manifest goes last: a manifest in the bucket means the run's files are there.
put "$MANIFEST"

# 3. Record the copy. Only now can cleanup delete the copied rows.
vw node dist/scripts/recordLogExport.js --manifest "/export/$MANIFEST" || fail record
```

### When a copy stops on a size mismatch

The job compares the size of every object in the bucket with the exported file, including objects that an earlier run already put there. If they differ, the run records `verify_upload`, nothing is marked as copied, and the rows stay in the database. This also happens if a seal file legitimately changed between a failed run and its retry (a row was removed with a removal record): the object in the bucket is then the old version, and the copy stops until an operator steps in. Rows are kept, not lost.

Inspect the object in the bucket. Only if it is a stale partial copy, and the bucket's lock allows it, deal with it in your cloud account. VerifyWise cannot change the bucket.

---

## Send audit events to your SIEM

VerifyWise can send its audit events to your security information and event management system (SIEM): the audit ledger, AI Gateway model calls and guardrail decisions, and Agent Control tool calls and approval decisions. A worker job runs every minute and writes one JSON line per event to the worker's stdout. It can also send the same events as OTLP logs to a collector you run. Events reach the SIEM about two minutes after they are written (`lagSeconds`). A row also waits until every transaction that writes to the database and started before it has finished (on the whole database server, not only VerifyWise), so a long-running write transaction delays the export until it ends.

Delivery is at least once. If an output fails, the batch is sent again on the next run, so a SIEM that needs exact counts should deduplicate on `event_type`, `source_table` and `source_id` (`agent_action` and `agent_action_final` share a row). The export holds nothing back from database cleanup: if it is down for longer than the retention period, the SIEM misses those rows. If the [locked copy of logs](#locked-copy-of-logs) is set up, it still has them.

**Use this only on a deployment that serves one customer.** The export is a deployment switch, not an organization setting. Every organization's events go to the same SIEM, so on a shared deployment one customer's events would reach another party.

Prompts are not sent unless you set `includePrompts`. When you do, they are sent as stored, so they are redacted only as far as the organization's guardrail masking rules go.

### Kubernetes (Helm)

```bash
helm upgrade --install verifywise ./kubernetes/helm/verifywise \
  --set siemExport.enabled=true
```

That writes JSON lines to the worker's stdout, which GKE Cloud Logging, the Datadog agent, Fluent Bit or an OTel Collector DaemonSet already collect.

A line can be up to 256,000 bytes, and events with prompts (`includePrompts`) or large Agent Control arguments often pass 16 KB. The container runtime splits stdout lines longer than 16 KB into partial records (containerd's `max_container_log_line_size`, Docker's json-file driver). Check that your log collector joins partial records back into one line, for example Fluent Bit's `cri` or `docker` multiline parser or the OTel Collector's `container` parser. Otherwise the SIEM gets fragments that are not valid JSON. OTLP output has no such limit, so use it for large events.

To send OTLP as well:

```bash
helm upgrade --install verifywise ./kubernetes/helm/verifywise \
  --set siemExport.enabled=true \
  --set siemExport.otlpEndpoint=http://otel-collector:4318 \
  --set siemExport.otlpHeaders='Authorization=Bearer <token>'
```

To send several headers (`name=value,name2=value2`), escape each comma for `--set` (`\,`) or put the value in a values file. If you manage the secret yourself (`secrets.create: false`), add `SIEM_EXPORT_OTLP_HEADERS` to it by hand: the worker's reference is optional, so a missing key fails silently and the headers are not sent.

The values are:

| Value | Default | Meaning |
|-------|---------|---------|
| `siemExport.enabled` | `false` | Turn the export on |
| `siemExport.stdout` | `true` | JSON lines on the worker's stdout |
| `siemExport.otlpEndpoint` | empty | OTLP logs endpoint; empty means no OTLP output |
| `siemExport.otlpHeaders` | empty | OTLP headers, `name=value,name2=value2`; kept in the chart secret, not in the Deployment |
| `siemExport.includePrompts` | `false` | Send prompts as stored |
| `siemExport.lagSeconds` | `120` | Wait before sending a row |
| `siemExport.maxRowsPerSource` | `2000` | Per organization and source, per run |
| `siemExport.maxRowsPerRun` | `20000` | Across everything, per run |
| `siemExport.maxSecondsPerRun` | `45` | Stop a run after this long |
| `siemExport.startFrom` | `newest` | `newest` or `beginning` for the first run |

The chart sets all ten `SIEM_EXPORT_*` variables on the worker, `SIEM_EXPORT_ENABLED` on the backend (it schedules the job), and the enabled, stdout, OTLP and prompts switches and `lagSeconds` on the AI Gateway (its status counts an event as waiting only once it is older than the lag).

The backend gets only `SIEM_EXPORT_ENABLED`, so it schedules the job even when another value is wrong (for example an OTLP endpoint that is not a URL). Only the worker checks the full settings: it logs `SIEM export failed: <reason>` every minute and sends nothing. If the log integrity card shows events waiting and nothing sent, check the worker log first.

### Docker Compose

Uncomment the `SIEM_EXPORT_*` lines on the `worker`, `backend` and `ai_gateway` services in `docker-compose.yml`, and set `SIEM_EXPORT_OTLP_HEADERS` in your env file if the endpoint needs headers. The variables are listed in the [configuration reference](CONFIGURATION_REFERENCE.md#siem-export).

### Cloud Logging sink

On GKE, container stdout is already in Cloud Logging. Route the audit events to Pub/Sub with a sink, then read from the topic with your SIEM (Splunk, Chronicle or another):

```bash
gcloud logging sinks create verifywise-audit \
  pubsub.googleapis.com/projects/my-project/topics/verifywise-audit \
  --log-filter='jsonPayload.vw_event="audit"'
```

Grant the sink's writer identity the Pub/Sub Publisher role on the topic.

### OTel Collector example

For OTLP output, run a collector that accepts OTLP and forwards to your SIEM. This one sends to Splunk HEC:

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
exporters:
  splunk_hec:
    token: "<hec-token>"
    endpoint: "https://splunk.example.com:8088/services/collector"
service:
  pipelines:
    logs:
      receivers: [otlp]
      exporters: [splunk_hec]
```

For Datadog, replace the exporter with `datadog` and its `api` key.

### Database timeout

Each run holds a Postgres advisory lock inside one transaction for up to `maxSecondsPerRun` (45 seconds by default), so only one worker replica exports at a time. If your database sets `idle_in_transaction_session_timeout` below that, raise it or lower `maxSecondsPerRun`.

The lock only works on a direct connection. If a pooler in transaction mode (for example PgBouncer) sits between the worker and Postgres, it can hand the lock to another connection and break it. Point the worker at the database directly, or use session pooling.

---

## Restricted store of original prompts

Each organization can keep the original prompt of every AI Gateway chat call, encrypted, in a separate table. The other logs then hold redacted text. The store is off by default. It needs an encryption key that only the AI Gateway has, more CPU and memory for the gateway, and the organization's audit ledger turned on.

**A lost key means the prompts are gone.** Nothing else can open them: not the database, not a backup, not VerifyWise. No component generates the key for you.

Do the steps in this order.

### 1. Make the key and save it

```bash
openssl rand -base64 32
```

The key is 32 random bytes in base64. It must not be the same as `ENCRYPTION_KEY`. Save a copy in your password manager or secrets vault before you give it to the gateway.

### 2. Keep it apart from the data

Anyone who holds both the key and access to the database, a database backup or the locked log copy can read the prompts outside VerifyWise, and the audit ledger does not record it. Give the key to different people than the ones who have that access.

Only the gateway gets the key. Do not put it in the env file or the Secret that the backend, the worker, the frontend or the EvalServer read.

### 3. Give the gateway 2 CPUs and 2 GiB per worker process

Do this before you add the key. The gateway redacts prompts in a separate process with its own language model. In our measurements 1 CPU was too slow and 1 GiB ran out of memory, and a container that runs out of memory takes every running call with it.

The figure is per gateway worker process. With `AI_GATEWAY_WORKERS` (Helm: `aiGateway.workers`) set to 2, a gateway container needs 4 CPUs and 4 GiB.

On Helm, the default limits are 1 CPU and 1 GiB:

```yaml
aiGateway:
  resources:
    requests:
      cpu: 500m
      memory: 512Mi
    limits:
      cpu: 2000m
      memory: 2Gi
```

The bundled Compose files set no limits. Make sure the host has the CPU and memory free, and raise any limit you added yourself.

### 4. Add the key

**Kubernetes (Helm).** Create a Secret of its own. The chart never creates it.

```bash
kubectl create secret generic verifywise-raw-prompts --namespace verifywise \
  --from-file=raw-prompt-encryption-key=./raw-prompt.key
```

```yaml
aiGateway:
  rawPromptStore:
    secretName: verifywise-raw-prompts
    keyName: raw-prompt-encryption-key
```

`raw-prompt.key` is a file that holds the key from step 1. Delete it once the Secret and your saved copy exist. Then run `helm upgrade`. The chart passes the key to the gateway pod only, and gives that pod 45 seconds to stop, so that prompts still waiting are written first.

**Docker Compose.** Create a file named `.env.gateway` next to the Compose files, readable only by you (`chmod 600 .env.gateway`):

```bash
RAW_PROMPT_ENCRYPTION_KEY=<the key from step 1>
```

Then recreate the gateway container:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.raw-prompts.yml --env-file .env.prod up -d ai_gateway
```

`docker-compose.raw-prompts.yml` gives this file to the `ai_gateway` service only. Name it in every later `docker compose` command too: a gateway recreated without it has no key and stores no prompts. `install.sh` adds it when `.env.gateway` exists. Do not put the key in `.env.prod` or `.env.dev`: every service reads those. Git ignores `.env.gateway`.

Check the gateway's log after the restart. A key that cannot be used is logged as `Original prompts cannot be stored:` followed by the reason.

### 5. Switch it on

1. Wait until every backend and gateway process runs the new version. An old gateway process keeps no original and does not redact the prompts it logs, and an old backend process still lets the audit ledger be turned off.
2. Turn on the organization's audit ledger.
3. As an Admin, open **AI Gateway → Settings → Guardrail settings** and switch on **Keep original prompts in a restricted store**. The change is written to the audit ledger before it is saved. While the store is on, the ledger cannot be turned off.
4. Give the people who may read originals a custom role with the permission **Read original AI Gateway prompts**. No built-in role has it. An Admin can grant it to a custom role, but cannot read originals while holding the Admin role.
5. Decide how long to keep originals in **Settings → Data retention**. The default is to keep them indefinitely. A period takes effect only while AI Gateway automatic deletion is on.

What is stored and logged from then on:

- One encrypted copy per chat call that reaches the guardrails, through `/v1` or in the app (prompt tests included). Prompts that the guardrails block are kept too; a call whose client disconnects during the guardrail check is not. Embedding inputs, model responses and Agent Control tool calls are not kept in the store.
- The spend and guardrail logs hold redacted text. Redaction is automatic and misses things: it works best on English text, and no detection finds every name or secret. Do not treat these logs as free of personal data.
- Model responses are logged as returned, if response logging is on. A response can repeat parts of a prompt.
- What was logged before the store was switched on stays as it was.
- If a prompt cannot be stored, the call still goes through and the settings card shows how many were not stored.

On a deployment with the key set, or with the store on in any organization, the gateway keeps the LiteLLM and OpenAI client libraries at log level INFO or above, whatever `LITELLM_LOG` or `OPENAI_LOG` say, and ignores `LITELLM_PRINT_STANDARD_LOGGING_PAYLOAD`. A LiteLLM log line then shows only the file, the line and the error type, for every organization.

### Change the key

1. Make a new key and save it, as in step 1.
2. Set the new key as `RAW_PROMPT_ENCRYPTION_KEY` and add the old one to `RAW_PROMPT_PREVIOUS_KEYS` (comma separated, used for reading only). On Helm, put the older keys in a second entry of the same Secret and set `aiGateway.rawPromptStore.previousKeysName` to its name.
3. Restart every gateway process. Changing a Secret does not restart pods by itself: run `kubectl rollout restart deployment/ai-gateway --namespace verifywise`. Until every process has restarted, one that has not cannot open a prompt written with the new key.

Stored prompts are never encrypted again. Keep every old key for as long as prompts written with it exist, in the database, in backups or in the locked log copy.

### How fast the store grows

Every call stores all the messages it sent. An agent sends its whole conversation again on every turn, so the store grows much faster than the number of calls suggests. The content is compressed, encrypted and stored as base64. Tool definitions and model settings are not stored. In a request over 10 MB, embedded images, audio and files are replaced by their type, size and SHA-256.

Watch the size of the table, and set a retention period if it grows faster than you want:

```sql
SELECT pg_size_pretty(pg_total_relation_size('verifywise.ai_gateway_raw_prompts'));
```

The database backups and, if it is on, the [locked copy of logs](#locked-copy-of-logs) grow with it. To open a prompt from a downloaded copy, for example after retention removed it from the database, use `AIGateway/scripts/read_raw_prompt_copy.py` with the key and the prompt's reference. It needs the Python package `cryptography`.

---

## Google Vertex AI without a stored key

The AI Gateway can call Google Vertex AI with a service account key that a user pastes in **AI Gateway > Settings**. That needs no deployment setting. If the gateway runs on Google Cloud, it can use its own identity instead, so no key is created or stored. This is off by default.

**Use this only on a deployment with one organization.** With the switch on, Admins (and custom roles with the LLM keys permission) of every organization on the deployment can call Vertex AI as the gateway, in any project its identity has access to.

### GKE (Helm)

These steps use Workload Identity Federation for GKE. The examples assume the project `my-project`, the namespace `verifywise` and the name `vw-ai-gateway` for both service accounts.

1. Check that Workload Identity Federation for GKE is on. Autopilot clusters always have it. On a Standard cluster, turn it on for the cluster (`--workload-pool=my-project.svc.id.goog`) and for every node pool the gateway can run on (`--workload-metadata=GKE_METADATA`).
2. Enable the APIs (Vertex AI, and IAM Service Account Credentials for the linked service account), then create a Google service account with the Vertex AI User role (`roles/aiplatform.user`, called Agent Platform User in newer Google Cloud pages):

   ```bash
   gcloud services enable aiplatform.googleapis.com iamcredentials.googleapis.com --project my-project
   gcloud iam service-accounts create vw-ai-gateway --project my-project
   gcloud projects add-iam-policy-binding my-project \
     --member "serviceAccount:vw-ai-gateway@my-project.iam.gserviceaccount.com" \
     --role roles/aiplatform.user
   ```

3. Create the Kubernetes service account and link the two. The binding and the annotation are both required:

   ```bash
   kubectl create serviceaccount vw-ai-gateway --namespace verifywise
   gcloud iam service-accounts add-iam-policy-binding \
     vw-ai-gateway@my-project.iam.gserviceaccount.com --project my-project \
     --role roles/iam.workloadIdentityUser \
     --member "serviceAccount:my-project.svc.id.goog[verifywise/vw-ai-gateway]"
   kubectl annotate serviceaccount vw-ai-gateway --namespace verifywise \
     iam.gke.io/gcp-service-account=vw-ai-gateway@my-project.iam.gserviceaccount.com
   ```

4. Add both values to your values file and upgrade the release. The chart does not create the service account:

   ```yaml
   aiGateway:
     vertexServerIdentity: true
     serviceAccountName: vw-ai-gateway
   ```

5. To use Claude, enable the model for the project in Model Garden.
6. In VerifyWise, an Admin (or a custom role with the LLM keys permission) adds a Google Vertex AI key with a project ID and a region, and leaves **Service account key (JSON)** empty. The key list shows "Gateway identity".

If saving the key fails with "The gateway has no Google Cloud identity.", check steps 1, 3 and 4. If it fails with "Google refused the gateway's own Google Cloud identity.", check steps 2 and 3.

A key that saves does not prove that the pod uses `vw-ai-gateway`: on a Standard cluster without the GKE metadata server, the node's own service account may answer instead. Access to the project and its models is checked only on the first request. If that request fails, check steps 1 to 3 as well.

### Docker Compose

On a Compute Engine VM, attach a service account that has the Vertex AI User role to the VM, with the `cloud-platform` access scope. Set `VERTEX_SERVER_IDENTITY_ENABLED=true` in your env file and recreate the `ai_gateway` container. Then follow steps 5 and 6 above.

To stop using the gateway's identity, turn the switch off. Keys without a service account key stop working, and the others are not affected.

---

## Health monitoring

### Health checks

| Component | Health check | Method |
|-----------|--------------|--------|
| PostgreSQL | `pg_isready` | Docker Compose built-in |
| Redis | `redis-cli ping` | Docker Compose built-in |
| Backend | `GET /health/live`, `GET /health/ready`, `GET /health` | HTTP probe / monitoring tool |

The backend exposes three rate-limited health endpoints:

| Endpoint | Checks | Use for |
|----------|--------|---------|
| `GET /health/live` | Nothing beyond the process serving HTTP; always `200` | Liveness probes |
| `GET /health/ready` | PostgreSQL and Redis (2s timeout each) | Readiness probes, load balancers, Docker `HEALTHCHECK` |
| `GET /health` | PostgreSQL, Redis and the AI Gateway | Uptime monitoring and dashboards |

`/health/ready` and `/health` return `200` with `{"status":"ok","checks":{...}}` when every check passes, or `503` with `"status":"degraded"` and the failing check's error. Do not use `/health` for liveness or readiness: an AI Gateway outage makes it return `503`, which would restart or de-route healthy backend pods. The bundled Kubernetes manifests, Helm chart, Dockerfile and Ansible playbooks already use `/health/live` and `/health/ready`.

### Monitoring with Docker

```bash
# View resource usage
docker stats

# View logs
docker compose logs -f backend

# View specific service logs
docker compose logs -f --tail=100 postgresdb
```

### Recommended monitoring tools

- **Prometheus + Grafana**: Metrics and dashboards
- **Loki**: Log aggregation
- **Uptime Kuma**: Endpoint monitoring

---

## Scaling considerations

### Horizontal scaling

For high-availability deployments:

1. **Database**: Use managed PostgreSQL (AWS RDS, Azure Database, Cloud SQL)
2. **Redis**: Use managed Redis (ElastiCache, Azure Cache, Memorystore)
3. **Backend**: Scale with multiple replicas behind load balancer
4. **Frontend**: Serve from CDN

### Docker Swarm example

```yaml
# docker-compose.prod.yml
services:
  backend:
    deploy:
      replicas: 3
      resources:
        limits:
          cpus: '1'
          memory: 1G
```

---

## Troubleshooting

### Common issues

**Services not starting:**

```bash
# Check logs for errors
docker compose logs

# Check if ports are in use
sudo lsof -i :3000
sudo lsof -i :5432
```

**Database connection errors:**

```bash
# Verify database is healthy
docker compose exec postgresdb pg_isready -U postgres

# Check connection from backend
docker compose exec backend node -e "require('./dist/config/database').testConnection()"
```

**Permission errors:**

```bash
# Fix volume permissions
sudo chown -R 1000:1000 ./data
```

### Reset deployment

```bash
# Stop all services
docker compose down

# Remove volumes (WARNING: deletes data)
docker compose down -v

# Start fresh
docker compose up -d
```

---

## Upgrade process

### Minor upgrades

```bash
# Pull new images
docker compose pull

# Restart with new images
docker compose up -d

# Verify health
docker compose ps
```

### Major upgrades

1. **Backup database** before upgrading
2. **Review changelog** for breaking changes
3. **Test in staging** environment first
4. **Schedule maintenance window**
5. **Deploy and verify**

```bash
# 1. Backup
docker compose exec postgresdb pg_dump -U postgres verifywise > backup-pre-upgrade.sql

# 2. Pull specific version
docker compose pull

# 3. Stop services
docker compose down

# 4. Start with new version
docker compose up -d

# 5. Migrations run automatically on startup, but can be run manually:
docker compose exec backend npm run migrate-db

# 6. Verify services are running
docker compose ps
docker compose logs --tail=50 backend
```

---

## Additional resources

- [Security Hardening Guide](./SECURITY_HARDENING_GUIDE.md)
- [Configuration Reference](./CONFIGURATION_REFERENCE.md)
- [Architecture Documentation](../technical/architecture/overview.md)
