import type { ArticleContent } from '../../contentTypes';

export const guardrailsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Guardrails check the prompts that go to the LLM provider, and the model\'s answers when a rule says so. They catch personal data (PII detection) and prohibited content (content filter). Rules apply globally to all endpoints. Scanning runs within your gateway infrastructure (the AI Gateway FastAPI service) using a local Presidio install; the gateway code makes no external API calls to scan content.',
    },
    {
      type: 'paragraph',
      text: 'In a prompt, guardrails check the messages an app sends: user, system and developer messages, and what an agent\'s tools return (tool results). Long messages are checked to the end. If the content filters need more than 5 seconds for one long message, the request is blocked. When a PII rule is active, a message over 1,000,000 characters is also blocked, and so is a message that takes too long to check, such as a long one that needs more than 30 seconds. The "PII scan on error" setting does not change this. In the Playground they also check the metadata values that fill a prompt template. Earlier assistant messages that an app sends back as history are not scanned. What is checked in an answer is described under "Checking answers".',
    },
    {
      type: 'heading',
      id: 'pii-detection',
      level: 2,
      text: 'PII detection',
    },
    {
      type: 'paragraph',
      text: 'PII detection identifies personal data using pattern recognition and natural language processing. Supported entity types include:',
    },
    {
      type: 'table',
      columns: [
        { key: 'entity', label: 'Entity type', width: '30%' },
        { key: 'example', label: 'Example', width: '35%' },
        { key: 'coverage', label: 'Coverage', width: '35%' },
      ],
      rows: [
        { entity: 'Email address', example: 'john@example.com', coverage: 'All standard formats' },
        { entity: 'Phone number', example: '+1 555-123-4567', coverage: 'US, international' },
        { entity: 'Credit card', example: '4111-1111-1111-1111', coverage: 'Visa, Mastercard, Amex' },
        { entity: 'Person name', example: 'John Smith', coverage: 'English names (NLP-based)' },
        { entity: 'IBAN', example: 'DE89370400440532013000', coverage: 'All countries' },
        { entity: 'Turkish TCKN', example: '10000000146', coverage: '11-digit number not starting with 0. A number with valid check digits gets the full score. One that fails the check is caught only by rules with a threshold of 0.6 or lower.' },
        { entity: 'EU phone', example: '+33 1 42 68 53 00', coverage: 'FR, DE, UK, TR and more' },
        { entity: 'US SSN', example: '536-22-1234', coverage: 'Standard format (well-known sample numbers such as 123-45-6789 are ignored)' },
        { entity: 'IP address', example: '192.168.1.1', coverage: 'IPv4 and IPv6' },
        { entity: 'Location', example: 'Berlin, Germany', coverage: 'Cities, countries (NLP-based)' },
        { entity: 'Date/time', example: 'March 14, 2026', coverage: 'Common date formats' },
        { entity: 'NRP', example: 'Catholic, Republican', coverage: 'Nationality, religion, politics' },
        { entity: 'Medical license', example: 'DEA# AB1234563', coverage: 'US medical license numbers' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Phone numbers and IP addresses are detected reliably only when a nearby word such as "phone", "call" or "IP address" signals them; a bare number may score below the rule threshold.',
    },
    {
      type: 'heading',
      id: 'creating-pii-rule',
      level: 3,
      text: 'Creating a PII rule',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'On the Guardrails page, click "Add PII rule"' },
        { text: 'Enter a rule name (e.g., "Block credit cards")' },
        { text: 'Select the entity type to detect' },
        { text: 'Choose an action: Block or Mask' },
        { text: 'Under "Applies to", choose Prompts, Answers, or Prompts and answers' },
        { text: 'Click "Add rule"' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Masking in prompts',
      text: 'When you choose "Mask" for a rule that applies to prompts, the detected personal data is replaced with a placeholder (e.g., "<EMAIL_ADDRESS>") before sending to the LLM. The model receives the modified text, so the response may be less relevant. Consider "Block" for such a rule instead.',
    },
    {
      type: 'heading',
      id: 'content-filter',
      level: 2,
      text: 'Content filter',
    },
    {
      type: 'paragraph',
      text: 'Content filters block or mask specific keywords and patterns. Two match types are available:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Keyword', text: 'Exact word matching with word boundaries. "kill" matches "kill" but not "skilled". Multi-word phrases use substring matching.' },
        { bold: 'Regex', text: 'Custom regular expressions for format-based detection. Useful for internal project codes (e.g., "PROJECT-\\d{6}"), employee IDs, API keys, or internal URLs.' },
      ],
    },
    {
      type: 'heading',
      id: 'creating-filter-rule',
      level: 3,
      text: 'Creating a content filter rule',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click "Add filter rule"' },
        { text: 'Enter a rule name (e.g., "Block competitor names")' },
        { text: 'Select the match type: Keyword or Regex pattern' },
        { text: 'Enter the keyword or regex pattern' },
        { text: 'Choose an action: Block or Mask' },
        { text: 'Under "Applies to", choose Prompts, Answers, or Prompts and answers' },
        { text: 'Click "Add rule"' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Regex validation',
      text: 'Regex patterns are validated when you save the rule. Invalid patterns are rejected with an error message. Patterns are compiled once and cached for performance.',
    },
    {
      type: 'heading',
      id: 'actions',
      level: 2,
      text: 'Block vs mask',
    },
    {
      type: 'table',
      columns: [
        { key: 'action', label: 'Action', width: '15%' },
        { key: 'behavior', label: 'Behavior', width: '45%' },
        { key: 'use_case', label: 'Best for', width: '40%' },
      ],
      rows: [
        { action: 'Block', behavior: 'Refuses the call with HTTP 400. A blocked prompt never reaches the LLM. A blocked answer never reaches your app.', use_case: 'Sensitive data that must never leave your network (credit cards, SSNs, confidential terms)' },
        { action: 'Mask', behavior: 'Replaces matched text with a placeholder. The LLM receives the changed prompt, or your app the changed answer.', use_case: 'Data that can be redacted without breaking the request (names, email addresses)' },
      ],
    },
    {
      type: 'heading',
      id: 'checking-answers',
      level: 2,
      text: 'Checking answers',
    },
    {
      type: 'paragraph',
      text: 'A rule that applies to answers checks the whole answer before your app receives the first word of it. This works for chat calls with a virtual key, for the Playground and for prompt tests. Answers that VerifyWise requests for its own features, such as evaluations and reports, are not checked. You choose what a rule applies to when you create it. To change it later, delete the rule and add it again. Rules you add with "Add from catalog" apply to prompts.',
    },
    {
      type: 'heading',
      id: 'answers-streaming',
      level: 3,
      text: 'What changes for your apps',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Streaming', text: 'Your app can still ask for a stream, but the text arrives all at once, after the check. Users wait for the full answer instead of watching it appear. This applies to every endpoint as soon as one active rule checks answers.' },
        { bold: 'Refused answers', text: 'Your app gets status 400 and the text "Response blocked by guardrail:" followed by the reason. The answer itself is not in it. If a stream takes longer than 15 seconds, the gateway has already sent status 200 to keep the connection open, and the same text arrives as an error event in the stream. Make sure your app handles both.' },
        { bold: 'Time limit', text: 'The check of one answer can take up to 60 seconds. An answer that can\'t be checked in that time is refused. One text in an answer also has the limits of a message in a prompt: 5 seconds for the content filters, and 1,000,000 characters and about 30 seconds for a PII rule. Over these limits the answer is refused, whatever the "on error" settings say. The two "on error" settings decide what happens when the scanner itself fails, as they do for prompts.' },
        { bold: 'Fallback endpoints', text: 'A refused answer is not sent to a fallback endpoint for another try.' },
      ],
    },
    {
      type: 'heading',
      id: 'answers-masking',
      level: 3,
      text: 'When a mask can\'t be placed',
    },
    {
      type: 'paragraph',
      text: 'Some matches can\'t be replaced without breaking the answer. The gateway then refuses the answer, even though the rule says Mask. This happens when a match runs across two fields of the answer, when it shows only after escape characters such as `\\n` are decoded, when it is in the transcript of a spoken answer, when it is in a number in the arguments of a tool call, and when it is in the summary that the provider writes of a long conversation (`compaction`), because the provider doesn\'t accept a changed summary in the next request. If a rule would mask something in the model\'s reasoning, all of that message\'s reasoning is removed. A citation with a match in it is removed instead of masked, and the text around it stays as it is. When the text itself is masked, all of its citations are removed.',
    },
    {
      type: 'heading',
      id: 'answers-which-rules',
      level: 3,
      text: 'Which rules suit answers',
    },
    {
      type: 'paragraph',
      text: 'Rules for things with a fixed format suit answers well: card numbers, IBANs, US SSNs, email addresses, or a regex for your own project codes. Rules for person names, locations and dates match a lot of ordinary text. They can match the sources and links of a web search, file paths, and dates in the tool calls of an agent. A Block rule then refuses answers that are fine, and a Mask rule can change a file path so that the agent\'s tool call fails. Use these rules for prompts. If you need one for answers, paste a few typical answers under "Test guardrails" with "Test as" set to "Answer" before your users depend on it.',
    },
    {
      type: 'paragraph',
      text: 'In the arguments of a tool call, numbers written without quotes are checked too. Content filters read every number. PII rules read whole numbers only, and don\'t look for names, locations, dates or nationalities in them. A rule for card numbers can take a long ID or a timestamp in microseconds for a card number, and then the whole tool call is refused, for Mask as well as for Block. In our tests that happened to about 4 to 10 in 100 ordinary numbers with 13 to 16 digits. A US SSN written as a number has no hyphens and is not found at the default threshold. A phone number is found only when the field name says so, such as `phone`.',
    },
    {
      type: 'heading',
      id: 'answers-not-checked',
      level: 3,
      text: 'What is not checked in an answer',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Pictures, sound, and files from the provider\'s own tools. The transcript of a spoken answer is checked.' },
        { text: 'Content that the provider sends encrypted.' },
        { text: 'The pages a provider\'s own web search found. The model\'s text about them is checked, and so are the links it cites.' },
        { text: 'Field names in the arguments of a tool call. The values are checked, both text and numbers.' },
        { text: 'Names, locations, dates and nationalities in a number in the arguments of a tool call, such as a date written as 20260101. They are looked for when the number is in JSON inside a text value, or when the token limit cut the arguments off.' },
        { text: 'The technical fields of the provider, such as IDs, the names of tools, fixed labels and the token counts in `usage`.' },
      ],
    },
    {
      type: 'heading',
      id: 'answers-cost-and-logs',
      level: 3,
      text: 'Cost and logs',
    },
    {
      type: 'paragraph',
      text: 'The provider has already written an answer when it is checked, so it bills the tokens of a refused answer too. They count in your spend and budgets.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Refused answer', text: 'The call is in Request logs with status 400. Its text is not stored.' },
        { bold: 'Masked answer', text: 'When response logging stores the answer, it stores it as it was sent, with the placeholders.' },
        { bold: 'Guardrail logs', text: 'Each match is listed with "Answer" under "Found in". The matched text is stored with it, and only Admins see it. If your organization keeps original prompts, a placeholder is stored instead.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Your own logs',
      text: 'The gateway controls only what it sends and stores itself. If your app or a tool it uses writes prompts or answers to its own logs, check what they record.',
    },
    {
      type: 'heading',
      id: 'testing',
      level: 2,
      text: 'Testing guardrails',
    },
    {
      type: 'paragraph',
      text: 'Click "Test guardrails" at the top of the page to open the test modal. Paste sample text, choose under "Test as" whether it is a prompt or an answer, and click "Run test". Only the active rules for that side run, and nothing is sent to an LLM. The test shows:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Whether the text would be blocked' },
        { text: 'Each detection with the matched text and entity type' },
        { text: 'A masked preview showing what the LLM or your app would receive' },
        { text: 'Execution time in milliseconds' },
      ],
    },
    {
      type: 'heading',
      id: 'toggling',
      level: 2,
      text: 'Enabling and disabling rules',
    },
    {
      type: 'paragraph',
      text: 'Each rule has a toggle switch. Disabled rules aren\'t evaluated. You can temporarily disable a rule without deleting it, which is handy when investigating false positives.',
    },
    {
      type: 'heading',
      id: 'audit-trail',
      level: 2,
      text: 'Change history',
    },
    {
      type: 'paragraph',
      text: 'Every edit to a guardrail rule, including turning it on or off, is recorded with who made it and when. Endpoint edits are recorded too. Creating or deleting a rule is not recorded. The history is stored in the database; it is not shown in the app.',
    },
    {
      type: 'heading',
      id: 'compliance',
      level: 2,
      text: 'Compliance mapping',
    },
    {
      type: 'paragraph',
      text: 'Guardrails can support your own work on these requirements:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'EU AI Act Art. 9', text: 'Guardrails are risk mitigation measures that identify and control risks per call.' },
        { bold: 'EU AI Act Art. 10', text: 'PII rules for prompts block or mask personal data before it reaches the model (data minimization).' },
        { bold: 'EU AI Act Art. 12', text: 'Every detection is logged with timestamp, entity type, action and matched text. Only Admins see the matched text on the Logs page.' },
        { bold: 'ISO 42001 A.2', text: 'Guardrail rules are AI policies that are enforced, not just documented.' },
      ],
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'settings',
          title: 'Settings',
          description: 'Configure error behavior, replacement text and log retention for guardrails.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'analytics',
          title: 'Analytics',
          description: 'View blocked and masked request counts in the guardrails activity section.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'logs',
          title: 'Logs',
          description: 'Inspect individual requests that were blocked or masked by guardrail rules.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'endpoints',
          title: 'Endpoints',
          description: 'Guardrail rules apply globally to all endpoints listed here.',
        },
      ],
    },
  ],
};
