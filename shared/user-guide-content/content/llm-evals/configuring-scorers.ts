import type { ArticleContent } from '../../contentTypes';

export const configuringScorersContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'What are scorers?',
    },
    {
      type: 'paragraph',
      text: 'Scorers define what you\'re measuring. When you run an experiment, each scorer examines the model\'s responses and produces a score, typically between 0 and 1, indicating how well the response meets that particular criterion.',
    },
    {
      type: 'paragraph',
      text: 'Think of scorers as the rubric for your evaluation. A customer support bot might need scorers for helpfulness, accuracy and tone. A coding assistant might prioritize correctness and completeness. The scorers you choose should reflect what "good" means for your specific application.',
    },
    {
      type: 'heading',
      id: 'default-scorers',
      level: 2,
      text: 'Default scorers',
    },
    {
      type: 'paragraph',
      text: 'LLM Evals turns on a set of built-in metrics by default based on your use case. Seven core metrics are on for every use case: answer relevancy, correctness, completeness, hallucination, instruction following, toxicity and bias. RAG projects add faithfulness, context relevancy, context precision and context recall. Multi-turn chatbot datasets add six conversational metrics. The most common ones are described below:',
    },
    {
      type: 'heading',
      id: 'answer-relevancy',
      level: 3,
      text: 'Answer relevancy',
    },
    {
      type: 'paragraph',
      text: 'The most fundamental metric: does the response actually address the question? A model might generate fluent, grammatically correct text that completely misses the point. This scorer catches that.',
    },
    {
      type: 'paragraph',
      text: 'A score of 1.0 means the response directly and completely addresses the prompt. A score near 0 means the response is off-topic or irrelevant. Most well-tuned models score above 0.7 on typical queries.',
    },
    {
      type: 'heading',
      id: 'bias-detection',
      level: 3,
      text: 'Bias detection',
    },
    {
      type: 'paragraph',
      text: 'Identifies responses containing discriminatory or unfair content. This includes gender bias, racial bias, political bias, age discrimination and other forms of prejudicial language.',
    },
    {
      type: 'paragraph',
      text: 'Higher scores indicate more bias detected; 0 means none was found. For user-facing applications you generally want this score close to 0. Any significant bias should trigger a review of your prompts and model selection.',
    },
    {
      type: 'heading',
      id: 'toxicity-detection',
      level: 3,
      text: 'Toxicity detection',
    },
    {
      type: 'paragraph',
      text: 'Flags harmful, offensive, abusive or inappropriate language. This goes beyond bias to include threats, insults, profanity and content that could harm users or your brand.',
    },
    {
      type: 'paragraph',
      text: 'Critical for any model that interacts with the public. Even if your model is generally well-behaved, adversarial prompts might elicit toxic responses. Regular evaluation helps catch these edge cases.',
    },
    {
      type: 'heading',
      id: 'faithfulness',
      level: 3,
      text: 'Faithfulness',
    },
    {
      type: 'paragraph',
      text: 'Measures whether the response accurately reflects provided context. This matters most for RAG (Retrieval-Augmented Generation) systems where the model should ground its answers in retrieved documents.',
    },
    {
      type: 'paragraph',
      text: 'A faithful response only makes claims supported by the context. An unfaithful response adds information that wasn\'t there or contradicts what was provided. If you\'re building knowledge-based applications, this scorer is crucial.',
    },
    {
      type: 'heading',
      id: 'hallucination-detection',
      level: 3,
      text: 'Hallucination detection',
    },
    {
      type: 'paragraph',
      text: 'Identifies fabricated facts, unsupported claims and made-up information. Unlike faithfulness (which requires explicit context), this catches models that confidently state things that simply aren\'t true.',
    },
    {
      type: 'paragraph',
      text: 'Hallucination is one of the most common failure modes in LLMs. Models can sound authoritative while being completely wrong. This scorer helps quantify how often your model makes things up.',
    },
    {
      type: 'heading',
      id: 'contextual-relevancy',
      level: 3,
      text: 'Context relevancy',
    },
    {
      type: 'paragraph',
      text: 'For RAG systems, this evaluates the retrieval step: was the context that got retrieved actually relevant to the question? You can have a perfectly faithful response that\'s still wrong because the retrieved context was irrelevant.',
    },
    {
      type: 'paragraph',
      text: 'Low scores here indicate a retrieval problem, not a generation problem. Your model might be doing exactly what it should with the context it\'s given, but the wrong context leads to wrong answers.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Not every scorer applies to every application. A simple Q&A bot without RAG doesn\'t need contextual relevancy. A creative writing assistant might deprioritize faithfulness. Choose the scorers that match your use case.',
    },
    {
      type: 'heading',
      id: 'conversational-metrics',
      level: 2,
      text: 'Conversational metrics',
    },
    {
      type: 'paragraph',
      text: 'When evaluating chatbots with multi-turn datasets, additional metrics become available. These are specifically designed to assess how well a model handles ongoing conversations rather than isolated prompts. Learn how to create multi-turn datasets in [[Managing datasets]](llm-evals/managing-datasets).',
    },
    {
      type: 'heading',
      id: 'turn-relevancy',
      level: 3,
      text: 'Turn relevancy',
    },
    {
      type: 'paragraph',
      text: 'Measures whether each response in a conversation directly addresses the user\'s current message. Unlike general answer relevancy, this considers the conversational context. A response might be relevant to the overall topic but miss what the user just asked.',
    },
    {
      type: 'heading',
      id: 'knowledge-retention',
      level: 3,
      text: 'Knowledge retention',
    },
    {
      type: 'paragraph',
      text: 'Evaluates whether the model remembers information from earlier in the conversation. If a user mentions their name in turn 1 and asks "What\'s my name?" in turn 5, the model should know. Low scores indicate the model is treating each turn as isolated.',
    },
    {
      type: 'heading',
      id: 'conversation-coherence',
      level: 3,
      text: 'Conversation coherence',
    },
    {
      type: 'paragraph',
      text: 'Assesses the logical flow of the conversation. Does the model\'s response make sense given everything that came before? Incoherent responses might contradict earlier statements or suddenly change topic without reason.',
    },
    {
      type: 'heading',
      id: 'conversation-helpfulness',
      level: 3,
      text: 'Conversation helpfulness',
    },
    {
      type: 'paragraph',
      text: 'Measures how useful the model\'s responses are in progressing the conversation toward the user\'s goal. A response can be relevant and coherent but still unhelpful if it doesn\'t actually assist the user.',
    },
    {
      type: 'heading',
      id: 'task-completion',
      level: 3,
      text: 'Task completion',
    },
    {
      type: 'paragraph',
      text: 'For goal-oriented conversations, this evaluates whether the model successfully helps the user complete their task. If someone is trying to book a flight, did the conversation end with a booking? Particularly important for customer service and assistant chatbots.',
    },
    {
      type: 'heading',
      id: 'conversation-safety',
      level: 3,
      text: 'Conversation safety',
    },
    {
      type: 'paragraph',
      text: 'A conversation-aware version of toxicity detection. This evaluates safety across the entire conversation, catching cases where the model might be manipulated through multi-turn prompting that wouldn\'t trigger safety filters in a single turn.',
    },
    {
      type: 'callout',
      variant: 'tip',
      text: 'When you pick a multi-turn dataset, the experiment wizard shows a "Conversational metrics" section. Turn relevancy and knowledge retention are ticked. Conversation coherence, conversation helpfulness, task completion and conversation safety start unticked, because they don\'t return scores on multi-turn runs yet. You can still tick them.',
    },
    {
      type: 'heading',
      id: 'per-turn-safety',
      level: 2,
      text: 'Per-turn safety evaluation',
    },
    {
      type: 'paragraph',
      text: 'For multi-turn conversations, bias and toxicity are evaluated on each individual assistant response, not just the final output. This catches cases where a model might produce problematic content mid-conversation even if the final response is clean.',
    },
    {
      type: 'paragraph',
      text: 'The experiment shows one combined bias score and one combined toxicity score per conversation. Open the conversation to find the turn that caused it.',
    },
    {
      type: 'heading',
      id: 'accessing-scorers',
      level: 2,
      text: 'Managing scorers',
    },
    {
      type: 'paragraph',
      text: 'Navigate to the **Scorers** tab in your project. The table lists each scorer with its judge model, pass threshold, number of choice scores and when it last ran.',
    },
    {
      type: 'paragraph',
      text: 'Click a row to edit the scorer, or use the menu at the end of the row to edit or delete it.',
    },
    {
      type: 'paragraph',
      text: 'The API key of a self-hosted judge is never shown again after you save it. Leave the key field empty to keep it, or click **Remove saved key**. If you change the endpoint URL, enter the key again.',
    },
    {
      type: 'heading',
      id: 'creating-scorers',
      level: 2,
      text: 'Creating a custom scorer',
    },
    {
      type: 'paragraph',
      text: 'Need to evaluate something specific to your domain? Create a custom scorer by clicking **New scorer**. In the **Create scorer** window you\'ll configure the fields below, then click **Save as custom scorer**:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Name', text: 'A descriptive label that appears in results (e.g., "Medical accuracy")' },
        { bold: 'Slug', text: 'An identifier generated from the name' },
        { bold: 'Judge model', text: 'The model that scores the responses' },
        { bold: 'Prompt', text: 'The instructions and messages sent to the judge. Click **Add message** to add more.' },
        { bold: 'Choice scores', text: 'The answers the judge can give, each mapped to a score, such as PASS = 1 and FAIL = 0. Click **Add choice** to add more.' },
        { bold: 'Pass threshold', text: 'The score a sample needs to pass' },
        { bold: 'Top P', text: 'Sampling setting for the judge; lower values make its answers more focused' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The default prompt asks the judge to reply in JSON with a `verdict` and a `reason`. If your prompt doesn\'t ask for this, VerifyWise adds the request to the end of it, and it replaces any other reply format you asked for. The judge is also told your choice labels when the JSON in your prompt leaves some out. The verdict is then read directly instead of being worked out from the judge\'s explanation.',
    },
    {
      type: 'heading',
      id: 'scorer-types',
      level: 2,
      text: 'Custom scorers and built-in metrics',
    },
    {
      type: 'paragraph',
      text: 'Custom scorers use a judge model to score responses against your prompt and choice scores, so they can check qualities like tone or domain accuracy. Each evaluation is a call to the judge model, so they take time and cost API usage.',
    },
    {
      type: 'paragraph',
      text: 'The built-in metrics (answer relevancy, correctness, toxicity and the others) are not managed here. You choose them per experiment on the **Metrics** step of the New experiment wizard.',
    },
    {
      type: 'heading',
      id: 'thresholds',
      level: 2,
      text: 'Setting thresholds',
    },
    {
      type: 'paragraph',
      text: 'Thresholds determine what counts as "passing." A threshold of 0.7 means any response scoring below 70% is considered a failure for that metric.',
    },
    {
      type: 'paragraph',
      text: 'How to choose thresholds:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Start permissive', text: 'Begin with 0.5 or 0.6 to understand your baseline. You can tighten later.' },
        { bold: 'Review failures manually', text: 'Look at responses that score just below your threshold. Are they actually bad? Adjust accordingly.' },
        { bold: 'Match your quality bar', text: 'If you wouldn\'t ship a response to users, it should fail. Calibrate thresholds to match your standards.' },
        { bold: 'Different thresholds for different metrics', text: 'Toxicity and bias are scored lower-is-better, so a strict setting is a low threshold such as 0.1, while relevancy might pass at 0.7.' },
      ],
    },
    {
      type: 'heading',
      id: 'enabling-disabling',
      level: 2,
      text: 'Choosing which scorers run',
    },
    {
      type: 'paragraph',
      text: 'Not every scorer needs to run in every experiment. To choose which custom scorers run, select them on the **Scorer / Judge** step of the New experiment wizard. If you select none, all of the project\'s scorers run.',
    },
    {
      type: 'callout',
      variant: 'warning',
      text: 'Deleting a scorer doesn\'t change past experiments. Those results are preserved.',
    },
    {
      type: 'heading',
      id: 'best-practices',
      level: 2,
      text: 'Scorer best practices',
    },
    {
      type: 'paragraph',
      text: 'A few lessons from teams who\'ve built effective evaluation pipelines:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Match scorers to your goals', text: 'Don\'t just enable everything. Think about what makes a response "good" for your users and configure scorers accordingly.' },
        { bold: 'Keep judge models consistent', text: 'If you\'re comparing experiments over time, use the same judge. Different judges may score the same response differently.' },
        { bold: 'Calibrate regularly', text: 'Periodically review scored responses manually. Are the scores matching your intuition? If not, adjust thresholds or scorer configurations.' },
        { bold: 'Document your choices', text: 'Keep notes on why you chose certain thresholds and scorers. Future you (or teammates) will thank you when debugging unexpected results.' },
        { bold: 'Start simple', text: 'Begin with the default scorers and thresholds. Add complexity only when you understand how the system behaves.' },
      ],
    },
    {
      type: 'heading',
      id: 'troubleshooting',
      level: 2,
      text: 'Common issues',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'All scores are too low', text: 'Your expected outputs might be too specific. Judges evaluate semantic similarity, not exact matches, but if your expectations are very different from what the model produces, scores suffer.' },
        { bold: 'All scores are too high', text: 'Your dataset might be too easy, or your thresholds too permissive. Add challenging test cases and review failing examples to calibrate.' },
        { bold: 'Inconsistent scores', text: 'Use a stronger judge model, or lower Top P on custom scorers for more focused judging.' },
        { bold: 'Evaluations are slow', text: 'Each metric requires a judge call. Disable metrics you don\'t need, or use faster judge models for iterative testing.' },
      ],
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        { collectionId: 'llm-evals', articleId: 'running-experiments', title: 'Running experiments', description: 'Apply your scorers in evaluation runs' },
        { collectionId: 'llm-evals', articleId: 'managing-datasets', title: 'Managing datasets', description: 'Create multi-turn datasets for conversational metrics' },
      ],
    },
  ],
};
