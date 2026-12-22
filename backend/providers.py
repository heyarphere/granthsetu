"""Fetch, normalize, and deduplicate books from Open Library, Google Books, and Gutendex."""

from __future__ import annotations

import os
import re
import unicodedata
from typing import Any

import httpx

from sources import clean_isbn, is_safe_http_url

TIMEOUT_SECONDS = float(os.getenv("UPSTREAM_TIMEOUT_SECONDS", "6.5"))
GUTENDEX_TIMEOUT_SECONDS = float(os.getenv("GUTENDEX_TIMEOUT_SECONDS", "15.0"))
USER_AGENT = "GranthSetu/1.0 (Open-Source Book Search; https://github.com/granthsetu)"


def normalize_text(value: str) -> str:
    text = unicodedata.normalize("NFKC", value).lower()
    text = re.sub(r"[^\w\s]", " ", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()


def detect_isbn(query: str) -> str | None:
    compact = re.sub(r"[\s-]", "", query)
    if re.fullmatch(r"\d{9}[\dXx]|\d{13}", compact):
        return compact.upper()
    return None


def make_book_id(book: dict[str, Any]) -> str:
    ids = book.get("identifiers") or {}
    if ids.get("openlibrary_work_id"):
        return f"ol_{ids['openlibrary_work_id']}"
    if ids.get("gutenberg_id"):
        return f"pg_{ids['gutenberg_id']}"
    if ids.get("google_books_id"):
        return f"gb_{ids['google_books_id']}"
    if book.get("isbn13"):
        return f"isbn_{book['isbn13']}"
    slug = normalize_text(f"{book.get('title', 'book')}-{(book.get('authors') or [''])[0]}")[:48]
    return f"gs_{slug.replace(' ', '-') or 'item'}"


def merge_books(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    for incoming in records:
        inc_title = normalize_text(incoming["title"])
        inc_author = normalize_text((incoming.get("authors") or [""])[0])

        match = None
        for existing in merged:
            if incoming.get("isbn13") and incoming["isbn13"] == existing.get("isbn13"):
                match = existing
                break
            if incoming.get("isbn10") and incoming["isbn10"] == existing.get("isbn10"):
                match = existing
                break
            ex_ids = existing.get("identifiers") or {}
            in_ids = incoming.get("identifiers") or {}
            if in_ids.get("openlibrary_work_id") and in_ids["openlibrary_work_id"] == ex_ids.get("openlibrary_work_id"):
                match = existing
                break
            if in_ids.get("gutenberg_id") and in_ids["gutenberg_id"] == ex_ids.get("gutenberg_id"):
                match = existing
                break
            ex_title = normalize_text(existing["title"])
            ex_author = normalize_text((existing.get("authors") or [""])[0])
            if inc_title and ex_title == inc_title and (
                not inc_author or not ex_author or inc_author in ex_author or ex_author in inc_author
            ):
                match = existing
                break

        if match is None:
            item = dict(incoming)
            item["id"] = make_book_id(item)
            merged.append(item)
            continue

        for field in ("subtitle", "firstPublishYear", "publisher", "pageCount", "coverUrl", "isbn13", "isbn10", "language"):
            if not match.get(field) and incoming.get(field):
                match[field] = incoming[field]
        if len(incoming.get("description") or "") > len(match.get("description") or ""):
            match["description"] = incoming["description"]
        match["authors"] = list(dict.fromkeys([*(match.get("authors") or []), *(incoming.get("authors") or [])]))[:5]
        match["languages"] = list(dict.fromkeys([*(match.get("languages") or []), *(incoming.get("languages") or [])]))[:6]
        match["subjects"] = list(dict.fromkeys([*(match.get("subjects") or []), *(incoming.get("subjects") or [])]))[:10]
        match["dataSources"] = list(dict.fromkeys([*(match.get("dataSources") or []), *(incoming.get("dataSources") or [])]))
        match["hasVerifiedFreeCopy"] = bool(match.get("hasVerifiedFreeCopy") or incoming.get("hasVerifiedFreeCopy"))
        match["hasBorrowableCopy"] = bool(match.get("hasBorrowableCopy") or incoming.get("hasBorrowableCopy"))
        ids = dict(match.get("identifiers") or {})
        for k, v in (incoming.get("identifiers") or {}).items():
            if not ids.get(k) and v:
                ids[k] = v
        match["identifiers"] = ids
        match["id"] = make_book_id(match)

    return merged


async def fetch_open_library(client: httpx.AsyncClient, query: str) -> list[dict[str, Any]]:
    isbn = detect_isbn(query)
    resp = await client.get(
        "https://openlibrary.org/search.json",
        params={
            "q": f"isbn:{isbn}" if isbn else query,
            "limit": 12,
            "fields": "key,title,subtitle,author_name,first_publish_year,isbn,language,cover_i,ia,publisher,number_of_pages_median,subject,ebook_access,id_project_gutenberg",
        },
        headers={"User-Agent": USER_AGENT},
    )
    resp.raise_for_status()
    docs = resp.json().get("docs") or []
    results = []
    for doc in docs:
        title = (doc.get("title") or "").strip()
        if not title:
            continue
        work_id = (doc.get("key") or "").replace("/works/", "").strip() or None
        isbns = [clean_isbn(x) for x in (doc.get("isbn") or []) if isinstance(x, str)]
        isbn13 = next((x for x in isbns if len(x) == 13), None)
        isbn10 = next((x for x in isbns if len(x) == 10), None)
        ia_list = doc.get("ia") or []
        ia_id = ia_list[0] if ia_list else None
        pg_list = doc.get("id_project_gutenberg") or []
        pg_id = str(pg_list[0]) if pg_list else None
        cover_i = doc.get("cover_i")
        langs = list(dict.fromkeys(doc.get("language") or []))
        ebook_access = doc.get("ebook_access") or ""
        results.append(
            {
                "id": f"ol_{work_id}" if work_id else make_book_id({"title": title}),
                "title": title,
                "subtitle": doc.get("subtitle"),
                "authors": (doc.get("author_name") or ["Unknown author"])[:4],
                "firstPublishYear": doc.get("first_publish_year"),
                "language": langs[0] if langs else None,
                "languages": langs,
                "isbn13": isbn13,
                "isbn10": isbn10,
                "publisher": (doc.get("publisher") or [None])[0],
                "pageCount": doc.get("number_of_pages_median"),
                "subjects": (doc.get("subject") or [])[:8],
                "coverUrl": f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg" if isinstance(cover_i, int) else None,
                "identifiers": {
                    "isbn13": isbn13,
                    "isbn10": isbn10,
                    "openlibrary_work_id": work_id,
                    "internet_archive_id": ia_id,
                    "gutenberg_id": pg_id,
                },
                "dataSources": ["Open Library"],
                "hasVerifiedFreeCopy": ebook_access == "public" or bool(pg_id),
                "hasBorrowableCopy": ebook_access in ("borrowable", "printdisabled") or bool(ia_id),
            }
        )
    return results


async def fetch_google_books(client: httpx.AsyncClient, query: str) -> list[dict[str, Any]]:
    isbn = detect_isbn(query)
    params: dict[str, Any] = {
        "q": f"isbn:{isbn}" if isbn else query,
        "maxResults": 10,
        "printType": "books",
    }
    api_key = os.getenv("GOOGLE_BOOKS_API_KEY")
    if api_key:
        params["key"] = api_key
    resp = await client.get("https://www.googleapis.com/books/v1/volumes", params=params)
    resp.raise_for_status()
    items = resp.json().get("items") or []
    results = []
    for item in items:
        info = item.get("volumeInfo") or {}
        access = item.get("accessInfo") or {}
        title = (info.get("title") or "").strip()
        if not title:
            continue
        volume_id = item.get("id")
        ids = info.get("industryIdentifiers") or []
        isbn13 = clean_isbn(next((x.get("identifier") for x in ids if x.get("type") == "ISBN_13"), None)) or None
        isbn10 = clean_isbn(next((x.get("identifier") for x in ids if x.get("type") == "ISBN_10"), None)) or None
        thumb = (info.get("imageLinks") or {}).get("thumbnail")
        cover_url = thumb.replace("http://", "https://") if isinstance(thumb, str) else None
        if cover_url and not is_safe_http_url(cover_url):
            cover_url = None
        pub_date = str(info.get("publishedDate") or "")
        year = int(pub_date[:4]) if re.match(r"^\d{4}", pub_date) else None
        lang = (info.get("language") or "").lower() or None
        results.append(
            {
                "id": f"gb_{volume_id}" if volume_id else make_book_id({"title": title}),
                "title": title,
                "subtitle": info.get("subtitle"),
                "authors": (info.get("authors") or ["Unknown author"])[:4],
                "firstPublishYear": year,
                "language": lang,
                "languages": [lang] if lang else [],
                "isbn13": isbn13,
                "isbn10": isbn10,
                "publisher": info.get("publisher"),
                "pageCount": info.get("pageCount"),
                "description": info.get("description"),
                "subjects": (info.get("categories") or [])[:8],
                "coverUrl": cover_url,
                "identifiers": {"isbn13": isbn13, "isbn10": isbn10, "google_books_id": volume_id},
                "dataSources": ["Google Books"],
                "hasVerifiedFreeCopy": bool(access.get("publicDomain")),
                "hasBorrowableCopy": False,
            }
        )
    return results


async def fetch_gutendex(client: httpx.AsyncClient, query: str) -> list[dict[str, Any]]:
    if detect_isbn(query):
        return []
    resp = await client.get(
        "https://gutendex.com/books/",
        params={"search": query},
        timeout=GUTENDEX_TIMEOUT_SECONDS,
    )
    resp.raise_for_status()
    rows = (resp.json().get("results") or [])[:8]
    results = []
    for doc in rows:
        title = (doc.get("title") or "").strip()
        if not title:
            continue
        pg_id = str(doc["id"]) if doc.get("id") is not None else None
        authors = [a.get("name", "").strip() for a in (doc.get("authors") or []) if a.get("name")] or ["Unknown author"]
        formats = doc.get("formats") or {}
        cover_url = formats.get("image/jpeg")
        if cover_url and not is_safe_http_url(cover_url):
            cover_url = None
        langs = doc.get("languages") or []
        results.append(
            {
                "id": f"pg_{pg_id}" if pg_id else make_book_id({"title": title}),
                "title": title,
                "authors": authors[:4],
                "language": langs[0] if langs else None,
                "languages": langs,
                "subjects": (doc.get("subjects") or [])[:8],
                "coverUrl": cover_url,
                "description": "Available as a legal public-domain ebook on Project Gutenberg.",
                "identifiers": {"gutenberg_id": pg_id},
                "dataSources": ["Project Gutenberg"],
                "hasVerifiedFreeCopy": True,
                "hasBorrowableCopy": False,
            }
        )
    return results
