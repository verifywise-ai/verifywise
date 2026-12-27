import type { ArticleContent } from '../../contentTypes';

export const mcpRunsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'A run groups everything an agent did in a single working session into one view: the model calls it made (the conversation) alongside the tool calls it ran (the actions). Rather than reading model traffic and tool activity in two separate places, Runs lets you reconstruct a whole agent turn in order.',
    },
    {
      type: 'paragraph',
      text: 'You\'ll find it at **Enforce > Agent controls > Runs**.',
    },
    {
      type: 'heading',
      id: 'how-correlation-works',
      level: 2,
      text: 'How runs are correlated',
    },
    {
      type: 'paragraph',
      text: 'Model calls and tool calls are tied together by a shared run id (`agent_run_id`). For the two halves of a turn to appear under the same run, the agent must use the same id on both:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Tool calls', text: 'The native tool-call hook uses the agent session id it already sends as the run id automatically. Calls to MCP tools through the gateway use the MCP session id, unless the agent sends the run id in the `x-vw-agent-run-id` header or one of its aliases.' },
        { bold: 'Model calls', text: 'The agent sends the run id on its model requests via the `x-vw-agent-run-id` header. The aliases `x-session-id`, `helicone-session-id` and `x-litellm-session-id` are also accepted, so agents already instrumented for other tools can correlate with little or no change. Claude Code sends its session id by itself (`x-claude-code-session-id`).' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Use the same id on every call',
      text: 'Correlation only works when the agent sends the same run id on every call of a turn: both its model calls and its tool calls, including any sub-calls. If the model calls don\'t carry the header, they\'ll be captured and governed as normal but won\'t appear inside the run.',
    },
    {
      type: 'paragraph',
      text: 'A call with no run id is still fully logged and governed exactly as before; it just won\'t be grouped into a correlated run. No capture or enforcement is lost.',
    },
    {
      type: 'heading',
      id: 'runs-list',
      level: 2,
      text: 'The runs list',
    },
    {
      type: 'paragraph',
      text: 'The Runs page lists one row per run, with the most recently active run first. It shows the 50 most recent runs. Each row shows:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Column', width: '22%' },
        { key: 'description', label: 'Description', width: '78%' },
      ],
      rows: [
        { field: 'Run', description: 'A short form of the run id.' },
        { field: 'Agent', description: 'The agent key associated with the run\'s tool calls.' },
        { field: 'Started', description: 'When the run began (the earliest call in it).' },
        { field: 'Model calls', description: 'How many model (conversation) calls the run made.' },
        { field: 'Tool calls', description: 'How many tool (action) calls the run made.' },
        { field: 'Denied', description: 'How many tool calls were blocked, by a guardrail or by the agent key\'s tool lists. Shows a dash when none were denied.' },
        { field: 'Would block', description: 'How many tool calls from a monitor only agent key would have been blocked. The calls went through. Shows a dash when there were none.' },
        { field: 'Would need approval', description: 'How many tool calls from a monitor only agent key would have needed approval. The calls went through and no approval request was created. Shows a dash when there were none.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click any row to open the run detail.',
    },
    {
      type: 'heading',
      id: 'run-detail',
      level: 2,
      text: 'Run detail',
    },
    {
      type: 'paragraph',
      text: 'The detail drawer shows every entry in the run, model calls and tool calls interleaved in the order they happened. Each entry is tagged so you can tell the two apart:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Model call', text: 'Shows the prompt sent and the response received, plus the model used and timing. Only Admins see the prompt and response, because they can hold personal or confidential data; other roles see a note in their place.' },
        { bold: 'Tool call', text: 'Shows the tool name and its arguments. Open the call in Activity to see its result summary.' },
        { bold: 'Agent call', text: 'A tool call that hands work to another agent. Shows the message to that agent and its answer. A long answer is cut, and the run says so. The answer of an agent that works in the background is not in the log.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'When the client says which agent made a call, the entry shows it, for example "Made by planner > researcher". The names come from the client, so use them to follow a run and not as proof of identity. An entry without this line was made by the main agent, or by a client that does not send agent names. See [[Connect your agent]](developers/connect-your-agent) and [[Connect Python agents]](developers/connect-python-agents) for the setup.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'What is not covered',
      text: 'VerifyWise logs calls between agents that go through the hook script, the Python package or the hook API. It does not proxy the Agent2Agent (A2A) protocol, and there are no rules yet about which agent may call which.',
    },
    {
      type: 'heading',
      id: 'conversation-capture',
      level: 2,
      text: 'Conversation capture',
    },
    {
      type: 'paragraph',
      text: 'Prompt and response content is only stored when body logging is turned on for your organization, with the **Log request body (prompts)** and **Log response body (LLM output)** settings in AI Gateway settings. Both default to off.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'When the flags are on, the stored prompt is the post-guardrail version, with masked entities still masked. The stored response is the model\'s output as returned; guardrails do not scan responses.' },
        { text: 'When the [[store of original prompts]](ai-gateway/settings) is on, the prompt shown in a run is redacted automatically, which can miss things. Originals are not opened from a run. Open them on the [[Logs]](ai-gateway/logs) page.' },
        { text: 'When the flags are off, model entries show "(no content captured)" instead of content. The run, its counts, timing and tool activity are still recorded.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Privacy first',
      text: 'Because stored prompts and responses can contain sensitive data, body logging is opt-in. Stored prompts pass through your guardrails first, so masked entities stay masked; responses are stored as the model returned them.',
    },
    {
      type: 'heading',
      id: 'empty-state',
      level: 2,
      text: 'Empty state',
    },
    {
      type: 'paragraph',
      text: 'If no runs exist yet, the page explains how they appear: runs show up once an agent sends the same run id on its calls (the `x-vw-agent-run-id` header on model calls, or the session id on tool calls).',
    },
    {
      type: 'heading',
      id: 'backend-api',
      level: 2,
      text: 'Backend API',
    },
    {
      type: 'table',
      columns: [
        { key: 'endpoint', label: 'Endpoint', width: '40%' },
        { key: 'description', label: 'Description', width: '60%' },
      ],
      rows: [
        { endpoint: 'GET /mcp/runs', description: 'List runs, one row per run with model and tool call counts, denied count, would block and would need approval counts, token and cost totals. Paginated.' },
        { endpoint: 'GET /mcp/runs/{run_id}', description: 'Get a single run\'s entries (model and tool calls) interleaved in chronological order.' },
      ],
    },
    {
      type: 'heading',
      id: 'compliance-use',
      level: 2,
      text: 'Using runs for compliance',
    },
    {
      type: 'paragraph',
      text: 'Runs support record-keeping and human-oversight requirements by making a complete agent turn reconstructable end to end: what the agent was asked, what it answered and what actions it took, with every action still passing through allow, deny or approval before it ran.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-audit',
          title: 'MCP audit log',
          description: 'The per-tool-call activity log that feeds the action side of a run.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-guardrails',
          title: 'MCP guardrails',
          description: 'Rules that scan and mask content, including what gets stored in a run.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'mcp-approvals',
          title: 'MCP approvals',
          description: 'Human sign-off for tool calls that appear in a run.',
        },
      ],
    },
  ],
};
