# Verified Legal PDFs — Rights Ledger, Limits & Guide

GranthSetu hosts **only verified public-domain, openly licensed, or permission-given PDFs** whose rights are checked for **both**:
1. **India** (Indian Copyright Act, 1957 — literary works enter public domain 60 years after the calendar year of the author's death, i.e., authors/translators/editors who died in **1965 or earlier** as of 2026).
2. **United States / Hosting Country** (works published in **1930 or earlier** as of 2026 under the 95-year rule, or explicitly dedicated under CC0 1.0).

If a PDF's author, translator, editor, edition, or license is uncertain—or if it includes a modern copyrighted foreword, notes, or translation—**it is NOT hosted**.

---

## Starter 5 Verified PDFs (Total: ~14.3 MB)

| # | Book | Author / Translator / Editor | Edition Checked | Size & Pages | Source & License | India & US Rights |
|---|---|---|---|---|---|---|
| 1 | **Sevasadan** (सेवासदन) | Munshi Premchand (d. 1936) · No translator · No editor | Hindikosh Ed. 1.0 (31 May 2020), clean Hindi text (no modern foreword) | ~3.1 MB · 560 pages | [Internet Archive](https://archive.org/details/premchand-sevasadan) · Public Domain Mark 1.0 | **India:** PD since 1997 · **US:** PD since 2015 (first published 1919). *Note: Godaan (1936) was skipped because it is not yet PD in the US until 2032.* |
| 2 | **Pride and Prejudice** | Jane Austen (d. 1817) · No translator · No editor | Standard Ebooks CC0 1.0 edition (no PG trademark text) | ~1.8 MB · 409 pages | [Internet Archive](https://archive.org/details/jane-austen_pride-and-prejudice) · CC0 1.0 Universal | **India & US:** Public domain worldwide (published 1813). |
| 3 | **The Adventures of Sherlock Holmes** | Arthur Conan Doyle (d. 1930) · No translator · No editor | Clean 1892 text edition (no modern foreword or PG boilerplate) | ~729 KB · 162 pages | [Internet Archive](https://archive.org/details/advs_20261014) · CC0 1.0 Universal | **India:** PD since 1991 · **US:** PD since 1988 (published 1892). |
| 4 | **Meditations** | Marcus Aurelius (d. 180) · Trans. Jeremy Collier (d. 1726), rev. Alice Zimmern (d. 1939) · Ed. Ernest Rhys (d. 1946) | *The Camelot Series*, London: Walter Scott, 1887 (University of Connecticut scan) | ~8.6 MB · 256 pages | [Internet Archive](https://archive.org/details/meditationsofmar00marc) · Public Domain (`NOT_IN_COPYRIGHT`) | **India:** All contributors died 1946 or earlier (PD since 2007+) · **US:** PD (published 1887). |
| 5 | **The Time Machine** | H. G. Wells (d. 1946) · No translator · No editor | Clean pdfTeX typeset edition of the 1895 text (no modern foreword) | ~276 KB · 73 pages | [Internet Archive](https://archive.org/details/timemachineHGWells) · Public Domain Mark 1.0 | **India:** PD since 2007 · **US:** PD since 1991 (published 1895). |

### Checksums (SHA-256)
- `sevasadan-premchand-hindi.pdf`: `1d39621780e624c4f2e13685e9173f821f54f2f5d8829c34e1944a20ea731ee4`
- `pride-and-prejudice-austen.pdf`: `2747d070189b0473db6dec6db45330ee6c5f6793884faf9213286f34f2495201`
- `adventures-of-sherlock-holmes-doyle.pdf`: `f33968037ece1e780c39e218563dec0304a9611fd8985b7b8156cc22aa8e44d0`
- `meditations-marcus-aurelius-1887.pdf`: `0190029c0ba464b8f3557154f932ee8e722ac349304c5c37b050452e33992299`
- `the-time-machine-wells.pdf`: `1ef39a4bf2116ef49b83bed5fe7f2a00afb4b949c5687cd9d2137f76688bf003`

### Rejected During Verification
- `premchandsevasadanhindi` (`PREMCHAND-Sevasadan  (Hindi).pdf`): **Rejected** because it contains a modern foreword by Dr. Kamal Kishore Goenka with personal contact details (copyrighted modern addition + personal info).
- `timemachine00well` (1990 edition): **Rejected** because a 1990 reprint may contain new copyrighted typesetting/introduction; replaced with a clean 1895 text edition.
- `PrideAndPrejudicePg1342`: **Skipped** in favor of the CC0 1.0 Standard Ebooks mirror to avoid Project Gutenberg trademark-notice conditions.

---

## Storage & Bandwidth Limits & Costs (Before Adding More PDFs)

| Platform | Free Storage / File Limit | Free Bandwidth / Egress | Cost / Limit Note |
|---|---|---|---|
| **GitHub** (where `public/books/` lives) | 50 MB warning, **100 MB hard file block** (25 MB web upload cap), **1 GB recommended repo** (5 GB soft cap) | 2 GB max single `git push` | 5 starter PDFs (~14.3 MB total) fit comfortably. Avoid committing dozens of large scans into Git history. |
| **Google Cloud Run / AI Studio Hosting** | Bundled inside app container | **~1 GB/month** free egress (North America only) | Fine for low-traffic testing of 5 small files. Paid egress applies once traffic exceeds the free allowance or leaves free regions. |
| **Cloudflare Pages** (optional free static host) | **25 MiB max per file**, up to 20,000 files | **Unlimited** static bandwidth | Good free option later if every PDF stays under 25 MiB. |
| **Supabase Storage** (optional free bucket) | **1 GB** total storage | **5 GB standard + 5 GB cached** egress/month | Serve files directly via public/signed URLs so Cloud Run isn't double-counted. |

**Recommendation before scaling past 10–15 PDFs:** Move PDF files out of Git and app-server egress to a free object/static tier (such as Cloudflare Pages for files ≤ 25 MiB or Supabase Storage within 1 GB) and keep only metadata inside `config/pdf-books.json`.

---

## How to Add a New Legal PDF

1. **Verify rights first:** Confirm the author, translator, editor, and illustrator all died in **1965 or earlier** (India) and the edition was published in **1930 or earlier** (US/global)—or that the file carries an explicit open license (CC0, CC BY, etc.) allowing redistribution.
2. **Open the PDF and inspect the front/back pages:** Make sure there is no modern copyrighted foreword, commentary, personal contact info, or watermark.
3. **Keep the file compact:** Drop it into `public/books/<clean-slug>.pdf` (ideally under 10 MB, and always under 25 MB).
4. **Compute SHA-256:**
   ```bash
   sha256sum public/books/<clean-slug>.pdf
   ```
5. **Add one JSON entry to `config/pdf-books.json`** with `id`, `slug`, `title`, `author`, `authorDeathYear`, `translator`, `editor`, `language`, `firstPublishedYear`, `edition`, `pdfUrl`, `fileName`, `fileSizeBytes`, `fileSizeLabel`, `pageCount`, `sha256`, `license`, `licenseUrl`, `sourceName`, `sourceUrl`, `rightsIndia`, `rightsUS`, `verifiedDate`, `matchTitles`, and `matchAuthors`.
6. **Add a row to this ledger (`docs/PDF_RIGHTS.md`)**, then run `npm run test:sources`, `npm run lint`, and `npm run build`.
