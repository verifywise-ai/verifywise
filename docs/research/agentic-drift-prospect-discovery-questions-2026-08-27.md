# Prospect Discovery — Agentic Governance, Drift & Performance Monitoring

> **Date:** 2026-08-27
> **Context:** Limited inbound signal. Prospect is interested in AI governance + drift + performance monitoring. Runs an agentic framework for **data integration with Claude**; sees **10–15% hallucinations**; has **"people dependency to track what the model does"**; asked **"if 7 different agents do different parts of the SDLC, how do you track the drift?"** Primarily on **AWS**.
> **Purpose:** Qualify before designing/pitching. Each question is tied to a real VerifyWise capability or gap so we don't build/claim the wrong thing.

---

## Why we need discovery first (the reframe)

The prospect said "drift," but the signal actually bundles **three different problems** at different maturity levels in VerifyWise:

1. **Hallucinations (quality/reliability)** — addressable, but only *offline* today (LLM Evals faithfulness/hallucination scoring). Real-time *blocking* is a gap.
2. **"People dependency to track what the model does" (observability)** — **strongest fit.** Agent Control's per-agent tool-call audit trail answers this today.
3. **"Track drift across 7 agents" (per-agent behavioral drift)** — **greenfield.** The data substrate exists (`agent_key_id`, `agent_run_id`, timestamps, guardrail outcomes) but the trending/alerting/drift layer does not.

Also: **they're on AWS; our agent discovery is Azure-only**, and the AI Gateway is an *active proxy* they must route through — not a passive tap. Both materially affect fit. These are the things discovery must pin down.

---

## Honest fit snapshot (what we can/can't say today)

| Prospect pain | VerifyWise today | Gap / new build |
|---|---|---|
| People dependency to track agents | **Real:** per-agent `sk-mcp-*` identity; every tool call logged pre/post with `agent_key_id`; Activity log + Runs UI | — |
| 10–15% hallucinations | **Real (offline):** LLM Evals DeepEval faithfulness/hallucination score, trendable per agent if outputs are captured | **Real-time hallucination blocking** (inline faithfulness guardrail) = new build |
| Track drift across 7 agents | **Substrate only:** per-agent identity + timestamped tool/guardrail/spend rows | **Per-agent drift dashboard / trending / alerting** = new build |
| Real-time guardrails (Claude on AWS) | **Real:** AI Gateway proxies Claude via LiteLLM; inline PII + content filter (BLOCK/MASK); spend/latency/audit capture | Requires them to **re-point agents through the Gateway** (active proxy) |
| AWS agent discovery | — | **No AWS/Bedrock connector** (Azure AI Foundry only). New build. |

**One-line honest positioning:** *Today we give you per-agent identity, real-time PII/content guardrails, a full tool-call audit trail (kills the people-dependency), and offline hallucination scoring. A literal "drift across 7 agents" dashboard and real-time hallucination blocking are on the roadmap / co-build, not shipping features.*

---

## Discovery questions (grouped; each tied to a fit decision)

### A. The agentic stack (determines integration path & effort)
1. **What agentic framework are you using?** (LangGraph, CrewAI, AWS Bedrock Agents, Strands, custom orchestration?) — *Decides whether we integrate at the framework level or purely at the model-call/proxy level.*
2. **Claude via Anthropic API direct, or via AWS Bedrock?** — *Bedrock changes the integration story: does our LiteLLM-based AI Gateway sit in front of Bedrock calls, or do they call Bedrock SDK directly? This is the single biggest technical unknown.*
3. **Are you open to routing agent LLM/tool traffic through a gateway/proxy?** — *Our real-time guardrails + per-agent capture require an active proxy (re-pointing the API base), not a passive tap. If they can't route through it, the real-time story is off the table and we're offline-only.*
4. **Do the agents call tools/functions (MCP or otherwise), or just the LLM?** — *Our tool-call audit trail (the observability win) needs tool calls flowing through the MCP gateway. Pure LLM-only agents get less of the observability value.*

### B. What "drift" means to THEM (determines what we'd even measure)
5. **When you say "track the drift," drift of what?** Options to probe: output *quality* degrading over time / behavioral *consistency* (same input → different agent behavior) / one agent's outputs diverging from another's / *cost/latency* creep / prompt-or-model-version change effects. — *Our research shows "drift" means very different things; without this the feature is unscoped.*
6. **Do you have ground truth / golden outputs for the data-integration task?** — *Critical. Without labels we can measure that behavior *shifted*, not that it got *worse*. Determines whether we can do quality drift or only distributional/behavioral drift.*
7. **For the 7 SDLC agents — is "drift" per-agent, or drift of the whole pipeline's end-to-end output?** — *Per-agent vs system-level is a big scope fork.*

### C. The hallucination problem (the concrete, demoable pain)
8. **Where do the hallucinations hurt most — and do you need to BLOCK them in real time, or is detecting/quantifying/trending them enough?** — *Detect+trend = we can do offline today. Block-in-real-time = new inline-faithfulness-guardrail build.*
9. **Can you capture a representative dataset of that agent's inputs + outputs (± expected outputs)?** — *That's the raw material for LLM Evals faithfulness scoring — the fastest way to put a real number on their "10–15%."*

### D. Buyer & compliance (determines whether we lead governance or ops)
10. **Who owns this internally — a compliance/risk/governance function, or an ML/platform/SRE team?** — *Governance buyer → lead with control-mapping + audit trail + evidence. Ops buyer → lead with observability + real-time guardrails. Changes the whole pitch.*
11. **Are you under (or preparing for) any framework — EU AI Act, NIST AI RMF, ISO 42001, SOC 2, a financial MRM regime?** — *If yes, our governance-wrapper differentiator (drift → revalidation trigger, evidence, attestation) is the wedge, not the metric.*
12. **What does "people dependency" cost you today** — how many people, doing what, how often? — *Quantifies the observability pain = the clearest near-term ROI story.*

### E. Environment & scale (feasibility)
13. **AWS specifics** — Bedrock? EKS/ECS/Lambda for the agents? Any constraint on running a proxy/gateway in their VPC (data residency, no-egress)? — *Deployment shape; whether our Gateway can live where their agents run.*
14. **Volume** — requests/day across the 7 agents, and how many distinct agent "identities" really (7 fixed, or dynamic)? — *Sizing + whether per-agent-key identity model fits.*
15. **Timeline & appetite** — evaluating now vs 6-months-out; interested in a POC/co-build, or only shippable features? — *Decides whether the greenfield drift work is worth scoping for this deal.*

---

## The "how do you track drift across 7 agents?" answer (draft POV — validate against discovery before using)

Honest, non-overclaiming version to say on a call:

> "Two layers. **Today:** each of your 7 agents gets its own identity in VerifyWise, and every tool call and model call it makes is captured — what it did, when, with what arguments, and whether it hit a guardrail — so you replace the manual tracking with an audit trail and per-agent activity view. On top of that, you can run each agent's outputs through our eval harness to score hallucination/faithfulness and watch that number per agent.
>
> **Where we'd co-build for you:** turning those per-agent signals into a *drift* view — trending each agent's guardrail-violation rate, denial rate, and faithfulness score over time, with thresholds that fire when an agent's behavior shifts, and — because we're a governance platform — wiring a breach into a review/revalidation workflow with an evidence trail, not just a chart. That last part is our differentiator over pure observability tools: drift becomes a governed event, not just an alert."

This is truthful: it separates shipping capability from co-build, and leads with the governance angle only if discovery Q10/Q11 say they're a governance buyer.

---

## Recommended sequence
1. **Send/ask the Section A + B + C questions first** (stack, what-drift-means, hallucination) — these unblock everything and are non-threatening.
2. Based on Q10/Q11, decide governance-led vs ops-led framing.
3. If ground truth exists (Q6/Q9), propose a **fast, concrete first step**: score their data-integration agent's hallucination rate via LLM Evals — turns "10–15%" into a real, trended number and proves value before any drift build.
4. Only scope the greenfield per-agent-drift build (ties into the [drift research doc](llm-evals-drift-competitive-and-methods-2026-08-27.md)) if Q15 says the deal justifies it.

## Related
- Drift research (methods + governance + competitors): `docs/research/llm-evals-drift-competitive-and-methods-2026-08-27.md`
- Agent Control capability audit: findings folded into the fit snapshot above (per-agent keys, tool-call audit, guardrails all real; per-agent drift + AWS discovery + realtime hallucination-block are gaps).
