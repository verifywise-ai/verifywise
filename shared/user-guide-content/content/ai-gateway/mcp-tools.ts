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
        { bold: 'State', text: 'A tool that needs your attention shows "New", "Changed", "Changed, running" or "Rejected" next to its name. A tool an Admin approved shows nothing. "Accepted at upgrade" means the tool was already in use when definition checks were turned on.' },
        { bold: 'Risk level badge', text: 'Color-coded: green for low, amber for medium, red for high and a separate badge for critical.' },
        { bold: 'Description', text: 'The approved description. A tool that was never approved shows a dash.' },
        { bold: 'Approval', text: 'A toggle that shows whether the tool needs human sign-off before it runs. Click it to turn approval on or off.' },
      ],
    },
    {
      type: 'heading',
      id: 'review-changed-tools',
      level: 2,
      text: 'Review a changed tool',
    },
    {
      type: 'paragraph',
      text: 'An MCP server can change what a tool says it does, change its parameters or add a tool. The gateway notices this and waits for an Admin to decide. When something waits, the page shows a banner such as "3 tools need review". Click **Review** to list only those tools, and **Show all** to go back.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click the state next to the tool name, for example "Changed".' },
        { text: 'Compare **Approved** with **Offered**. Changed parts are labelled. A new tool has one column, because there is nothing to compare it with.' },
        { text: 'Read the parameters too. Click **Show raw schema** to see the full text.' },
        { text: 'For a new tool, set the **Risk level** and **Requires approval**.' },
        { text: 'Click **Approve** or **Reject**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Characters that are normally invisible in the server\'s text are shown as a code such as <U+200B>. Sometimes the screen warns that the definition differs in a way it cannot show. The two versions can then look identical, raw text included. This happens with number formatting, for example 1 and 1.0. Approve only if you trust the server. Otherwise click **Reject**.',
    },
    {
      type: 'paragraph',
      text: 'If the server changes the tool again while you are reading, your decision is not saved. The page reloads and asks you to review it again.',
    },
    {
      type: 'heading',
      id: 'review-states',
      level: 3,
      text: 'What each state means',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'New', text: 'Nobody has approved this tool yet. Agents cannot see or call it.' },
        { bold: 'Changed', text: 'The server now offers something else than you approved. Agents cannot see or call it.' },
        { bold: 'Changed, running', text: 'The server is set to alert. Agents keep getting the approved description and parameters until you decide.' },
        { bold: 'Rejected', text: 'An Admin rejected what the server offers. Agents cannot see or call it. **Approve anyway** undoes this.' },
        { bold: 'Accepted at upgrade', text: 'The tool was already in use when definition checks were turned on, and nobody reviewed its definition. Agents can use it as before.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'A rejection stays with that definition. If the server goes back to the approved one, the tool runs again. After a rejection, every later change holds the tool until you approve one, also on a server set to alert.',
    },
    {
      type: 'paragraph',
      text: 'An agent that calls a held tool gets the error "Tool not available: its definition is waiting for review", or "Tool not available: its definition was rejected". Keys in monitor only mode can still use a tool that was approved before, on the approved definition, and the log records that it would have been blocked. They cannot use a tool that was never approved.',
    },
    {
      type: 'paragraph',
      text: 'When you approve a changed tool, every call approval for it that is pending, or approved and not yet expired, ends. The agent has to ask again.',
    },
    {
      type: 'heading',
      id: 'approve-all',
      level: 3,
      text: 'Approve several tools at once',
    },
    {
      type: 'paragraph',
      text: 'Pick a server in **Filter by server**. If more than one of its tools needs review, an **Approve all** button appears in the banner. It lists every tool with its state before you confirm. Rejected tools are not included. Each tool keeps its risk level and approval setting.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'What the review cannot see',
      text: 'The check compares what a server says about a tool. A server that behaves differently while saying the same thing is not detected. A change shows up at the next check, usually within 10 minutes and later if the server cannot be reached. Only tools that agents call through the gateway are covered.',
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
      text: 'Discovery asks a registered server for its list of tools. It runs when an Admin adds or approves a server, changes its address or credentials, or switches it on. Admins can also run it with the **Discover tools** button on the MCP servers page. After that the gateway checks every 10 minutes each approved, active server whose tools have had a first approval.',
    },
    {
      type: 'paragraph',
      text: 'The first discovery an Admin runs that finds tools on a server approves them as they are. After that, new and changed tools wait for review. The regular check never gives that first approval.',
    },
    {
      type: 'paragraph',
      text: 'The gateway compares the name, title, description, parameters, output schema and annotations of each tool. Icons and the order of tools are ignored.',
    },
    {
      type: 'paragraph',
      text: 'You can\'t add tools by hand. If a server stops offering a tool, the tool is deactivated and hidden from this page. Its risk level and approval settings are kept, so they apply again if the tool comes back. Tools from a disabled server are hidden from agents, but this page still lists them.',
    },
    {
      type: 'heading',
      id: 'tool-input-schema',
      level: 2,
      text: 'Tool input schema',
    },
    {
      type: 'paragraph',
      text: 'Each tool can have a JSON Schema describing its input. Agents get the approved schema in `tools/list` responses, and the gateway checks the arguments of each call against it.',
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
      text: 'Viewing the tool catalog is available to all authenticated users. Reviewing tools, changing risk levels and changing approval settings requires the Admin role. Other users see the states but not the compared text.',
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
