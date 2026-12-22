"""Loads config/sources.json and builds honest, safe outbound book links."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

SOURCES_FILE = Path(__file__).resolve().parent.parent / "config" / "sources.json"


def load_sources_config() -> dict[str, Any]:
    """Read config/sources.json fresh so edits work without rewriting code."""
    with SOURCES_FILE.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data.get("sources"), list):
        raise ValueError("Invalid sources.json: expected a 'sources' list.")
    return data


def clean_isbn(raw: str | None) -> str:
    if not raw:
        return ""
    cleaned = re.sub(r"[^0-9Xx]", "", raw).upper()
    return cleaned if len(cleaned) in (10, 13) else ""


def is_safe_http_url(url: str) -> bool:
    parsed = urlparse(url)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def fill_template(template: str, values: dict[str, str]) -> str:
    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        return quote(values.get(key, ""), safe="")

    return re.sub(r"\{([a-z0-9_]+)\}", _replace, template, flags=re.IGNORECASE)


def build_links_for_book(book: dict[str, Any], sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build prioritized links from sources.json, labeling search fallbacks honestly."""
    title = str(book.get("title", "")).strip()
    authors = book.get("authors") or []
    primary_author = str(authors[0]).strip() if authors else ""
    query = " ".join(part for part in (title, primary_author) if part)
    identifiers = book.get("identifiers") or {}
    isbn = clean_isbn(book.get("isbn13") or identifiers.get("isbn13")) or clean_isbn(
        book.get("isbn10") or identifiers.get("isbn10")
    )

    values = {
        "query": query,
        "title": title,
        "author": primary_author,
        "isbn": isbn,
        "openlibrary_work_id": str(identifiers.get("openlibrary_work_id") or ""),
        "google_books_id": str(identifiers.get("google_books_id") or ""),
        "internet_archive_id": str(identifiers.get("internet_archive_id") or ""),
        "gutenberg_id": str(identifiers.get("gutenberg_id") or ""),
    }

    resolved: list[dict[str, Any]] = []
    for source in sources:
        if not source.get("enabled", False):
            continue

        direct_field = source.get("directField")
        direct_template = source.get("directUrlTemplate")
        isbn_template = source.get("isbnUrlTemplate")
        search_template = source.get("searchUrlTemplate", "")

        url = ""
        link_type = "search"
        label = source.get("searchLabel") or f"Search on {source['name']}"
        is_verified = False

        if direct_template and direct_field and values.get(direct_field):
            url = fill_template(direct_template, values)
            label = source.get("directLabel") or f"View on {source['name']}"
            link_type = "direct"
            if source["id"] == "project-gutenberg" and book.get("hasVerifiedFreeCopy"):
                is_verified = True
            elif source["id"] in ("open-library", "internet-archive") and book.get("hasBorrowableCopy"):
                is_verified = True
            elif source["id"] == "google-books":
                is_verified = True
        elif isbn_template and isbn:
            url = fill_template(isbn_template, values)
            label = source.get("isbnLabel") or f"Search on {source['name']}"
            link_type = "isbn"
        elif search_template:
            url = fill_template(search_template, values)
            label = source.get("searchLabel") or f"Search on {source['name']}"
            link_type = "search"

        if not url or not is_safe_http_url(url):
            continue

        resolved.append(
            {
                "sourceId": source["id"],
                "sourceName": source["name"],
                "category": source["category"],
                "priority": int(source.get("priority", 99)),
                "url": url,
                "label": label,
                "linkType": link_type,
                "note": source.get("note", ""),
                "isVerifiedAvailability": is_verified,
            }
        )

    return sorted(resolved, key=lambda item: item["priority"])
