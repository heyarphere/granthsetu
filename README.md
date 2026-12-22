# GranthSetu

**GranthSetu** (*granth* = book, *setu* = bridge) is an open-source book discovery web app. It never sells books, processes payments, scrapes stores, hosts PDF/EPUB files, or links to pirated websites. Search by title, author, or ISBN, pick the right edition, and open verified legal links to buy, borrow, or read public-domain books.

## Features

- **Regular book search (default):** Fast search by title, author, or ISBN-10 / ISBN-13 across Open Library and Google Books, plus background public-domain lookup via Gutendex with an independent 15-second timeout, response caching, and a direct `"Search on Project Gutenberg"` fallback link.
- **Optional Smart Search (off by default):** Opt-in meaning-based search powered by backend-only Gemini embeddings (`gemini-embedding-2`, 768 dimensions) and Supabase `pgvector`. Regular title/author/ISBN search always stays the default and automatic fallback.
- **Editable JSON configs (no code edits needed):**
  - `config/sources.json` — single source of truth for all 9 outbound book sources (`Project Gutenberg`, `Open Library`, `Internet Archive`, `Google Books`, `WorldCat`, `Amazon.in`, `Flipkart`, `Bookswagon`, `AbeBooks`).
  - `config/shelf-books.json` — curated 19-book shelf shared across mobile, tablet, and desktop (Dark Romance with `18+` content warnings, Psychology, Discipline).
  - `config/suggestions.json` — Home page quick-search chips.
- **Honest link labeling:** Direct book links when provided by an API or ISBN; otherwise clearly labeled `"Search on <site>"`.
- **Responsive & accessible:** Mobile bookshelf animation (respects `prefers-reduced-motion`), desktop 3D bookshelf built with Three.js (with WebGL fallback), and light/dark mode.
- **Privacy-first:** No accounts, no cookies, no IP logging, and zero personal data tracking.

## Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS v4 | UI, responsive layouts, light/dark themes |
| Motion & 3D | Framer Motion, Three.js | Accessible animations and 3D bookshelf scene |
| Active Preview / Full-Stack Server | Express + `tsx` (`server.ts`, `server/smartSearch.ts`) | Serves `/api/*` and the Vite app together on port 3000 |
| Optional Standalone Backend | Python FastAPI (`backend/`) | Async API mirror with Dockerfile for separate deployment |
| Database Schema | Supabase PostgreSQL + `pgvector` (`database/migrations/`) | Optional metadata cache, anonymous click counts, and `vector(768)` embeddings |

## Project Structure

```text
.
├── config/
│   ├── shelf-books.json          # Curated shelf books (shared on mobile, tablet, desktop)
│   ├── sources.json              # Outbound legal book sources (single source of truth)
│   └── suggestions.json          # Home page quick-search chips
├── database/
│   └── migrations/
│       ├── 001_initial_schema.sql      # Core tables with RLS enabled
│       └── 002_pgvector_embeddings.sql # pgvector(768), HNSW index, match_books RPC
├── backend/                      # Optional Python FastAPI backend + Dockerfile + tests
├── server/
│   └── smartSearch.ts            # Optional server-side Gemini + Supabase pgvector helper
├── src/
│   ├── components/               # Layout, SearchBar, BookCover, Bookshelf3D, MobileBookshelf
│   ├── lib/                      # API client, linkBuilder, shelfBooks, types
│   └── pages/                    # Home, Results, Book, Sources, About, Privacy, 404
├── tests/
│   └── sources.test.ts           # Config, link-labeling, and secret-hygiene checks
├── docs/
│   └── LEARNING.md               # Beginner walkthrough and study notes
├── .github/                      # CI workflow, PR and issue templates
├── .env.example                  # Empty environment variable template
├── server.ts                     # Active Express + Vite server
├── render.yaml                   # Render blueprint for optional FastAPI deployment
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

## Quick Start (Local Development)

### Web App + Express API (Single Server)
```bash
npm install
cp .env.example .env   # Optional: leave blank for standard search only
npm run dev
# Open http://localhost:3000
```

### Optional Python FastAPI Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### Tests & Checks
```bash
npx tsx tests/sources.test.ts
npm run lint
npm run build
python3 -m py_compile backend/*.py
```

## Environment Variables

Copy `.env.example` to `.env` locally (never commit `.env`). All secret keys are server-side only:

- `GEMINI_API_KEY` — optional, enables Smart Search embeddings (`server.ts` / FastAPI only).
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` — optional, connects to your Supabase PostgreSQL + `pgvector` project (supports both `sb_secret_...` and legacy JWT service keys).
- `GOOGLE_BOOKS_API_KEY` — optional, increases Google Books API quota.
- `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` — optional (defaults: `gemini-embedding-2`, `768`).
- `UPSTREAM_TIMEOUT_MS`, `GUTENDEX_TIMEOUT_MS` — optional (defaults: `6500`, `15000`).
- `CORS_ORIGINS` — optional comma-separated allowlist if frontend and backend run on separate domains.
- `VITE_API_BASE_URL` — leave **blank** when frontend and backend share one server (uses relative `/api` paths).

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health check and enabled source count. |
| `GET` | `/api/sources` | Sorted list from `config/sources.json`. |
| `GET` | `/api/smart-search/status` | Reports whether optional smart search is configured (returns booleans only, never keys). |
| `GET` | `/api/search?q={query}&lang={code}&smart={0\|1}` | Book search with deduplication, caching, and automatic fallback to regular search. |
| `GET` | `/api/books/:id` | Book metadata and prioritized legal outbound links. |
| `POST` | `/api/click` | Anonymous click event (`book_id`, `source_id`, `link_type`) — no personal data. |

## Legal & Copyright Notice

This repository **does not contain or host any PDF, EPUB, or MOBI books**. All book discovery links point to legal public-domain catalogs, open libraries, metadata services, or authorized bookstores defined in `config/sources.json`.

No pirated sources, unauthorized downloads, or copyrighted ebook files may be added to this repository.

## License

MIT License **for the original source code and documentation only** — see [LICENSE](./LICENSE). Third-party book titles, cover images, descriptions, trademarks, and external website contents remain the property of their respective owners.

## Security

Please see [SECURITY.md](./SECURITY.md) for how to report security issues privately and how secrets are handled.
