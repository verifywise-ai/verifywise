## EU AI Act for the organization, Saudi NAII and MCP sign-in

The EU AI Act obligations that apply to the whole organization now sit in one framework on the organizational project instead of on every use case. SDAIA's Saudi National AI Index is a new built-in framework. MCP clients such as Claude Code can connect with one command and sign in through the browser. Super admins can rename or delete organizations, manage invitations, help locked-out users and read a log of super admin actions.

### Upgrade note

No new environment variables. Migrations run on start.

- **MCP sign-in** needs requests under `/.well-known/oauth-` routed to the backend. The bundled nginx, Helm, Kubernetes and Ansible configs do this. A reverse proxy you maintain yourself needs the same route.
- **Microsoft sign-in** now uses state, nonce and PKCE. The Entra app registration needs no change. A browser tab still running the old frontend gets an error on Microsoft sign-in until the page is reloaded.
- **Custom roles**: the new `automation.edit` and `mrm.signoff` keys are granted to existing custom roles that already hold editor keys or `organization.admin`, so no role loses access it had.
- **Browser caches** are now kept per user and organization. Each user sees one full dashboard load after the upgrade. Unsent EU AI Act risk analysis drafts saved before the upgrade are dropped.

### Highlights

- **EU AI Act (organization)**: prohibited practices, AI literacy, the quality management system and other organization-wide obligations form framework 29 on the organizational project. It is added when a use case takes the EU AI Act (#5558, #5565, #5568)
- **Saudi National AI Index (NAII)**: framework 30, with 7 sub-pillars covering 23 domains, SDAIA's questions and evidence codes. Each domain records a self-assessed adoption level from 0 to 5. Sub-pillar headings and reports show how many domains are assessed, with their range of levels (#5563, #5572, #5573)
- **MCP sign-in**: connect an MCP client with `claude mcp add --transport http verifywise https://<deployment>/api/mcp` and sign in through the browser. Admins and super admins see their connected clients in Settings → MCP, where they can disconnect them. A client that sends the browser to a website gets a warning on the consent page (#5567)
- **Super admin**: rename or delete organizations, see each organization's admins, resend or revoke invitations. A super admin can create a password reset link for a locked-out user. Links show on screen when email isn't set up (#5585, #5586)
- **Super admin activity**: an Activity page records super admin changes to organizations, users, invitations, monitoring settings and super admin rights (#5587, #5589)
- **First-run setup**: a checklist on a new deployment walks the super admin through creating the first organization and adding its admin (#5582)
- **Intake forms**: a form with no LLM key gets a basic keyword score, so its submissions are scored and routed (#5553)
- **FRIA and CE marking**: the tabs show only on use cases with the EU AI Act, or when they already hold saved work (#5570)
- **Fixes**: post-market monitoring runs and sends all its emails, ISO and NIST sections and statuses in reports, MCP clients connect through the AI Gateway on Docker Compose, readiness visibility and delete, approval notices link to the right item, the notification bell label, line breaks in use case descriptions, login answers 400 for missing credentials, Shadow AI demo rules and 110 user guide articles checked against the code
- **Security**: permissions are required for automations, the trust center, MRM writes, MRM ingestion tokens, CE marking and the API key list. Microsoft sign-in has state, nonce and PKCE. Browser caches are scoped to the user and organization. PDF rendering loads no external resources. AI Gateway mask rules apply to MCP proxy calls and to every stored copy
- **Performance**: assessment answers load without one query per question (#5611)
- **Dependencies**: backend, frontend, EvalServer, EvaluationModule and AI Gateway updates, including litellm 1.111.0, @xyflow/react 13, cross-spawn 7.1.2 and nginx 1.31.10

---

