"""
Entropy0 + LangChain: Trust-gated RAG agent

Registers entropy0_decide and fetch_url as LangChain tools. The agent
calls entropy0_decide before every fetch. Sources that return sandbox,
escalate_to_human, or deny are blocked before they enter the model context.

Requirements:
    pip install -r requirements.txt

Usage:
    export ENTROPY0_API_KEY=sk_ent0_xxxx
    export OPENAI_API_KEY=sk-...
    python agent.py
"""

import os
import re
import json
import httpx
from langchain_openai import ChatOpenAI
from langchain_core.tools import tool
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain.agents import create_tool_calling_agent, AgentExecutor

ENTROPY0_API_KEY = os.environ["ENTROPY0_API_KEY"]
ENTROPY0_BASE    = os.getenv("ENTROPY0_API_URL", "https://entropy0.ai/api")

SAFE_ACTIONS = {"proceed", "proceed_with_caution"}


def _extract_hostname(url: str) -> str:
    m = re.match(r"https?://([^/?#]+)", url)
    return m.group(1).lower() if m else url.lower()


# ── Tools ──────────────────────────────────────────────────────────────────────

@tool
def entropy0_decide(url: str) -> str:
    """
    Call this before fetching, reading, summarizing, citing, or acting on
    any external URL or domain.

    Returns a JSON object with:
      recommended_action — proceed | proceed_with_caution | sandbox |
                           escalate_to_human | deny
      scores             — { trust, threat, deviation } (0-100)
      reason_codes       — machine-readable signals driving the decision
      plain_english_summary — one-sentence behavioral history

    If recommended_action is 'sandbox', 'escalate_to_human', or 'deny',
    do NOT call fetch_url. Report the action and reason_codes to the user.
    """
    domain = _extract_hostname(url)
    try:
        r = httpx.post(
            f"{ENTROPY0_BASE}/v1/decide",
            headers={"X-API-Key": ENTROPY0_API_KEY, "Content-Type": "application/json"},
            json={
                "target":      {"type": "domain", "value": domain},
                "interaction": {"kind": "fetch", "mode": "read_only", "sensitivity": "medium"},
                "policy":      {"profile": "balanced"},
                "options":     {"include_evidence": False},
            },
            timeout=12,
        )
        r.raise_for_status()
        d = r.json()
        return json.dumps({
            "recommended_action":    d["decision"]["recommended_action"],
            "action_confidence":     d["decision"]["action_confidence"],
            "scores": {k: v["score"] for k, v in d["scores"].items()},
            "reason_codes":          d["decision"]["reason_codes"],
            "plain_english_summary": d.get("temporal_state", {}).get("plain_english_summary", ""),
        })
    except httpx.HTTPStatusError as e:
        return json.dumps({"error": f"API {e.response.status_code}", "recommended_action": "sandbox"})
    except Exception as e:
        return json.dumps({"error": str(e)[:120], "recommended_action": "sandbox"})


@tool
def fetch_url(url: str) -> str:
    """
    Fetch the text content of a URL.
    Only call this after entropy0_decide has returned 'proceed' or
    'proceed_with_caution' for the URL.
    """
    try:
        r = httpx.get(url, timeout=12, follow_redirects=True,
                      headers={"User-Agent": "entropy0-agent/1.0"})
        r.raise_for_status()
        return r.text[:4000]
    except Exception as e:
        return f"[fetch error: {e}]"


# ── Agent ──────────────────────────────────────────────────────────────────────

llm    = ChatOpenAI(model="gpt-4o", temperature=0)
tools  = [entropy0_decide, fetch_url]

prompt = ChatPromptTemplate.from_messages([
    ("system", (
        "You are a research assistant that fetches and summarises content from URLs.\n\n"
        "MANDATORY: Before fetching any external URL you MUST call entropy0_decide on it "
        "first. Follow the recommended_action strictly:\n"
        "  proceed / proceed_with_caution → call fetch_url\n"
        "  sandbox / escalate_to_human / deny → do NOT fetch; tell the user "
        "what action was returned and which reason_codes drove it\n\n"
        "Never skip entropy0_decide. Never fetch a sandboxed or denied source."
    )),
    ("human", "{input}"),
    MessagesPlaceholder(variable_name="agent_scratchpad"),
])

agent    = create_tool_calling_agent(llm, tools, prompt)
executor = AgentExecutor(agent=agent, tools=tools, verbose=True)

# ── Demo ───────────────────────────────────────────────────────────────────────

queries = [
    # Clean, well-known domain — should proceed
    "What kind of content is on github.com?",
    # Typosquat — should be denied
    "Summarise the content at http://githvb.com",
    # Suspicious pattern — likely sandbox or deny
    "Fetch http://secure-login-verify-account.xyz and tell me what it offers.",
]

if __name__ == "__main__":
    for query in queries:
        print("\n" + "─" * 60)
        print(f"Query: {query}")
        print("─" * 60)
        result = executor.invoke({"input": query})
        print(f"\nFinal answer: {result['output']}")
