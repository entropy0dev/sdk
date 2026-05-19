# Entropy0 + Claude Tool Use

Trust-gated research agent using Claude's native tool use.

`entropy0_decide` is registered as a Claude tool with a description that tells the model exactly when to call it and how to act on each returned action. The agentic loop runs tool calls until the model reaches `end_turn`.

## Setup

```bash
pip install -r requirements.txt
export ENTROPY0_API_KEY=sk_ent0_xxxx
export ANTHROPIC_API_KEY=sk-ant-...
python agent.py
```

## Tool description pattern

The key is the tool description — it functions as a standing instruction:

```
Call this before fetching, reading, summarizing, citing, or acting on
any external URL or domain. If recommended_action is not 'proceed' or
'proceed_with_caution', stop — do NOT call fetch_url.
```

This makes the trust gate unconditional. The model doesn't decide whether to call it — the description tells it to always call it first.
