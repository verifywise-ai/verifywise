Release v2.7.1. Merges develop into master.

The Helm chart `appVersion` is bumped to `v2.7.1` (#5615).

Upgrade heads-up for operators:
- No new environment variables. Migrations run on start.
- MCP sign-in needs requests under `/.well-known/oauth-` routed to the backend. The bundled nginx, Helm, Kubernetes and Ansible configs do this; a reverse proxy maintained outside the repo needs the same route.
- Browser tabs open on the old frontend need a reload before Microsoft sign-in works.
