# app.verifywise.ai host nginx: fixes to apply by hand

For Harsh. File: `/etc/nginx/sites-enabled/verifywise` on the app.verifywise.ai host.
This file is hand-maintained, so the Ansible template changes in PR #5070 do not
reach it. I have not seen the live file; these come from a review of it. Check
each against what is there before changing anything.

Back up first, test, then reload:

```bash
cp /etc/nginx/sites-enabled/verifywise /root/verifywise-nginx.bak-$(date +%F-%H%M)
nginx -t && systemctl reload nginx
```

## 1. Remove the Referer check on `/api/` (most important)

It returns 403 to every client that is not a browser on our pages. That breaks:

- MCP clients (`/api/mcp`, the documented `claude mcp add` flow)
- webhooks (`/api/webhooks`)
- shadow AI ingestion (`/api/v1/shadow-ai`)
- the deployment guide's own `curl -I https://<host>/api/users` check

It is not access control: `Referer` is set by the client. Delete the
`valid_referers` / `if ($invalid_referer)` lines (or whatever implements it)
from `location /api/`.

## 2. Send forwarded headers on `/api/`

The backend trusts one proxy hop (`trust proxy = 1`). Without
`X-Forwarded-For` every request looks like it came from 127.0.0.1, so **all
customers share one login and password-reset rate limit** (one user's failed
logins can lock everyone out), and audit records show the proxy's address. In
`location /api/`, make sure these are present:

```nginx
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

## 3. `proxy_http_version 1.1` on `/v1/`

Without it nginx talks HTTP/1.0 to the backend: streamed model responses are
buffered, which undoes `proxy_buffering off`. Add it to the `/v1/` block you
added today.

## 4. HSTS on the 443 server

The frontend container leaves HSTS to this proxy. In the `listen 443` server:

```nginx
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
```

## 5. Smaller ones (match the Ansible template)

The full reference is `ansible/templates/verifywise-nginx.conf.j2` on the PR
#5070 branch, tested in CI.

- `Connection 'upgrade'` on every request: replace with a map. Put the `map` at
  the top of the file, outside `server`:

  ```nginx
  map $http_upgrade $vw_connection_upgrade {
      default upgrade;
      ''      close;
  }
  ```

  and use `proxy_set_header Connection $vw_connection_upgrade;` in `/` and
  `/api/`.
- A server-level `error_page 502 503 504 /upgrade.html` also applies to `/api/`,
  so the app and API clients get HTML during downtime. Copy the
  `@api_unavailable` / `@api_timeout` locations and the two `error_page` lines
  from the template into `/api/`. Also check `/var/www/verifywise/upgrade.html`
  exists, or nginx returns 500 during downtime.
- `proxy_connect_timeout 5s;` in `/api/` and `/v1/`, and
  `proxy_read_timeout 120s;` in `/api/` (the app's own timeout).

## After the change

```bash
# API without a browser Referer: anything but 403 (unauthenticated, so likely 401)
curl -s -o /dev/null -w "%{http_code}\n" https://app.verifywise.ai/api/users
# AI Gateway: expect 401 {"detail":"Virtual key not found"}
curl -s -w " %{http_code}\n" https://app.verifywise.ai/v1/models -H "Authorization: Bearer sk-vw-invalid"
```
