import type { ArticleContent } from '../../contentTypes';

export const mcpAuditContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Activity page records every tool call your AI agents make, both MCP tool calls through the gateway and native tool calls such as Bash reported by the Agent Control hook. It\'s your compliance trail for agent activity, covering what was called, who called it, whether it succeeded and how long it took. It also records changes to MCP tools and the decisions on them.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find it at **Enforce > Agent controls > Activity**.',
    },
    {
      type: 'heading',
      id: 'summary-stats',
      level: 2,
      text: 'Summary stats',
    },
    {
      type: 'paragraph',
      text: 'Four stat cards appear at the top of the page, summarizing activity for the selected time period:',
    },
    {
      type: 'table',
      columns: [
        { key: 'card', label: 'Stat card', width: '25%' },
        { key: 'description', label: 'What it shows', width: '75%' },
      ],
      rows: [
        { card: 'Total calls', description: 'Total number of tool invocations in the selected period.' },
        { card: 'Error rate', description: 'Percentage of tool calls that failed, shown as a percentage. Highlighted in red when errors exist.' },
        { card: 'Avg latency', description: 'Average round-trip time for tool calls in milliseconds.' },
        { card: 'Unique tools', description: 'Number of distinct tools that were called.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Hover over any stat card to see a tooltip with more context.',
    },
    {
      type: 'heading',
      id: 'time-period',
      level: 2,
      text: 'Time period selector',
    },
    {
      type: 'paragraph',
      text: 'A dropdown in the top-right corner controls the time window for summary stats and charts. Options are:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Last 7 days (default)' },
        { text: 'Last 14 days' },
        { text: 'Last 30 days' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Changing the period reloads the stats and charts. Your choice is kept when you leave the page and come back. The log table below always shows the most recent entries regardless of this selector.',
    },
    {
      type: 'heading',
      id: 'charts',
      level: 2,
      text: 'Charts',
    },
    {
      type: 'paragraph',
      text: 'Two bar charts appear side by side when there\'s enough data:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Top 10 tools by calls', text: 'Shows the most frequently invoked tools, ranked by total call count. Hover over a bar to see the exact number.' },
        { bold: 'Avg latency, top 10 tools', text: 'Shows average round-trip time per tool. Helps identify slow or bottlenecked tools. Values are in milliseconds.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Each chart has an info icon with a tooltip explaining what it measures. Both charts use the time period you selected.',
    },
    {
      type: 'heading',
      id: 'log-table',
      level: 2,
      text: 'Log entries',
    },
    {
      type: 'paragraph',
      text: 'Below the charts, the "Recent tool calls" section lists individual log entries. Each entry shows:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '20%' },
        { key: 'description', label: 'Description', width: '80%' },
      ],
      rows: [
        { field: 'Tool', description: 'The name of the tool that was called, in monospace font.' },
        { field: 'Status', description: 'Color-coded chip showing the outcome, one of the status values below.' },
        { field: 'Latency', description: 'Round-trip time in milliseconds.' },
        { field: 'Summary', description: 'A truncated summary of the tool\'s response (up to 500 characters). Shows a dash if no summary is available.' },
        { field: 'Agent key', description: 'The name of the agent key that made the call. Rows about a tool\'s definition show "System"; the summary names the Admin for a decision.' },
        { field: 'Time', description: 'When the call happened.' },
      ],
    },
    {
      type: 'heading',
      id: 'statuses',
      level: 3,
      text: 'Status values',
    },
    {
      type: 'paragraph',
      text: 'Each log entry has one of these statuses:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'success', text: 'The tool was called and returned a result without reporting an error.' },
        { bold: 'error', text: 'The tool call failed: the MCP server could not be reached or answered with an error, or the tool ran and reported a failure in its result (for example, an unknown record). The result summary shows the message.' },
        { bold: 'blocked', text: 'The gateway refused the call before it reached the server, for example because of a guardrail rule or because the tool is waiting for review or was rejected. The summary says why.' },
        { bold: 'rate limited', text: 'The agent key exceeded its requests-per-minute limit.' },
        { bold: 'approval required', text: 'The tool requires approval. An approval request was created.' },
        { bold: 'Approved by reviewer', text: 'A person approved a held call on the Approvals page. The summary names who approved it and the reason they gave.' },
        { bold: 'Denied by reviewer', text: 'A person denied a held call on the Approvals page. The summary names who denied it and the reason they gave.' },
        { bold: 'Would block', text: 'A monitor only agent key made the call, and an enforcing key would have been refused, for example by a guardrail, the key\'s tool lists or an unapproved tool definition. The call went through.' },
        { bold: 'Would need approval', text: 'A monitor only agent key made the call, and it would have needed approval. The call went through and no approval request was created.' },
        { bold: 'New tool', text: 'A server offered a tool that nobody has approved.' },
        { bold: 'Tool changed', text: 'A server offered a definition that differs from the approved one. The summary names what changed and whether the tool is held.' },
        { bold: 'Tool restored', text: 'A server went back to the approved definition.' },
        { bold: 'Tool approved', text: 'An Admin approved a tool definition. A server\'s first discovery writes one row per tool, marked "First approval".' },
        { bold: 'Tool rejected', text: 'An Admin rejected a tool definition.' },
        { bold: 'Tool removed', text: 'A server stopped offering a tool. The tool is switched off until the server offers it again. No notification is sent.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Open a Would block or Would need approval entry to see the rule behind it, for example "Would have been blocked by No emails". When there is no rule, the drawer names the reason the gateway recorded: the key\'s tool list, or the tool\'s own approval setting (only for calls through the MCP proxy). For a tool whose definition was not approved it says "Would have been blocked: tool definition not approved". Otherwise it says the call would have been blocked by a guardrail, or would have needed approval. Every match is also listed in the entry\'s events, labelled Would block or Would need approval, with the time it was checked.',
    },
    {
      type: 'paragraph',
      text: 'New tool, Tool changed, Tool restored, Tool approved, Tool rejected and Tool removed are not tool calls. They have no arguments, result or latency, and the stat cards and charts leave them out. To follow one up, open **MCP tools** and review the tool. A tool that was already approved when the upgrade added this check has no "Tool approved" row.',
    },
    {
      type: 'paragraph',
      text: 'If a server keeps changing a tool, the log gets at most one row a day for each state the tool goes into. The state on the MCP tools page is always current. After an Admin approves or rejects the tool, the next change is logged at once.',
    },
    {
      type: 'heading',
      id: 'filtering',
      level: 2,
      text: 'Filtering logs',
    },
    {
      type: 'paragraph',
      text: 'Two filters appear above the log entries:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Filter by tool', text: 'Text field. Type a tool name (e.g., "greet") to show only calls to that tool.' },
        { bold: 'Status', text: 'Dropdown to filter by result status: All statuses, Success, Error, Blocked, Rate limited, Approval required, Approved by reviewer, Denied by reviewer, Would block, Would need approval, New tool, Tool changed, Tool restored, Tool approved, Tool rejected or Tool removed.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Both filters work together. Changing either one resets the page to 1.',
    },
    {
      type: 'heading',
      id: 'pagination',
      level: 2,
      text: 'Pagination',
    },
    {
      type: 'paragraph',
      text: 'The log table shows 20 entries per page. At the bottom you\'ll see:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'A counter showing which entries are displayed (e.g., "Showing 1-20 of 156").' },
        { text: 'Previous and Next buttons to navigate between pages.' },
      ],
    },
    {
      type: 'heading',
      id: 'exporting',
      level: 2,
      text: 'Exporting activity',
    },
    {
      type: 'paragraph',
      text: 'Admins and Auditors see an **Export** button next to the time period selector. Choose **CSV** or **JSON** to download the activity as a file named agent-control-audit-YYYY-MM-DD. Other roles don\'t see the button.',
    },
    {
      type: 'paragraph',
      text: 'The export uses the tool and status filters you set on the log table, and includes every matching entry, oldest first, not only the current page. The time period selector doesn\'t limit it. Approval decisions ("Approved by reviewer" and "Denied by reviewer") are included too; they have no latency.',
    },
    {
      type: 'paragraph',
      text: 'Each row has the entry\'s time, agent key, tool, status, summary, the rule that decided it, latency, session and the tool call\'s arguments as stored, so values your guardrails mask stay masked. Tool results are not included. Rows about tool definitions are included. A short fingerprint identifies a version of a definition, and what the summary holds depends on the status. Tool changed names the changed fields and gives two fingerprints, the approved version and the offered one. The first reads "none" when no fingerprint of an approved version is stored. New tool, Tool approved (first approvals included) and Tool rejected give one fingerprint and no field names; approved and rejected rows also name the Admin. Tool restored and Tool removed give neither; a removed row also names the server.',
    },
    {
      type: 'paragraph',
      text: 'Two columns, seal_seq and seal_hash, tie each row to log integrity. Agent Control logs are sealed in batches about a day after they\'re written; rows with the same seal_seq belong to one sealed batch, and seal_hash is that batch\'s seal. Both are empty for rows that aren\'t sealed yet. To check an export, open **AI Gateway settings**, go to the Guardrail settings tab and click "Verify logs" under Log integrity. In an export without filters, the seal_hash of the newest sealed rows matches the latest seal hash the card shows, unless another batch has been sealed since.',
    },
    {
      type: 'heading',
      id: 'backend-api',
      level: 2,
      text: 'Backend API',
    },
    {
      type: 'paragraph',
      text: 'The audit log exposes these endpoints for programmatic access. Call them through the VerifyWise API at /api/ai-gateway, for example GET /api/ai-gateway/mcp/audit/logs, with a signed-in user\'s token. The two cleanup endpoints are called by a daily scheduled job.',
    },
    {
      type: 'table',
      columns: [
        { key: 'endpoint', label: 'Endpoint', width: '45%' },
        { key: 'description', label: 'Description', width: '55%' },
      ],
      rows: [
        { endpoint: 'GET /mcp/audit/logs', description: 'List log entries with pagination and filters (agent_key_id, tool_name, result_status, start_date, end_date).' },
        { endpoint: 'GET /mcp/audit/export', description: 'Download every matching entry, oldest first, as CSV or JSON (format=csv or format=json), with the same filters as the list. Admins and Auditors only. Includes masked arguments and seal_seq and seal_hash; never tool results.' },
        { endpoint: 'GET /mcp/audit/logs/{id}', description: 'One log entry with its arguments and events.' },
        { endpoint: 'GET /mcp/audit/agent/{agent_key_id}', description: 'Summary, per-tool counts and recent calls for one agent key.' },
        { endpoint: 'GET /mcp/audit/stats', description: 'Get summary statistics (total calls, error count, avg latency, unique tools, unique agents) for a given number of days.' },
        { endpoint: 'GET /mcp/audit/stats/by-tool', description: 'Get call count and average latency broken down by tool name.' },
        { endpoint: 'GET /mcp/audit/stats/by-agent', description: 'Get call count and average latency broken down by agent key.' },
        { endpoint: 'POST /mcp/audit/cleanup', description: 'Delete audit logs older than the retention period. Called by scheduled job.' },
        { endpoint: 'POST /mcp/audit/cleanup-approvals', description: 'Delete decided/expired approval requests older than the retention period.' },
      ],
    },
    {
      type: 'heading',
      id: 'retention',
      level: 2,
      text: 'Data retention',
    },
    {
      type: 'paragraph',
      text: 'Admins set how long audit logs are kept in Settings → Data retention, under Agent Control logs. Each organization can keep the deployment default or set its own period in whole days, from the deployment\'s minimum (7 by default) up to 3650, or 0 to keep logs indefinitely. A daily cleanup removes logs and decided or expired approval requests older than the period. Pending approvals that have not expired are kept.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Export before cleanup',
      text: 'If you need to keep audit data longer than the retention period for regulatory reasons, export it with the Export button or the API before it\'s cleaned up.',
    },
    {
      type: 'heading',
      id: 'empty-state',
      level: 2,
      text: 'Empty state',
    },
    {
      type: 'paragraph',
      text: 'If no audit logs exist yet, you\'ll see a tip explaining how to generate them: "Make tool calls through the MCP Gateway using an agent key at POST /v1/mcp with the tools/call method."',
    },
    {
      type: 'heading',
      id: 'compliance-use',
      level: 2,
      text: 'Using audit logs for compliance',
    },
    {
      type: 'paragraph',
      text: 'The audit log can help you meet record-keeping duties such as EU AI Act Article 12 (record-keeping for high-risk AI systems). Every tool invocation is recorded with:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Who made the call (agent key identity)' },
        { text: 'What was called (tool name and arguments)' },
        { text: 'When it happened (timestamp)' },
        { text: 'What happened (status, result summary, latency)' },
        { text: 'Whether it was blocked, rate-limited or required approval' },
      ],
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-agent-keys',
          title: 'Agent keys',
          description: 'The keys that identify agents in the audit trail.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-approvals',
          title: 'Approvals',
          description: 'Review pending tool execution requests logged in the audit trail.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-guardrails',
          title: 'MCP guardrails',
          description: 'Rules that generate "blocked" entries in the audit log.',
        },
      ],
    },
  ],
};
