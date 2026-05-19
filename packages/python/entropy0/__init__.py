"""
Entropy0 Python SDK — source trust for AI agents.

Quick start::

    from entropy0 import Entropy0Client

    client = Entropy0Client()  # reads ENTROPY0_API_KEY from env
    result = client.decide("github.com")

    if result.is_safe:
        # safe to fetch
        print(result.action, result.scores.trust)
    else:
        print(f"Blocked: {result.action} — {result.reason_codes}")
"""

from .client import AsyncEntropy0Client, Entropy0Client
from .exceptions import APIError, AuthenticationError, Entropy0Error, RateLimitError
from .models import SAFE_ACTIONS, Action, DecisionResult, Scores, TemporalState

__version__ = "0.1.0"

__all__ = [
    "Entropy0Client",
    "AsyncEntropy0Client",
    "DecisionResult",
    "Scores",
    "TemporalState",
    "Action",
    "SAFE_ACTIONS",
    "Entropy0Error",
    "AuthenticationError",
    "RateLimitError",
    "APIError",
]
