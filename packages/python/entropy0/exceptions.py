class Entropy0Error(Exception):
    """Base exception for all Entropy0 client errors."""


class AuthenticationError(Entropy0Error):
    """API key missing, invalid, or revoked (HTTP 401/403)."""


class RateLimitError(Entropy0Error):
    """Request quota exceeded (HTTP 429)."""

    def __init__(self, message: str, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class APIError(Entropy0Error):
    """Unexpected HTTP error from the Entropy0 API."""

    def __init__(self, message: str, status_code: int) -> None:
        super().__init__(message)
        self.status_code = status_code


class BlockedByEntropy0Error(Entropy0Error):
    """Raised by Entropy0Transport when a URL is not allowed to fetch.

    Attributes:
        result: The DecisionResult that triggered the block.
    """

    def __init__(self, result: "DecisionResult") -> None:  # type: ignore[name-defined]
        super().__init__(
            f"Fetch blocked by Entropy0: action={result.action} "
            f"target={result.target_value} reason_codes={result.reason_codes}"
        )
        self.result = result
