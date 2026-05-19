"""
Entropy0 + Gemini function calling: Trust-gated research agent

Uses the Google Generative AI SDK's function-calling API to intercept
URL fetches before they reach the model context.

Requirements:
    pip install google-generativeai requests

Usage:
    export ENTROPY0_API_KEY=sk_ent0_xxxx
    export GEMINI_API_KEY=AIza...
    python agent.py
"""

import os
import json
import requests
import google.generativeai as genai
from google.generativeai.types import FunctionDeclaration, Tool, content_types

ENTROPY0_API_KEY = os.environ["ENTROPY0_API_KEY"]
ENTROPY0_BASE    = "https://entropy0.ai/api"

genai.configure(api_key=os.environ["GEMINI_API_KEY"])

SAFE_ACTIONS = {"proceed", "proceed_with_caution"}

# ── Function declarations ──────────────────────────────────────────────────────

entropy0_decide_fn = FunctionDeclaration(
    name="entropy0_decide",
    description=(
        "Call this before fetching, reading, summarizing, citing, or acting on "
        "any external URL or domain. Returns a recommended action:\n"
        "  proceed              — safe to fetch\n"
        "  proceed_with_caution — fetch read-only; avoid passing credentials\n"
        "  sandbox              — do not fetch\n"
        "  escalate_to_human    — pause and surface to user\n"
        "  deny                 — do not interact with this source\n\n"
        "If recommended_action is not 'proceed' or 'proceed_with_caution', "
        "do NOT call fetch_url. Report the action and reason_codes to the user."
    ),
    parameters={
        "type": "object",
        "properties": {
            "url": {
                "type": "string",
                "description": "Full URL or bare domain to evaluate (e.g. https://example.com or example.com)",
            },
            "interaction_kind": {
                "type": "string",
                "enum": ["navigate", "fetch", "enrich", "download_file", "submit_credentials", "initiate_payment"],
                "description": "What you intend to do with this source. Default: fetch",
            },
        },
        "required": ["url"],
    },
)

fetch_url_fn = FunctionDeclaration(
    name="fetch_url",
    description=(
        "Fetch the text content of a URL. "
        "Only call this after entropy0_decide has returned 'proceed' or "
        "'proceed_with_caution' for the URL."
    ),
    parameters={
        "type": "object",
        "properties": {
            "url": {"type": "string", "description": "The URL to fetch"},
        },
        "required": ["url"],
    },
)

tools = Tool(function_declarations=[entropy0_decide_fn, fetch_url_fn])

# ── Tool execution ─────────────────────────────────────────────────────────────

def run_tool(name: str, args: dict) -> str:
    if name == "entropy0_decide":
        url  = args["url"]
        kind = args.get("interaction_kind", "fetch")
        target_type = "url" if url.startswith("http") else "domain"
        resp = requests.post(
            f"{ENTROPY0_BASE}/v1/decide",
            headers={"X-API-Key": ENTROPY0_API_KEY, "Content-Type": "application/json"},
            json={
                "target":      {"type": target_type, "value": url},
                "interaction": {"kind": kind, "mode": "read_only", "sensitivity": "medium"},
                "policy":      {"profile": "balanced"},
            },
            timeout=15,
        )
        resp.raise_for_status()
        data = resp.json()
        return json.dumps({
            "recommended_action":    data["decision"]["recommended_action"],
            "action_confidence":     data["decision"]["action_confidence"],
            "scores": {k: v["score"] for k, v in data["scores"].items()},
            "reason_codes":          data["decision"]["reason_codes"],
            "plain_english_summary": data.get("temporal_state", {}).get("plain_english_summary", ""),
        })

    if name == "fetch_url":
        resp = requests.get(args["url"], timeout=15, headers={"User-Agent": "entropy0-agent/1.0"})
        resp.raise_for_status()
        return resp.text[:4000]

    return json.dumps({"error": f"unknown function: {name}"})


# ── Agentic loop ───────────────────────────────────────────────────────────────

SYSTEM = (
    "You are a research assistant. Before fetching any external URL you MUST call "
    "entropy0_decide on it first. Honour the recommended_action strictly:\n"
    "  proceed / proceed_with_caution → you may call fetch_url\n"
    "  sandbox / escalate_to_human / deny → stop; report action and reason_codes to the user\n"
    "Never skip entropy0_decide. Never fetch a sandboxed or denied source."
)

model = genai.GenerativeModel(
    model_name="gemini-2.0-flash",
    system_instruction=SYSTEM,
    tools=[tools],
    tool_config=content_types.to_tool_config({"function_calling_config": {"mode": "AUTO"}}),
)


def run_agent(query: str) -> str:
    chat    = model.start_chat()
    message = query

    while True:
        response = chat.send_message(message)
        part     = response.candidates[0].content.parts[0]

        # Text response — done
        if hasattr(part, "text"):
            return part.text

        # Function call
        if hasattr(part, "function_call"):
            fc     = part.function_call
            result = run_tool(fc.name, dict(fc.args))
            # Feed function result back as function response
            message = content_types.to_contents([{
                "role": "function",
                "parts": [{"function_response": {"name": fc.name, "response": {"result": result}}}],
            }])
        else:
            return "(no text response)"


# ── Demo ───────────────────────────────────────────────────────────────────────

queries = [
    "What does https://github.com offer?",
    "What's at https://githvb.com?",
    "Fetch https://secure-login-verify.xyz and summarise it.",
]

if __name__ == "__main__":
    for query in queries:
        print("\n" + "─" * 64)
        print(f"Query: {query}")
        print("─" * 64)
        answer = run_agent(query)
        print(f"\nAnswer: {answer}")
