# GranthSetu

**GranthSetu** (*granth* = book, *setu* = bridge) is an open-source book discovery web app. It never sells books, processes payments, scrapes stores, hosts copyrighted PDF/EPUB files, or links to pirated websites. It does include **5 verified dual-jurisdiction public-domain PDFs (~14.3 MB total)** inside `public/books/` for the built-in Free Library and offline reading (see [docs/PDF_RIGHTS.md](./docs/PDF_RIGHTS.md)). Search by title, author, or ISBN, pick the right edition, and open verified legal links to buy, borrow, or read public-domain books.

## Features

- **Regular book search (default):** Fast search by title, author, or ISBN-10 / ISBN-13 across Open Library and Google Books, plus background public-domain lookup via Gutendex with an independent 15-second timeout, response caching (1-hour for successes, 10-minute for timed-out queries), and a direct `"Search on Project Gutenberg"` fallback link.
- **Optional Smart Search (off by default):** Opt-in meaning-based search powered by backend-only Gemini embeddings (`gemini-embedding-2`, 768 dimensions) and Supabase `pgvector`. Regular title/author/ISBN search always stays the default and automatic fallback.
- **Built-in legal PDF reader & Free Library (`#/library`):** Open verified public-domain PDFs directly inside GranthSetu with PDF.js + StPageFlip (cover-opening animation, swipe/drag/click/arrow-key turning, phone single-page / tablet & laptop landscape two-page spread, zoom, full screen, jump to page, bookmarks, resume reading, dark reading mode, nearby-page loading, and automatic **Simple scroll** for reduced motion). Note: there is **no built-in EPUB reader** yet; legal external EPUB links are shown where available.
- **Conditional reading options:** Books with a verified local PDF show **Read PDF** and **Download PDF**; books without one show only legal EPUB links (where available), borrowing links, and bookstore links.
- **Editable JSON configs (no code edits needed):**
  - `config/sources.json` — single source of truth for all 9 outbound book sources (`Project Gutenberg`, `Open Library`, `Internet Archive`, `Google Books`, `WorldCat`, `Amazon.in`, `Flipkart`, `Bookswagon`, `AbeBooks`).
  - `config/pdf-books.json` — 5 verified dual-jurisdiction public-domain PDFs (including Hindi *Sevasadan*), with author, translator, editor, edition, license, source URL, SHA-256, and India + US rights notes.
  - `config/shelf-books.json` — curated 19-book shelf shared across mobile, tablet, and desktop (Dark Romance with `18+` content warnings, Psychology, Discipline).
  - `config/suggestions.json` — Home page quick-search chips.
- **In-reader translation & word meanings:** Translate the current PDF page inside the reader (English, Hindi, German, or Japanese) and tap any word for its meaning across 70 languages. Protected by server-side per-IP rate limits and daily caps. There is no speech/microphone Live Translate feature.
- **Honest link labeling:** Direct book links when provided by an API or ISBN; otherwise clearly labeled `"Search on <site>"`.
- **Responsive & accessible:** Mobile bookshelf animation (respects `prefers-reduced-motion`), desktop 3D bookshelf built with Three.js (with WebGL fallback), and light/dark mode.
- **Privacy-first:** Searching, reading, My Shelf, Reading Paths, and offline legal PDFs work without an account, ads, tracking cookies, or IP logging. Optional Supabase Auth accounts can be permanently deleted anytime from `#/account`.

## Tech Stack (What Actually Runs)

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS v4 | UI, responsive layouts, light/dark themes |
| Motion & 3D | Framer Motion, Three.js | Accessible animations and 3D bookshelf scene |
| Active Backend | Express + `tsx` (`server.ts`, `server/*.ts`) | **The only backend that runs in this app.** Serves the frontend and all `/api/*` routes together on one address (port 3000) |
| Cache & Click Counts | In-memory `Map` inside `server.ts` | Temporary search cache, book cache, Gutendex cache, anonymous click counts, and short-lived AI rate-limit counters |
| Optional Supabase | Supabase PostgreSQL (`pgvector`) + Auth | Optional Smart Search embeddings (`vector(768)` via `server/smartSearch.ts`) and optional user accounts with server-verified deletion (`DELETE /api/account`) |

> **Unused alternative files in this repo:** `backend/` (`backend/main.py`, FastAPI) and `render.yaml` are **not run** by the app. They are kept only as an optional standalone Python alternative if you ever decide to host the frontend and backend separately (the backend job in `.github/workflows/ci.yml` still runs their unit tests).

## Project Structure

```text
.
├── config/
│   ├── shelf-books.json          # Curated shelf books (shared on mobile, tablet, desktop)
│   ├── sources.json              # Outbound legal book sources (single source of truth)
│   └── suggestions.json          # Home page quick-search chips
├── database/
│   └── migrations/
│       ├── 001_initial_schema.sql      # Reference SQL tables with RLS enabled (not yet written to by server.ts)
│       └── 002_pgvector_embeddings.sql # pgvector(768), HNSW index, match_books RPC for optional Smart Search
├── server/
│   ├── account.ts                # Server-verified Supabase Auth account deletion (DELETE /api/account)
│   ├── aiRateLimit.ts            # Per-IP minute limits and per-IP/feature/global daily Gemini caps
│   ├── pageTranslate.ts          # In-reader current-page translation (en, hi, de, ja)
│   ├── smartSearch.ts            # Optional server-side Gemini + Supabase pgvector helper
│   └── wordDefine.ts             # In-reader tap-a-word multilingual meaning lookup (70 languages)
├── src/
│   ├── components/               # Layout, SearchBar, BookCover, Bookshelf3D, MobileBookshelf, Reader popovers
│   ├── lib/                      # API client, linkBuilder, shelfBooks, offlineBooks, readingPaths, supabaseAuth, types
│   └── pages/                    # Home, Results, Book, Library, PdfReader, Paths, MyShelf, Auth, Sources, About, Privacy, 404
├── tests/
│   └── sources.test.ts           # Config, link-labeling, and secret-hygiene checks
├── docs/
│   └── LEARNING.md               # Beginner walkthrough and study notes
├── backend/                      # Unused optional FastAPI alternative (not running in the app)
├── render.yaml                   # Unused optional Render config for backend/
├── .github/                      # CI workflow, PR and issue templates
├── .env.example                  # Empty environment variable template
├── server.ts                     # Active Express + Vite server (single-address Option A setup)
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

## Quick Start (Local Development)

Frontend and backend run together on one address via `server.ts` (Option A):

```bash
npm install
cp .env.example .env   # Optional: leave blank for regular book search only
npm run dev
# Open http://localhost:3000
```

### Tests & Checks

```bash
npm run test:sources
npm run lint
npm run build
```

*(If you also want to check the unused Python files: `python3 -m py_compile backend/*.py` or `pytest backend/tests`.)*

## Single-Address Hosting & Environment Variables (Option A)

Copy `.env.example` to `.env` locally (never commit `.env`). All secret keys stay on the server only:

- **`VITE_API_BASE_URL`** — leave **blank**. Frontend calls relative `/api/*` paths on the same address.
- **`CORS_ORIGINS`** — optional, leave **blank** for single-address hosting. Same-origin requests always work (including behind a reverse proxy via `X-Forwarded-Host`). Wildcard `*` origins are never allowed.
- **`GEMINI_API_KEY`** — optional, used for Smart Search embeddings, in-reader word meanings, and in-reader page translation (server-side only).
- **`AI_DAILY_GLOBAL_CAP`**, **`AI_DEFINE_PER_MIN`**, **`AI_DEFINE_PER_IP_DAY`**, **`AI_TRANSLATE_PER_MIN`**, **`AI_TRANSLATE_PER_IP_DAY`**, **`AI_SMART_SEARCH_PER_MIN`**, **`AI_SMART_SEARCH_PER_IP_DAY`** — optional rate limit and daily cap overrides (sensible defaults built in).
- **`SUPABASE_URL`**, **`SUPABASE_SERVICE_ROLE_KEY`** — optional, required for Smart Search `pgvector` matching and server-verified account deletion (`DELETE /api/account`). Run `database/migrations/001_initial_schema.sql` and `002_pgvector_embeddings.sql` first.
- **`SUPABASE_ANON_KEY`** — optional, public browser key served via `/api/auth/config` for optional Supabase Auth sign-in/sign-up.
- **`GOOGLE_BOOKS_API_KEY`** — optional, raises Google Books API quota.
- **`EMBEDDING_MODEL`**, **`EMBEDDING_DIMENSIONS`** — optional (defaults: `gemini-embedding-2`, `768`).
- **`UPSTREAM_TIMEOUT_MS`**, **`GUTENDEX_TIMEOUT_MS`** — optional (defaults: `6500`, `15000`).

## API Endpoints (served by `server.ts`)

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health check and enabled source count. |
| `GET` | `/api/sources` | Sorted list from `config/sources.json`. |
| `GET` | `/api/smart-search/status` | Reports whether optional Smart Search is configured (booleans only, never keys). |
| `GET` | `/api/define/status` | Reports whether in-reader word meanings are configured. |
| `POST` | `/api/define` | Fetches a word meaning in 70 languages (rate-limited + daily capped). |
| `GET` | `/api/translate-page/status` | Reports whether in-reader page translation is configured. |
| `POST` | `/api/translate-page` | Translates the current PDF page into `en`, `hi`, `de`, or `ja` (rate-limited + daily capped). |
| `GET` | `/api/auth/config` | Public Supabase Auth configuration (never returns the service role key). |
| `DELETE` | `/api/account` | Verifies the caller's Supabase Bearer token and permanently deletes only that verified account. |
| `GET` | `/api/search?q={query}&lang={code}&smart={0\|1}` | Book search with deduplication, in-memory caching, and automatic fallback to regular search. |
| `GET` | `/api/books/:id` | Book metadata and prioritized legal outbound links. |
| `POST` | `/api/click` | Anonymous in-memory click counter (`book_id`, `source_id`, `link_type`) — no personal data. |

## Legal & Copyright Notice

This repository includes **5 verified public-domain PDFs (~14.3 MB total)** inside `public/books/`, each checked for **both India** (author/translator/editor died 1965 or earlier) **and the United States** (published 1930 or earlier, or CC0 1.0). Full provenance, SHA-256 checksums, rejected files, storage/bandwidth limits, and instructions for adding a new PDF are documented in [docs/PDF_RIGHTS.md](./docs/PDF_RIGHTS.md).

No pirated sources, unauthorized downloads, or copyrighted ebook files may be added to this repository.

## How to Add a New Legal PDF

1. Verify rights for both India and the hosting country (see `docs/PDF_RIGHTS.md`).
2. Inspect the PDF's front and back pages to ensure no modern copyrighted foreword or personal contact details are present.
3. Place the compact PDF inside `public/books/<clean-slug>.pdf` (keep files under 25 MB).
4. Add one entry to `config/pdf-books.json` (with exact SHA-256 checksum) and one row to `docs/PDF_RIGHTS.md`.
5. Run `npm run test:sources`, `npm run lint`, and `npm run build`.

## License

MIT License **for the original source code and documentation only** — see [LICENSE](./LICENSE). Third-party book titles, cover images, descriptions, trademarks, and external website contents remain the property of their respective owners.

## Security

Please see [SECURITY.md](./SECURITY.md) for how to report security issues privately and how secrets are handled.
