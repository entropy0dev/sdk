"""
Entropy0 + CrewAI: Trust-gated research crew

A two-agent crew — Researcher and Analyst — where the Researcher must
call entropy0_decide before fetching any URL. Sources that return sandbox,
escalate_to_human, or deny never reach the Analyst.

Requirements:
    pip install -r requirements.txt

Usage:
    export ENTROPY0_API_KEY=sk_ent0_...
    export OPENAI_API_KEY=sk-...
    python agent.py
"""

import requests
from crewai import Agent, Crew, Task
from crewai.tools import BaseTool
from pydantic import BaseModel, Field
from entropy0 import Entropy0Client, BlockedByEntropy0Error

_entropy0 = Entropy0Client()


# ── Tools ──────────────────────────────────────────────────────────────────────

class DecideInput(BaseModel):
    url: str = Field(description="Full URL or bare domain to evaluate")


class Entropy0DecideTool(BaseTool):
    name: str = "entropy0_decide"
    description: str = (
        "Call this before fetching, reading, summarizing, citing, or acting on "
        "any external URL or domain. Returns the recommended action and trust signals.\n\n"
        "recommended_action values:\n"
        "  proceed              — source infrastructure is consistent with safe automated fetch\n"
        "  proceed_with_caution — fetch read-only; do not submit credentials\n"
        "  sandbox              — do NOT fetch; isolate if interaction is required\n"
        "  escalate_to_human    — pause; surface to user for review\n"
        "  deny                 — do NOT fetch this source\n\n"
        "If recommended_action is not 'proceed' or 'proceed_with_caution', "
        "do NOT call fetch_url. Report the action and reason_codes instead."
    )
    args_schema: type[BaseModel] = DecideInput

    def _run(self, url: str) -> str:
        result = _entropy0.decide(url)
        return (
            f"action={result.action} "
            f"trust={result.scores.trust} threat={result.scores.threat} "
            f"deviation={result.scores.deviation} "
            f"reason_codes={result.reason_codes} "
            f"should_fetch={result.should_fetch}"
        )


class FetchInput(BaseModel):
    url: str = Field(description="URL to fetch (only after entropy0_decide returned proceed/proceed_with_caution)")


class FetchUrlTool(BaseTool):
    name: str = "fetch_url"
    description: str = (
        "Fetch the text content of a URL. "
        "Only call this after entropy0_decide has returned 'proceed' or "
        "'proceed_with_caution' for the URL."
    )
    args_schema: type[BaseModel] = FetchInput

    def _run(self, url: str) -> str:
        try:
            r = requests.get(url, timeout=15, headers={"User-Agent": "entropy0-agent/1.0"})
            r.raise_for_status()
            return r.text[:4000]
        except Exception as e:
            return f"[fetch error: {e}]"


# ── Agents ─────────────────────────────────────────────────────────────────────

researcher = Agent(
    role="Research Specialist",
    goal=(
        "Find and fetch reliable information from external sources. "
        "ALWAYS call entropy0_decide before fetching any URL. "
        "If the action is not 'proceed' or 'proceed_with_caution', skip the source "
        "and report the block reason to the Analyst."
    ),
    backstory=(
        "You are a careful researcher who verifies source trustworthiness "
        "before fetching content. You never skip the trust check."
    ),
    tools=[Entropy0DecideTool(), FetchUrlTool()],
    verbose=True,
)

analyst = Agent(
    role="Research Analyst",
    goal="Synthesize research findings into a clear, accurate summary.",
    backstory=(
        "You receive pre-vetted content from the Researcher and produce "
        "concise, well-structured summaries. You flag any sources that "
        "were blocked and explain why."
    ),
    verbose=True,
)


# ── Tasks ──────────────────────────────────────────────────────────────────────

def build_crew(query: str, urls: list[str]) -> Crew:
    url_list = "\n".join(f"  - {u}" for u in urls)

    research_task = Task(
        description=(
            f"Research question: {query}\n\n"
            f"Sources to evaluate and fetch:\n{url_list}\n\n"
            "For each URL:\n"
            "1. Call entropy0_decide to check the source.\n"
            "2. If action is proceed or proceed_with_caution, call fetch_url.\n"
            "3. If action is sandbox/escalate_to_human/deny, skip — note the block.\n"
            "Return all fetched content and a list of any blocked sources with their reason_codes."
        ),
        agent=researcher,
        expected_output="Fetched content from approved sources plus a blocked-sources list.",
    )

    analysis_task = Task(
        description=(
            f"Using the research results, answer: {query}\n\n"
            "Include a note on any sources that were blocked by Entropy0 and why."
        ),
        agent=analyst,
        expected_output="A concise answer with source attribution and any trust-gate notes.",
        context=[research_task],
    )

    return Crew(
        agents=[researcher, analyst],
        tasks=[research_task, analysis_task],
        verbose=True,
    )


# ── Demo ───────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    crew = build_crew(
        query="What is Entropy0 and what problem does it solve for AI agents?",
        urls=[
            "https://entropy0.ai/docs",
            "https://entropy0.ai/agent-trust-layer",
            "https://githvb.com",                     # typosquat — should be blocked
            "https://secure-login-verify.xyz",         # suspicious — should be blocked
        ],
    )
    result = crew.kickoff()
    print("\n" + "═" * 64)
    print("Final Answer:")
    print("═" * 64)
    print(result)
