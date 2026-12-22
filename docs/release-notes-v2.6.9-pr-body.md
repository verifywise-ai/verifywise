Release v2.6.9. Merges develop into master.

The Helm chart `appVersion` is bumped to `v2.6.9` in #5450.

### Upgrade notes for operators

- **`ENCRYPTION_KEY` is now required in production** (#5385). The backend and the worker refuse to start when it is unset or blank. `install.sh`, docker-compose and the Ansible update now check for it before starting or updating (#5449). An install that ran without one used the old default key: set `ENCRYPTION_KEY` to that value (no quotes) to keep stored credentials readable, then rotate. Pin `API_TOKEN_HASH_SECRET` before rotating, or existing API and MCP tokens stop working.
- **Slack app permissions** (#5389): "Add to Slack" now asks for bot scopes `incoming-webhook,chat:write,chat:write.public,channels:read,groups:read` and user scopes `channels:read,groups:read,groups:write.invites`. A self-hosted Slack app must allow them.
- **`/api/slackWebhooks` is deprecated** (#5387). It still works, with Admin-only and organization-scoped checks, and will be removed in a later release. Use the extension path.
- **Risk visibility follows use case access** (#5412). Admins still see every risk. Other users see a risk when it is linked to no use case, to a use case they can access, or when they own or approve it.
- **License** moves to VCEL 1.1 (#5435).
