"""
Entropy0 + OpenAI Agents SDK: Trust-gated web research agent

The agent calls entropy0_decide before fetching any external URL.
Sources that return sandbox, escalate_to_human, or deny are blocked
before they enter the model context.

Requirements:
    pip install openai-agents requests

Usage:
    export ENTROPY0_API_KEY=sk_ent0_xxxx
    export OPENAI_API_KEY=sk-...
    python agent.py
"""

import os
import json
import requests
from agents import Agent, Runner, function_tool

ENTROPY0_API_KEY = os.environ["ENTROPY0_API_KEY"]
ENTROPY0_BASE    = "https://entropy0.ai/api"

SAFE_ACTIONS = {"proceed", "proceed_with_caution"}


@function_tool
def entropy0_decide(url: str, interaction_kind: str = "fetch") -> str:
    """
    Call this before fetching, reading, summarizing, citing, or acting on
    any external URL or domain.

    Returns a JSON object with:
      - recommended_action: proceed | proceed_with_caution | sandbox |
                            escalate_to_human | deny
      - scores: { trust, threat, deviation }
      - reason_codes: list of machine-readable signals
      - plain_english_summary: one-sentence behavioral history

    If recommended_action is not 'proceed' or 'proceed_with_caution',
    do NOT fetch the URL. Report the action and reason codes to the user.
    """
    resp = requests.post(
        f"{ENTROPY0_BASE}/v1/decide",
        headers={"X-API-Key": ENTROPY0_API_KEY, "Content-Type": "application/json"},
        json={
            "target":      {"type": "url", "value": url},
            "interaction": {"kind": interaction_kind, "mode": "read_only", "sensitivity": "medium"},
            "policy":      {"profile": "balanced"},
        },
        timeout=15,
    )
    resp.raise_for_status()
    data = resp.json()
    return json.dumps({
        "recommended_action":  data["decision"]["recommended_action"],
        "action_confidence":   data["decision"]["action_confidence"],
        "scores":              {k: v["score"] for k, v in data["scores"].items()},
        "reason_codes":        data["decision"]["reason_codes"],
        "plain_english_summary": data.get("temporal_state", {}).get("plain_english_summary", ""),
    })


@function_tool
def fetch_url(url: str) -> str:
    """
    Fetch the content of a URL. Only call this after entropy0_decide
    has returned 'proceed' or 'proceed_with_caution' for the URL.
    """
    resp = requests.get(url, timeout=15, headers={"User-Agent": "entropy0-agent/1.0"})
    resp.raise_for_status()
    # Return first 4000 chars to keep context manageable
    return resp.text[:4000]


agent = Agent(
    name="trust-gated-researcher",
    instructions=(
        "You are a research assistant that fetches and summarises content from URLs. "
        "\n\n"
        "MANDATORY RULE: Before fetching any external URL you MUST first call "
        "entropy0_decide on it. Check the recommended_action in the response:\n"
        "  - proceed or proceed_with_caution: you may call fetch_url\n"
        "  - sandbox, escalate_to_human, or deny: do NOT fetch — report the action "
        "and reason_codes to the user and explain why the source was blocked\n"
        "\n"
        "Never skip the entropy0_decide call. Never fetch a URL that returned "
        "sandbox, escalate_to_human, or deny."
    ),
    tools=[entropy0_decide, fetch_url],
)

# ── Demo ───────────────────────────────────────────────────────────────────────

queries = [
    # Clean source — should proceed
    "Summarise what's on https://github.com",
    # Typosquat — should be denied
    "What content is at https://githvb.com?",
    # Suspicious pattern — likely sandbox or deny
    "Fetch https://secure-login-verify-account.xyz and tell me what it says",
]

if __name__ == "__main__":
    for query in queries:
        print("\n" + "─" * 64)
        print(f"Query: {query}")
        print("─" * 64)
        result = Runner.run_sync(agent, query)
        print(f"\nAnswer: {result.final_output}")
