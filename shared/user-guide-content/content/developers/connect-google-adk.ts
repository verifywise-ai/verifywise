import type { ArticleContent } from '../../contentTypes';

export const connectGoogleAdkContent: ArticleContent = {
  blocks: [
    { type: 'heading', id: 'overview', level: 2, text: 'Connect Google ADK agents' },
    { type: 'paragraph', text: 'Agents built with the Google Agent Development Kit (ADK) for Python connect to VerifyWise in three places: their Python function tools, their MCP tools and their model calls. Connect the ones your agent uses.' },
    { type: 'table', columns: [
      { key: 'part', label: 'What the agent does', width: '30%' },
      { key: 'how', label: 'How to connect it', width: '70%' },
    ], rows: [
      { part: 'Runs a Python function', how: 'Add @governed to the function.' },
      { part: 'Uses tools from an MCP server', how: 'Add the server in VerifyWise and point McpToolset at the VerifyWise MCP address.' },
      { part: 'Calls a model', how: 'Point the LiteLlm model at your VerifyWise endpoint.' },
    ]},
    { type: 'paragraph', text: 'The steps on this page were checked with ADK 2.17.1, which needs Python 3.11 or later.' },
    { type: 'heading', id: 'before', level: 2, text: 'Before you start' },
    { type: 'bullet-list', items: [
      { bold: 'An agent key', text: 'It starts with sk-mcp- and identifies the agent for its tool calls. Create it in Enforce > Agent controls > Agent keys.' },
      { bold: 'A virtual key', text: 'It starts with sk-vw- and is used for model calls. You only need it if the agent\'s model calls go through VerifyWise.' },
    ]},
    { type: 'paragraph', text: 'Install the packages and set the environment variables:' },
    { type: 'code', language: 'bash', code: 'pip install "google-adk[mcp]" "litellm>=1.84,<1.106.3"\npip install "verifywise-agent-control @ git+https://github.com/verifywise-ai/verifywise.git@sdk-py-v0.4.0#subdirectory=sdks/python/verifywise-agent-control"\n\nexport VW_GATEWAY_URL=https://your-verifywise-host   # the URL you open VerifyWise at\nexport VW_AGENT_KEY=sk-mcp-...                       # your agent key\nexport VW_VIRTUAL_KEY=sk-vw-...                      # your virtual key, read by the example below\nexport VW_FAIL_MODE=closed                           # refuse tool calls while VerifyWise can\'t be reached' },
    { type: 'callout', variant: 'warning', title: 'Choose what happens in an outage', text: 'Without VW_FAIL_MODE=closed, the functions you marked with @governed still run while VerifyWise can\'t be reached.' },
    { type: 'heading', id: 'functions', level: 2, text: '1. Python functions' },
    { type: 'paragraph', text: 'Add @governed to every function you give the agent. Each call is checked before the function runs, and its result is recorded after.' },
    { type: 'code', language: 'python', code: 'from google.adk.tools import ToolContext\nfrom verifywise_agent_control import governed\n\n@governed\nasync def refund_order(order_id: str, amount: float, tool_context: ToolContext) -> dict:\n    """Refund an order."""\n    ...' },
    { type: 'paragraph', text: 'Add a tool_context: ToolContext parameter even if the function doesn\'t use it. ADK fills it in, and VerifyWise uses its session id to group the calls into a run. The context itself is not sent to VerifyWise, and the model doesn\'t see it.' },
    { type: 'paragraph', text: 'Write the functions as async def when they may need a human approval. A regular function holds up everything else on the same event loop while it waits.' },
    { type: 'bullet-list', items: [
      { bold: 'Parameter types', text: 'Use text, numbers, true/false, lists and dictionaries. Calls with a Pydantic model or an Enum parameter are always refused, because the package only sends values it can check exactly.' },
      { bold: 'Streaming tools', text: 'Functions that use yield don\'t work with @governed. Return the result instead.' },
    ]},
    { type: 'callout', variant: 'warning', title: 'Every function needs its own @governed', text: 'A function without the decorator runs without a check and does not appear in Activity.' },
    { type: 'heading', id: 'mcp', level: 2, text: '2. MCP tools' },
    { type: 'paragraph', text: 'Add the MCP server in VerifyWise first, then connect the agent to VerifyWise instead of to the server. The header_provider line puts the calls in the same run as the rest of the session.' },
    { type: 'code', language: 'python', code: 'import os\nfrom google.adk.tools.mcp_tool import McpToolset\nfrom google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams\n\nmcp_tools = McpToolset(\n    connection_params=StreamableHTTPConnectionParams(\n        url=os.environ["VW_GATEWAY_URL"] + "/v1/mcp",\n        headers={"Authorization": "Bearer " + os.environ["VW_AGENT_KEY"]},\n    ),\n    header_provider=lambda context: {"x-vw-agent-run-id": context.session.id},\n)' },
    { type: 'paragraph', text: 'These tools don\'t need @governed.' },
    { type: 'heading', id: 'models', level: 2, text: '3. Model calls' },
    { type: 'paragraph', text: 'Use ADK\'s LiteLlm model. Write litellm_proxy/ followed by the slug of your VerifyWise endpoint. With that prefix ADK sends its session id with every model call, so the calls join the same run.' },
    { type: 'code', language: 'python', code: 'from google.adk.agents import LlmAgent\nfrom google.adk.models.lite_llm import LiteLlm\n\nroot_agent = LlmAgent(\n    name="support_agent",\n    model=LiteLlm(\n        model="litellm_proxy/your-endpoint-slug",\n        api_base=os.environ["VW_GATEWAY_URL"] + "/v1",\n        api_key=os.environ["VW_VIRTUAL_KEY"],\n    ),\n    instruction="Help customers with their orders.",\n    tools=[refund_order, mcp_tools],\n)' },
    { type: 'heading', id: 'check', level: 2, text: 'Check that it works' },
    { type: 'paragraph', text: 'Run the agent once and ask it to use a tool. The tool call appears in Activity, and Runs shows one run whose id is the ADK session id, with the model calls and tool calls in order.' },
    { type: 'paragraph', text: 'When a function call is refused, the model gets "Blocked by VerifyWise policy: <reason>" as the result and the agent continues. When a call needs approval, the function waits for the decision for up to VW_APPROVAL_WAIT seconds (120 by default). If nobody decides in time, the call is refused.' },
    { type: 'heading', id: 'limits', level: 2, text: 'What is not checked' },
    { type: 'bullet-list', items: [
      { bold: 'Tools that run inside the model', text: 'Google Search, Vertex AI Search and code execution on the model\'s side never reach your agent\'s code, so VerifyWise can\'t check them as tool calls.' },
      { bold: 'Ready-made ADK tools', text: 'Toolsets that come with ADK, such as the BigQuery toolset, are not your functions, so @governed doesn\'t cover them. Wrap the calls you need in your own function, or use an MCP server.' },
      { bold: 'Calls that go around VerifyWise', text: 'An agent that has direct credentials for a model or an MCP server can still use them. Give the agent only its VerifyWise keys, and use network rules to limit where it can connect.' },
    ]},
    { type: 'article-links', title: 'Related articles', items: [
      { collectionId: 'developers', articleId: 'connect-python-agents', title: 'Connect Python agents', description: 'All settings of the Python package, and other frameworks.' },
      { collectionId: 'developers', articleId: 'governing-tool-calls', title: 'Governing tool calls', description: 'The decisions, approvals and fail-modes in detail.' },
      { collectionId: 'ai-gateway', articleId: 'mcp-runs', title: 'Runs', description: 'Read an agent\'s model calls and tool calls together.' },
    ]},
  ],
};
