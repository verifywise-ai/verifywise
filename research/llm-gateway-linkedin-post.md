# LinkedIn post — VerifyWise LLM Gateway

## Primary version (recommended)

Most companies find out what they spend on LLM calls when the invoice arrives.

They usually can't tell you which app sent customer data to a model last week, which team is quietly burning the budget, or what their agents did overnight when nobody was watching. The calls go straight from application code to the provider, and there's no record in between.

The VerifyWise LLM Gateway puts one proxy in that gap. Developers point at it with the standard OpenAI SDK, so nothing changes in their code. What changes is everything that happens on the way through.

Each team gets its own virtual key, with its own budget and rate limit. A key is stored as a hash, so the raw value is shown once and never again, and you can kill one key without touching the rest.

Guardrails inspect every request and every response. PII detection runs in-process on Presidio; content filters match the keywords or patterns you set. Anything caught is blocked or masked before it reaches the provider.

Budgets are a hard ceiling. Spend is priced per token and logged against the key that made the call. When the budget runs out, requests stop instead of billing.

Your real provider keys stay encrypted at rest and get decrypted only at the moment of the call. Application code never sees them.

The same controls reach your agents too. Traffic over MCP gets the same guardrails, plus tool approvals for the actions that carry consequence, plus a full audit trail of what each agent key did.

And because all of it runs through one place, the spend, usage and guardrail data becomes governance evidence on its own, mapped to EU AI Act articles on risk management, record-keeping and oversight.

A policy document doesn't stop ungoverned model traffic. A gate everything has to pass through does. That's what we built.

verifywise.ai

---

## Shorter version (hook-led, for higher reach)

Your developers can call any model they want, with no budget cap, no PII checks and no record of what your agents did. For most companies, that's the current state of LLM traffic.

The VerifyWise LLM Gateway puts one proxy in front of every model. Developers keep using the OpenAI SDK; the gateway adds the controls on the way through:

Per-team virtual keys, each with its own budget. Guardrails that detect and mask PII in-process. A spend cap that stops requests when the budget is gone. Provider credentials encrypted and hidden from app code. And the same guardrails, approvals and audit trail for agents over MCP.

The spend and guardrail data doubles as compliance evidence, mapped to the EU AI Act.

verifywise.ai

---

## Notes
- Tone: plain, direct, sentence case. No em dashes, no Oxford comma, no list-decoration.
- Pair with the 5-page PDF (~/Desktop/llm-gateway.pdf) as a document attachment, or page 1 PNG as the image.
- To protect reach, move the link to the first comment instead of the post body: "Walkthrough and the one-pager: verifywise.ai"
- Hashtags (optional, 3 max): #AIGovernance #EUAIAct #LLMOps
