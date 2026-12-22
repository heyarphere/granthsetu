# Learning Guide — GranthSetu

Welcome! This guide explains every technology used in GranthSetu in plain English, traces one search from your click to the final result, and gives you 30 interview questions with clear answers based directly on this codebase.

---

## 1. Technologies Explained Simply

- **React**: A library for building UI out of small reusable functions (components) like `SearchBar`, `BookCover`, and `BookPage`.
- **TypeScript**: JavaScript with labels (types) like `BookRecord` and `SourceDefinition` so mistakes are caught before you run the app.
- **Vite**: The fast build tool that bundles your frontend code for the browser and turns TypeScript into regular JavaScript.
- **Tailwind CSS**: Utility classes (`flex`, `px-4`, `text-sm`, `dark:bg-...`) that style elements cleanly without large separate CSS files.
- **Framer Motion**: Handles smooth page transitions while automatically respecting a user's `prefers-reduced-motion` accessibility setting.
- **Three.js**: Draws the lightweight 3D wooden bookshelf on the Home page using WebGL, with a clean CSS fallback when WebGL is unavailable.
- **Express (`server.ts`)**: A tiny Node.js server that serves both the Vite frontend and `/api/*` endpoints on port 3000 for instant local development.
- **FastAPI (`/backend`)**: A modern Python web framework for building fast, typed REST APIs with automatic OpenAPI docs at `/docs`.
- **Open Library, Google Books & Gutendex**: Three free, legal public book APIs that provide metadata, covers, ISBNs, and public-domain ebook IDs.
- **Supabase PostgreSQL**: A managed relational database holding `books`, `search_cache`, and anonymous `click_events` with Row Level Security (RLS) turned on.

---

## 2. Tracing One Search: Click to Result

Suppose a reader types **`गोदान प्रेमचंद`** and presses **Search**:

1. `SearchBar` trims the text and checks that it has at least 2 characters, then calls `onSearch("गोदान प्रेमचंद")`.
2. `App.tsx` updates the browser hash to `#/search?q=%E0%A4%97%E0%A5%8B...` (`encodeURIComponent` safely encodes Hindi Devanagari characters).
3. `ResultsPage` renders loading skeletons and calls `searchBooksApi(query)` from `src/lib/api.ts`.
4. The backend route `GET /api/search?q=...` validates the query length and checks the **rate limiter** (sliding window per IP).
5. It checks the **TTL cache**. On a cache miss, it fires **3 API requests in parallel** (`Promise.allSettled` in Node / `asyncio.gather` in Python) to Open Library, Google Books, and Gutendex — each with a timeout.
6. Even if one upstream API fails or times out, the other two succeed and their results are returned along with a `providers` status array.
7. `mergeBooks()` deduplicates records by matching ISBN-13, ISBN-10, Open Library work ID, Gutenberg ID, or normalized title + author.
8. Results are stored in the cache (warming both search cache and book-detail cache) and sent back as JSON.
9. The reader clicks a book → `#/book/{id}` → `GET /api/books/{id}` reads `config/sources.json` fresh, calls `buildLinksForBook()`, sorts enabled links by `priority`, and labels every link honestly (`Read free on Project Gutenberg` vs `Search on Amazon.in`).
10. Clicking an outbound link opens a new tab (`rel="noopener noreferrer"`) and fires a non-blocking anonymous `POST /api/click` with zero personal data.

---

## 3. 30 Interview Questions & Answers (Based on GranthSetu)

1. **Why keep all sources in `config/sources.json` instead of hardcoding them in React?**
   So non-engineers and contributors can add, disable, edit, or reorder sources in one place without touching UI or API code (Open/Closed Principle).

2. **Why does GranthSetu say `"Search on Amazon.in"` instead of `"Buy on Amazon.in"`?**
   Without scraping or a private partner API, we cannot prove a book is in stock or its price. Labeling it as a search link is truthful and avoids broken promises.

3. **How do you prevent `javascript:` URL injection in dynamic outbound links?**
   `isSafeHttpUrl()` parses every generated URL with `new URL()` (or `urlparse` in Python) and allows only `http:` and `https:` schemes.

4. **Why use `encodeURIComponent()` (and Python's `quote()`) when filling URL templates?**
   Book titles can contain spaces, `&`, `?`, quotes, or Hindi Devanagari letters. Encoding prevents broken query parameters and parameter injection.

5. **What does `Promise.allSettled` do differently from `Promise.all`?**
   `Promise.all` rejects everything if one API fails. `Promise.allSettled` waits for all three APIs and lets GranthSetu keep working even if one catalog is down.

6. **How does Python's `asyncio.gather(..., return_exceptions=True)` mirror `Promise.allSettled`?**
   It runs Open Library, Google Books, and Gutendex concurrently and returns exceptions as values instead of crashing the whole request.

7. **How does `mergeBooks()` avoid duplicate book cards?**
   It checks strong unique IDs first (ISBN-13, ISBN-10, Open Library work ID, Gutenberg ID), then falls back to Unicode-normalized title + compatible primary author.

8. **Why use `normalize('NFKC')` before comparing titles?**
   Different catalogs encode accents, spacing, and scripts slightly differently; NFKC normalizes equivalent Unicode forms so duplicates match reliably.

9. **What is a TTL cache and why does GranthSetu use it?**
   A Time-To-Live cache stores responses temporarily (10 min for searches, 30 min for book details) so repeat searches are instant and polite to free public APIs.

10. **Why bound the cache size (e.g., max 400 items)?**
    Without a size cap, an unbounded dictionary/Map in memory would leak RAM and eventually crash the server.

11. **Why add an explicit timeout (`AbortSignal.timeout`) to every external fetch?**
    If an upstream API hangs, a timeout frees the server connection quickly instead of leaving users stuck on a spinner forever.

12. **How does the sliding-window rate limiter protect `/api/*`?**
    It counts requests per IP inside a 60-second window and returns HTTP `429 Too Many Requests` when a caller exceeds the threshold.

13. **Why does `click_events` intentionally omit IP addresses and user IDs?**
    To respect reader privacy while still letting maintainers learn which sources are useful (`book_id`, `source_id`, `link_type`, `clicked_at`).

14. **What does Row Level Security (RLS) do in Supabase PostgreSQL?**
    It enforces per-row access rules inside Postgres itself. Even if someone reads the public anon key, they can only `SELECT` public books and never browse raw `click_events`.

15. **Why must `SUPABASE_SERVICE_ROLE_KEY` stay on the server only?**
    The service role key bypasses RLS. Exposing it in frontend `VITE_*` variables would give any browser visitor full database write/delete access.

16. **Why add `rel="noopener noreferrer"` on `target="_blank"` links?**
    It prevents the opened tab from accessing `window.opener` (tabnabbing protection) and stops passing full referrer URLs to third-party sites.

17. **How does Tailwind v4 handle manual Light/Dark toggling?**
    Adding `@custom-variant dark (&:where(.dark, .dark *));` tells Tailwind to respond to the `.dark` class on `<html>`, instead of only the OS preference.

18. **Why store theme choice in `localStorage` instead of the database?**
    Theme preference is device-specific, requires zero account/login, and applies instantaneously with no network request.

19. **Why use hash routing (`#/search?q=...`) in this React app?**
    Hash URLs work on static hosts and nested preview iframes without requiring custom server rewrite rules for every sub-route.

20. **How does `Bookshelf3D` stay fast and safe on low-end or GPU-less devices?**
    It detects software WebGL, disables shadows/antialiasing only there, paces frames with `afterDraw()`, disposes all geometries/materials/textures on unmount, and falls back to CSS if WebGL fails.

21. **Why avoid creating `new THREE.Vector3()` inside an animation frame?**
    Allocating objects 60 times a second triggers frequent garbage collection pauses that cause visual stutter.

22. **What is exponential damping (`THREE.MathUtils.damp`)?**
    A frame-rate-independent smoothing formula that moves the 3D bookshelf toward its target angle smoothly regardless of whether the monitor runs at 60Hz or 144Hz.

23. **How does GranthSetu respect `prefers-reduced-motion`?**
    Framer Motion is wrapped in `<MotionConfig reducedMotion="user">`, CSS zeroes animation durations inside `@media (prefers-reduced-motion: reduce)`, and `Bookshelf3D` snaps gently without continuous parallax.

24. **Why show a styled typographic cover when a book image fails to load?**
    Many older/regional books lack scans or block hotlinking. A cloth-bound typographic fallback prevents broken-image icons and keeps the list scannable.

25. **Why does `recordClickApi` use `keepalive: true`?**
    Because the user is opening another tab right away; `keepalive` tells the browser to finish the tiny POST request reliably in the background.

26. **What is the difference between ISBN-10 and ISBN-13 in `cleanIsbn()`?**
    ISBN-10 has 10 characters (the check digit may be `X`). ISBN-13 has 13 digits. Stripping hyphens/spaces produces clean query parameters for bookstores and WorldCat.

27. **Why separate `src/lib/linkBuilder.ts` as a pure function?**
    Pure functions (input in → output out, zero side effects) are effortless to unit-test with Node/pytest and reuse across components or servers.

28. **Why do both `server.ts` and `backend/main.py` share the exact same `/api/*` contract?**
    So the frontend works identically against either the local Express server or the deployed Python FastAPI backend simply by changing `VITE_API_BASE_URL`.

29. **What happens if `config/sources.json` is edited to set `"enabled": false` on a source?**
    On the very next request, `/api/sources` marks it disabled and `buildLinksForBook()` skips it — zero rebuild required.

30. **Why return `400 Bad Request` for a 1-character search query?**
    Single-letter searches match millions of noisy records, waste API quota, and hurt user relevance. Validating input early keeps the backend fast and predictable.
