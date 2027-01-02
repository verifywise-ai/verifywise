import type { ArticleContent } from '../../contentTypes';

export const mcpServersContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Servers page is where you register the backend MCP servers that your agents call through the gateway. Each server exposes one or more tools (database queries, search, file operations and so on) that agents can discover and invoke.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find it at **Enforce > Agent controls > MCP servers**.',
    },
    {
      type: 'heading',
      id: 'server-list',
      level: 2,
      text: 'Server list',
    },
    {
      type: 'paragraph',
      text: 'The main view shows all registered servers as a list. Each row displays:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Name', text: 'The display name you gave the server.' },
        { bold: 'Health', text: 'A color-coded chip: green for "Healthy", red for "Unhealthy" or blue for "Unknown".' },
        { bold: 'Tools', text: 'How many tools the server offers, linking to them. Tools the server no longer offers aren\'t counted. New and changed tools show as a link such as "2 to review". Under the count you see "Tools checked" with the time of the last successful check, or "Never checked". "Run Discover tools to approve this server\'s tools" means no tool has been approved yet.' },
        { bold: 'Alert only', text: 'A label on servers where a changed tool keeps running until you review it.' },
        { bold: 'Endpoint', text: 'The server\'s address, with the auth type ("no auth", "bearer", "api_key", "OAuth" or "AWS IAM") and the slug (e.g., /my-server) underneath.' },
        { bold: 'Added', text: 'The user who registered the server and the date.' },
        { bold: 'Active', text: 'A toggle to switch the server on or off.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click any row to open the edit modal. Use the toggle on the right to enable or disable a server without deleting it.',
    },
    {
      type: 'heading',
      id: 'adding-a-server',
      level: 2,
      text: 'Adding a server',
    },
    {
      type: 'paragraph',
      text: 'Click **Add server** in the top-right corner. The modal has these fields:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '25%' },
        { key: 'required', label: 'Required', width: '12%' },
        { key: 'description', label: 'Description', width: '63%' },
      ],
      rows: [
        { field: 'Server name', required: 'Yes', description: 'A human-readable name (e.g., "Production Search Server").' },
        { field: 'Slug', required: 'Yes', description: 'Auto-generated from the name. Lowercase letters, digits and hyphens only. Must start with a letter or digit. It\'s the prefix of the tool names agents see (`<slug>-<tool>`). An Admin can change it while editing, but not while a tool role or agent key list names a tool of this server as `<slug>-<tool>`; update those lists first.' },
        { field: 'URL', required: 'Yes', description: 'The full address of the MCP server (e.g., https://mcp-server.example.com). It must start with http or https and can\'t contain a username or password. Cloud metadata addresses (169.254.169.254), link-local addresses (169.254.x.x and fe80::) and 0.0.0.0 are blocked. Private network addresses are allowed unless your deployment blocks them, as hosted VerifyWise does.' },
        { field: 'Description', required: 'No', description: 'A short note about what this server does (e.g., "Exposes search and retrieval tools").' },
        { field: 'Authentication', required: 'No', description: 'How the gateway authenticates with this server. Options: None (default), Bearer token, API key, OAuth (client credentials) or AWS IAM.' },
        { field: 'When a tool changes', required: 'No', description: 'Admins only. "Hold the tool until it is approved" (default) or "Alert and keep the approved version".' },
      ],
    },
    {
      type: 'heading',
      id: 'authentication-options',
      level: 3,
      text: 'Authentication options',
    },
    {
      type: 'paragraph',
      text: 'The gateway supports five authentication methods when connecting to your backend MCP servers. The gateway connects over Streamable HTTP and uses tools only (not resources or prompts).',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'None', text: 'No authentication header is sent. Use this for servers on a private network or behind a VPN.' },
        { bold: 'Bearer token', text: 'The gateway sends an `Authorization: Bearer <token>` header with each request. Enter the token in the modal.' },
        { bold: 'API key', text: 'The gateway sends a custom header with an API key value. You choose the header name (defaults to `X-API-Key`) and enter the key value.' },
        { bold: 'OAuth (client credentials)', text: 'The gateway requests an access token with your client ID and secret, then sends it as a bearer token. See "Connecting an OAuth server" below.' },
        { bold: 'AWS IAM', text: 'The gateway signs in to AWS with an IAM user\'s access keys to get a token. See "Connecting the AWS MCP Server" below.' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Auth credentials are stored encrypted',
      text: 'Bearer tokens, API keys, client secrets and AWS secret access keys are encrypted at rest and only decrypted when the gateway contacts the server. After saving, Admins see only a masked hint of the credential, never the full value.',
    },
    {
      type: 'heading',
      id: 'connecting-oauth-server',
      level: 3,
      text: 'Connecting an OAuth server',
    },
    {
      type: 'paragraph',
      text: 'Choose **OAuth (client credentials)** when the server wants an access token from a client ID and secret. Fill in these fields:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Client ID and Client secret', text: 'The credentials your identity provider gave you for this server.' },
        { bold: 'Scope (optional)', text: 'The scope to request, if the provider needs one.' },
        { bold: 'Token URL', text: 'Where the gateway requests tokens. Leave it blank and the gateway looks it up from the server address when you finish typing it. You can also click **Find token URL**. If nothing is found, enter the URL yourself.' },
        { bold: 'Advanced', text: 'Client authentication (**Basic (header)** or **In request body**) and an optional resource value. The default is a Basic header.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Check a found token URL before you save. The gateway sends your client secret to that address. The token URL must pass the same address checks as the server URL.',
    },
    {
      type: 'heading',
      id: 'connecting-aws-mcp-server',
      level: 3,
      text: 'Connecting the AWS MCP Server',
    },
    {
      type: 'paragraph',
      text: 'The AWS MCP Server doesn\'t accept a static key, so use **AWS IAM**. Before you start, create an IAM user with long-term access keys and attach the AWS managed policy `AWSMCPSignInOAuthAccessPolicy`. It grants `signin:CreateOAuth2Token`.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Add server** and enter a name.' },
        { text: 'Enter the server address, for example `https://aws-mcp.us-east-1.api.aws/mcp`.' },
        { text: 'Set Authentication to **AWS IAM**.' },
        { text: 'Enter the Region (for example `us-east-1`), the Access key ID and the Secret access key.' },
        { text: 'Click **Add server**. The gateway requests a token and lists the server\'s tools.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Tool calls run with the permissions of that IAM user, so give it only what your agents need. The gateway renews the token before it expires. Tokens last up to an hour. Temporary credentials and role assumption aren\'t supported.',
    },
    {
      type: 'paragraph',
      text: 'If the gateway can\'t get a token, the server shows as Unhealthy. Hover over the chip to see the reason, such as a rejected client secret or an IAM user missing the policy. Agents calling the server get a generic internal error until you fix it.',
    },
    {
      type: 'heading',
      id: 'submitting-a-server',
      level: 2,
      text: 'Submitting a server for review',
    },
    {
      type: 'paragraph',
      text: 'Editors see **Submit server** instead of Add server. The form is the same, credentials included. A submitted server shows a "Pending review" chip. It isn\'t checked for tools, listed to agents or callable until an Admin approves it.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Approve', text: 'An Admin approves a pending or rejected server. It then goes through tool discovery like a newly added server.' },
        { bold: 'Reject', text: 'An Admin rejects a pending server, with optional notes that show in a tooltip when you hover over the Rejected chip. Rejecting an approved server takes its tools out of use at once. A rejected server can be approved again.' },
        { bold: 'Withdraw', text: 'The person who submitted a server can withdraw it while it is pending review. Withdrawing deletes the submission. A rejected submission stays until an Admin deletes it.' },
        { bold: 'Who sees what', text: 'Admins see every server and can filter by status. Other roles see approved servers and their own submissions.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Servers an Admin adds directly are approved at once, and servers that existed before approval was added remain approved. Other Admins get a notification when a server is submitted, approved, rejected or withdrawn.',
    },
    {
      type: 'heading',
      id: 'editing-a-server',
      level: 2,
      text: 'Editing a server',
    },
    {
      type: 'paragraph',
      text: 'Click a server row or the pencil icon to open the edit modal. You can change the name, slug, address, description and authentication. Changing the slug changes the tool names agents see, so the gateway refuses the change while a tool role or an agent key\'s tool list still names a tool of this server with the old slug. Update those lists first.',
    },
    {
      type: 'paragraph',
      text: 'To update auth credentials, select the auth type and enter new values. Leave the secret field blank to keep the existing one. If you switch to a different auth type, enter the new credentials.',
    },
    {
      type: 'heading',
      id: 'when-a-tool-changes',
      level: 2,
      text: 'Choose what happens when a tool changes',
    },
    {
      type: 'paragraph',
      text: 'Open a server and set **When a tool changes**.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Hold the tool until it is approved', text: 'The default. Agents cannot call a changed tool until an Admin approves it.' },
        { bold: 'Alert and keep the approved version', text: 'Agents keep getting the approved description and parameters. Calls still go to the server as it is now, so the server may already do something else.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'New tools always wait for approval, with either choice. After you reject a change, the tool is held on every later change until you approve one.',
    },
    {
      type: 'paragraph',
      text: 'A server an Editor submits starts on hold. Only an Admin can change the setting, and the other Admins get an email when it changes.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'After the upgrade to tool review',
      text: 'Every existing server is set to hold. Tools it already had are approved as they were, so they keep working, and no one is named as approver. If a tool\'s description or parameters no longer match, the tool is held. A server with no tools yet has nothing approved: run **Discover tools** once.',
    },
    {
      type: 'heading',
      id: 'change-notices',
      level: 3,
      text: 'Notices about changed tools',
    },
    {
      type: 'paragraph',
      text: 'When a server offers new or changed tools, Admins get a notification and an email that names up to 10 of them, with a **Review tools** button. The Admin who ran the discovery sees the result on screen and gets no notice.',
    },
    {
      type: 'paragraph',
      text: 'A change is announced once. After a notice about a server, the next one waits 24 hours, unless an Admin has decided on every new and changed tool there. A notice about a discovery that an Admin started does not start this wait.',
    },
    {
      type: 'heading',
      id: 'enabling-disabling',
      level: 2,
      text: 'Enabling and disabling servers',
    },
    {
      type: 'paragraph',
      text: 'Each server has an active/inactive toggle. When you disable a server:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Its tools stop appearing in `tools/list` responses to agents.' },
        { text: 'Any `tools/call` requests targeting its tools are rejected.' },
        { text: 'The server\'s configuration is preserved. Toggle it back on at any time.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The admin MCP Tools page still lists tools from a disabled server. This helps during maintenance windows, or when you need to quickly cut off access to a server without deleting it. Switching a server back on runs tool discovery again.',
    },
    {
      type: 'heading',
      id: 'server-health',
      level: 2,
      text: 'Server health',
    },
    {
      type: 'paragraph',
      text: 'The health chip next to the server name shows the result of the last tool discovery, including the regular check. It has one of three states:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Healthy', text: '(green) The last tool discovery succeeded.' },
        { bold: 'Unhealthy', text: '(red) The last tool discovery failed. Hover over the chip to see why.' },
        { bold: 'Unknown', text: '(blue) No tool discovery has run yet.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Health changes when tool discovery runs. For OAuth and AWS IAM servers it also changes when a tool call can or can\'t get a token. Unhealthy servers aren\'t bypassed, so requests to them are still attempted and will likely fail. You can disable an unhealthy server manually.',
    },
    {
      type: 'heading',
      id: 'tool-discovery',
      level: 2,
      text: 'Tool discovery',
    },
    {
      type: 'paragraph',
      text: 'The gateway discovers a server\'s tools by connecting to it, listing its tools and storing them in the tool catalog. Discovery runs while you save, in these cases:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'You create a server.' },
        { text: 'You approve a submitted server.' },
        { text: 'You edit a server\'s address, authentication type or credentials.' },
        { text: 'You switch a server on.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Discovery during save has a 10-second limit. The server is always saved, even if discovery fails.',
    },
    {
      type: 'paragraph',
      text: 'Admins can also click **Discover tools** on a server to run discovery again. This has a 25-second limit. If the tools can\'t be saved in time, nothing is stored and you can try again. The message afterwards says how many tools need review.',
    },
    {
      type: 'paragraph',
      text: 'Each run shows its result: how many tools were found, that the server offered no tools, or the reason it failed.',
    },
    {
      type: 'paragraph',
      text: 'If a server stops offering a tool, the tool is deactivated on the next discovery. Its risk level and approval settings are kept, so they apply again if the tool comes back.',
    },
    {
      type: 'paragraph',
      text: 'The gateway also checks every approved, active server every 10 minutes, once an Admin\'s discovery has succeeded for it (or it had tools before the upgrade). If a check fails, tool states stay as they were and the server shows as Unhealthy. Addresses under example domains such as example.com are not checked.',
    },
    {
      type: 'paragraph',
      text: 'Discovery fails, and the tools stay as they were, if the server\'s tool list is larger than 5 MB, has more than 1000 tools or has a tool definition larger than 256 KB. If a server suddenly lists no tools, the regular check also leaves its tools as they are until an Admin runs **Discover tools**.',
    },
    {
      type: 'heading',
      id: 'deleting-a-server',
      level: 2,
      text: 'Deleting a server',
    },
    {
      type: 'paragraph',
      text: 'Click the trash icon on a server row to open the delete confirmation modal. Deleting a server:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Permanently removes the server and all its registered tools from the catalog.' },
        { text: 'Agents referencing those tools will receive errors on their next call.' },
        { text: 'Existing audit log entries for tools from this server are preserved.' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'This can\'t be undone',
      text: 'Deleting a server removes it permanently. If you just want to stop routing traffic, disable the server with the toggle instead.',
    },
    {
      type: 'heading',
      id: 'slug-rules',
      level: 2,
      text: 'Slug format rules',
    },
    {
      type: 'paragraph',
      text: 'Slugs must follow these rules:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Start with a lowercase letter or digit.' },
        { text: 'Contain only lowercase letters, digits and hyphens.' },
        { text: 'Be unique across all servers in your organization.' },
        { text: 'Can\'t be changed after the server is created.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The slug is auto-generated from the server name when you create a new server. For example, "Production Search Server" becomes `production-search-server`.',
    },
    {
      type: 'heading',
      id: 'permissions',
      level: 2,
      text: 'Permissions',
    },
    {
      type: 'paragraph',
      text: 'Adding, editing and deleting servers, and approving or rejecting submissions, requires the Admin role. Editors can submit a server for review. Admins see every server. Other roles see approved servers and their own submissions.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-tools',
          title: 'MCP Tools',
          description: 'View and manage discovered tools across your servers.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-agent-keys',
          title: 'Agent keys',
          description: 'Create API keys that agents use to access servers through the gateway.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-overview',
          title: 'Agent Control overview',
          description: 'Understand how the gateway proxies agent-to-server communication.',
        },
      ],
    },
  ],
};
