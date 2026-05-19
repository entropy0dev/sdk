"""
Entropy0 + FastAPI: automatic outbound trust gating via Entropy0Transport

Every outbound httpx call made by this API is automatically gated through
Entropy0. No per-route changes — one transport wraps all fetches.

Requirements:
    pip install -r requirements.txt

Usage:
    export ENTROPY0_API_KEY=sk_ent0_...
    uvicorn main:app --reload

Endpoints:
    POST /fetch          {"url": "https://example.com"}
    POST /fetch/shadow   {"url": "..."} — observe blocks without blocking
    POST /fetch/batch    {"urls": ["...", "..."]}
"""

import asyncio
import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from entropy0 import AsyncEntropy0Transport, BlockedByEntropy0Error

logging.basicConfig(level=logging.INFO)

# ── Shared httpx clients (created once at startup) ────────────────────────────

# Default client: raises BlockedByEntropy0Error on deny/sandbox
_gated: httpx.AsyncClient | None = None

# Shadow client: logs blocks but proceeds anyway (observation mode)
_shadow: httpx.AsyncClient | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _gated, _shadow
    _gated  = httpx.AsyncClient(transport=AsyncEntropy0Transport(on_block="raise"),  timeout=15)
    _shadow = httpx.AsyncClient(transport=AsyncEntropy0Transport(on_block="warn"),   timeout=15)
    yield
    await _gated.aclose()
    await _shadow.aclose()


app = FastAPI(
    title="Entropy0 + FastAPI outbound gating demo",
    lifespan=lifespan,
)


# ── Request / response models ─────────────────────────────────────────────────

class FetchRequest(BaseModel):
    url: str

class BatchRequest(BaseModel):
    urls: list[str]

class FetchResponse(BaseModel):
    url: str
    status_code: int
    content_preview: str        # first 500 chars

class BlockedResponse(BaseModel):
    url: str
    blocked: bool = True
    action: str
    reason_codes: list[str]

class BatchResponse(BaseModel):
    fetched: list[FetchResponse]
    blocked: list[BlockedResponse]


# ── Routes ────────────────────────────────────────────────────────────────────

@app.post("/fetch", response_model=FetchResponse | BlockedResponse)
async def fetch_url(req: FetchRequest):
    """
    Fetch a URL — blocked by Entropy0 if the source is not allowed.
    Returns 451 with block details for denied/sandboxed sources.
    """
    try:
        r = await _gated.get(req.url, follow_redirects=True,
                             headers={"User-Agent": "entropy0-fastapi/1.0"})
        r.raise_for_status()
        return FetchResponse(
            url=req.url,
            status_code=r.status_code,
            content_preview=r.text[:500],
        )
    except BlockedByEntropy0Error as e:
        raise HTTPException(
            status_code=451,
            detail={
                "blocked": True,
                "action": e.result.action,
                "reason_codes": e.result.reason_codes,
                "trust": e.result.scores.trust,
                "threat": e.result.scores.threat,
            },
        )


@app.post("/fetch/shadow", response_model=FetchResponse)
async def fetch_shadow(req: FetchRequest):
    """
    Fetch in observation mode — Entropy0 checks run but never block.
    Use during rollout to see what would be blocked without disrupting traffic.
    """
    r = await _shadow.get(req.url, follow_redirects=True,
                          headers={"User-Agent": "entropy0-fastapi/1.0"})
    r.raise_for_status()
    return FetchResponse(
        url=req.url,
        status_code=r.status_code,
        content_preview=r.text[:500],
    )


@app.post("/fetch/batch", response_model=BatchResponse)
async def fetch_batch(req: BatchRequest):
    """
    Fetch multiple URLs concurrently. Approved sources are fetched;
    blocked sources are returned in a separate list with block details.
    """
    async def fetch_one(url: str) -> FetchResponse | BlockedResponse:
        try:
            r = await _gated.get(url, follow_redirects=True,
                                 headers={"User-Agent": "entropy0-fastapi/1.0"})
            r.raise_for_status()
            return FetchResponse(url=url, status_code=r.status_code, content_preview=r.text[:500])
        except BlockedByEntropy0Error as e:
            return BlockedResponse(url=url, action=e.result.action, reason_codes=e.result.reason_codes)
        except Exception as e:
            return BlockedResponse(url=url, action="fetch_error", reason_codes=[str(e)[:80]])

    results = await asyncio.gather(*[fetch_one(u) for u in req.urls])

    return BatchResponse(
        fetched=[r for r in results if isinstance(r, FetchResponse)],
        blocked=[r for r in results if isinstance(r, BlockedResponse)],
    )
