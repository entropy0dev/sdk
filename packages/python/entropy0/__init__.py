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
from .exceptions import APIError, AuthenticationError, BlockedByEntropy0Error, Entropy0Error, RateLimitError
from .models import SAFE_ACTIONS, Action, DecisionResult, Scores, TemporalState
from .transport import AsyncEntropy0Transport, Entropy0Transport

__version__ = "0.1.2"

__all__ = [
    "Entropy0Client",
    "AsyncEntropy0Client",
    "Entropy0Transport",
    "AsyncEntropy0Transport",
    "DecisionResult",
    "Scores",
    "TemporalState",
    "Action",
    "SAFE_ACTIONS",
    "Entropy0Error",
    "AuthenticationError",
    "RateLimitError",
    "APIError",
    "BlockedByEntropy0Error",
]
