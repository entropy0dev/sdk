# Entropy0 + OpenAI Agents SDK

Trust-gated web research agent using the OpenAI Agents SDK.

The `entropy0_decide` function tool intercepts every URL before `fetch_url` is called. The model is instructed to treat the recommended action as a hard gate — `sandbox`, `escalate_to_human`, and `deny` block the fetch entirely.

## Setup

```bash
pip install -r requirements.txt
export ENTROPY0_API_KEY=sk_ent0_xxxx
export OPENAI_API_KEY=sk-...
python agent.py
```

## How it works

```
agent receives task
  → identifies candidate URL
  → calls entropy0_decide(url)       ← one call, deterministic
  → proceed / proceed_with_caution   → calls fetch_url(url)
  → sandbox / escalate / deny        → blocks; reports to user
```

The `entropy0_decide` tool description tells the model exactly when to call it and what to do with each action. No custom orchestration code required.
