"""
Entropy0Transport — automatic outbound trust gating for httpx.

Usage (sync)::

    import httpx
    from entropy0 import Entropy0Transport

    client = httpx.Client(transport=Entropy0Transport())
    response = client.get("https://github.com")       # auto-gated
    response = client.get("https://githvb.com")        # raises BlockedByEntropy0Error

Usage (async)::

    client = httpx.AsyncClient(transport=AsyncEntropy0Transport())
    response = await client.get("https://github.com")

on_block behaviour
------------------
"raise"  (default) — raises BlockedByEntropy0Error; call .result for the full decision
"skip"             — returns an HTTP 451 response with a JSON body; no exception raised
"warn"             — logs a warning and proceeds anyway (observation / shadow mode)
"""
from __future__ import annotations

import logging
import json
from typing import Any, Literal

import httpx

from .client import AsyncEntropy0Client, Entropy0Client
from .exceptions import BlockedByEntropy0Error

log = logging.getLogger("entropy0.transport")

OnBlock = Literal["raise", "skip", "warn"]

_BLOCK_BODY = json.dumps({
    "blocked": True,
    "source": "entropy0",
    "message": "Source not allowed to fetch under the current policy.",
}).encode()


def _blocked_response(request: httpx.Request, result: Any) -> httpx.Response:
    return httpx.Response(
        451,
        headers={"content-type": "application/json"},
        content=json.dumps({
            "blocked": True,
            "source": "entropy0",
            "action": result.action,
            "reason_codes": result.reason_codes,
            "target": result.target_value,
        }).encode(),
        request=request,
    )


class Entropy0Transport(httpx.BaseTransport):
    """
    Sync httpx transport that gates every outbound request through Entropy0.

    Wrap any ``httpx.Client`` with this transport — no per-call changes needed::

        client = httpx.Client(transport=Entropy0Transport())

    Args:
        api_key:    Entropy0 API key. Reads ``ENTROPY0_API_KEY`` env var if omitted.
        policy:     Policy profile — "open" | "balanced" | "strict" | "critical".
                    Defaults to "balanced".
        on_block:   What to do when the action is not proceed/proceed_with_caution.
                    "raise" (default) raises BlockedByEntropy0Error.
                    "skip" returns HTTP 451 without fetching.
                    "warn" logs and proceeds anyway.
        inner:      The underlying transport to use for allowed requests.
                    Defaults to httpx.HTTPTransport().
        entropy0_client: Pre-configured Entropy0Client. If provided, api_key is ignored.
    """

    def __init__(
        self,
        api_key: str | None = None,
        *,
        policy: str = "balanced",
        on_block: OnBlock = "raise",
        inner: httpx.BaseTransport | None = None,
        entropy0_client: Entropy0Client | None = None,
    ) -> None:
        self._entropy0 = entropy0_client or Entropy0Client(api_key=api_key)
        self._policy = policy
        self._on_block = on_block
        self._inner = inner or httpx.HTTPTransport()

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        try:
            result = self._entropy0.decide(url, policy_profile=self._policy)
        except Exception as exc:
            # Fail open — if the Entropy0 API is unreachable, let the request through.
            log.warning("entropy0: trust check failed for %s (%s) — failing open", url, exc)
            return self._inner.handle_request(request)

        if result.should_fetch:
            if result.action == "proceed_with_caution":
                log.debug("entropy0: proceed_with_caution for %s — %s", url, result.reason_codes)
            return self._inner.handle_request(request)

        # Blocked
        log.info(
            "entropy0: blocked %s action=%s reason_codes=%s",
            url, result.action, result.reason_codes,
        )
        if self._on_block == "raise":
            raise BlockedByEntropy0Error(result)
        if self._on_block == "skip":
            return _blocked_response(request, result)
        # "warn" — proceed anyway
        log.warning(
            "entropy0: proceeding despite action=%s for %s (on_block='warn')",
            result.action, url,
        )
        return self._inner.handle_request(request)

    def close(self) -> None:
        self._inner.close()
        self._entropy0.close()


class AsyncEntropy0Transport(httpx.AsyncBaseTransport):
    """
    Async httpx transport that gates every outbound request through Entropy0::

        client = httpx.AsyncClient(transport=AsyncEntropy0Transport())
        response = await client.get("https://github.com")
    """

    def __init__(
        self,
        api_key: str | None = None,
        *,
        policy: str = "balanced",
        on_block: OnBlock = "raise",
        inner: httpx.AsyncBaseTransport | None = None,
        entropy0_client: AsyncEntropy0Client | None = None,
    ) -> None:
        self._entropy0 = entropy0_client or AsyncEntropy0Client(api_key=api_key)
        self._policy = policy
        self._on_block = on_block
        self._inner = inner or httpx.AsyncHTTPTransport()

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        try:
            result = await self._entropy0.decide(url, policy_profile=self._policy)
        except Exception as exc:
            log.warning("entropy0: trust check failed for %s (%s) — failing open", url, exc)
            return await self._inner.handle_async_request(request)

        if result.should_fetch:
            if result.action == "proceed_with_caution":
                log.debug("entropy0: proceed_with_caution for %s — %s", url, result.reason_codes)
            return await self._inner.handle_async_request(request)

        log.info(
            "entropy0: blocked %s action=%s reason_codes=%s",
            url, result.action, result.reason_codes,
        )
        if self._on_block == "raise":
            raise BlockedByEntropy0Error(result)
        if self._on_block == "skip":
            return _blocked_response(request, result)
        log.warning(
            "entropy0: proceeding despite action=%s for %s (on_block='warn')",
            result.action, url,
        )
        return await self._inner.handle_async_request(request)

    async def aclose(self) -> None:
        await self._inner.aclose()
        await self._entropy0.close()
