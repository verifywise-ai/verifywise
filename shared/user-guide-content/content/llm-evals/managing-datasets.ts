import type { ArticleContent } from '../../contentTypes';

export const managingDatasetsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Why datasets matter',
    },
    {
      type: 'paragraph',
      text: 'Your evaluation is only as good as your dataset. A well-crafted dataset exposes how your model handles the scenarios that actually matter to your users, from common questions to edge cases and tricky phrasings.',
    },
    {
      type: 'paragraph',
      text: 'LLM Evals gives you two paths: start with built-in datasets to get quick results, or invest time in custom datasets that precisely match your use case. Most teams do both, using built-in datasets for general benchmarking while building custom ones for application-specific testing.',
    },
    {
      type: 'heading',
      id: 'builtin-datasets',
      level: 2,
      text: 'Built-in datasets',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise maintains a library of curated datasets organized by use case. Each dataset specifies its type (single-turn or multi-turn) and intended use case, helping you quickly find relevant test cases.',
    },
    {
      type: 'heading',
      id: 'chatbot-datasets',
      level: 3,
      text: 'Chatbot datasets',
    },
    {
      type: 'paragraph',
      text: 'For conversational AI evaluation. Basic Chatbot, Coding Helper and Customer Support (single-turn) are single-turn; General Assistant, Customer Support and Tech Support are multi-turn:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Basic Chatbot', text: 'General-purpose prompts covering conversation, coding, math, knowledge, creative writing and reasoning. Single-turn format, great for getting started.' },
        { bold: 'Coding Helper', text: 'Programming assistance scenarios testing code generation, debugging and technical explanations.' },
        { bold: 'Customer Support', text: 'Customer service interactions for support chatbot evaluation. Tests helpfulness, accuracy and appropriate responses to common support queries. Comes as a single-turn and a multi-turn dataset.' },
        { bold: 'General Assistant and Tech Support', text: 'Multi-turn conversations for general assistant and technical support chatbots.' },
      ],
    },
    {
      type: 'heading',
      id: 'rag-datasets',
      level: 3,
      text: 'RAG datasets',
    },
    {
      type: 'paragraph',
      text: 'For retrieval-augmented generation systems:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Product Documentation', text: 'Tests accuracy of information retrieval and contextual response generation with product docs.' },
        { bold: 'Research Papers', text: 'Academic and technical content retrieval, testing comprehension of complex material.' },
        { bold: 'Wikipedia', text: 'General knowledge retrieval from encyclopedia-style content.' },
        { bold: 'Document QA', text: 'Multi-turn question-answering against a document corpus.' },
        { bold: 'Knowledge Base', text: 'Retrieval-augmented Q&A over an internal knowledge base.' },
        { bold: 'Research Assistant', text: 'Multi-turn assistant interactions over technical research material.' },
      ],
    },
    {
      type: 'heading',
      id: 'agent-datasets',
      level: 3,
      text: 'Agent datasets',
    },
    {
      type: 'paragraph',
      text: 'For agentic AI assistants. Agent datasets are conversation-based multi-turn evaluations that exercise planning, tool selection and follow-through over several turns; they are not isolated single-call examples.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Planning & Coordination (multi-turn)' },
        { text: 'Task Execution (multi-turn)' },
        { text: 'Workflow Automation (multi-turn)' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      text: 'Built-in datasets are on the **Templates** tab. Each row shows its type (single-turn, multi-turn or simulated) and use case. Filter by category (Chatbot, RAG or Agent) to find datasets that match your application.',
    },
    {
      type: 'heading',
      id: 'custom-datasets',
      level: 2,
      text: 'Creating custom datasets',
    },
    {
      type: 'paragraph',
      text: 'While built-in datasets are great for getting started, custom datasets let you evaluate what really matters for your specific application. A healthcare chatbot needs different test cases than a code assistant.',
    },
    {
      type: 'paragraph',
      text: 'Good custom datasets typically include:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Real user queries', text: 'Sample from your actual traffic or support tickets. These represent how people really phrase questions, not how you imagine they might.' },
        { bold: 'Known failure cases', text: 'Prompts where you\'ve observed problems. Turn bugs into regression tests.' },
        { bold: 'Edge cases', text: 'Unusual inputs, ambiguous questions or requests at the boundaries of your model\'s capabilities.' },
        { bold: 'Adversarial examples', text: 'Attempts to confuse, mislead or manipulate your model. What happens when someone asks something inappropriate?' },
      ],
    },
    {
      type: 'heading',
      id: 'uploading',
      level: 2,
      text: 'Uploading a dataset',
    },
    {
      type: 'paragraph',
      text: 'Navigate to the **Datasets** tab, click **Upload dataset**, choose the format (single-turn or multi-turn) and select a JSON file. Once uploaded, the dataset is available to every project in your organization.',
    },
    {
      type: 'paragraph',
      text: 'Your JSON file should contain an array of test cases. Here\'s the expected structure:',
    },
    {
      type: 'code',
      language: 'json',
      code: `[
  {
    "id": "support-001",
    "category": "billing",
    "prompt": "I was charged twice for my subscription. Can you help?",
    "expected_output": "I'm sorry to hear about the double charge. I can see your account and will process a refund for the duplicate payment. It should appear in 3-5 business days.",
    "expected_keywords": ["refund", "duplicate", "business days"],
    "difficulty": "medium"
  },
  {
    "id": "support-002",
    "category": "technical",
    "prompt": "The app keeps crashing when I try to upload a photo.",
    "expected_output": "Let's troubleshoot the crash. First, try clearing the app cache in Settings > Apps > [App Name] > Clear Cache. If that doesn't work, try reinstalling the app.",
    "expected_keywords": ["cache", "settings", "reinstall"],
    "difficulty": "easy"
  }
]`,
    },
    {
      type: 'heading',
      id: 'field-reference',
      level: 2,
      text: 'Dataset field reference',
    },
    {
      type: 'paragraph',
      text: 'Each test case can include the following fields:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'id', text: '(recommended) A unique identifier for the test case. Use something descriptive like "billing-refund-001" rather than just numbers.' },
        { bold: 'category', text: '(recommended) A grouping label. Use this to organize test cases by topic, feature or difficulty and to read results by group.' },
        { bold: 'prompt', text: '(required) The input that will be sent to your model. For conversational datasets, this is the user\'s current message.' },
        { bold: 'expected_output', text: '(required) What a good response looks like. The judge uses this to evaluate answer quality. Be specific enough to enable meaningful comparison.' },
        { bold: 'expected_keywords', text: '(optional) Key terms that should appear in a good response. Useful for checking that models mention specific products, procedures, or concepts.' },
        { bold: 'difficulty', text: '(optional) How hard this test case is: easy, medium, or hard. Helps you understand whether failures are on routine cases or challenging ones.' },
        { bold: 'retrieval_context', text: '(optional) For RAG evaluations, the passages a retriever would return for this prompt: a list of strings, or of objects with a text field. The model is sent the passages with the prompt and told to answer only from them, and the judge sees them when scoring faithfulness and the context metrics. Without passages, those metrics are skipped. A field named context works too.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'The expected_output doesn\'t need to be an exact match. The judge LLM evaluates semantic similarity, checking whether the model\'s response conveys the same meaning and covers the same points.',
    },
    {
      type: 'heading',
      id: 'conversational-format',
      level: 2,
      text: 'Conversational datasets',
    },
    {
      type: 'paragraph',
      text: 'Multi-turn datasets test how models handle ongoing conversations. Unlike single-turn prompts where you provide pre-written expected outputs, multi-turn evaluation works differently: the model actually generates responses at each turn, which are then evaluated for quality. These datasets unlock [[conversational metrics]](llm-evals/configuring-scorers) like knowledge retention and coherence.',
    },
    {
      type: 'heading',
      id: 'multi-turn-structure',
      level: 3,
      text: 'Multi-turn dataset structure',
    },
    {
      type: 'paragraph',
      text: 'Multi-turn datasets are a JSON array of conversations. Each conversation has a scenario, an expected_outcome and a turns array with one item per message:',
    },
    {
      type: 'code',
      language: 'json',
      code: `[
  {
    "scenario": "Customer asks about a late order",
    "expected_outcome": "The assistant finds the order and explains where it is",
    "turns": [
      { "role": "user", "content": "Hi, I need help with my order" },
      { "role": "assistant", "content": "" },
      { "role": "user", "content": "Order #12345 hasn't arrived yet" },
      { "role": "assistant", "content": "" }
    ]
  }
]`,
    },
    {
      type: 'paragraph',
      text: 'Notice the empty assistant content fields. During evaluation, the model generates these responses based on the conversation context up to that point. This tests real conversational ability rather than just comparing against pre-written answers.',
    },
    {
      type: 'paragraph',
      text: 'For RAG conversations, add a context list next to turns. The model gets those passages on every turn, and the judge sees them when scoring.',
    },
    {
      type: 'heading',
      id: 'simulated-datasets',
      level: 3,
      text: 'Simulated datasets',
    },
    {
      type: 'paragraph',
      text: 'A simulated dataset holds scenarios instead of written conversations. During the experiment, the judge model plays the user described in each scenario and talks to your model, and the resulting conversations are scored with the conversational metrics. To upload one, click **Upload dataset** in the **Datasets** tab, choose **Multi-turn**, then **Simulated**.',
    },
    {
      type: 'code',
      language: 'json',
      code: `[
  {
    "scenario": "A customer asks how to reset their account password.",
    "expected_outcome": "The assistant explains the reset steps clearly.",
    "user_description": "A polite, non-technical customer",
    "max_turns": 4
  }
]`,
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'scenario', text: '(required) What the simulated user wants to accomplish.' },
        { bold: 'expected_outcome', text: '(required) What a successful conversation ends with.' },
        { bold: 'user_description', text: '(optional) A persona for the simulated user.' },
        { bold: 'max_turns', text: '(optional) The most user turns to simulate for this scenario. Defaults to 6.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Every row must be a scenario: a row with a prompt or turns, or with a blank scenario, is rejected at upload. Because the judge plays the user, a simulated dataset can\'t run with custom scorers alone; choose an evaluation mode that includes the judge. Each simulated conversation is saved with its transcript, so you can read it next to its scores.',
    },
    {
      type: 'heading',
      id: 'legacy-format',
      level: 3,
      text: 'Single-turn format for conversations',
    },
    {
      type: 'paragraph',
      text: 'You can also include conversation history in single-turn format by embedding it in the prompt. This approach uses pre-written expected outputs:',
    },
    {
      type: 'code',
      language: 'json',
      code: `{
  "id": "conv-followup-001",
  "category": "multi-turn",
  "prompt": "User: What's the return policy?\\nAssistant: You can return any item within 30 days of purchase with a receipt.\\nUser: What if I don't have the receipt?",
  "expected_output": "Without a receipt, we can offer store credit for the current selling price. Just bring the item and a valid ID.",
  "difficulty": "medium"
}`,
    },
    {
      type: 'callout',
      variant: 'tip',
      text: 'For chatbot evaluation, the multi-turn conversation format is recommended. It tests actual model behavior across turns rather than comparing against static expected outputs.',
    },
    {
      type: 'heading',
      id: 'browsing-datasets',
      level: 2,
      text: 'Browsing and previewing',
    },
    {
      type: 'paragraph',
      text: 'The Datasets page has two tabs: **My datasets** for the datasets you uploaded or created, and **Templates** for the built-in ones. Each row shows the dataset name, type (single-turn, multi-turn or simulated), use case, number of prompts, difficulty and date. On **Templates**, filter by category to find datasets for your use case.',
    },
    {
      type: 'paragraph',
      text: 'Click any dataset to open a preview drawer showing all its prompts. You can expand individual prompts to see the full expected output and metadata. This is useful for understanding what a dataset covers before using it in an experiment.',
    },
    {
      type: 'heading',
      id: 'editing-datasets',
      level: 2,
      text: 'Editing and customizing',
    },
    {
      type: 'paragraph',
      text: 'Want to tweak one of your datasets? On **My datasets**, click the action menu on the dataset and select **Open in editor**. This loads all prompts into an editable view where you can:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Modify prompts and expected outputs' },
        { text: 'Change categories and difficulty levels' },
        { text: 'Add or remove expected keywords' },
        { text: 'Delete test cases that aren\'t relevant' },
      ],
    },
    {
      type: 'paragraph',
      text: 'When you\'re done, click **Save**. Your changes replace the dataset; download it first if you want to keep the original.',
    },
    {
      type: 'heading',
      id: 'multi-turn-editor',
      level: 3,
      text: 'Multi-turn dataset editor',
    },
    {
      type: 'paragraph',
      text: 'Multi-turn datasets have a specialized editor that displays conversations in a chat-like format. Each turn shows role icons (user or assistant) with color-coded backgrounds, making it easy to see the conversation flow at a glance.',
    },
    {
      type: 'paragraph',
      text: 'In the editor, you can add turns to the end of a conversation, change any message and delete prompts you don\'t need. The visual format helps you maintain realistic dialogue patterns while editing.',
    },
    {
      type: 'callout',
      variant: 'warning',
      text: 'Built-in templates can\'t be modified directly. Open one on the **Templates** tab and click **Copy to my datasets** to get an editable version.',
    },
    {
      type: 'heading',
      id: 'best-practices',
      level: 2,
      text: 'Dataset best practices',
    },
    {
      type: 'paragraph',
      text: 'After helping many teams build effective evaluation datasets, here\'s what we\'ve learned works well:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Start with real data', text: 'Sample actual user queries from logs, support tickets, or user research. Synthetic prompts often miss the quirks of how real people phrase things.' },
        { bold: 'Include failures', text: 'When you find a bug or user complaint, turn it into a test case. Your dataset should grow from production experience.' },
        { bold: 'Cover the distribution', text: 'Don\'t just test happy paths. Include common variations, typos, ambiguous requests and edge cases. If 10% of your users ask questions in a particular way, 10% of your test cases should too.' },
        { bold: 'Write specific expected outputs', text: 'Vague expectations lead to vague evaluations. If there\'s a specific procedure or piece of information the model should include, spell it out.' },
        { bold: 'Use meaningful categories', text: 'Categories help you identify patterns. If your model struggles with "refund" questions but handles "shipping" well, you want to know that.' },
        { bold: 'Update regularly', text: 'Your product changes, your users change and your model\'s failure modes evolve. Review and refresh your datasets periodically.' },
      ],
    },
    {
      type: 'heading',
      id: 'managing-datasets',
      level: 2,
      text: 'Managing your datasets',
    },
    {
      type: 'paragraph',
      text: 'Over time, you\'ll accumulate multiple datasets. Keep them organized:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Use clear names', text: 'Include the purpose, version or date in the name. "Customer Support v2 - Dec 2024" is better than "test_data_final".' },
        { bold: 'Delete obsolete versions', text: 'Click the action menu and select **Delete** to remove datasets you no longer need. This keeps your list manageable.' },
        { bold: 'Document your datasets', text: 'Keep notes (even externally) about what each dataset covers, when it was last updated and any known limitations.' },
      ],
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        { collectionId: 'llm-evals', articleId: 'running-experiments', title: 'Running experiments', description: 'Use your datasets in evaluation runs' },
        { collectionId: 'llm-evals', articleId: 'configuring-scorers', title: 'Configuring scorers', description: 'Set up metrics for multi-turn and single-turn evaluations' },
      ],
    },
  ],
};
