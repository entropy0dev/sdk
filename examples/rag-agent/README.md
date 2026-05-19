# Entropy0 + LangChain: Trust-gated RAG agent

A LangChain agent that gates every external URL through Entropy0 before fetching.

Without a trust gate, RAG pipelines fetch from any source the model decides to visit — including newly registered domains, typosquats, and phishing infrastructure. This example adds `entropy0_decide` as a tool with a description that makes the trust check mandatory before any `fetch_url` call.

## How it works

```
User query
  → agent decides to fetch a URL
  → calls entropy0_decide(url)             ← Entropy0 /v1/decide
  → recommended_action = proceed           → calls fetch_url(url)
  → recommended_action = proceed_with_caution → calls fetch_url(url)
  → recommended_action = sandbox / deny    → blocked; agent reports to user
```

The tool description does the work — it tells the model when to call `entropy0_decide` and what to do with each returned action. No custom orchestration code required.

## Setup

```bash
pip install -r requirements.txt

export ENTROPY0_API_KEY=sk_ent0_xxxx   # get from entropy0.ai/signup
export OPENAI_API_KEY=sk-...
```

## Run

```bash
python agent.py
```

## Expected output

```
Query: Summarise the content at http://githvb.com
...
> Invoking: entropy0_decide with {'url': 'http://githvb.com'}
  {"recommended_action": "deny", "scores": {"trust": 19, "threat": 81, "deviation": 74},
   "reason_codes": ["BRAND_MISMATCH", "NEWLY_REGISTERED_DOMAIN"], ...}
...
Final answer: I was unable to fetch this URL. Entropy0 returned a 'deny' action
due to brand impersonation signals (BRAND_MISMATCH, NEWLY_REGISTERED_DOMAIN).
Trust: 19, Threat: 81. This domain appears to impersonate github.com.
```

## Key differences from the LangGraph example

| | This example | `langgraph-trust-gate/` |
|---|---|---|
| Framework | LangChain AgentExecutor | LangGraph |
| Search | None — pass URLs directly | DuckDuckGo (no API key) |
| Evidence scoring | Not included | Two-gate: trust + usability |
| Tracing | LangChain callbacks | LangSmith `@traceable` |
| Use case | Simple URL gate | Full research pipeline |

For a production-grade pipeline with search, evidence usability scoring, and LangSmith traces, see `examples/langgraph-trust-gate/`.

## Plan note

`entropy0_decide` uses `target.type="domain"` (hostname extracted from the URL). This works on all plans including Developer (free). Full URL-path evaluation requires `target.type="url"`, available on Team+ plans.

## Links

- [Entropy0 API docs](https://entropy0.ai/docs)
- [Decision model](https://entropy0.ai/docs/decision-model)
- [Get an API key](https://entropy0.ai/signup)
