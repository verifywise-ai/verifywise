import type { ArticleContent } from '../../contentTypes';

export const logsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Logs page has two tabs. **Request logs** records every request whose prompt passed the guardrails, whether it came from the Playground or a virtual key. **Guardrail logs** lists each guardrail detection, blocked or masked, and shows whether it was found in a prompt or in an answer. People with permission to read original prompts see a third tab, **Original prompts**. On Request logs, each row shows the endpoint, model, cost, tokens, status and who sent it. Click any row to see latency, token counts and any error; Admins also see the full prompt and response.',
    },
    {
      type: 'heading',
      id: 'filtering',
      level: 2,
      text: 'Filtering logs',
    },
    {
      type: 'paragraph',
      text: 'A filter bar sits at the top of the page. All filtering happens server-side, so the total count and pagination update to match.',
    },
    {
      type: 'heading',
      id: 'search',
      level: 3,
      text: 'Search',
    },
    {
      type: 'paragraph',
      text: 'The search box matches against endpoint name, model, user name and virtual key name. It\'s case-insensitive and matches partial strings. There\'s a short debounce so it doesn\'t hammer the server on every keystroke.',
    },
    {
      type: 'heading',
      id: 'status-filter',
      level: 3,
      text: 'Status filter',
    },
    {
      type: 'paragraph',
      text: 'Choose All, Success (status below 400) or Error (status 400 and above) from the status dropdown. Useful when you\'re hunting down failed requests and don\'t want to scroll past hundreds of green 200s.',
    },
    {
      type: 'heading',
      id: 'source-filter',
      level: 3,
      text: 'Source filter',
    },
    {
      type: 'paragraph',
      text: 'Choose All, Playground (requests from logged-in users) or Virtual key (programmatic requests from developer API keys) from the source dropdown. Handy for separating test traffic from production.',
    },
    {
      type: 'heading',
      id: 'date-grouping',
      level: 2,
      text: 'Date grouping',
    },
    {
      type: 'paragraph',
      text: 'Logs are grouped under day headers: "Today", "Yesterday", or the date in your date format. You can tell at a glance which day a cluster of requests belongs to without reading individual timestamps.',
    },
    {
      type: 'heading',
      id: 'log-row',
      level: 2,
      text: 'Reading a log row',
    },
    {
      type: 'paragraph',
      text: 'Each row shows, left to right:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Endpoint', text: 'Which endpoint handled the request, plus the model' },
        { bold: 'Source', text: 'User name for Playground requests, or the virtual key name (with a key icon) for programmatic ones' },
        { bold: 'Tokens', text: 'Total tokens (prompt + completion combined)' },
        { bold: 'Cost', text: 'Dollar cost, shown to 6 decimal places' },
        { bold: 'Status', text: 'Green chip for 200, red for errors' },
        { bold: 'Time', text: 'When it happened' },
      ],
    },
    {
      type: 'heading',
      id: 'expanded-view',
      level: 2,
      text: 'Expanded view',
    },
    {
      type: 'paragraph',
      text: 'Click a row to expand it. You\'ll see up to 4 sections. Only Admins see the Request and Response sections, because prompts can hold personal or confidential data; other roles see a note in their place.',
    },
    {
      type: 'heading',
      id: 'request-section',
      level: 3,
      text: 'Request',
    },
    {
      type: 'paragraph',
      text: 'Chat messages are rendered as a conversation with colored role labels (system, user, assistant) rather than a wall of JSON. If the data isn\'t in the standard message format, you get formatted JSON as a fallback.',
    },
    {
      type: 'heading',
      id: 'response-section',
      level: 3,
      text: 'Response',
    },
    {
      type: 'paragraph',
      text: 'The LLM\'s output text, as it was sent to the caller. Long responses scroll within the panel. An answer that a guardrail refused has status 400 and no text here.',
    },
    {
      type: 'heading',
      id: 'error-section',
      level: 3,
      text: 'Error',
    },
    {
      type: 'paragraph',
      text: 'Shown in red when a Playground request failed. Contains the error message from the provider. Requests whose prompt was blocked by a guardrail aren\'t in Request logs; find them on the **Guardrail logs** tab.',
    },
    {
      type: 'heading',
      id: 'metadata-section',
      level: 3,
      text: 'Metadata',
    },
    {
      type: 'paragraph',
      text: 'Custom tags the caller attached to the request (e.g., `{"department": "engineering"}`), stored as JSON. Search doesn\'t look inside metadata. Requests sent with a virtual key show the key\'s ID, the key\'s own tags, the request\'s `metadata` and the end user (`end_user`) the request named. For requests made inside VerifyWise, such as in the Playground, only Admins see the metadata. Metadata values that fill a prompt template are not stored there.',
    },
    {
      type: 'paragraph',
      text: 'A footer row below these sections shows latency in milliseconds, prompt tokens and completion tokens.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Request/response logging is opt-in',
      text: 'Prompts and responses are only stored when "Log request body" and "Log response body" are turned on in Settings. If they\'re off, expanded rows say that nothing was stored for the call. Turning them on doesn\'t fill in earlier requests.',
    },
    {
      type: 'heading',
      id: 'original-prompts',
      level: 2,
      text: 'Original prompts',
    },
    {
      type: 'paragraph',
      text: 'When [[the store of original prompts]](ai-gateway/settings) is on, the prompt in the normal log is redacted and labelled "Prompt (redacted)". Redaction is automatic and misses things. The original is kept encrypted.',
    },
    {
      type: 'paragraph',
      text: 'Only a custom role with the permission "Read original AI Gateway prompts" can read originals. Opening one needs the store and the audit ledger to be on. There are two ways:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'From a request log row', text: 'Expand the row and click "View original prompt". The button is there for calls that have an original. The redacted prompt and the response stay visible to Admins only.' },
        { bold: 'From the Original prompts tab', text: 'It lists the stored originals, including those of blocked calls, which have no row in Request logs. The columns are Time, Endpoint, Key or user, Guardrail outcome and Action. Filter by Endpoint, Guardrail outcome, From and To, and click "Load more" for older ones. The list holds no prompt text.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Each time you open a prompt, the audit ledger records who opened which prompt and when. Opening the same prompt twice makes two entries. The "Original prompt" dialog shows the messages as they were sent and, for Playground calls that filled a template, the "Template values". Embedded images, audio and files show as their type and size. If the request was too large, the dialog lists the files that were left out of the stored copy.',
    },
    {
      type: 'paragraph',
      text: 'If a prompt does not open, the dialog says why:',
    },
    {
      type: 'table',
      columns: [
        { key: 'message', label: 'Message', width: '50%' },
        { key: 'action', label: 'What to do', width: '50%' },
      ],
      rows: [
        { message: '"The original of this prompt was not stored."', action: 'Nothing can bring it back. An Admin can check the settings card for prompts that could not be stored.' },
        { message: '"This call is older than the originals that are still kept." or "This original is no longer stored."', action: 'Retention removed it. If [[a locked copy]](ai-gateway/locked-log-copy) was set up, whoever runs your deployment can open it from there.' },
        { message: '"The store of original prompts is off. Originals can be opened only while it is on."', action: 'Ask an Admin to switch the store on.' },
        { message: '"The audit ledger is off. Every read of an original prompt is recorded in it, so an Admin has to turn it on first."', action: 'Ask an Admin to turn on the audit ledger.' },
        { message: '"The original does not open with the keys of the AI Gateway."', action: 'Ask whoever runs your deployment to add the key it was written with to RAW_PROMPT_PREVIOUS_KEYS.' },
        { message: '"You do not have permission to read original prompts."', action: 'Ask an Admin for a custom role that has the permission.' },
        { message: 'A message that ends in "Try again."', action: 'The problem may be temporary. No prompt was shown.' },
      ],
    },
    {
      type: 'heading',
      id: 'auto-refresh',
      level: 2,
      text: 'Auto-refresh',
    },
    {
      type: 'paragraph',
      text: 'Turn on the **Live updates** toggle next to Refresh to poll for new logs every 10 seconds. Turn it off to stop. Live updates keep running as you page through results.',
    },
    {
      type: 'heading',
      id: 'pagination',
      level: 2,
      text: 'Pagination',
    },
    {
      type: 'paragraph',
      text: 'Pick 10, 25, or 50 rows per page. Your choice sticks across sessions. The total count in the top right reflects whatever filters are active, not just the visible page.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Compliance audit trail',
      text: 'Every gateway request is logged with timestamp, model, cost, tokens and status. This can support your own record-keeping and performance evaluation work, such as for EU AI Act Article 12 and ISO 42001 Clause 9. The source filter is especially useful here: you can pull just the programmatic traffic and ignore test requests from the Playground.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'settings',
          title: 'Settings',
          description: 'Toggle request and response body logging on or off.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'guardrails',
          title: 'Guardrails',
          description: 'Configure rules whose blocks and masks appear on the Guardrail logs tab.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'analytics',
          title: 'Analytics',
          description: 'See aggregated cost and usage trends from the same request data.',
        },
      ],
    },
  ],
};
