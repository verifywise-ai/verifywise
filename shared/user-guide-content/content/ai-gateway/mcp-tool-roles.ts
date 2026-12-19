import type { ArticleContent } from '../../contentTypes';

export const mcpToolRolesContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'A tool role is a reusable set of tools with a highest risk level. You give roles to agent keys, so every key that holds a role can call the tools it covers and nothing above its risk level. Roles are for agent keys, not for people: the gateway sees the key behind a call, not the person who started the agent.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find them at **Enforce > Agent controls > Tool roles**. All signed-in users can see the roles. Creating, editing and deleting a role requires the Admin role.',
    },
    {
      type: 'heading',
      id: 'creating-a-role',
      level: 2,
      text: 'Creating a tool role',
    },
    {
      type: 'paragraph',
      text: 'Click **Add tool role**. The form has these fields:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '25%' },
        { key: 'required', label: 'Required', width: '12%' },
        { key: 'description', label: 'Description', width: '63%' },
      ],
      rows: [
        { field: 'Name', required: 'Yes', description: 'A name that\'s unique in your organization (e.g., "Support reader").' },
        { field: 'Description', required: 'No', description: 'What the role is for.' },
        { field: 'Highest risk level', required: 'Yes', description: 'Low, Medium, High or Critical. The role grants only tools at this level or below.' },
        { field: 'Servers', required: 'No', description: 'The MCP servers the role reaches. Leave empty for every server.' },
        { field: 'Tools', required: 'No', description: 'Comma-separated tool names. A bare name (`search`) applies on every server the role reaches. A name with the server slug in front (`github-list_issues`) targets one server. A `*` at the end matches a prefix, and it matches prefixed names too: `search-*` also matches every tool on a server whose slug is `search`. Check role and key lists after you add or rename a server. Leave empty to cover every tool on those servers.' },
      ],
    },
    {
      type: 'heading',
      id: 'how-roles-work',
      level: 2,
      text: 'How roles are applied',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Any role grants', text: 'A key can hold several roles. A tool is granted when at least one of them covers its server, matches its name and has a highest risk level at or above the tool\'s.' },
        { bold: 'Key lists only narrow', text: 'The key\'s own allowed tools, blocked tools and allowed servers apply on top of its roles. They can take tools away but never add any.' },
        { bold: 'Blocked always wins', text: 'A tool on the key\'s blocked list is refused, whatever its roles grant.' },
        { bold: 'No role, no ceiling', text: 'A key with no role has no risk ceiling. Its own lists decide, as they did before roles existed.' },
        { bold: 'Above the ceiling is blocked', text: 'A tool above a role\'s highest risk level is refused. It isn\'t sent for approval. A tool flagged "Requires approval" goes to approval once a role grants it.' },
        { bold: 'Unknown risk counts as Critical', text: 'A tool whose stored risk level is not one of the four levels is treated as Critical.' },
        { bold: 'New tools start at Low', text: 'A tool the gateway discovers gets risk level Low until an Admin changes it. A role with no server list reaches the Low tools of every server, including a server approved later, so set risk levels when you approve a server.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The tool list an agent receives and the calls the gateway accepts use the same check. A tool that is left out of the list is also refused when called.',
    },
    {
      type: 'heading',
      id: 'assigning-roles',
      level: 2,
      text: 'Giving roles to an agent key',
    },
    {
      type: 'paragraph',
      text: 'Pick one or more roles in the **Tool roles** field when you create an agent key, or later in its enforcement settings. The Tool roles column on the key list shows what each key holds. Other Admins get a notification when a role is created, changed or deleted, and a change to a key\'s roles is named in the notification about the key.',
    },
    {
      type: 'paragraph',
      text: 'If you delete a role, the delete window lists the agent keys that lose it. A key left with no role has no risk ceiling again.',
    },
    {
      type: 'heading',
      id: 'refusals',
      level: 2,
      text: 'What the agent sees',
    },
    {
      type: 'paragraph',
      text: 'On a key in Enforce mode, a tool that no role grants, or that the key\'s own lists refuse, is left out of the tool list. If the agent calls it anyway, the gateway answers with JSON-RPC error `-32003` and a message that starts with "Tool not allowed:" and gives the reason. The refusal is recorded in Activity as blocked.',
    },
    {
      type: 'paragraph',
      text: 'On a key in Monitor only mode, the agent sees every tool and the call goes through. Activity records a "Would have been blocked" entry: "by this key\'s tool roles" when a role would have refused it, or "by this key\'s tool list" when the key\'s own lists would have.',
    },
    {
      type: 'heading',
      id: 'tool-names',
      level: 2,
      text: 'Tool names',
    },
    {
      type: 'paragraph',
      text: 'The gateway lists each tool as `<server slug>-<tool name>`, for example `github-search_issues`. This keeps two servers that offer a tool with the same name apart. Names longer than 64 characters are cut to the first 55 characters plus an underscore and 8 characters taken from a hash of the full name. The agent uses the name it is shown. In role and key tool lists, write the full prefixed name: the shortened form does not match there.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Bare names work', text: 'A call that uses the plain tool name is accepted when exactly one server the key can reach has that tool.' },
        { bold: 'Two servers, one name', text: 'When several reachable servers have the tool, the call is refused with an error that lists the prefixed names to choose from.' },
        { bold: 'Not found', text: 'A name that no server has, or that several servers have but the key can reach none of, is refused with "Invalid params". Activity shows "Tool not found".' },
        { bold: 'Not allowed', text: 'When exactly one server has the tool and the key can\'t reach it, the call gets "Tool not allowed". Called by its plain name, the message gives only that name. Called by its prefixed name, it also gives the reason. Activity always records the reason.' },
        { bold: 'Records keep the plain name', text: 'Activity, approvals, rate limits, guardrail scans and the call to the server all use the plain tool name together with the server. Existing records and key lists remain valid.' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Update permission lists in your MCP client',
      text: 'Tool names that clients see now carry the server slug. A client-side permission list such as `mcp__verifywise__search_issues` in Claude Code must use the new name (for example `mcp__verifywise__github-search_issues`) or it no longer matches.',
    },
    {
      type: 'heading',
      id: 'argument-checks',
      level: 2,
      text: 'Argument checks',
    },
    {
      type: 'paragraph',
      text: 'Every call that goes through the proxy is checked against the input schema the tool\'s server published, before approval, guardrails and the call itself. A call that does not match is refused with JSON-RPC error `-32602` and a message that starts with "Invalid arguments:" and names the first field that failed. The message never contains the values the agent sent.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Monitor only keys', text: 'The call goes through and Activity records "Would have been blocked: arguments did not match the tool\'s schema".' },
        { bold: 'Limits', text: 'The gateway refuses arguments over 1 MiB or nested deeper than 64 levels before the schema check starts. The schema check runs in a separate worker process and has 2 seconds. A check that runs out of time, or a schema and arguments that recurse too deeply to check, also refuse the call. After a check for a tool runs out of time, calls to that tool are refused at once for 30 seconds.' },
        { bold: 'No free worker', text: 'A check that can\'t get a free worker within 10 seconds is refused with JSON-RPC error `-32603` and "Argument check unavailable, try again later". The agent can retry. One organization can use all but one of the workers at a time, so other organizations\' calls still find one.' },
        { bold: 'Schemas that can\'t be used', text: 'A tool with no schema, or one the gateway can\'t use, is not checked.' },
        { bold: 'No remote lookups', text: 'The gateway never fetches a schema reference from another address.' },
      ],
    },
    {
      type: 'heading',
      id: 'risk-and-submissions',
      level: 2,
      text: 'Risk levels and new servers',
    },
    {
      type: 'paragraph',
      text: 'Admins set each tool\'s risk level, now including Critical, on the **MCP tools** page. The level decides which roles can reach the tool. Editors can submit an MCP server for review and Admins approve or reject it; see the MCP servers article.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-agent-keys',
          title: 'MCP agent keys',
          description: 'Give roles to keys and narrow them with allowed and blocked tools.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-tools',
          title: 'MCP tool catalog',
          description: 'Set the risk level that roles are checked against.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-servers',
          title: 'MCP servers',
          description: 'Submit, approve and register servers.',
        },
      ],
    },
  ],
};
