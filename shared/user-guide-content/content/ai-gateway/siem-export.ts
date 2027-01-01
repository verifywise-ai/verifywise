import type { ArticleContent } from '../../contentTypes';

export const siemExportContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise can send its audit events to your security information and event management system (SIEM). A job runs every minute and writes one JSON line per new event. By default the lines go to the container log output of the worker, where your log collector already picks them up. They can also go to an OpenTelemetry (OTLP) collector you run.',
    },
    {
      type: 'paragraph',
      text: 'This is a deployment setting. Whoever runs your VerifyWise deployment switches it on, and inside VerifyWise you only see its status on the Log integrity card in the AI Gateway settings. It is off by default. Events reach the SIEM about two minutes after they are written, because a row is held back until it is two minutes old.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Use this only on a deployment that serves one customer',
      text: 'The export is a deployment switch, not an organization setting. Every organization\'s events go to the same SIEM. On a deployment shared by several customers, one customer\'s events would reach another party.',
    },
    {
      type: 'heading',
      id: 'what-is-sent',
      level: 2,
      text: 'What is sent',
    },
    {
      type: 'table',
      columns: [
        { key: 'event', label: 'Event type', width: '25%' },
        { key: 'source', label: 'Comes from', width: '30%' },
        { key: 'content', label: 'What it records', width: '45%' },
      ],
      rows: [
        { event: '`audit_ledger`', source: 'The audit ledger', content: 'Each ledger entry: who changed what, with the old and new value, and the entry\'s hash and previous hash.' },
        { event: '`gateway_call`', source: 'AI Gateway spend logs', content: 'Each model call: provider, model, tokens, cost, latency, status code, and the redacted error message if the call failed.' },
        { event: '`guardrail_decision`', source: 'AI Gateway guardrail logs', content: 'Each guardrail decision: which guardrail, the entity type, the action taken, how long it ran, and whether it was about a prompt (`direction` is `input`) or an answer (`output`).' },
        { event: '`agent_action`', source: 'Agent Control logs', content: 'Each tool call by an agent, sent when the call is logged: the tool, its arguments, the result status and the rule that matched.' },
        { event: '`agent_action_final`', source: 'Agent Control logs', content: 'The same call again, sent once its log is sealed, after a day. It carries the final result.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Agent Control calls produce two events on purpose. The first tells your SIEM at once that a call happened. The second carries the state the log held when it was sealed. Match them on `source_id`.',
    },
    {
      type: 'heading',
      id: 'never-sent',
      level: 3,
      text: 'What is never sent',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Model responses (`response_text` of the spend logs).' },
        { text: 'Guardrail matched text (`matched_text`).' },
        { text: 'Tool results (`result_response` of the Agent Control logs). Only the short result summary and status are sent.' },
        { text: 'Prompts, unless the person who runs the deployment turns them on. See the next section.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'None of these is masked and then sent. They are left out entirely. Error messages are redacted for sensitive values and cut to 500 characters. Audit ledger entries pass through the same redaction the ledger applies when you read it.',
    },
    {
      type: 'heading',
      id: 'prompts',
      level: 3,
      text: 'Prompts',
    },
    {
      type: 'paragraph',
      text: 'Prompts are not sent by default, even for an organization that logs them. The person who runs the deployment turns them on with `siemExport.includePrompts`. They are then sent as they are stored, which means they are masked only as far as your organization\'s guardrail masking rules go. A prompt that no rule masks reaches the SIEM in clear text. Check your masking rules before you switch it on. For calls made while the [[store of original prompts]](ai-gateway/settings) is on, the prompt sent is the redacted one. Redaction is automatic and misses things. The originals are never sent. Each read of an original and each change of the store\'s switch is an `audit_ledger` event.',
    },
    {
      type: 'paragraph',
      text: 'Every `gateway_call` event says what happened: `prompt_included` is `true` when the line carries `request_messages`, and `false` when it does not (prompts are off, or the organization did not log this one).',
    },
    {
      type: 'heading',
      id: 'format',
      level: 2,
      text: 'Event format',
    },
    {
      type: 'paragraph',
      text: 'Each event is one line of JSON, 256,000 bytes at most. Every line starts with the same fields, followed by the columns of the event type:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '25%' },
        { key: 'content', label: 'Value', width: '75%' },
      ],
      rows: [
        { field: '`vw_event`', content: 'Always `audit`. Use it to pick VerifyWise audit lines out of other container output.' },
        { field: '`schema_version`', content: 'Always `1`.' },
        { field: '`event_type`', content: 'One of the five event types above. The audit ledger\'s own event type is sent as `ledger_event_type`.' },
        { field: '`deployment`', content: 'The name of the deployment.' },
        { field: '`organization_id`', content: 'The organization the event belongs to.' },
        { field: '`source_table`, `source_id`', content: 'The table and row the event comes from.' },
        { field: '`occurred_at`', content: 'When it happened, in UTC (ISO 8601).' },
        { field: '`severity`', content: '`WARNING` for a blocked guardrail decision, for an Agent Control call that was blocked or whose approval was denied, and for an MCP tool that is new, changed, rejected or no longer offered by its server. `INFO` for everything else.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If a line would be over the limit, the largest field is cut until it fits, and the line says so: `prompt_truncated` is `true` when a prompt was cut, and `fields_truncated` is `true` when any other field was. The common fields are never cut, and the line stays valid JSON.',
    },
    {
      type: 'heading',
      id: 'examples',
      level: 3,
      text: 'Examples',
    },
    {
      type: 'paragraph',
      text: 'The lines below are shown wrapped for reading. The real output is one line each, and the values here are made up.',
    },
    {
      type: 'paragraph',
      text: 'An audit ledger entry:',
    },
    {
      type: 'code',
      language: 'json',
      code: `{"id":1042,"organization_id":3,"occurred_at":"2026-12-19T09:14:07.000Z","user_id":12,"ledger_event_type":null,"action":"updated","entity_type":"incident","entity_id":88,"field_name":"severity","entry_type":"change_history","description":null,"old_value":"Medium","new_value":"High","entry_hash":"3f2a...","prev_hash":"9c1e...","vw_event":"audit","schema_version":1,"event_type":"audit_ledger","deployment":"verifywise-prod","source_table":"audit_ledger","source_id":1042,"severity":"INFO"}`,
    },
    {
      type: 'paragraph',
      text: 'A model call, with prompts off:',
    },
    {
      type: 'code',
      language: 'json',
      code: `{"id":58231,"organization_id":3,"created_at":"2026-12-19T09:15:42.000Z","endpoint_id":4,"virtual_key_id":9,"user_id":12,"provider":"openai","model":"gpt-4o","prompt_tokens":412,"completion_tokens":96,"total_tokens":508,"cost_usd":0.0031,"latency_ms":1180,"status_code":200,"error_message":null,"metadata":{},"agent_run_id":null,"agent_run_path":null,"vw_event":"audit","schema_version":1,"event_type":"gateway_call","deployment":"verifywise-prod","source_table":"ai_gateway_spend_logs","source_id":58231,"occurred_at":"2026-12-19T09:15:42.000Z","severity":"INFO","prompt_included":false}`,
    },
    {
      type: 'paragraph',
      text: 'A guardrail decision that blocked a request:',
    },
    {
      type: 'code',
      language: 'json',
      code: `{"id":7710,"organization_id":3,"created_at":"2026-12-19T09:16:03.000Z","guardrail_id":2,"guardrail_type":"pii","action_taken":"blocked","direction":"input","entity_type":"EMAIL_ADDRESS","endpoint_id":4,"user_id":12,"execution_time_ms":14,"vw_event":"audit","schema_version":1,"event_type":"guardrail_decision","deployment":"verifywise-prod","source_table":"ai_gateway_guardrail_logs","source_id":7710,"occurred_at":"2026-12-19T09:16:03.000Z","severity":"WARNING"}`,
    },
    {
      type: 'paragraph',
      text: 'An Agent Control tool call:',
    },
    {
      type: 'code',
      language: 'json',
      code: `{"id":930,"organization_id":3,"created_at":"2026-12-19T09:17:30.000Z","agent_key_id":5,"agent_run_id":"run-7f3","agent_run_path":"0","session_id":"s-41","server_id":2,"tool_name":"create_ticket","tool_use_id":"tu-118","arguments":{"title":"Printer offline"},"result_summary":"Ticket created","result_status":"success","result_truncated":false,"is_error":false,"latency_ms":320,"matched_rule_id":null,"matched_rule_name":null,"metadata":{},"events":[],"vw_event":"audit","schema_version":1,"event_type":"agent_action","deployment":"verifywise-prod","source_table":"ai_gateway_mcp_audit_logs","source_id":930,"occurred_at":"2026-12-19T09:17:30.000Z","severity":"INFO"}`,
    },
    {
      type: 'paragraph',
      text: 'An `agent_action_final` line has the same shape. Its `event_type` is `agent_action_final` and its columns hold the state at sealing.',
    },
    {
      type: 'heading',
      id: 'delivery',
      level: 2,
      text: 'How delivery works',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'At least once', text: 'A batch is sent to every output before it records progress. If an output fails, the batch is sent again on the next run, so a line can arrive twice. After a failed OTLP flush, or a crash between sending and recording progress, duplicates are possible. Deduplicate on `source_table` and `source_id` together with `event_type`.' },
        { bold: 'In order, with a lag', text: 'Rows are sent in id order per organization and source, once they are older than two minutes (`siemExport.lagSeconds`). A row also waits until every transaction that writes to the database and started before it has finished (on the whole database server, not only VerifyWise), so a long-running write transaction holds the export back until it ends. Without this, a row whose transaction committed late could be skipped.' },
        { bold: 'Only new events at first', text: 'The first run sends only events written after the export was switched on. Sending the full history is opt-in (`startFrom: beginning`). Older records are in the locked copy anyway.' },
        { bold: 'Limits per run', text: 'One run sends at most 2,000 rows per organization and source and 20,000 rows overall, and stops after 45 seconds. If more is waiting, the rest follows on later runs. Only one run happens at a time.' },
        { bold: 'No cleanup hold', text: 'The export does not stop log or ledger cleanup. If it is down for longer than your retention period, the SIEM misses those rows. If the locked copy of your logs is set up, it still has them.' },
      ],
    },
    {
      type: 'heading',
      id: 'setup',
      level: 2,
      text: 'Set it up',
    },
    {
      type: 'paragraph',
      text: 'The person who runs the deployment does this. On Kubernetes it is a Helm value:',
    },
    {
      type: 'code',
      language: 'bash',
      code: `helm upgrade --install verifywise ./kubernetes/helm/verifywise \\
  --set siemExport.enabled=true`,
    },
    {
      type: 'paragraph',
      text: 'That writes the JSON lines to the worker\'s container log output. To send OTLP as well:',
    },
    {
      type: 'code',
      language: 'bash',
      code: `helm upgrade --install verifywise ./kubernetes/helm/verifywise \\
  --set siemExport.enabled=true \\
  --set siemExport.otlpEndpoint=http://otel-collector:4318 \\
  --set siemExport.otlpHeaders='Authorization=Bearer <token>'`,
    },
    {
      type: 'table',
      columns: [
        { key: 'value', label: 'Value', width: '35%' },
        { key: 'description', label: 'What it does', width: '65%' },
      ],
      rows: [
        { value: '`siemExport.enabled`', description: 'Turns the export on. Default `false`.' },
        { value: '`siemExport.stdout`', description: 'JSON lines on the worker\'s container log output. Default `true`. Lines over 16 KB are split by the container runtime, so your log collector must join partial lines; OTLP has no such limit.' },
        { value: '`siemExport.otlpEndpoint`', description: 'OTLP logs endpoint. Empty means no OTLP output.' },
        { value: '`siemExport.otlpHeaders`', description: 'Headers for the OTLP endpoint, as `name=value,name2=value2`.' },
        { value: '`siemExport.includePrompts`', description: 'Send prompts as stored. Default `false`.' },
        { value: '`siemExport.lagSeconds`', description: 'How long a row waits before it is sent. The AI Gateway gets it too, so the card counts the same events as waiting. Default `120`.' },
        { value: '`siemExport.maxRowsPerSource`, `siemExport.maxRowsPerRun`, `siemExport.maxSecondsPerRun`', description: 'Limits per run. Defaults `2000`, `20000` and `45`.' },
        { value: '`siemExport.startFrom`', description: '`newest` or `beginning`, for the first run. Default `newest`.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'On Docker Compose, the same settings are `SIEM_EXPORT_*` environment variables. `SIEM_EXPORT_ENABLED` must be set to `true` on the backend (it schedules the job), the worker (it runs the job) and the AI Gateway (it shows the status). If it is set on the worker only, nothing is scheduled. Set `SIEM_EXPORT_LAG_SECONDS` on the AI Gateway as well if you change it on the worker. The backend checks only the on switch, so a wrong value elsewhere (an OTLP endpoint that is not a URL, for example) still gets the job scheduled, and the error shows only in the worker log, as `SIEM export failed` every minute. The full steps, including how to keep OTLP headers in a secret you manage yourself, are in the "Send audit events to your SIEM" section of the production deployment guide.',
    },
    {
      type: 'heading',
      id: 'cloud-logging',
      level: 3,
      text: 'Cloud Logging to Pub/Sub',
    },
    {
      type: 'paragraph',
      text: 'On Google Kubernetes Engine, container output is already in Cloud Logging. A sink can route the audit events to a Pub/Sub topic, and your SIEM (Splunk, Chronicle or another) reads from the topic:',
    },
    {
      type: 'code',
      language: 'bash',
      code: `gcloud logging sinks create verifywise-audit \\
  pubsub.googleapis.com/projects/my-project/topics/verifywise-audit \\
  --log-filter='jsonPayload.vw_event="audit"'`,
    },
    {
      type: 'paragraph',
      text: 'Give the sink\'s writer identity the Pub/Sub Publisher role on the topic.',
    },
    {
      type: 'heading',
      id: 'otel-collector',
      level: 3,
      text: 'OpenTelemetry Collector to Splunk or Datadog',
    },
    {
      type: 'paragraph',
      text: 'For OTLP output, run a collector that accepts OTLP and forwards to your SIEM. Each event is sent as one log record whose body is the event. This collector sends to Splunk HTTP Event Collector:',
    },
    {
      type: 'code',
      language: 'yaml',
      code: `receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
exporters:
  splunk_hec:
    token: "<hec-token>"
    endpoint: "https://splunk.example.com:8088/services/collector"
service:
  pipelines:
    logs:
      receivers: [otlp]
      exporters: [splunk_hec]`,
    },
    {
      type: 'paragraph',
      text: 'For Datadog, replace the exporter with `datadog` and give it your API key.',
    },
    {
      type: 'heading',
      id: 'status',
      level: 2,
      text: 'Read the status card',
    },
    {
      type: 'paragraph',
      text: 'The SIEM export section is on the Log integrity card in the AI Gateway settings. If the deployment has not switched the export on, the section says so and links to this article.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Up to date or sent through', text: '"Up to date" when no events are waiting. Otherwise "Sent through" and the time of the last send, taken from the slowest of the sources that have events waiting. "Nothing sent yet" appears when none of them has sent anything. Before the export has run for the first time, the card also says so.' },
        { bold: 'Events waiting', text: 'How many events are older than the lag and not yet sent. The count stops at "10,000+".' },
        { bold: 'Outputs', text: 'Container logs, OTLP collector, or both.' },
        { bold: 'Prompts included or not included', text: 'Whether prompts are in the events.' },
        { bold: 'Agent Control records removed', text: 'A count of Agent Control records that retention removed before their final state was sent. Those `agent_action_final` events cannot be sent. The `agent_action` events were already sent.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The card shows a warning when:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'The last run failed. The warning names one of four fixed reasons: "Could not send to the container log output", "Could not send to the OTLP collector", "Could not read the (source) records" (for example "Could not read the audit ledger records"), or "Stopped at a ledger entry whose hash was not finished". Events wait in the database and are sent when it recovers. Details are in the worker log, not on the card.' },
        { text: 'Events of one source have waited for more than 15 minutes and that source has sent nothing in the last 15 minutes, or nothing at all. Each source is judged on its own, so a source that is simply quiet, with nothing waiting, never triggers this, however long ago it last sent.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If the card says the status could not be read, the export itself may be running fine. Ask whoever runs the deployment to check the worker log.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'locked-log-copy',
          title: 'Locked copy of your logs',
          description: 'A nightly copy to a locked bucket, the complete record.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'settings',
          title: 'Gateway settings',
          description: 'Log retention and the Log integrity card.',
        },
      ],
    },
  ],
};
