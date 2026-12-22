# Contributing to GranthSetu

Thank you for helping make book discovery open, honest, legal, and safe!

## Before Opening a Pull Request

1. **No secrets or personal data:** Never commit `.env` files, API keys, passwords, tokens, private URLs, email addresses, or phone numbers. Always use empty placeholders in `.env.example`.
2. **No copyrighted files or pirate links:** Never upload PDF, EPUB, MOBI, or scanned books to this repository. Only link to verified legal bookstores, open libraries, metadata catalogs, or public-domain sources.
3. **Keep configs clean:**
   - Book sources live in `config/sources.json`.
   - Curated shelf books live in `config/shelf-books.json` (mark mature 18+ titles with appropriate labels and content warnings).
   - Home quick-search chips live in `config/suggestions.json`.
4. **Keep technical errors out of visitor UI:** Detailed upstream or database diagnostics belong in server logs only, never in user-facing banners.

## Adding or Updating a Book Source

1. Edit `config/sources.json`.
2. Confirm the site is legal (no piracy, unauthorized file hosting, or scraping required).
3. Test the exact URL pattern in a browser with English titles, non-English titles, and an ISBN.
4. Set `"urlPatternVerified": true` only after verifying it works.
5. Run the validation checks below and describe what you tested in your Pull Request.

## Verification Commands

```bash
npx tsx tests/sources.test.ts
npm run lint
npm run build
python3 -m py_compile backend/*.py
```

## UI & Accessibility Guidelines

- Keep code modular, typed, and beginner-friendly.
- Respect `prefers-reduced-motion` and test both Light and Dark themes.
- Ensure tappable controls on mobile are at least 44px tall and keep text readable without overflowing or truncation.
- Maintain zero personal-data tracking (no cookies, user IDs, or IP logging).

## License Agreement

By contributing, you agree that your original code and documentation contributions are licensed under the MIT License (code only; see [LICENSE](./LICENSE)).
