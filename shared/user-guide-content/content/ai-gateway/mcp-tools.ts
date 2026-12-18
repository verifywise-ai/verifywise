import type { ArticleContent } from '../../contentTypes';

export const mcpToolsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The MCP tools page shows every MCP tool discovered across your registered servers. It\'s where you see what your agents can do, assign risk levels and decide which tools need human approval before execution.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find it at **Enforce > Agent controls > MCP tools**.',
    },
    {
      type: 'heading',
      id: 'tool-list',
      level: 2,
      text: 'Tool list',
    },
    {
      type: 'paragraph',
      text: 'Tools are grouped by the server they belong to. Each server section shows the server name and tool count. Each tool row displays:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Tool name', text: 'The name exposed by the MCP server (e.g., `search`, `run_query`, `get_weather`).' },
        { bold: 'Risk level badge', text: 'Color-coded: green for low, amber for medium, red for high and a separate badge for critical.' },
        { bold: 'Description', text: 'The tool\'s description as reported by the server.' },
        { bold: 'Approval', text: 'A toggle that shows whether the tool needs human sign-off before it runs. Click it to turn approval on or off.' },
      ],
    },
    {
      type: 'heading',
      id: 'filtering',
      level: 2,
      text: 'Filtering tools',
    },
    {
      type: 'paragraph',
      text: 'Two dropdown filters appear above the tool list when you have tools:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Filter by server', text: 'Show tools from a specific server or all servers.' },
        { bold: 'Filter by risk', text: 'Show tools at a specific risk level (low, medium, high, critical) or all.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Filters work together. Select both a server and a risk level to narrow down to the exact tools you want.',
    },
    {
      type: 'heading',
      id: 'risk-levels',
      level: 2,
      text: 'Risk levels',
    },
    {
      type: 'paragraph',
      text: 'Every tool has a risk level that you assign. It decides which tool roles can reach the tool: a role grants a tool only when the role\'s highest risk level is at or above the tool\'s. A tool above the ceiling of every role a key holds is refused, not sent for approval. Keys with no role have no ceiling. Use the level to decide which tools should require approval as well.',
    },
    {
      type: 'table',
      columns: [
        { key: 'level', label: 'Level', width: '15%' },
        { key: 'color', label: 'Color', width: '15%' },
        { key: 'when', label: 'When to use', width: '70%' },
      ],
      rows: [
        { level: 'Low', color: 'Green', when: 'Read-only tools that don\'t access sensitive data. Examples: search, get_weather, list_items.' },
        { level: 'Medium', color: 'Amber', when: 'Tools that modify data or access internal systems. Examples: update_record, send_email, create_ticket.' },
        { level: 'High', color: 'Red', when: 'Tools that delete data, access PII or perform irreversible actions. Examples: delete_record, drop_table, transfer_funds.' },
        { level: 'Critical', color: 'Own badge', when: 'Tools whose misuse could cause severe or irreversible harm. Only a role with a highest risk level of Critical reaches them. A tool whose stored level isn\'t one of the four counts as Critical.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'New tools default to "low" risk. Review and classify them as part of your onboarding process.',
    },
    {
      type: 'heading',
      id: 'approval-requirements',
      level: 2,
      text: 'Approval requirements',
    },
    {
      type: 'paragraph',
      text: 'When you enable "Requires approval" on a tool, each call to it through the gateway needs a person\'s approval first. An approval covers that exact call: the same arguments can be retried once approved, but different arguments need a new approval. Keys in monitor only mode skip this step and log the call as "Would need approval". The steps are:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'An agent calls the tool through the gateway.' },
        { text: 'The gateway creates an approval request and returns an error to the agent with the approval ID and a poll endpoint.' },
        { text: 'The approval request appears on the **Approvals** page.' },
        { text: 'An admin approves or denies the request.' },
        { text: 'The agent polls the status endpoint and retries the call once approved.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'You can toggle approval on and off directly from the tool list, or change it from the edit modal.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'High-risk tools without approval',
      text: 'If you mark a tool as high risk but don\'t enable approval, the edit modal shows a warning. Enable approval for high-risk tools so a person reviews each call.',
    },
    {
      type: 'heading',
      id: 'editing-tools',
      level: 2,
      text: 'Editing tool settings',
    },
    {
      type: 'paragraph',
      text: 'Click any tool row or the pencil icon to open the edit modal. The modal shows:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Tool info box', text: 'Read-only section showing the tool name, description and which server it belongs to.' },
        { bold: 'Risk level', text: 'Dropdown to select low, medium, high or critical.' },
        { bold: 'Requires approval', text: 'Toggle with a description: "When enabled, tool invocations must be approved before execution."' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click **Save changes** to apply. Changes take effect immediately for the next tool call.',
    },
    {
      type: 'heading',
      id: 'how-tools-are-discovered',
      level: 2,
      text: 'How tools are discovered',
    },
    {
      type: 'paragraph',
      text: 'Tools appear in the catalog after the gateway runs tool discovery on a registered server. Discovery runs when you create a server, change its address or credentials, or switch it on. Admins can also run it with the **Discover tools** button on the MCP Servers page. Discovery calls the server\'s `tools/list` MCP method and stores each tool with its name, description and input schema.',
    },
    {
      type: 'paragraph',
      text: 'You can\'t manually add tools. They always come from a server\'s discovery response. If a server stops offering a tool, the tool is deactivated on the next discovery. Its risk level and approval settings are kept, so they apply again if the tool comes back. Tools a server stops offering are hidden from this page until it offers them again. Tools from a disabled server are hidden from agents, but this page still lists them.',
    },
    {
      type: 'heading',
      id: 'tool-input-schema',
      level: 2,
      text: 'Tool input schema',
    },
    {
      type: 'paragraph',
      text: 'Each tool can have a JSON Schema describing its expected input. This schema is stored during discovery and returned to agents in `tools/list` responses. The gateway doesn\'t validate inputs against the schema, but agents use it to construct correct tool calls.',
    },
    {
      type: 'heading',
      id: 'empty-state',
      level: 2,
      text: 'Empty state',
    },
    {
      type: 'paragraph',
      text: 'If no tools have been discovered yet, the page says so and shows two tips:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Manage tool risk levels', text: 'Each discovered tool can be assigned a risk level (low, medium, high, critical), and high-risk tools can require approval before execution.' },
        { bold: 'Approval workflows', text: 'Require approval on sensitive tools so a person reviews them before the agent runs them.' },
      ],
    },
    {
      type: 'heading',
      id: 'permissions',
      level: 2,
      text: 'Permissions',
    },
    {
      type: 'paragraph',
      text: 'Viewing the tool catalog is available to all authenticated users. Changing risk levels and approval settings requires the Admin role.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-servers',
          title: 'MCP servers',
          description: 'Register servers that expose tools to the gateway.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-approvals',
          title: 'Approvals',
          description: 'Review and decide on pending tool execution requests.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-guardrails',
          title: 'MCP guardrails',
          description: 'Configure input scanning rules that apply to tool calls.',
        },
      ],
    },
  ],
};
