import type { ArticleContent } from '../../contentTypes';

export const analyticsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The AI Gateway dashboard (**AI Gateway > Dashboard**) shows LLM usage, costs and guardrail activity across your organization. Every request through the AI Gateway is tracked with cost, token count, latency and model.',
    },
    {
      type: 'heading',
      id: 'summary-cards',
      level: 2,
      text: 'Summary cards',
    },
    {
      type: 'paragraph',
      text: 'Four stat cards at the top show metrics for the selected time period. When response caching is in use, two more cards show the cache hit rate and the cost saved:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Total cost', text: 'Combined spend across all endpoints and providers' },
        { bold: 'Total requests', text: 'Number of completion and embedding requests processed' },
        { bold: 'Total tokens', text: 'Combined prompt and completion tokens across all requests' },
        { bold: 'Avg latency', text: 'Average round-trip time from request to complete response' },
      ],
    },
    {
      type: 'heading',
      id: 'time-period',
      level: 2,
      text: 'Time period selector',
    },
    {
      type: 'paragraph',
      text: 'Use the dropdown in the top right to switch between Last 24 hours, 7 days, 30 days, and 90 days. Your selection is saved and persists across sessions. When "Last 24 hours" is selected, the cost chart shows cost per hour instead of cost per day.',
    },
    {
      type: 'heading',
      id: 'cost-chart',
      level: 2,
      text: 'Cost over time',
    },
    {
      type: 'paragraph',
      text: 'For "Last 24 hours", a bar chart titled "Cost by hour" shows cost per hour. For longer periods (7 days, 30 days, 90 days), the "Cost over time" bar chart shows cost per day. Hover over a bar to see the exact cost.',
    },
    {
      type: 'heading',
      id: 'cost-by-model',
      level: 2,
      text: 'Cost by model',
    },
    {
      type: 'paragraph',
      text: 'A horizontal bar chart showing spend per LLM model. If you run multiple models for different tasks, check whether a lighter model for simpler tasks could cut costs.',
    },
    {
      type: 'heading',
      id: 'cost-by-endpoint',
      level: 2,
      text: 'Other charts',
    },
    {
      type: 'paragraph',
      text: 'The dashboard also shows cost per request by model, the daily error rate, average tokens per request for each endpoint, cost by provider and a daily trend of guardrail detections.',
    },
    {
      type: 'heading',
      id: 'top-users',
      level: 2,
      text: 'Top users',
    },
    {
      type: 'paragraph',
      text: 'The top 10 users ranked by spend, with request count, token usage and cost per user. Requests sent with a virtual key are listed under the key\'s name ("Key: ..."), because an app sends them, not a person. Spend from a user or key that has since been deleted is grouped as "Deleted user or key".',
    },
    {
      type: 'heading',
      id: 'guardrails-activity',
      level: 2,
      text: 'Guardrails activity',
    },
    {
      type: 'paragraph',
      text: 'This section shows what your guardrails caught during the selected period:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Blocked', text: 'Number of detections that blocked a request' },
        { bold: 'Masked', text: 'Number of detections whose content was redacted before reaching the LLM' },
        { text: 'The top detected entity types and the endpoints with the most detections. A request with several matches counts once for each match.' },
      ],
    },
    {
      type: 'heading',
      id: 'request-logs',
      level: 2,
      text: 'Request details',
    },
    {
      type: 'paragraph',
      text: 'To see individual requests with their prompt, response, error, metadata, latency and token counts, open **AI Gateway > Logs**. The **View all guardrail logs** link at the bottom of the dashboard opens the guardrail tab of the Logs page.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Privacy note',
      text: 'Request logs include prompt and response text when request and response body logging is turned on in **AI Gateway > Settings > Guardrail settings**. If prompts contain sensitive information, consider your organization\'s data handling policies before turning it on.',
    },
    {
      type: 'heading',
      id: 'metadata-tags',
      level: 2,
      text: 'Metadata tags',
    },
    {
      type: 'paragraph',
      text: 'Requests sent through the VerifyWise chat API can carry metadata (e.g., {"department": "engineering", "project": "chatbot"}). It is stored in the spend log and shown in the expanded row on the Logs page. Requests sent with a virtual key carry the key\'s own tags, the request\'s `metadata` and its `user` field (as `end_user`); see Tagging spend on the Virtual keys page. The Spend by tag card shows cost, requests and tokens per value of a tag for the selected period. Pick the tag from the tags Admins set on virtual keys; the card is hidden until a key has tags.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Compliance evidence',
      text: 'Gateway usage data can support your own record-keeping and performance evaluation work, such as for EU AI Act Article 12 and ISO 42001 Clause 9. Every request is logged with a timestamp, model and cost, and guardrail detections are logged separately.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'logs',
          title: 'Logs',
          description: 'Inspect individual requests with full prompt and response details.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'guardrails',
          title: 'Guardrails',
          description: 'Configure the PII and content filter rules that appear in guardrails activity.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'endpoints',
          title: 'Endpoints',
          description: 'Manage the endpoints that generate the cost and usage data shown here.',
        },
      ],
    },
  ],
};
