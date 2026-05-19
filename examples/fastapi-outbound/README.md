# Entropy0 + FastAPI: automatic outbound trust gating

Every outbound `httpx` call made by this FastAPI app is automatically gated
through Entropy0. One transport at startup — no per-route changes.

## How it works

```
POST /fetch {"url": "https://..."}
  → AsyncEntropy0Transport intercepts the httpx request
  → proceed / proceed_with_caution  → request passes through
  → sandbox / escalate_to_human / deny  → BlockedByEntropy0Error → HTTP 451
```

The two shared clients are created once in the FastAPI lifespan:

```python
_gated  = httpx.AsyncClient(transport=AsyncEntropy0Transport(on_block="raise"), timeout=15)
_shadow = httpx.AsyncClient(transport=AsyncEntropy0Transport(on_block="warn"),  timeout=15)
```

| Client    | `on_block` | Effect                                    |
|-----------|------------|-------------------------------------------|
| `_gated`  | `raise`    | Blocked → `BlockedByEntropy0Error` → 451  |
| `_shadow` | `warn`     | Blocked → log warning, request proceeds   |

Use `_shadow` during rollout to observe what would be blocked without
disrupting live traffic.

## Setup

```bash
pip install -r requirements.txt

export ENTROPY0_API_KEY=sk_ent0_...
```

## Run

```bash
uvicorn main:app --reload
```

## Endpoints

| Method | Path            | Description                                  |
|--------|-----------------|----------------------------------------------|
| POST   | `/fetch`        | Fetch a URL — blocked sources return 451     |
| POST   | `/fetch/shadow` | Fetch in observation mode — never blocks     |
| POST   | `/fetch/batch`  | Concurrent fetch; blocked sources separated  |

### Example

```bash
# Allowed source
curl -X POST http://localhost:8000/fetch \
  -H "Content-Type: application/json" \
  -d '{"url": "https://entropy0.ai/docs"}'

# Blocked source → 451
curl -X POST http://localhost:8000/fetch \
  -H "Content-Type: application/json" \
  -d '{"url": "https://secure-login-verify.xyz"}'
```

## Links

- [Entropy0 API docs](https://entropy0.ai/docs)
- [Python SDK on PyPI](https://pypi.org/project/entropy0/)
- [Get an API key](https://entropy0.ai/signup)
