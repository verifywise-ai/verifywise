import type { ArticleContent } from '../../contentTypes';

export const mcpAgentKeysContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Agent keys are scoped API keys that AI agents use to authenticate with the MCP Gateway. Each key controls which tools the agent can call, how fast it can call them and when the key expires.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find them at **Enforce > Agent controls > Agent keys**.',
    },
    {
      type: 'paragraph',
      text: 'Agent keys are prefixed with `sk-mcp-` and work as Bearer tokens. Your agent includes the key in the `Authorization` header when connecting to `POST /v1/mcp`.',
    },
    {
      type: 'heading',
      id: 'key-list',
      level: 2,
      text: 'Key list',
    },
    {
      type: 'paragraph',
      text: 'The main view lists all agent keys for your organization. Each row shows:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Name', text: 'The display name you gave the key.' },
        { bold: 'Status chip', text: '"Active", "Revoked", "Expired" or "Inactive". Keys in monitor only mode also show a "Monitor only" chip, and a line under the name saying since when and who set it.' },
        { bold: 'Prefix', text: 'The first characters of the key in monospace font. The full key is never shown again after creation.' },
        { bold: 'Rate limit', text: 'Shown as RPM (requests per minute) if configured.' },
        { bold: 'Tools', text: 'The number of allowed or blocked tools, or "All" when the key has no lists.' },
        { bold: 'Tool roles', text: 'The roles the key holds, or none.' },
        { bold: 'Created', text: 'The user who created the key and the creation date.' },
        { text: 'Under the name: the key\'s description, if it has one.' },
      ],
    },
    {
      type: 'heading',
      id: 'creating-a-key',
      level: 2,
      text: 'Creating an agent key',
    },
    {
      type: 'paragraph',
      text: 'Click **Create agent key** in the top-right corner. The modal has these fields:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '25%' },
        { key: 'required', label: 'Required', width: '12%' },
        { key: 'description', label: 'Description', width: '63%' },
      ],
      rows: [
        { field: 'Name', required: 'Yes', description: 'A name to identify this key (e.g., "Production agent key"). Max 255 characters.' },
        { field: 'Description', required: 'No', description: 'What this key is used for (e.g., "Used by the backend orchestration agent"). Max 1000 characters.' },
        { field: 'Tool roles', required: 'No', description: 'The tool roles this key holds. A tool is allowed when any role grants it, and the lists below can only narrow that. Leave empty for no risk ceiling.' },
        { field: 'Allowed tools', required: 'No', description: 'Comma-separated list of MCP server tool names the agent can call through the proxy. Leave empty to allow all tools. Write a bare name (`search`) for every server, or `<server slug>-<tool>` for one server.' },
        { field: 'Blocked tools', required: 'No', description: 'Comma-separated list of MCP server tool names the agent can\'t call through the proxy (e.g., "delete_record, drop_table").' },
        { field: 'Also apply tool lists to native tool calls (hooks and SDK)', required: 'No', description: 'Off by default. When on, the allowed and blocked lists also apply to the agent\'s own tool calls checked by the hook script or the Python SDK (for example Bash, Edit or your Python functions). Leave it off for keys used by Claude Code or Cursor unless the lists name those tools.' },
        { field: 'Rate limit (requests per minute)', required: 'No', description: 'Maximum requests per minute. Leave empty for no limit.' },
        { field: 'Block calls over the rate limit', required: 'No', description: 'On by default. When on, the agent\'s own tool calls (checked by the hook script or the Python SDK) are blocked once the key is over its rate limit. See Rate limiting below.' },
        { field: 'Expiry date', required: 'No', description: 'Date when the key stops working. Uses a date picker. Leave empty for no expiry.' },
        { field: 'Mode', required: 'No', description: 'Enforce (the default) or Monitor only. Choosing Monitor only asks you to confirm before the key is created.' },
      ],
    },
    {
      type: 'heading',
      id: 'monitor-only',
      level: 3,
      text: 'Monitor only mode',
    },
    {
      type: 'paragraph',
      text: 'In monitor only mode, rules are checked and logged but never block or pause calls. Guardrails and approval rules are still evaluated, and so are the key\'s tool roles, its argument checks and its tool lists for calls through the MCP proxy, and for native tool calls when the key\'s "Also apply tool lists to native tool calls" setting is on. Each match shows in Activity as "Would block" or "Would need approval". No approval requests are created. Rate limits still apply, as does the circuit breaker on the MCP proxy.',
    },
    {
      type: 'paragraph',
      text: 'To change the mode of an existing key, click the sliders icon on its row (Enforcement settings), pick a mode and click **Save**. The same window has the "Also apply tool lists to native tool calls" and "Block calls over the rate limit" settings. Switching to Monitor only asks you to confirm; switching back to Enforce does not. Other admins get a notification whenever a key\'s mode changes.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Try new rules before you enforce them',
      text: 'Run a new agent on a monitor only key for a while, check the Would block and Would need approval entries in Activity, then switch the key to Enforce once the rules match what you expect.',
    },
    {
      type: 'heading',
      id: 'tool-access-control',
      level: 3,
      text: 'Tool access control',
    },
    {
      type: 'paragraph',
      text: 'You can restrict which MCP server tools an agent key can call through the proxy using two lists:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Allowed tools', text: 'If set, the agent can only call tools in this list. Everything else is blocked.' },
        { bold: 'Blocked tools', text: 'If set, the agent can call any tool except those in this list.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If both lists are empty, the lists add no limit of their own. If both are set, a tool must be in the allowed list and not in the blocked list. A tool on both lists is blocked.',
    },
    {
      type: 'paragraph',
      text: 'Entries can be a bare tool name, which covers that tool on every server, or `<server slug>-<tool>`, which covers one server. The lists work together with the key\'s tool roles: a tool must be granted by a role (when the key has any) and also pass these lists. The lists can only narrow what roles grant, and a blocked tool is refused whatever a role grants. A key with no role has no risk ceiling, so only the lists apply. See the tool roles article.',
    },
    {
      type: 'paragraph',
      text: 'The lists apply to native tool calls too (the agent\'s own tools, checked by the hook script or the Python SDK) only when **Also apply tool lists to native tool calls** is on for the key. The Tools column of the key list shows "MCP proxy only" or "MCP proxy and native calls".',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Use the principle of least privilege',
      text: 'Give each agent key access only to the tools it needs. A key for a search agent shouldn\'t be able to call delete_record. This limits the blast radius if a key is compromised.',
    },
    {
      type: 'heading',
      id: 'key-display',
      level: 2,
      text: 'Copying the key after creation',
    },
    {
      type: 'paragraph',
      text: 'After you click **Create key**, a modal shows the full key. This is the only time you\'ll see it. Copy it immediately and store it securely.',
    },
    {
      type: 'paragraph',
      text: 'The modal includes:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'The full key in a monospace box with a copy button.' },
        { text: 'A warning that the key won\'t be shown again.' },
        { text: 'A usage example showing a curl command with the key as a Bearer token. Use the requests in the usage example below instead; they show the gateway\'s `/v1/mcp` endpoint.' },
        { text: 'A reminder to use agent keys from backend services only.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click **I copied, continue** to close the modal. If you lose the key, you\'ll need to create a new one.',
    },
    {
      type: 'heading',
      id: 'usage-example',
      level: 2,
      text: 'Usage example',
    },
    {
      type: 'paragraph',
      text: 'An agent authenticates with the gateway by passing its key as a Bearer token:',
    },
    {
      type: 'code',
      language: 'bash',
      code: `# List available tools
curl -X POST https://your-verifywise-host/v1/mcp \\
  -H "Authorization: Bearer sk-mcp-your-key-here" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/list",
    "params": {}
  }'

# Call a tool
curl -X POST https://your-verifywise-host/v1/mcp \\
  -H "Authorization: Bearer sk-mcp-your-key-here" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
      "name": "search",
      "arguments": {"query": "quarterly revenue"}
    }
  }'`,
    },
    {
      type: 'paragraph',
      text: '`tools/list` returns each tool as `<server slug>-<tool name>`, for example `github-search`. Use that name in `tools/call`. A plain name such as `search` works while only one server the key can reach has that tool. If two do, the call is refused with the names to choose from.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Update permission lists in your MCP client',
      text: 'Because tool names now carry the server slug, a permission list in your client (for example `mcp__verifywise__search_issues` in Claude Code) must be changed to the new name, such as `mcp__verifywise__github-search_issues`.',
    },
    {
      type: 'paragraph',
      text: 'When a call is refused because of the key\'s allowed or blocked tools or its tool roles, the gateway answers with JSON-RPC error `-32003` and a message that starts with "Tool not allowed:". A call whose arguments don\'t match the tool\'s schema gets `-32602` "Invalid arguments:". Argument checks run on every proxied call; on a monitor only key they are recorded in Activity instead of refusing the call.',
    },
    {
      type: 'heading',
      id: 'connect-mcp-client',
      level: 2,
      text: 'Connect an MCP client',
    },
    {
      type: 'paragraph',
      text: 'Any MCP client that speaks Streamable HTTP can use the gateway as its MCP server: point it at `https://your-verifywise-host/v1/mcp` and send the agent key as a Bearer token. The client sees the tools the key may use, and every call goes through the key\'s tool lists, approvals, guardrails and Activity log. The agent itself does not change.',
    },
    {
      type: 'heading',
      id: 'connect-claude-connector',
      level: 3,
      text: 'Claude (custom connector)',
    },
    {
      type: 'paragraph',
      text: 'In Claude, add a custom connector with the gateway URL. Under **Request headers**, choose `authorization` and enter `Bearer sk-mcp-your-key-here`, with the space. Claude sends the value exactly as entered. Request headers are a beta feature in Claude and, in organizations, an Owner adds the connector.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Claude connects from the cloud',
      text: 'A custom connector reaches your gateway from Anthropic\'s servers, not from your computer, so the gateway URL must be reachable from the internet. If your VerifyWise is on a private network, use the Claude Desktop setup below instead.',
    },
    {
      type: 'heading',
      id: 'connect-claude-desktop',
      level: 3,
      text: 'Claude Desktop (local bridge)',
    },
    {
      type: 'paragraph',
      text: 'If request headers are not available to you, or the gateway is only reachable from your network, run the `mcp-remote` bridge from Claude Desktop. Claude Desktop starts it as a local MCP server and it forwards every call to the gateway with your key. Add this to `claude_desktop_config.json` (Settings > Developer > Edit config), then restart Claude Desktop. It needs Node.js.',
    },
    {
      type: 'code',
      language: 'json',
      code: `{
  "mcpServers": {
    "verifywise": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "https://your-verifywise-host/v1/mcp",
        "--header", "Authorization:\${VW_AGENT_KEY}"
      ],
      "env": { "VW_AGENT_KEY": "Bearer sk-mcp-your-key-here" }
    }
  }
}`,
    },
    {
      type: 'paragraph',
      text: 'The key goes in `env` rather than in `args` so the space after Bearer is kept on every platform.',
    },
    {
      type: 'heading',
      id: 'connect-other-clients',
      level: 3,
      text: 'Other clients',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Session', text: 'The client sends `initialize` first. The gateway answers with an `Mcp-Session-Id` header; send it on later requests so the calls of one session are grouped in Activity.' },
        { bold: 'Methods', text: '`initialize`, `ping`, `tools/list` and `tools/call`. Notifications get 202 with no body.' },
        { bold: 'Server stream', text: '`GET /v1/mcp` opens a keep-alive event stream and needs the agent key, like every other request.' },
      ],
    },
    {
      type: 'heading',
      id: 'key-statuses',
      level: 2,
      text: 'Key statuses',
    },
    {
      type: 'paragraph',
      text: 'Agent keys have four possible statuses:',
    },
    {
      type: 'table',
      columns: [
        { key: 'status', label: 'Status', width: '20%' },
        { key: 'meaning', label: 'What it means', width: '80%' },
      ],
      rows: [
        { status: 'Active', meaning: 'The key is working and accepting requests.' },
        { status: 'Expired', meaning: 'The key\'s expiry date has passed. All requests are rejected.' },
        { status: 'Revoked', meaning: 'An admin manually revoked the key. All requests are rejected immediately.' },
        { status: 'Inactive', meaning: 'The key is switched off but wasn\'t revoked and hasn\'t expired. VerifyWise doesn\'t do this itself, so you\'ll rarely see it. Requests with the key are rejected.' },
      ],
    },
    {
      type: 'heading',
      id: 'revoking-a-key',
      level: 2,
      text: 'Revoking a key',
    },
    {
      type: 'paragraph',
      text: 'To revoke an active key, click the ban icon on its row. A confirmation modal appears with the warning: "All requests using this key will be rejected immediately."',
    },
    {
      type: 'paragraph',
      text: 'Revocation is instant, and the agent starts getting 401 errors on its next request. You can\'t un-revoke a key, so create a new one if you need to restore access.',
    },
    {
      type: 'heading',
      id: 'deleting-a-key',
      level: 2,
      text: 'Deleting a key',
    },
    {
      type: 'paragraph',
      text: 'Only revoked or inactive keys can be deleted. The trash icon appears for non-active keys. Deleting a key removes it from the list permanently. Audit log entries referencing this key are preserved.',
    },
    {
      type: 'heading',
      id: 'rate-limiting',
      level: 2,
      text: 'Rate limiting',
    },
    {
      type: 'paragraph',
      text: 'Each key can have a limit on tool calls per minute. A call through the MCP proxy that is over the limit is always refused with HTTP 429. The agent should back off and retry.',
    },
    {
      type: 'paragraph',
      text: 'For the agent\'s own tool calls, checked by the hook script or the Python SDK, the **Block calls over the rate limit** setting of the key decides:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'On', text: 'A call over the limit is blocked with the reason "rate limit exceeded".' },
        { bold: 'Off', text: 'The agent\'s `VW_FAIL_MODE` setting decides. By default the call runs.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The setting is on for new keys. Keys created before the update that added it have it off, so they work as before. To turn it on, click the sliders icon on the key\'s row (Enforcement settings). Both kinds of call show in Activity as "rate limited". A call that a person approved runs even when the key is over its limit. The setting has no effect on a monitor only key, which behaves as if it were off.',
    },
    {
      type: 'paragraph',
      text: 'If no rate limit is set on the key, its tool calls aren\'t throttled.',
    },
    {
      type: 'heading',
      id: 'permissions',
      level: 2,
      text: 'Permissions',
    },
    {
      type: 'paragraph',
      text: 'Creating, revoking and deleting agent keys, and changing their mode or settings, requires the Admin role. All authenticated users can view the key list (but not the key values, which are only shown once at creation).',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-overview',
          title: 'Agent Control overview',
          description: 'Understand the full gateway architecture and request flow.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-audit',
          title: 'Activity',
          description: 'See every tool call made with each agent key.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-tools',
          title: 'MCP Tools',
          description: 'View the tools that agent keys grant access to.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-tool-roles',
          title: 'MCP tool roles',
          description: 'Group tools into roles with a risk ceiling and give them to keys.',
        },
      ],
    },
  ],
};
