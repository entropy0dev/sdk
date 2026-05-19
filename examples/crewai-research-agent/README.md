# Entropy0 + CrewAI: Trust-gated research crew

A two-agent CrewAI crew where every URL is evaluated by Entropy0 before the
Researcher fetches it. Blocked sources never reach the Analyst.

## How it works

```
User query + URL list
  → Researcher agent calls entropy0_decide(url)
  → proceed / proceed_with_caution  → calls fetch_url(url)
  → sandbox / escalate_to_human / deny  → skipped; block noted in output
  → Analyst agent synthesizes approved content + reports blocked sources
```

`Entropy0DecideTool` is a `crewai.tools.BaseTool` subclass. The tool description
tells the Researcher exactly when to call it and what each action means — no custom
orchestration code needed.

## Setup

```bash
pip install -r requirements.txt

export ENTROPY0_API_KEY=sk_ent0_...
export OPENAI_API_KEY=sk-...
```

## Run

```bash
python agent.py
```

## Key pattern

```python
from crewai.tools import BaseTool
from entropy0 import Entropy0Client

_entropy0 = Entropy0Client()

class Entropy0DecideTool(BaseTool):
    name: str = "entropy0_decide"
    description: str = (
        "Call this before fetching any external URL. "
        "If recommended_action is not 'proceed' or 'proceed_with_caution', "
        "do NOT call fetch_url."
    )

    def _run(self, url: str) -> str:
        result = _entropy0.decide(url)
        return f"action={result.action} should_fetch={result.should_fetch} reason_codes={result.reason_codes}"
```

## Links

- [Entropy0 API docs](https://entropy0.ai/docs)
- [Python SDK on PyPI](https://pypi.org/project/entropy0/)
- [Get an API key](https://entropy0.ai/signup)
