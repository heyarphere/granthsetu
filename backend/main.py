"""GranthSetu FastAPI Backend — Open-source book link bridge."""

from __future__ import annotations

import asyncio
import os
import re

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from urllib.parse import quote

from cache import TTLCache
from embeddings import get_smart_search_status, semantic_search_supabase
from providers import (
    GUTENDEX_TIMEOUT_SECONDS,
    TIMEOUT_SECONDS,
    fetch_google_books,
    fetch_gutendex,
    fetch_open_library,
    merge_books,
)
from sources import build_links_for_book, is_safe_http_url, load_sources_config

limiter = Limiter(key_func=get_remote_address)
app = FastAPI(title="GranthSetu API", version="1.0.0")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS_ORIGINS is optional for single-address hosting; wildcard "*" is never allowed.
allowed_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip() and origin.strip() != "*" and origin.strip().startswith(("http://", "https://"))
]

if allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

search_cache = TTLCache(max_items=400)
gutendex_cache = TTLCache(max_items=300)
book_cache = TTLCache(max_items=800)


def build_gutenberg_fallback_url(query: str) -> str:
    encoded = quote(query.strip())
    try:
        pg = next((s for s in load_sources_config()["sources"] if s.get("id") == "project-gutenberg"), None)
        template = (pg or {}).get("searchUrlTemplate")
        if isinstance(template, str) and "{query}" in template:
            candidate = template.replace("{query}", encoded)
            if is_safe_http_url(candidate):
                return candidate
    except Exception:
        pass
    return f"https://www.gutenberg.org/ebooks/search/?query={encoded}"


async def _fetch_gutendex_and_cache(query: str, cache_key: str) -> list[dict[str, object]]:
    try:
        async with httpx.AsyncClient(timeout=GUTENDEX_TIMEOUT_SECONDS) as client:
            books = await fetch_gutendex(client, query)
    except Exception as exc:
        gutendex_cache.set(cache_key, [], ttl_seconds=600)
        reason = "origin timeout" if isinstance(exc, httpx.TimeoutException) else str(exc)
        print(
            f"[gutendex] Skipped background lookup for {query!r} ({reason}); "
            "using Project Gutenberg search link fallback."
        )
        return []
    gutendex_cache.set(cache_key, books, ttl_seconds=3600)
    for book in books:
        book_cache.set(book["id"], book, ttl_seconds=1800)
    return books


class ClickEventPayload(BaseModel):
    book_id: str = Field(..., max_length=80)
    source_id: str = Field(..., max_length=48)
    link_type: str = Field(..., pattern="^(direct|isbn|search)$")


@app.get("/health")
async def health() -> dict[str, object]:
    config = load_sources_config()
    enabled = sum(1 for src in config["sources"] if src.get("enabled"))
    return {"status": "ok", "service": "granthsetu-fastapi", "enabledSources": enabled}


@app.get("/api/sources")
async def get_sources() -> dict[str, object]:
    config = load_sources_config()
    sources = sorted(config["sources"], key=lambda item: int(item.get("priority", 99)))
    return {
        "version": config.get("version", "1.0.0"),
        "description": config.get("description", ""),
        "sources": sources,
    }


@app.get("/api/smart-search/status")
async def smart_search_status() -> dict[str, object]:
    return get_smart_search_status()


@app.get("/api/search")
@limiter.limit("45/minute")
async def search_books(
    request: Request,
    q: str = Query(..., min_length=2, max_length=160),
    lang: str = Query("", max_length=12),
    smart: bool = Query(False),
) -> dict[str, object]:
    query = q.strip()
    lang_filter = lang.strip().lower()
    gutenberg_fallback_url = build_gutenberg_fallback_url(query)
    cache_key = f"{query.lower()}::{lang_filter}::smart={'1' if smart else '0'}"
    gd_key = query.lower()

    cached = search_cache.get(cache_key)
    if cached is not None:
        return {**cached, "cached": True, "gutenbergFallbackUrl": gutenberg_fallback_url}

    gd_cached = gutendex_cache.get(gd_key)
    gd_task: asyncio.Task[list[dict[str, object]]] | None = None
    if gd_cached is None:
        gd_task = asyncio.create_task(_fetch_gutendex_and_cache(query, gd_key))

    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
        tasks = [
            fetch_open_library(client, query),
            fetch_google_books(client, query),
        ]
        if smart:
            tasks.append(semantic_search_supabase(client, query))
        outcomes = await asyncio.gather(*tasks, return_exceptions=True)

    provider_names = ("Open Library", "Google Books")
    providers: list[dict[str, object]] = []
    combined: list[dict[str, object]] = []
    search_mode = "standard"
    fallback_reason: str | None = None
    gutendex_pending = False

    for name, outcome in zip(provider_names, outcomes[:2]):
        if isinstance(outcome, Exception):
            providers.append({"provider": name, "ok": False, "count": 0, "error": str(outcome)})
        else:
            providers.append({"provider": name, "ok": True, "count": len(outcome)})
            combined.extend(outcome)

    if gd_cached is not None:
        providers.append({"provider": "Gutendex", "ok": True, "count": len(gd_cached), "cached": True})
        combined.extend(gd_cached)
    elif gd_task is not None:
        if gd_task.done():
            exc = gd_task.exception()
            if exc is not None:
                print(f"[gutendex] Fetch failed for {query!r}: {exc}")
                providers.append({"provider": "Gutendex", "ok": False, "count": 0})
            else:
                gd_books = gd_task.result()
                providers.append({"provider": "Gutendex", "ok": True, "count": len(gd_books)})
                combined.extend(gd_books)
        else:
            gutendex_pending = True
            print(
                f"[gutendex] Background fetch running for {query!r} "
                f"({int(GUTENDEX_TIMEOUT_SECONDS)}s timeout)."
            )
            providers.append(
                {
                    "provider": "Gutendex",
                    "ok": False,
                    "count": 0,
                    "pending": True,
                }
            )
            gd_task.add_done_callback(lambda t: None if t.cancelled() else (t.exception(), None)[1])

    if smart and len(outcomes) > 2:
        sem_outcome = outcomes[2]
        if isinstance(sem_outcome, Exception):
            fallback_reason = str(sem_outcome)
            print(f"[smart-search] Fallback triggered for {query!r}.")
            providers.append(
                {"provider": "Supabase pgvector", "ok": False, "count": 0}
            )
        else:
            providers.append({"provider": "Supabase pgvector", "ok": True, "count": len(sem_outcome)})
            if sem_outcome:
                combined = list(sem_outcome) + combined
                search_mode = "hybrid" if len(combined) > len(sem_outcome) else "semantic"
            else:
                print(f"[smart-search] No indexed vector matches found yet for {query!r}.")
                fallback_reason = (
                    "Showing regular book matches while smart search builds its index."
                )

    merged = merge_books(combined)
    if lang_filter and lang_filter != "all":
        merged = [
            book for book in merged if any(code.lower().startswith(lang_filter) for code in (book.get("languages") or []))
        ]

    if smart and search_mode != "standard":
        merged.sort(key=lambda b: float(b.get("similarityScore") or -1.0), reverse=True)

    for book in merged:
        book_cache.set(book["id"], book, ttl_seconds=1800)

    payload: dict[str, object] = {
        "query": query,
        "total": len(merged),
        "results": merged,
        "providers": providers,
        "cached": False,
        "searchMode": search_mode,
        "smartSearchRequested": smart,
        "gutenbergFallbackUrl": gutenberg_fallback_url,
    }
    if fallback_reason:
        payload["fallbackReason"] = fallback_reason

    if any(p["ok"] for p in providers) and not fallback_reason and not gutendex_pending:
        search_cache.set(cache_key, payload, ttl_seconds=600)

    return payload


@app.get("/api/books/{book_id}")
@limiter.limit("60/minute")
async def get_book(request: Request, book_id: str) -> dict[str, object]:
    if not re.fullmatch(r"[a-zA-Z0-9_-]{2,80}", book_id):
        raise HTTPException(status_code=400, detail="Invalid book ID.")

    book = book_cache.get(book_id)
    if book is None:
        raise HTTPException(status_code=404, detail="Book not found in cache. Please search first.")

    config = load_sources_config()
    links = build_links_for_book(book, config["sources"])
    return {"book": book, "links": links, "cached": True}


@app.post("/api/click", status_code=202)
@limiter.limit("120/minute")
async def record_click(request: Request, payload: ClickEventPayload) -> dict[str, object]:
    # Intentionally stores zero personal data (no IP, no user ID, no cookies).
    return {"recorded": True, "book_id": payload.book_id, "source_id": payload.source_id}
