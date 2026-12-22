"""Unit tests for GranthSetu FastAPI source resolver and deduplication."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from providers import detect_isbn, merge_books
from sources import build_links_for_book, load_sources_config


def test_sources_config_loads_and_validates() -> None:
    config = load_sources_config()
    ids = {s["id"] for s in config["sources"]}
    assert "open-library" in ids
    assert "amazon-in" in ids
    assert "project-gutenberg" in ids
    assert "worldcat" in ids


def test_detect_isbn() -> None:
    assert detect_isbn("978-0-14-342412-3") == "9780143424123"
    assert detect_isbn("0-14-044913-2") == "0140449132"
    assert detect_isbn("Godan Premchand") is None


def test_merge_books_deduplicates_by_isbn() -> None:
    merged = merge_books(
        [
            {
                "title": "Gitanjali",
                "authors": ["Rabindranath Tagore"],
                "isbn13": "9780143424123",
                "languages": ["en"],
                "subjects": [],
                "identifiers": {"openlibrary_work_id": "OL1W", "isbn13": "9780143424123"},
                "dataSources": ["Open Library"],
                "hasVerifiedFreeCopy": False,
                "hasBorrowableCopy": True,
            },
            {
                "title": "Gitanjali",
                "authors": ["Rabindranath Tagore"],
                "isbn13": "9780143424123",
                "description": "Nobel Prize winning collection of poems.",
                "languages": ["en"],
                "subjects": ["Poetry"],
                "identifiers": {"google_books_id": "abc123", "isbn13": "9780143424123"},
                "dataSources": ["Google Books"],
                "hasVerifiedFreeCopy": False,
                "hasBorrowableCopy": False,
            },
        ]
    )
    assert len(merged) == 1
    assert set(merged[0]["dataSources"]) == {"Open Library", "Google Books"}
    assert merged[0]["identifiers"]["openlibrary_work_id"] == "OL1W"
    assert merged[0]["identifiers"]["google_books_id"] == "abc123"


def test_build_links_labels_honestly() -> None:
    config = load_sources_config()
    links = build_links_for_book(
        {
            "title": "Pride and Prejudice",
            "authors": ["Jane Austen"],
            "isbn13": "9780141439518",
            "identifiers": {"gutenberg_id": "1342", "isbn13": "9780141439518"},
            "hasVerifiedFreeCopy": True,
            "hasBorrowableCopy": False,
        },
        config["sources"],
    )
    by_id = {item["sourceId"]: item for item in links}
    assert by_id["project-gutenberg"]["linkType"] == "direct"
    assert by_id["project-gutenberg"]["url"] == "https://www.gutenberg.org/ebooks/1342"
    assert by_id["amazon-in"]["label"] == "Search on Amazon.in"
    assert by_id["flipkart"]["label"] == "Search on Flipkart"
