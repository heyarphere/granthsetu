# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability, exposed secret, unsafe link, or privacy issue in GranthSetu, **please do not open a public GitHub issue** with exploit details or secret values.

Instead, report it privately using **GitHub Security Advisories** (**Security → Advisories → Report a vulnerability** on this repository).

Please include:
- A brief summary of the issue and potential impact.
- Steps to reproduce (without sharing real user data or live credentials).
- Any suggested fix, if you have one.

We aim to acknowledge reports promptly and resolve confirmed issues before public disclosure.

## Supported Versions

Only the latest code on the default branch receives security fixes and updates.

## Security & Secret Hygiene Rules

- **Server-side keys only:** `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GOOGLE_BOOKS_API_KEY` are read strictly from server environment variables and are never prefixed with `VITE_` or sent to the browser.
- **No committed `.env` files:** `.gitignore` blocks `.env` and `.env.*` (while keeping `.env.example` with empty placeholders only).
- **Safe key rotation:** If a real secret is ever accidentally committed to Git history, rotate/revoke it immediately in the provider dashboard (removing it in a later commit does not erase Git history).
- **Safe outbound links:** Outbound URLs generated from `config/sources.json` are restricted to `http:` and `https:` schemes and rendered with `rel="noopener noreferrer"`.
- **Database safety:** Supabase migrations enable Row Level Security (RLS) and Smart Search queries use RPC parameters rather than concatenated SQL.
- **API protections:** Both backends enforce request rate limits, bounded input validation, timeouts on upstream calls, and explicit CORS allowlists (disabled by default for same-origin hosting).
- **Visitor privacy:** Technical upstream and database errors are logged on the server only and never displayed verbatim to visitors. No cookies, user accounts, or IP addresses are stored.
- **Legal content only:** No PDF, EPUB, or MOBI files are hosted in this repository. Report any unauthorized or broken external link via a private advisory or issue.
