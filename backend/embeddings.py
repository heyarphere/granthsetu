"""Optional backend-only Gemini embeddings + Supabase pgvector helper."""

from __future__ import annotations

import os
from typing import Any

import httpx

EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "gemini-embedding-2").strip() or "gemini-embedding-2"
EMBEDDING_DIMENSIONS = int(os.getenv("EMBEDDING_DIMENSIONS", "768"))
TIMEOUT_SECONDS = float(os.getenv("SUPABASE_TIMEOUT_SECONDS", "5.0"))


def get_smart_search_status() -> dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_ok = bool(api_key and api_key != "MY_GEMINI_API_KEY")
    supa_url = os.getenv("SUPABASE_URL", "").strip()
    supa_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    supabase_ok = bool(supa_url.startswith(("http://", "https://")) and supa_key)
    return {
        "available": gemini_ok and supabase_ok,
        "geminiConfigured": gemini_ok,
        "supabaseConfigured": supabase_ok,
        "model": EMBEDDING_MODEL,
        "dimensions": EMBEDDING_DIMENSIONS,
    }


def _format_vector(values: list[float]) -> str:
    return "[" + ",".join(f"{float(v):.6f}" for v in values) + "]"


async def generate_embedding(client: httpx.AsyncClient, text: str) -> list[float]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        raise RuntimeError("GEMINI_API_KEY is not configured on the server.")

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{EMBEDDING_MODEL}:embedContent"
    payload = {
        "model": f"models/{EMBEDDING_MODEL}",
        "content": {"parts": [{"text": text.strip()[:2000]}]},
        "outputDimensionality": EMBEDDING_DIMENSIONS,
    }
    response = await client.post(
        endpoint,
        headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
        json=payload,
        timeout=TIMEOUT_SECONDS,
    )
    if response.status_code != 200:
        raise RuntimeError(f"Gemini embedding failed (HTTP {response.status_code}).")

    data = response.json()
    values = (data.get("embedding") or {}).get("values") or []
    if len(values) != EMBEDDING_DIMENSIONS:
        raise RuntimeError(
            f"Unexpected embedding dimension ({len(values)}, expected {EMBEDDING_DIMENSIONS})."
        )
    return [float(v) for v in values]


def _row_to_book(row: dict[str, Any]) -> dict[str, Any]:
    raw_sim = row.get("similarity")
    similarity = max(0.0, min(1.0, float(raw_sim))) if isinstance(raw_sim, (int, float)) else None
    identifiers = row.get("identifiers") or {}
    return {
        "id": row["id"],
        "title": row["title"],
        "subtitle": row.get("subtitle"),
        "authors": row.get("authors") or ["Unknown author"],
        "firstPublishYear": row.get("first_publish_year"),
        "language": row.get("language"),
        "languages": row.get("languages") or [],
        "isbn13": row.get("isbn13"),
        "isbn10": row.get("isbn10"),
        "publisher": row.get("publisher"),
        "pageCount": row.get("page_count"),
        "description": row.get("description"),
        "subjects": row.get("subjects") or [],
        "coverUrl": row.get("cover_url"),
        "identifiers": {
            "isbn13": identifiers.get("isbn13") or row.get("isbn13"),
            "isbn10": identifiers.get("isbn10") or row.get("isbn10"),
            "openlibrary_work_id": identifiers.get("openlibrary_work_id"),
            "google_books_id": identifiers.get("google_books_id"),
            "internet_archive_id": identifiers.get("internet_archive_id"),
            "gutenberg_id": identifiers.get("gutenberg_id"),
        },
        "dataSources": row.get("data_sources") or ["Catalog"],
        "hasVerifiedFreeCopy": bool(row.get("has_verified_free_copy")),
        "hasBorrowableCopy": bool(row.get("has_borrowable_copy")),
        "similarityScore": similarity,
        "matchType": "semantic",
    }


def _supabase_headers(service_role_key: str) -> dict[str, str]:
    if service_role_key.startswith("sb_secret_"):
        return {"apikey": service_role_key, "Content-Type": "application/json"}
    return {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Content-Type": "application/json",
    }


async def semantic_search_supabase(
    client: httpx.AsyncClient,
    query: str,
    match_count: int = 15,
    match_threshold: float = 0.35,
) -> list[dict[str, Any]]:
    status = get_smart_search_status()
    if not status["geminiConfigured"]:
        raise RuntimeError("Smart search is unavailable right now. Showing regular book matches.")
    supa_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    supa_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supa_url or not supa_key:
        raise RuntimeError("Smart search is unavailable right now. Showing regular book matches.")

    embedding = await generate_embedding(client, query)
    response = await client.post(
        f"{supa_url}/rest/v1/rpc/match_books",
        headers=_supabase_headers(supa_key),
        json={
            "query_embedding": _format_vector(embedding),
            "match_threshold": match_threshold,
            "match_count": max(1, min(match_count, 30)),
        },
        timeout=TIMEOUT_SECONDS,
    )
    if response.status_code != 200:
        print(f"[smart-search] Supabase match_books HTTP {response.status_code}")
        raise RuntimeError("Smart search is unavailable right now. Showing regular book matches.")

    rows = response.json()
    return [_row_to_book(row) for row in rows] if isinstance(rows, list) else []
