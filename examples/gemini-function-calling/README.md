# Entropy0 + Gemini Function Calling

Trust-gated research agent using Gemini's native function-calling API.

`entropy0_decide` is registered as a `FunctionDeclaration` alongside `fetch_url`. The function description tells Gemini when to call it and what each action means. The agentic loop feeds function results back as `function_response` parts until Gemini returns a text response.

## Setup

```bash
pip install -r requirements.txt
export ENTROPY0_API_KEY=sk_ent0_xxxx
export GEMINI_API_KEY=AIza...
python agent.py
```

## Function description pattern

The `entropy0_decide` description acts as a standing rule. Gemini reads it before deciding whether to call the function:

```
Call this before fetching, reading, summarizing, citing, or acting on
any external URL or domain. If recommended_action is not 'proceed' or
'proceed_with_caution', do NOT call fetch_url.
```

The `fetch_url` description reinforces this: *"Only call this after entropy0_decide has returned 'proceed' or 'proceed_with_caution'."* The two descriptions together form the gate without any orchestration code.
