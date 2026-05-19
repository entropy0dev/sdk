from __future__ import annotations

import os
import re
from typing import Any

import httpx

from .exceptions import APIError, AuthenticationError, RateLimitError
from .models import DecisionResult

_DEFAULT_BASE = "https://entropy0.ai/api"
_DEFAULT_TIMEOUT = 15


def _extract_hostname(url: str) -> str:
    m = re.match(r"https?://([^/?#]+)", url)
    return m.group(1).lower() if m else url.lower()


def _decide_payload(
    target_type: str,
    target_value: str,
    interaction_kind: str,
    interaction_mode: str,
    interaction_sensitivity: str,
    policy_profile: str,
    include_evidence: bool,
) -> dict[str, Any]:
    return {
        "target": {"type": target_type, "value": target_value},
        "interaction": {
            "kind": interaction_kind,
            "mode": interaction_mode,
            "sensitivity": interaction_sensitivity,
        },
        "policy": {"profile": policy_profile},
        "options": {"include_evidence": include_evidence},
    }


def _raise_for_status(response: httpx.Response) -> None:
    if response.status_code == 401 or response.status_code == 403:
        raise AuthenticationError(f"Authentication failed ({response.status_code}). Check your API key.")
    if response.status_code == 429:
        retry_after = response.headers.get("Retry-After")
        raise RateLimitError(
            "Rate limit exceeded.",
            retry_after=int(retry_after) if retry_after else None,
        )
    if not response.is_success:
        try:
            detail = response.json().get("error", response.text[:200])
        except Exception:
            detail = response.text[:200]
        raise APIError(f"API error {response.status_code}: {detail}", status_code=response.status_code)


class Entropy0Client:
    """
    Synchronous Entropy0 client.

    Usage::

        from entropy0 import Entropy0Client

        client = Entropy0Client()  # reads ENTROPY0_API_KEY from env
        result = client.decide("github.com")
        if result.is_safe:
            # fetch the URL
            ...
    """

    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str | None = None,
        timeout: float = _DEFAULT_TIMEOUT,
    ) -> None:
        self._api_key = api_key or os.environ.get("ENTROPY0_API_KEY") or ""
        if not self._api_key:
            raise AuthenticationError(
                "No API key provided. Pass api_key= or set ENTROPY0_API_KEY."
            )
        self._base = (base_url or os.environ.get("ENTROPY0_API_URL") or _DEFAULT_BASE).rstrip("/")
        self._timeout = timeout
        self._http = httpx.Client(
            headers={"X-API-Key": self._api_key},
            timeout=timeout,
        )

    def _post(self, path: str, payload: dict[str, Any]) -> dict[str, Any]:
        response = self._http.post(f"{self._base}{path}", json=payload)
        _raise_for_status(response)
        return response.json()

    def decide(
        self,
        domain: str,
        *,
        interaction_kind: str = "fetch",
        interaction_mode: str = "read_only",
        interaction_sensitivity: str = "medium",
        policy_profile: str = "balanced",
        include_evidence: bool = False,
    ) -> DecisionResult:
        """
        Evaluate a domain. Works on all plans including Developer (free).

        Args:
            domain: Hostname to evaluate, e.g. ``"github.com"``.
        """
        host = _extract_hostname(domain) if "://" in domain else domain.lower()
        payload = _decide_payload(
            "domain", host,
            interaction_kind, interaction_mode, interaction_sensitivity,
            policy_profile, include_evidence,
        )
        data = self._post("/v1/decide", payload)
        return DecisionResult._from_response(data, host)

    def decide_url(
        self,
        url: str,
        *,
        interaction_kind: str = "fetch",
        interaction_mode: str = "read_only",
        interaction_sensitivity: str = "medium",
        policy_profile: str = "balanced",
        include_evidence: bool = False,
    ) -> DecisionResult:
        """
        Evaluate a full URL path. Requires Team+ plan.
        Falls back to domain evaluation on free/Developer plans (HTTP 403 not raised).
        """
        payload = _decide_payload(
            "url", url,
            interaction_kind, interaction_mode, interaction_sensitivity,
            policy_profile, include_evidence,
        )
        try:
            data = self._post("/v1/decide", payload)
            return DecisionResult._from_response(data, url)
        except APIError as e:
            if e.status_code == 403:
                # Plan doesn't support URL target — fall back to domain
                return self.decide(
                    url,
                    interaction_kind=interaction_kind,
                    interaction_mode=interaction_mode,
                    interaction_sensitivity=interaction_sensitivity,
                    policy_profile=policy_profile,
                    include_evidence=include_evidence,
                )
            raise

    def batch(
        self,
        domains: list[str],
        *,
        interaction_kind: str = "fetch",
        interaction_mode: str = "read_only",
        interaction_sensitivity: str = "medium",
        policy_profile: str = "balanced",
    ) -> list[DecisionResult]:
        """Evaluate multiple domains in one request via POST /v1/decide/batch."""
        targets = [
            {"type": "domain", "value": (_extract_hostname(d) if "://" in d else d.lower())}
            for d in domains
        ]
        payload = {
            "targets": targets,
            "interaction": {
                "kind": interaction_kind,
                "mode": interaction_mode,
                "sensitivity": interaction_sensitivity,
            },
            "policy": {"profile": policy_profile},
        }
        data = self._post("/v1/decide/batch", payload)
        results_raw = data.get("results", [])
        return [
            DecisionResult._from_response(r, targets[i]["value"])
            for i, r in enumerate(results_raw)
        ]

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> Entropy0Client:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()


class AsyncEntropy0Client:
    """
    Async Entropy0 client for use with asyncio / LangChain async tools.

    Usage::

        async with AsyncEntropy0Client() as client:
            result = await client.decide("github.com")
    """

    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str | None = None,
        timeout: float = _DEFAULT_TIMEOUT,
    ) -> None:
        self._api_key = api_key or os.environ.get("ENTROPY0_API_KEY") or ""
        if not self._api_key:
            raise AuthenticationError(
                "No API key provided. Pass api_key= or set ENTROPY0_API_KEY."
            )
        self._base = (base_url or os.environ.get("ENTROPY0_API_URL") or _DEFAULT_BASE).rstrip("/")
        self._http = httpx.AsyncClient(
            headers={"X-API-Key": self._api_key},
            timeout=timeout,
        )

    async def _post(self, path: str, payload: dict[str, Any]) -> dict[str, Any]:
        response = await self._http.post(f"{self._base}{path}", json=payload)
        _raise_for_status(response)
        return response.json()

    async def decide(
        self,
        domain: str,
        *,
        interaction_kind: str = "fetch",
        interaction_mode: str = "read_only",
        interaction_sensitivity: str = "medium",
        policy_profile: str = "balanced",
        include_evidence: bool = False,
    ) -> DecisionResult:
        host = _extract_hostname(domain) if "://" in domain else domain.lower()
        payload = _decide_payload(
            "domain", host,
            interaction_kind, interaction_mode, interaction_sensitivity,
            policy_profile, include_evidence,
        )
        data = await self._post("/v1/decide", payload)
        return DecisionResult._from_response(data, host)

    async def decide_url(
        self,
        url: str,
        *,
        interaction_kind: str = "fetch",
        interaction_mode: str = "read_only",
        interaction_sensitivity: str = "medium",
        policy_profile: str = "balanced",
        include_evidence: bool = False,
    ) -> DecisionResult:
        payload = _decide_payload(
            "url", url,
            interaction_kind, interaction_mode, interaction_sensitivity,
            policy_profile, include_evidence,
        )
        try:
            data = await self._post("/v1/decide", payload)
            return DecisionResult._from_response(data, url)
        except APIError as e:
            if e.status_code == 403:
                return await self.decide(
                    url,
                    interaction_kind=interaction_kind,
                    interaction_mode=interaction_mode,
                    interaction_sensitivity=interaction_sensitivity,
                    policy_profile=policy_profile,
                    include_evidence=include_evidence,
                )
            raise

    async def batch(
        self,
        domains: list[str],
        *,
        interaction_kind: str = "fetch",
        interaction_mode: str = "read_only",
        interaction_sensitivity: str = "medium",
        policy_profile: str = "balanced",
    ) -> list[DecisionResult]:
        targets = [
            {"type": "domain", "value": (_extract_hostname(d) if "://" in d else d.lower())}
            for d in domains
        ]
        payload = {
            "targets": targets,
            "interaction": {
                "kind": interaction_kind,
                "mode": interaction_mode,
                "sensitivity": interaction_sensitivity,
            },
            "policy": {"profile": policy_profile},
        }
        data = await self._post("/v1/decide/batch", payload)
        results_raw = data.get("results", [])
        return [
            DecisionResult._from_response(r, targets[i]["value"])
            for i, r in enumerate(results_raw)
        ]

    async def close(self) -> None:
        await self._http.aclose()

    async def __aenter__(self) -> AsyncEntropy0Client:
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.close()
