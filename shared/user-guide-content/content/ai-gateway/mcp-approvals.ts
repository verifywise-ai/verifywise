import type { ArticleContent } from '../../contentTypes';

export const mcpApprovalsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Approvals page is where you review and decide on tool execution requests that need human sign-off. When a tool is marked as "requires approval" in MCP tools, or a guardrail rule requires approval for a native tool call, the call pauses here until an admin approves or denies it. Calls from a monitor only agent key never pause.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find it at **Enforce > Agent controls > Approvals**.',
    },
    {
      type: 'heading',
      id: 'tabs',
      level: 2,
      text: 'Tabs',
    },
    {
      type: 'paragraph',
      text: 'The page has two tabs:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Pending', text: 'Shows approval requests waiting for a decision. The tab label includes a count when requests are queued (e.g., "Pending (3)").' },
        { bold: 'History', text: 'Shows previously approved and denied requests.' },
      ],
    },
    {
      type: 'heading',
      id: 'pending-requests',
      level: 2,
      text: 'Pending requests',
    },
    {
      type: 'paragraph',
      text: 'Each pending request card shows:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '25%' },
        { key: 'description', label: 'Description', width: '75%' },
      ],
      rows: [
        { field: 'Tool name', description: 'The tool the agent wants to call, in monospace font.' },
        { field: 'Status chip', description: 'Shows "pending" with a color-coded background.' },
        { field: 'Time remaining', description: 'Countdown showing how long until the request expires (e.g., "45m remaining" or "2h 15m remaining"). Shows "Expired" if the window has passed.' },
        { field: 'Agent', description: 'The name of the agent key that made the request.' },
        { field: 'Requested', description: 'Timestamp of when the request was created.' },
        { field: 'Arguments', description: 'A preview of the tool arguments in JSON format (truncated to 200 characters). Only shown if arguments were provided. Values matched by a Mask guardrail rule are shown masked. If they cannot be masked, no request is created and the call is blocked.' },
      ],
    },
    {
      type: 'heading',
      id: 'approving-denying',
      level: 2,
      text: 'Approving or denying a request',
    },
    {
      type: 'paragraph',
      text: 'Each pending request has two action buttons on the right:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Approve', text: '(green button) Allows the agent to proceed with the tool call.' },
        { bold: 'Deny', text: '(red outlined button) Blocks the tool call. The agent will receive an error.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Clicking either button opens a confirmation modal where you can optionally add a reason for your decision. The reason is stored and visible in the history tab.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Approve** or **Deny** on a pending request.' },
        { text: 'In the confirmation modal, optionally type a reason (e.g., "Verified the query is safe" or "Agent shouldn\'t access production data").' },
        { text: 'Click the confirm button to submit your decision.' },
        { text: 'The request disappears from the Pending tab and appears in History.' },
      ],
    },
    {
      type: 'heading',
      id: 'expiration',
      level: 2,
      text: 'Request expiration',
    },
    {
      type: 'paragraph',
      text: 'Each approval request has an expiration window. If no one approves or denies it in time, the request expires: the status endpoint reports "expired" and the Pending tab marks it "Expired".',
    },
    {
      type: 'paragraph',
      text: 'The window is set for the whole deployment with the AI Gateway\'s `mcp_approval_expiry_seconds` setting (default 900 seconds, 15 minutes). A daily job deletes expired requests once they are older than your Agent Control log retention period.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Duplicate prevention',
      text: 'If an agent retries a tool call that already has a pending approval request, the gateway reuses the existing request instead of creating a new one. This prevents duplicate requests from piling up.',
    },
    {
      type: 'heading',
      id: 'history',
      level: 2,
      text: 'Decision history',
    },
    {
      type: 'paragraph',
      text: 'The History tab shows decided requests (approved and denied) in a table, newest decision first. Each row shows the tool, a status chip ("approved" or "denied"), the agent key, a preview of the arguments, who decided and when, and the reason entered at decision time, if any. Each decision is also logged in Activity as "Approved by reviewer" or "Denied by reviewer", with who decided and the reason,. These entries are not counted in the Activity stats. Expired requests stay in the Pending tab, marked "Expired", and do not appear in History.',
    },
    {
      type: 'paragraph',
      text: 'The History tab shows the 50 most recent decisions.',
    },
    {
      type: 'heading',
      id: 'how-agents-interact',
      level: 2,
      text: 'How agents interact with approvals',
    },
    {
      type: 'paragraph',
      text: 'When an agent calls a tool that requires approval, here\'s what happens from the agent\'s perspective:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'The agent sends a `tools/call` request to `POST /v1/mcp`.' },
        { text: 'The gateway returns a JSON-RPC error with code `-32001` and a data payload containing the `approval_id`, `poll_endpoint` and `expires_at`.' },
        { text: 'The agent polls `GET /v1/mcp/approvals/{approval_id}/status` periodically to check if the request was approved.' },
        { text: 'Once the status is "approved", the agent retries the original `tools/call` request.' },
        { text: 'If the status is "denied" or "expired", the agent handles the rejection.' },
      ],
    },
    {
      type: 'code',
      language: 'json',
      code: `// Error response when approval is required
{
  "jsonrpc": "2.0",
  "id": 1,
  "error": {
    "code": -32001,
    "message": "Tool requires approval",
    "data": {
      "approval_id": 42,
      "poll_endpoint": "/v1/mcp/approvals/42/status",
      "expires_at": "2026-04-20T15:30:00+00:00"
    }
  }
}`,
    },
    {
      type: 'heading',
      id: 'empty-states',
      level: 2,
      text: 'Empty states',
    },
    {
      type: 'paragraph',
      text: 'When there are no pending approvals, the page shows: "No pending approvals" with a tip explaining how to trigger them (mark a tool as "requires approval" in the Tool Catalog, then call it with an agent key).',
    },
    {
      type: 'paragraph',
      text: 'When there\'s no history yet, the message is: "No approval history yet. Approved or denied requests will appear here."',
    },
    {
      type: 'heading',
      id: 'permissions',
      level: 2,
      text: 'Permissions',
    },
    {
      type: 'paragraph',
      text: 'Any signed-in user can view pending requests and history. Only users with the Admin role can approve or deny; other users see the buttons, but their decision is not saved.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-tools',
          title: 'MCP Tools',
          description: 'Enable approval requirements on specific tools.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-audit',
          title: 'Activity',
          description: 'See approval_required entries in the audit trail.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-overview',
          title: 'Agent Control overview',
          description: 'Understand the full request flow including the approval step.',
        },
      ],
    },
  ],
};
