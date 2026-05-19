"""
Entropy0 + Claude tool use: Trust-gated research agent

Demonstrates Entropy0 as a Claude tool. The tool description tells Claude
exactly when to call it and what each action means. Claude calls entropy0_decide
before every fetch and routes based on recommended_action.

Requirements:
    pip install anthropic requests

Usage:
    export ENTROPY0_API_KEY=sk_ent0_xxxx
    export ANTHROPIC_API_KEY=sk-ant-...
    python agent.py
"""

import json
import requests
import anthropic
from entropy0 import Entropy0Client, APIError

_entropy0 = Entropy0Client()
client    = anthropic.Anthropic()

# ── Tool definitions ───────────────────────────────────────────────────────────

tools = [
    {
        "name": "entropy0_decide",
        "description": (
            "Call this before fetching, reading, summarizing, citing, or acting on "
            "any external URL or domain. Returns a recommended action:\n"
            "  proceed              — safe to fetch\n"
            "  proceed_with_caution — fetch read-only; avoid passing credentials\n"
            "  sandbox              — do not fetch; isolate if interaction required\n"
            "  escalate_to_human    — pause and surface to user for review\n"
            "  deny                 — do not interact with this source\n\n"
            "If recommended_action is not 'proceed' or 'proceed_with_caution', "
            "stop — do NOT call fetch_url. Report the action and reason_codes to the user."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "The full URL or bare domain to evaluate (e.g. https://example.com/path or example.com)",
                },
                "interaction_kind": {
                    "type": "string",
                    "enum": ["navigate", "fetch", "enrich", "download_file", "submit_credentials", "initiate_payment"],
                    "description": "What you intend to do with this source. Use 'fetch' for reading content.",
                    "default": "fetch",
                },
            },
            "required": ["url"],
        },
    },
    {
        "name": "fetch_url",
        "description": (
            "Fetch the text content of a URL. "
            "Only call this after entropy0_decide has returned 'proceed' or "
            "'proceed_with_caution' for the URL."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "The URL to fetch"},
            },
            "required": ["url"],
        },
    },
]


# ── Tool execution ─────────────────────────────────────────────────────────────

def run_tool(name: str, inputs: dict) -> str:
    if name == "entropy0_decide":
        url  = inputs["url"]
        kind = inputs.get("interaction_kind", "fetch")
        try:
            result = _entropy0.decide(url, interaction_kind=kind)
            return json.dumps({
                "recommended_action":    result.action,
                "action_confidence":     result.action_confidence,
                "scores":                {"trust": result.scores.trust, "threat": result.scores.threat, "deviation": result.scores.deviation},
                "reason_codes":          result.reason_codes,
                "plain_english_summary": result.temporal_state.plain_english_summary if result.temporal_state else "",
            })
        except APIError as e:
            return json.dumps({"error": f"API {e.status_code}", "recommended_action": "sandbox"})

    if name == "fetch_url":
        resp = requests.get(inputs["url"], timeout=15, headers={"User-Agent": "entropy0-agent/1.0"})
        resp.raise_for_status()
        return resp.text[:4000]

    return json.dumps({"error": f"unknown tool: {name}"})


# ── Agentic loop ───────────────────────────────────────────────────────────────

SYSTEM = (
    "You are a research assistant. Before fetching any external URL you MUST call "
    "entropy0_decide on it first. Honour the recommended_action strictly:\n"
    "  proceed / proceed_with_caution → call fetch_url\n"
    "  sandbox / escalate_to_human / deny → stop; report action and reason_codes to the user\n"
    "Never skip entropy0_decide. Never fetch a denied or sandboxed source."
)


def run_agent(query: str) -> str:
    messages = [{"role": "user", "content": query}]

    while True:
        response = client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=2048,
            system=SYSTEM,
            tools=tools,
            messages=messages,
        )

        # Collect any text blocks for final answer
        text_blocks = [b.text for b in response.content if b.type == "text"]

        if response.stop_reason == "end_turn":
            return "\n".join(text_blocks) if text_blocks else "(no response)"

        if response.stop_reason != "tool_use":
            return "\n".join(text_blocks)

        # Append assistant turn
        messages.append({"role": "assistant", "content": response.content})

        # Execute tools and build tool_result blocks
        tool_results = []
        for block in response.content:
            if block.type != "tool_use":
                continue
            result = run_tool(block.name, block.input)
            tool_results.append({
                "type": "tool_result",
                "tool_use_id": block.id,
                "content": result,
            })

        messages.append({"role": "user", "content": tool_results})


# ── Demo ───────────────────────────────────────────────────────────────────────

queries = [
    "What does https://github.com do?",
    "What's on https://githvb.com?",
    "Fetch https://secure-login-verify.xyz and tell me what it offers.",
]

if __name__ == "__main__":
    for query in queries:
        print("\n" + "─" * 64)
        print(f"Query: {query}")
        print("─" * 64)
        answer = run_agent(query)
        print(f"\nAnswer: {answer}")
