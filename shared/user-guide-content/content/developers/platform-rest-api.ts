import type { ArticleContent } from '../../contentTypes';

export const platformRestApiContent: ArticleContent = {
  blocks: [
    { type: 'heading', id: 'overview', level: 2, text: 'Platform REST API' },
    { type: 'paragraph', text: 'The VerifyWise platform exposes a REST API for reading and writing your governance data: projects, risks, vendors, models, tasks, evidence, policies and more. Endpoints live under /api (older endpoints) and /api/v1 (newer ones), and authenticate with a bearer token you create in the app.' },
    { type: 'paragraph', text: 'This article covers the basics that apply to every endpoint: the base URL, how to authenticate, the response shape and the current limits. For the full endpoint catalog, use the OpenAPI reference described below.' },
    { type: 'callout', variant: 'info', title: 'Agent Control has its own API', text: 'If you are governing an AI agent’s tool calls, you want the Agent Control hook API instead, not these endpoints. See the API reference in this guide.' },

    { type: 'heading', id: 'base-url', level: 2, text: 'Base URL' },
    { type: 'paragraph', text: 'Endpoints are mounted under the /api prefix. The host depends on where VerifyWise runs. For a local install the default is:' },
    { type: 'code', language: 'bash', code: 'http://localhost:3000/api' },
    { type: 'paragraph', text: 'On a hosted deployment, replace the host with your own domain. Endpoint paths keep their casing exactly as defined. For example, project risks are served at /api/projectRisks, not /api/project-risks.' },
    { type: 'paragraph', text: 'Older endpoints are served directly under /api, for example /api/vendors. New endpoints and changed contracts are served under /api/v1, for example /api/v1/vendors for a vendor create or update with the newer fields. The reference lists which path each operation uses.' },

    { type: 'heading', id: 'reference', level: 2, text: 'API reference' },
    { type: 'paragraph', text: 'VerifyWise ships an OpenAPI 3.0 (Swagger) reference that lists the endpoints, their parameters and their response schemas. The spec is the file Servers/swagger.yaml in the VerifyWise repository, and it covers both the /api and the /api/v1 paths. Use it as the source of truth for the full endpoint list; this article only covers the cross-cutting rules.' },
    { type: 'paragraph', text: 'A development install also serves the reference as a browsable page at http://localhost:3000/api/docs. Production installs (the Docker image, Kubernetes and hosted deployments) do not serve this page, so use Servers/swagger.yaml there, for example by loading it into any OpenAPI viewer.' },

    { type: 'heading', id: 'auth', level: 2, text: 'Authentication' },
    { type: 'paragraph', text: 'Every request must carry a bearer token in the Authorization header.' },
    { type: 'code', language: 'bash', code: 'Authorization: Bearer <your-token>' },
    { type: 'paragraph', text: 'You create tokens in the app under Settings → API keys. Creating, revoking and deleting tokens needs the API keys permission, which Admins have by default. An organization may hold up to 10 active tokens at a time. A token carries the role of the user who created it. If that user’s role later changes, the token stops working and you need to create a new one.' },

    { type: 'heading', id: 'create-token', level: 3, text: 'Create a token' },
    { type: 'paragraph', text: 'Tokens can also be created through the API itself (Admin only). Send a name and an expiry in days:' },
    { type: 'code', language: 'bash', code: 'curl -X POST "http://localhost:3000/api/tokens" \\\n  -H "Authorization: Bearer <admin-token>" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"name":"ci-pipeline","expires_in_days":90}\'' },
    { type: 'callout', variant: 'warning', title: 'The raw token is shown once', text: 'The full token is returned only in the create response, in the data.token field. It is stored as a hash and can never be retrieved again. Copy it immediately; if you lose it, create a new one.' },

    { type: 'heading', id: 'manage-tokens', level: 3, text: 'List, revoke and delete tokens' },
    { type: 'table', columns: [
      { key: 'method', label: 'Method & path', width: '45%' },
      { key: 'desc', label: 'Description', width: '55%' },
    ], rows: [
      { method: 'GET /api/tokens', desc: 'List the organization’s tokens with status and last-used time. The token value itself is never returned.' },
      { method: 'POST /api/tokens', desc: 'Create a token (Admin only). Returns the raw token once.' },
      { method: 'POST /api/tokens/:id/revoke', desc: 'Revoke a token (Admin only). It stops working immediately and is kept, marked revoked, for your records.' },
      { method: 'DELETE /api/tokens/:id', desc: 'Permanently delete a token row (Admin only).' },
    ]},
    { type: 'callout', variant: 'tip', title: 'Revoking takes effect immediately', text: 'A revoked token is rejected on its next request, before its expiry date. Revoke a token the moment it may be compromised rather than waiting for it to expire.' },

    { type: 'heading', id: 'response-shape', level: 2, text: 'Response shape' },
    { type: 'paragraph', text: 'Responses use a consistent envelope: a short message and a data field that holds the payload.' },
    { type: 'code', language: 'json', code: '{\n  "message": "Created",\n  "data": {\n    "id": 1,\n    "name": "ci-pipeline",\n    "expires_at": "2027-06-18T00:00:00.000Z",\n    "token": "<raw-token>"\n  }\n}' },
    { type: 'paragraph', text: 'Client errors (4xx) use the same envelope, with data carrying the detail:' },
    { type: 'code', language: 'json', code: '{\n  "message": "Bad Request",\n  "data": "expires_in_days is required"\n}' },
    { type: 'paragraph', text: 'Server errors (5xx) use an error field instead of data:' },
    { type: 'code', language: 'json', code: '{\n  "message": "Internal Server Error",\n  "error": "..."\n}' },

    { type: 'heading', id: 'status-codes', level: 2, text: 'Status codes' },
    { type: 'table', columns: [
      { key: 'code', label: 'Code', width: '20%' },
      { key: 'meaning', label: 'Meaning', width: '80%' },
    ], rows: [
      { code: '200 / 201 / 202', meaning: 'Success. 201 is returned when a resource is created; some updates, deletes and queued jobs return 202.' },
      { code: '400', meaning: 'Bad request: missing or invalid input, or no token in the Authorization header.' },
      { code: '401', meaning: 'Invalid or revoked token.' },
      { code: '403', meaning: 'Authenticated, but your role is not allowed to perform this action, or the feature is not enabled.' },
      { code: '404', meaning: 'Resource not found.' },
      { code: '406', meaning: 'The token has expired.' },
      { code: '409', meaning: 'Conflict with existing data, for example a duplicate name, on the endpoints that check for one.' },
      { code: '429', meaning: 'Too many requests. Slow down and retry; the RateLimit headers say when the window resets.' },
      { code: '500', meaning: 'Server error.' },
    ]},

    { type: 'heading', id: 'limits', level: 2, text: 'Limits to know about' },
    { type: 'paragraph', text: 'Two things work differently from what you might expect: most lists return every row, and every route is rate limited.' },
    { type: 'callout', variant: 'warning', title: 'Most list endpoints are not paginated', text: 'Most list endpoints (for example GET /api/projectRisks and GET /api/vendors) return every matching row for your organization and take no limit, offset or page parameters. A few newer lists, such as AI apps, files and report runs, do accept paging parameters; check each one in the reference. Some lists accept a filter parameter (for example active, deleted or all on risks), but expect to receive the full set and handle large responses on your side.' },
    { type: 'callout', variant: 'warning', title: 'Every route is rate limited', text: 'Every /api route sits behind a per-IP limit of 600 requests a minute in production. Some route groups have stricter limits on top of that, for example login (5 a minute), file uploads and downloads (100 per 15 minutes) and AI detection scans (10 an hour). A request over a limit gets a 429 response with the body {"message":"Too Many Requests","data":"<reason>"}, and every response carries RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset headers. When you get a 429, wait until the window resets and retry.' },

    { type: 'heading', id: 'tenancy', level: 2, text: 'Multi-tenancy' },
    { type: 'paragraph', text: 'Every request is scoped to the organization of the token that made it. You only see and modify your own organization’s data. The only exception is a super admin’s token, which can manage organizations through the super-admin endpoints.' },

    { type: 'article-links', title: 'Related articles', items: [
      { collectionId: 'developers', articleId: 'working-with-resources', title: 'Working with resources', description: 'The CRUD pattern for projects, risks, vendors and more.' },
      { collectionId: 'developers', articleId: 'overview', title: 'Developer guide', description: 'What the developer guide covers today.' },
      { collectionId: 'developers', articleId: 'agent-control-api', title: 'API reference', description: 'The separate hook API for governing an agent’s tool calls.' },
    ]},
  ],
};
