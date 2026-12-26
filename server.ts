import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLinksForBook, cleanIsbn, isSafeHttpUrl } from './src/lib/linkBuilder.ts';
import {
  AccountDeleteError,
  deleteVerifiedSupabaseAccount,
} from './server/account.ts';
import {
  AiRateLimitError,
  checkAiMinuteLimit,
} from './server/aiRateLimit.ts';
import {
  PageTranslateError,
  getPageTranslateStatus,
  translatePageWithGemini,
} from './server/pageTranslate.ts';
import {
  getSmartSearchStatus,
  scheduleBookEmbeddingIndex,
  semanticSearchSupabase,
} from './server/smartSearch.ts';
import {
  WordDefineError,
  defineWordWithGemini,
  getWordDefineStatus,
} from './server/wordDefine.ts';
import type {
  BookRecord,
  PdfBookRecord,
  ProviderStatus,
  SearchResponse,
  SourcesConfig,
} from './src/lib/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 6500);
const GUTENDEX_TIMEOUT_MS = Number(process.env.GUTENDEX_TIMEOUT_MS || 15000);
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const GUTENDEX_CACHE_TTL_MS = 60 * 60 * 1000;
const GUTENDEX_FAILURE_TTL_MS = 10 * 60 * 1000;
const BOOK_CACHE_TTL_MS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 80;
const SOURCES_PATH = path.resolve(__dirname, 'config', 'sources.json');
const PDF_BOOKS_PATH = path.resolve(__dirname, 'config', 'pdf-books.json');
const USER_AGENT = 'GranthSetu/1.0 (Open-Source Book Search; https://github.com/granthsetu)';

// ---------------------------------------------------------------------------
// Simple TTL in-memory cache (mirrors Supabase search_cache table contract)
// ---------------------------------------------------------------------------
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<SearchResponse>>();
const gutendexCache = new Map<string, CacheEntry<BookRecord[]>>();
const gutendexInFlight = new Map<string, Promise<BookRecord[]>>();
const bookCache = new Map<string, CacheEntry<BookRecord>>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const accountDeleteBuckets = new Map<string, { count: number; resetAt: number }>();

// Anonymous click counter (mirrors click_events table — zero personal data)
const anonymousClickCounts = new Map<string, number>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (map.size > 400) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function readSourcesConfig(): SourcesConfig {
  const raw = fs.readFileSync(SOURCES_PATH, 'utf-8');
  const parsed = JSON.parse(raw) as SourcesConfig;
  if (!Array.isArray(parsed.sources)) {
    throw new Error('Invalid sources.json format: missing sources array');
  }
  return parsed;
}

function readPdfBooksConfig(): PdfBookRecord[] {
  try {
    const raw = fs.readFileSync(PDF_BOOKS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as { books?: PdfBookRecord[] };
    return Array.isArray(parsed.books) ? parsed.books : [];
  } catch {
    return [];
  }
}

function findMatchingPdfBook(
  book: Pick<BookRecord, 'id' | 'title' | 'authors'>,
  pdfBooks: PdfBookRecord[],
): PdfBookRecord | undefined {
  if (book.id.startsWith('pdf_')) {
    const slug = book.id.slice(4);
    return pdfBooks.find((item) => item.slug === slug || item.id === slug);
  }
  const normTitle = normalizeText(book.title);
  if (normTitle.length < 2) return undefined;
  const normAuthors = book.authors.map(normalizeText).join(' ');
  return pdfBooks.find((item) => {
    const titleMatched = item.matchTitles.some((cand) => {
      const normCand = normalizeText(cand);
      if (normCand.length < 2) return false;
      return (
        normTitle === normCand ||
        normTitle.startsWith(`${normCand} `) ||
        normTitle.includes(` ${normCand}`)
      );
    });
    if (!titleMatched) return false;
    return item.matchAuthors.some((cand) => {
      const normAuthor = normalizeText(cand);
      return normAuthor.length >= 2 && normAuthors.includes(normAuthor);
    });
  });
}

function pdfEntryToRecord(entry: PdfBookRecord): BookRecord {
  return {
    id: `pdf_${entry.slug}`,
    title: entry.title,
    subtitle: entry.originalTitle,
    authors: [entry.author],
    firstPublishYear: entry.firstPublishedYear,
    language: entry.languageCode,
    languages: [entry.languageCode],
    publisher: entry.edition,
    pageCount: entry.pageCount,
    description: entry.description,
    subjects: ['Public Domain', entry.language],
    identifiers: {},
    dataSources: ['GranthSetu Free Library'],
    hasVerifiedFreeCopy: true,
    hasBorrowableCopy: false,
    pdfSlug: entry.slug,
  };
}

// ---------------------------------------------------------------------------
// Normalization & deduplication helpers
// ---------------------------------------------------------------------------
function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectIsbnQuery(query: string): string | undefined {
  const compact = query.replace(/[\s-]/g, '');
  if (/^\d{9}[\dXx]$/.test(compact) || /^\d{13}$/.test(compact)) {
    return compact.toUpperCase();
  }
  return undefined;
}

function makeBookId(book: Partial<BookRecord>): string {
  if (book.identifiers?.openlibrary_work_id) {
    return `ol_${book.identifiers.openlibrary_work_id}`;
  }
  if (book.identifiers?.gutenberg_id) {
    return `pg_${book.identifiers.gutenberg_id}`;
  }
  if (book.identifiers?.google_books_id) {
    return `gb_${book.identifiers.google_books_id}`;
  }
  if (book.isbn13) {
    return `isbn_${book.isbn13}`;
  }
  const slug = normalizeText(`${book.title ?? 'book'}-${book.authors?.[0] ?? ''}`)
    .slice(0, 48)
    .replace(/\s+/g, '-');
  return `gs_${slug || 'item'}`;
}

function canonicalAuthorKey(name: string): string {
  const cleaned = normalizeText(name);
  const tokens = Array.from(new Set(cleaned.split(' ').filter(Boolean))).sort();
  return tokens.join(' ');
}

function mergeAuthors(existing: string[], incoming: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...existing, ...incoming]) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = canonicalAuthorKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 5) break;
  }
  return out.length > 0 ? out : ['Unknown author'];
}

function mergeBooks(records: BookRecord[]): BookRecord[] {
  const merged: BookRecord[] = [];

  for (const incoming of records) {
    const incomingTitle = normalizeText(incoming.title);
    const incomingAuthor = normalizeText(incoming.authors[0] ?? '');

    const existing = merged.find((item) => {
      if (incoming.isbn13 && item.isbn13 && incoming.isbn13 === item.isbn13) return true;
      if (incoming.isbn10 && item.isbn10 && incoming.isbn10 === item.isbn10) return true;
      if (
        incoming.identifiers.openlibrary_work_id &&
        incoming.identifiers.openlibrary_work_id === item.identifiers.openlibrary_work_id
      ) {
        return true;
      }
      if (
        incoming.identifiers.gutenberg_id &&
        incoming.identifiers.gutenberg_id === item.identifiers.gutenberg_id
      ) {
        return true;
      }
      const sameTitle = incomingTitle.length > 0 && normalizeText(item.title) === incomingTitle;
      const existingAuthor = normalizeText(item.authors[0] ?? '');
      const compatibleAuthor =
        !incomingAuthor ||
        !existingAuthor ||
        incomingAuthor === existingAuthor ||
        incomingAuthor.includes(existingAuthor) ||
        existingAuthor.includes(incomingAuthor);
      return sameTitle && compatibleAuthor;
    });

    if (!existing) {
      merged.push({
        ...incoming,
        id: makeBookId(incoming),
      });
      continue;
    }

    // Merge richer metadata into existing record
    existing.subtitle = existing.subtitle || incoming.subtitle;
    existing.firstPublishYear = existing.firstPublishYear ?? incoming.firstPublishYear;
    existing.publisher = existing.publisher || incoming.publisher;
    existing.pageCount = existing.pageCount ?? incoming.pageCount;
    existing.coverUrl = existing.coverUrl || incoming.coverUrl;
    existing.isbn13 = existing.isbn13 || incoming.isbn13;
    existing.isbn10 = existing.isbn10 || incoming.isbn10;
    existing.language = existing.language || incoming.language;

    if ((incoming.description?.length ?? 0) > (existing.description?.length ?? 0)) {
      existing.description = incoming.description;
    }

    existing.authors = mergeAuthors(existing.authors, incoming.authors);
    existing.languages = Array.from(new Set([...existing.languages, ...incoming.languages])).slice(0, 6);
    existing.subjects = Array.from(new Set([...existing.subjects, ...incoming.subjects])).slice(0, 10);
    existing.dataSources = Array.from(new Set([...existing.dataSources, ...incoming.dataSources]));
    existing.hasVerifiedFreeCopy = existing.hasVerifiedFreeCopy || incoming.hasVerifiedFreeCopy;
    existing.hasBorrowableCopy = existing.hasBorrowableCopy || incoming.hasBorrowableCopy;
    if (incoming.similarityScore !== undefined) {
      existing.similarityScore =
        existing.similarityScore !== undefined
          ? Math.max(existing.similarityScore, incoming.similarityScore)
          : incoming.similarityScore;
    }
    if (incoming.matchType === 'semantic') {
      existing.matchType = 'semantic';
    }

    existing.identifiers = {
      ...existing.identifiers,
      isbn13: existing.identifiers.isbn13 || incoming.identifiers.isbn13,
      isbn10: existing.identifiers.isbn10 || incoming.identifiers.isbn10,
      openlibrary_work_id:
        existing.identifiers.openlibrary_work_id || incoming.identifiers.openlibrary_work_id,
      google_books_id: existing.identifiers.google_books_id || incoming.identifiers.google_books_id,
      internet_archive_id:
        existing.identifiers.internet_archive_id || incoming.identifiers.internet_archive_id,
      gutenberg_id: existing.identifiers.gutenberg_id || incoming.identifiers.gutenberg_id,
    };

    existing.id = makeBookId(existing);
  }

  return merged;
}

function langCodeLabel(code?: string): string | undefined {
  if (!code) return undefined;
  const map: Record<string, string> = {
    eng: 'en',
    hin: 'hi',
    san: 'sa',
    ben: 'bn',
    mar: 'mr',
    tam: 'ta',
    tel: 'te',
    urd: 'ur',
    guj: 'gu',
    kan: 'kn',
    mal: 'ml',
    pan: 'pa',
    fre: 'fr',
    fra: 'fr',
    deu: 'de',
    ger: 'de',
    spa: 'es',
  };
  return map[code.toLowerCase()] ?? code.toLowerCase();
}

// ---------------------------------------------------------------------------
// Upstream book metadata fetchers (Open Library, Google Books, Gutendex)
// ---------------------------------------------------------------------------
async function fetchJsonWithTimeout(url: string, timeoutMs = UPSTREAM_TIMEOUT_MS): Promise<unknown> {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

async function searchOpenLibrary(query: string): Promise<BookRecord[]> {
  const isbn = detectIsbnQuery(query);
  const params = new URLSearchParams({
    q: isbn ? `isbn:${isbn}` : query,
    limit: '12',
    fields:
      'key,title,subtitle,author_name,first_publish_year,isbn,language,cover_i,ia,publisher,number_of_pages_median,subject,ebook_access,id_project_gutenberg',
  });

  const data = (await fetchJsonWithTimeout(
    `https://openlibrary.org/search.json?${params.toString()}`,
  )) as { docs?: Array<Record<string, unknown>> };

  const docs = Array.isArray(data.docs) ? data.docs : [];
  return docs
    .map((doc): BookRecord | null => {
      const title = typeof doc.title === 'string' ? doc.title.trim() : '';
      if (!title) return null;

      const rawKey = typeof doc.key === 'string' ? doc.key : '';
      const workId = rawKey.replace(/^\/works\//, '').trim() || undefined;
      const isbnList = Array.isArray(doc.isbn)
        ? doc.isbn.filter((x): x is string => typeof x === 'string')
        : [];
      const isbn13 = isbnList.map(cleanIsbn).find((x) => x?.length === 13);
      const isbn10 = isbnList.map(cleanIsbn).find((x) => x?.length === 10);

      const iaList = Array.isArray(doc.ia)
        ? doc.ia.filter((x): x is string => typeof x === 'string')
        : [];
      const iaId = iaList[0];

      const pgList = Array.isArray(doc.id_project_gutenberg)
        ? doc.id_project_gutenberg.map(String)
        : [];
      const gutenbergId = pgList[0];

      const coverId = typeof doc.cover_i === 'number' ? doc.cover_i : undefined;
      const coverUrl = coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : undefined;

      const rawLangs = Array.isArray(doc.language)
        ? doc.language
            .filter((x): x is string => typeof x === 'string')
            .map((l) => langCodeLabel(l)!)
            .filter(Boolean)
        : [];
      const languages = Array.from(new Set(rawLangs));

      const ebookAccess = typeof doc.ebook_access === 'string' ? doc.ebook_access : '';
      const hasBorrowableCopy =
        ebookAccess === 'borrowable' || ebookAccess === 'printdisabled' || Boolean(iaId);
      const hasVerifiedFreeCopy = ebookAccess === 'public' || Boolean(gutenbergId);

      return {
        id: workId ? `ol_${workId}` : `ol_${normalizeText(title)}`,
        title,
        subtitle: typeof doc.subtitle === 'string' ? doc.subtitle : undefined,
        authors: Array.isArray(doc.author_name)
          ? doc.author_name.filter((x): x is string => typeof x === 'string').slice(0, 4)
          : ['Unknown author'],
        firstPublishYear:
          typeof doc.first_publish_year === 'number' ? doc.first_publish_year : undefined,
        language: languages[0],
        languages,
        isbn13,
        isbn10,
        publisher: Array.isArray(doc.publisher) ? String(doc.publisher[0] ?? '') || undefined : undefined,
        pageCount:
          typeof doc.number_of_pages_median === 'number' ? doc.number_of_pages_median : undefined,
        subjects: Array.isArray(doc.subject)
          ? doc.subject.filter((x): x is string => typeof x === 'string').slice(0, 8)
          : [],
        coverUrl,
        identifiers: {
          isbn13,
          isbn10,
          openlibrary_work_id: workId,
          internet_archive_id: iaId,
          gutenberg_id: gutenbergId,
        },
        dataSources: ['Open Library'],
        hasVerifiedFreeCopy,
        hasBorrowableCopy,
      };
    })
    .filter((item): item is BookRecord => item !== null);
}

async function searchGoogleBooks(query: string): Promise<BookRecord[]> {
  const isbn = detectIsbnQuery(query);
  const params = new URLSearchParams({
    q: isbn ? `isbn:${isbn}` : query,
    maxResults: '10',
    printType: 'books',
  });
  const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
  if (apiKey) params.set('key', apiKey);

  const data = (await fetchJsonWithTimeout(
    `https://www.googleapis.com/books/v1/volumes?${params.toString()}`,
  )) as { items?: Array<Record<string, unknown>> };

  const items = Array.isArray(data.items) ? data.items : [];
  return items
    .map((item): BookRecord | null => {
      const volumeId = typeof item.id === 'string' ? item.id : undefined;
      const info = (item.volumeInfo ?? {}) as Record<string, unknown>;
      const accessInfo = (item.accessInfo ?? {}) as Record<string, unknown>;
      const title = typeof info.title === 'string' ? info.title.trim() : '';
      if (!title) return null;

      const identifiersArr = Array.isArray(info.industryIdentifiers)
        ? (info.industryIdentifiers as Array<{ type?: string; identifier?: string }>)
        : [];
      const isbn13 = cleanIsbn(
        identifiersArr.find((x) => x.type === 'ISBN_13')?.identifier,
      );
      const isbn10 = cleanIsbn(
        identifiersArr.find((x) => x.type === 'ISBN_10')?.identifier,
      );

      const imageLinks = (info.imageLinks ?? {}) as Record<string, unknown>;
      const rawThumb =
        (typeof imageLinks.thumbnail === 'string' && imageLinks.thumbnail) ||
        (typeof imageLinks.smallThumbnail === 'string' && imageLinks.smallThumbnail) ||
        undefined;
      const coverUrl = rawThumb ? rawThumb.replace(/^http:\/\//i, 'https://') : undefined;

      const publishedDate = typeof info.publishedDate === 'string' ? info.publishedDate : '';
      const yearMatch = publishedDate.match(/^\d{4}/);
      const firstPublishYear = yearMatch ? Number(yearMatch[0]) : undefined;

      const lang = typeof info.language === 'string' ? info.language.toLowerCase() : undefined;
      const isPublicDomain = Boolean(accessInfo.publicDomain);

      return {
        id: volumeId ? `gb_${volumeId}` : `gb_${normalizeText(title)}`,
        title,
        subtitle: typeof info.subtitle === 'string' ? info.subtitle : undefined,
        authors: Array.isArray(info.authors)
          ? info.authors.filter((x): x is string => typeof x === 'string').slice(0, 4)
          : ['Unknown author'],
        firstPublishYear,
        language: lang,
        languages: lang ? [lang] : [],
        isbn13,
        isbn10,
        publisher: typeof info.publisher === 'string' ? info.publisher : undefined,
        pageCount: typeof info.pageCount === 'number' ? info.pageCount : undefined,
        description: typeof info.description === 'string' ? info.description : undefined,
        subjects: Array.isArray(info.categories)
          ? info.categories.filter((x): x is string => typeof x === 'string').slice(0, 8)
          : [],
        coverUrl: coverUrl && isSafeHttpUrl(coverUrl) ? coverUrl : undefined,
        identifiers: {
          isbn13,
          isbn10,
          google_books_id: volumeId,
        },
        dataSources: ['Google Books'],
        hasVerifiedFreeCopy: isPublicDomain,
        hasBorrowableCopy: false,
      };
    })
    .filter((item): item is BookRecord => item !== null);
}

function buildGutenbergFallbackUrl(query: string): string {
  const encoded = encodeURIComponent(query.trim());
  try {
    const pg = readSourcesConfig().sources.find((s) => s.id === 'project-gutenberg');
    const template = pg?.searchUrlTemplate;
    if (template && template.includes('{query}')) {
      const candidate = template.replaceAll('{query}', encoded);
      if (isSafeHttpUrl(candidate)) return candidate;
    }
  } catch {
    // Use verified Project Gutenberg search URL fallback below
  }
  return `https://www.gutenberg.org/ebooks/search/?query=${encoded}`;
}

async function fetchGutendexFresh(query: string, cacheKey: string): Promise<BookRecord[]> {
  const params = new URLSearchParams({ search: query });
  let data: { results?: Array<Record<string, unknown>> };
  try {
    data = (await fetchJsonWithTimeout(
      `https://gutendex.com/books/?${params.toString()}`,
      GUTENDEX_TIMEOUT_MS,
    )) as { results?: Array<Record<string, unknown>> };
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError' || /timed?\s*out/i.test(err.message));
    // Cache empty fallback briefly so repeated searches for uncached modern titles
    // do not re-trigger slow Gutendex origin timeouts.
    setCached(gutendexCache, cacheKey, [], GUTENDEX_FAILURE_TTL_MS);
    console.info(
      `[gutendex] Skipped background lookup for "${query}" (${isTimeout ? 'origin timeout' : err instanceof Error ? err.message : 'unavailable'}); using Project Gutenberg search link fallback.`,
    );
    return [];
  }

  const results = Array.isArray(data.results) ? data.results : [];
  const books = results
    .slice(0, 8)
    .map((doc): BookRecord | null => {
      const title = typeof doc.title === 'string' ? doc.title.trim() : '';
      if (!title) return null;

      const gutenbergId = typeof doc.id === 'number' ? String(doc.id) : undefined;
      const authors = Array.isArray(doc.authors)
        ? (doc.authors as Array<{ name?: string }>)
            .map((a) => (typeof a.name === 'string' ? a.name.trim() : ''))
            .filter(Boolean)
            .slice(0, 4)
        : ['Unknown author'];

      const formats = (doc.formats ?? {}) as Record<string, unknown>;
      const coverUrl =
        typeof formats['image/jpeg'] === 'string' && isSafeHttpUrl(formats['image/jpeg'])
          ? formats['image/jpeg']
          : undefined;

      const languages = Array.isArray(doc.languages)
        ? doc.languages.filter((x): x is string => typeof x === 'string')
        : [];

      const subjects = Array.isArray(doc.subjects)
        ? doc.subjects.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [];

      return {
        id: gutenbergId ? `pg_${gutenbergId}` : `pg_${normalizeText(title)}`,
        title,
        authors: authors.length > 0 ? authors : ['Unknown author'],
        language: languages[0],
        languages,
        subjects,
        coverUrl,
        description:
          typeof doc.summaries === 'object' && Array.isArray(doc.summaries) && doc.summaries[0]
            ? String(doc.summaries[0])
            : 'Available as a legal public-domain ebook on Project Gutenberg.',
        identifiers: {
          gutenberg_id: gutenbergId,
        },
        dataSources: ['Project Gutenberg'],
        hasVerifiedFreeCopy: true,
        hasBorrowableCopy: false,
      };
    })
    .filter((item): item is BookRecord => item !== null);

  setCached(gutendexCache, cacheKey, books, GUTENDEX_CACHE_TTL_MS);
  for (const book of books) {
    setCached(bookCache, book.id, book, BOOK_CACHE_TTL_MS);
  }
  return books;
}

function startGutendexSearch(query: string): {
  cached: BookRecord[] | null;
  promise: Promise<BookRecord[]> | null;
} {
  if (detectIsbnQuery(query)) {
    return { cached: [], promise: null };
  }
  const cacheKey = query.trim().toLowerCase();
  const cached = getCached(gutendexCache, cacheKey);
  if (cached !== null) {
    return { cached, promise: null };
  }

  let promise = gutendexInFlight.get(cacheKey);
  if (!promise) {
    promise = fetchGutendexFresh(query, cacheKey).finally(() => {
      gutendexInFlight.delete(cacheKey);
    });
    gutendexInFlight.set(cacheKey, promise);
  }
  return { cached: null, promise };
}

async function fetchBookById(id: string): Promise<BookRecord | null> {
  const cached = getCached(bookCache, id);
  if (cached) return cached;

  if (id.startsWith('ol_')) {
    const workId = id.slice(3);
    if (!/^OL\d+W$/i.test(workId)) return null;
    const work = (await fetchJsonWithTimeout(
      `https://openlibrary.org/works/${encodeURIComponent(workId)}.json`,
    )) as Record<string, unknown>;

    const descRaw = work.description;
    const description =
      typeof descRaw === 'string'
        ? descRaw
        : typeof descRaw === 'object' && descRaw !== null && 'value' in descRaw
          ? String((descRaw as { value?: unknown }).value ?? '')
          : undefined;

    const title = typeof work.title === 'string' ? work.title : 'Untitled book';
    const covers = Array.isArray(work.covers) ? work.covers : [];
    const coverId = typeof covers[0] === 'number' && covers[0] > 0 ? covers[0] : undefined;

    const book: BookRecord = {
      id,
      title,
      authors: ['View Open Library for full author record'],
      description,
      languages: [],
      subjects: Array.isArray(work.subjects)
        ? work.subjects.filter((s): s is string => typeof s === 'string').slice(0, 10)
        : [],
      coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : undefined,
      identifiers: { openlibrary_work_id: workId },
      dataSources: ['Open Library'],
      hasVerifiedFreeCopy: false,
      hasBorrowableCopy: false,
    };
    setCached(bookCache, id, book, BOOK_CACHE_TTL_MS);
    return book;
  }

  if (id.startsWith('gb_')) {
    const volumeId = id.slice(3);
    if (!/^[a-zA-Z0-9_-]{4,24}$/.test(volumeId)) return null;
    const item = (await fetchJsonWithTimeout(
      `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(volumeId)}`,
    )) as Record<string, unknown>;
    const info = (item.volumeInfo ?? {}) as Record<string, unknown>;
    const accessInfo = (item.accessInfo ?? {}) as Record<string, unknown>;
    const identifiersArr = Array.isArray(info.industryIdentifiers)
      ? (info.industryIdentifiers as Array<{ type?: string; identifier?: string }>)
      : [];
    const isbn13 = cleanIsbn(identifiersArr.find((x) => x.type === 'ISBN_13')?.identifier);
    const isbn10 = cleanIsbn(identifiersArr.find((x) => x.type === 'ISBN_10')?.identifier);
    const imageLinks = (info.imageLinks ?? {}) as Record<string, unknown>;
    const rawThumb =
      (typeof imageLinks.thumbnail === 'string' && imageLinks.thumbnail) || undefined;
    const publishedDate = typeof info.publishedDate === 'string' ? info.publishedDate : '';
    const yearMatch = publishedDate.match(/^\d{4}/);
    const lang = typeof info.language === 'string' ? info.language.toLowerCase() : undefined;

    const book: BookRecord = {
      id,
      title: typeof info.title === 'string' ? info.title : 'Untitled book',
      subtitle: typeof info.subtitle === 'string' ? info.subtitle : undefined,
      authors: Array.isArray(info.authors)
        ? info.authors.filter((a): a is string => typeof a === 'string')
        : ['Unknown author'],
      firstPublishYear: yearMatch ? Number(yearMatch[0]) : undefined,
      language: lang,
      languages: lang ? [lang] : [],
      isbn13,
      isbn10,
      publisher: typeof info.publisher === 'string' ? info.publisher : undefined,
      pageCount: typeof info.pageCount === 'number' ? info.pageCount : undefined,
      description:
        typeof info.description === 'string'
          ? info.description.replace(/<[^>]+>/g, '')
          : undefined,
      subjects: Array.isArray(info.categories)
        ? info.categories.filter((s): s is string => typeof s === 'string').slice(0, 10)
        : [],
      coverUrl: rawThumb ? rawThumb.replace(/^http:\/\//i, 'https://') : undefined,
      identifiers: { isbn13, isbn10, google_books_id: volumeId },
      dataSources: ['Google Books'],
      hasVerifiedFreeCopy: Boolean(accessInfo.publicDomain),
      hasBorrowableCopy: false,
    };
    setCached(bookCache, id, book, BOOK_CACHE_TTL_MS);
    return book;
  }

  if (id.startsWith('pg_')) {
    const pgId = id.slice(3);
    if (!/^\d{1,8}$/.test(pgId)) return null;
    const doc = (await fetchJsonWithTimeout(
      `https://gutendex.com/books/${encodeURIComponent(pgId)}/`,
    )) as Record<string, unknown>;
    const formats = (doc.formats ?? {}) as Record<string, unknown>;
    const authors = Array.isArray(doc.authors)
      ? (doc.authors as Array<{ name?: string }>)
          .map((a) => (typeof a.name === 'string' ? a.name.trim() : ''))
          .filter(Boolean)
      : ['Unknown author'];
    const languages = Array.isArray(doc.languages)
      ? doc.languages.filter((l): l is string => typeof l === 'string')
      : [];

    const book: BookRecord = {
      id,
      title: typeof doc.title === 'string' ? doc.title : 'Untitled book',
      authors,
      language: languages[0],
      languages,
      subjects: Array.isArray(doc.subjects)
        ? doc.subjects.filter((s): s is string => typeof s === 'string').slice(0, 10)
        : [],
      coverUrl: typeof formats['image/jpeg'] === 'string' ? formats['image/jpeg'] : undefined,
      description: 'Legal public-domain ebook hosted by Project Gutenberg.',
      identifiers: { gutenberg_id: pgId },
      dataSources: ['Project Gutenberg'],
      hasVerifiedFreeCopy: true,
      hasBorrowableCopy: false,
    };
    setCached(bookCache, id, book, BOOK_CACHE_TTL_MS);
    return book;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));

// Same-origin requests always work automatically on single-address deployments.
// CORS_ORIGINS is optional; wildcard "*" is intentionally never allowed.
const allowedCorsOrigins = new Set(
  (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => {
      if (!s || s === '*') return false;
      try {
        const parsed = new URL(s);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }),
);
app.use('/api', (req, res, next) => {
  const rawOrigin = req.headers.origin;
  if (rawOrigin) {
    const origin = rawOrigin.replace(/\/+$/, '');
    const forwardedHost =
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '';
    const reqHost = forwardedHost || req.headers.host || '';
    let isSameOrigin = false;
    try {
      const originUrl = new URL(origin);
      isSameOrigin =
        Boolean(reqHost) &&
        (originUrl.protocol === 'http:' || originUrl.protocol === 'https:') &&
        originUrl.host === reqHost;
    } catch {
      isSameOrigin = false;
    }

    const isAllowed = isSameOrigin || allowedCorsOrigins.has(origin);
    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    } else if (req.method === 'OPTIONS') {
      return res.status(403).end();
    }
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

// Per-IP sliding window rate limiter for /api routes
app.use('/api', (req, res, next) => {
  const key = req.ip || 'anonymous';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }
  if (bucket.count >= RATE_LIMIT_MAX_REQUESTS) {
    return res.status(429).json({
      error: 'Too many requests. Please wait a moment and try again.',
    });
  }
  bucket.count += 1;
  return next();
});

app.get('/health', (_req, res) => {
  let sourceCount = 0;
  try {
    sourceCount = readSourcesConfig().sources.filter((s) => s.enabled).length;
  } catch {
    sourceCount = 0;
  }
  res.json({
    status: 'ok',
    service: 'granthsetu-api',
    enabledSources: sourceCount,
  });
});

app.get('/api/sources', (_req, res) => {
  try {
    const config = readSourcesConfig();
    const sorted = [...config.sources].sort((a, b) => a.priority - b.priority);
    res.json({
      version: config.version,
      description: config.description,
      sources: sorted,
    });
  } catch (err) {
    console.error('Failed to read sources.json', err);
    res.status(500).json({ error: 'Unable to load source definitions.' });
  }
});

app.get('/api/smart-search/status', (_req, res) => {
  res.json(getSmartSearchStatus());
});

app.get('/api/translate-page/status', (_req, res) => {
  res.json(getPageTranslateStatus());
});

app.post('/api/translate-page', async (req, res) => {
  const clientIp = req.ip || 'anonymous';
  const minCheck = checkAiMinuteLimit('translate', clientIp);
  res.setHeader('X-RateLimit-Remaining-Today', String(minCheck.remainingToday));
  if (!minCheck.allowed) {
    res.setHeader('Retry-After', String(minCheck.retryAfterSeconds ?? 60));
    return res.status(429).json({
      error: minCheck.message,
      retryAfterSeconds: minCheck.retryAfterSeconds,
    });
  }
  try {
    const result = await translatePageWithGemini({
      text: req.body?.text,
      targetLang: req.body?.targetLang,
      bookTitle: req.body?.bookTitle,
      clientKey: clientIp,
    });
    if (typeof result.remainingToday === 'number') {
      res.setHeader('X-RateLimit-Remaining-Today', String(result.remainingToday));
    }
    return res.json(result);
  } catch (err) {
    if (err instanceof AiRateLimitError) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
      res.setHeader('X-RateLimit-Remaining-Today', '0');
      return res.status(429).json({
        error: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
      });
    }
    if (err instanceof PageTranslateError) {
      return res.status(err.status).json({ error: err.message });
    }
    return res.status(502).json({ error: 'Could not translate this page right now.' });
  }
});

app.get('/api/define/status', (_req, res) => {
  res.json(getWordDefineStatus());
});

// Public Supabase Auth configuration for client-side PKCE sign-in.
// Service role key is intentionally never exposed.
app.get('/api/auth/config', (_req, res) => {
  const isPlaceholder = (v: string) => /\/\/(xxxx|your[-_]?project|example)\./i.test(v);
  const isHttp = (v: string) => /^https?:\/\//i.test(v);

  const urlCandidates = [process.env.SUPABASE_URL, process.env.VITE_SUPABASE_URL]
    .map((v) => (v || '').trim().replace(/\/$/, ''))
    .filter(Boolean);
  const keyCandidates = [process.env.SUPABASE_ANON_KEY, process.env.VITE_SUPABASE_ANON_KEY]
    .map((v) => (v || '').trim())
    .filter(Boolean);

  const validUrl = urlCandidates.find((v) => isHttp(v) && !isPlaceholder(v)) ?? '';
  const anonKey = keyCandidates[0] ?? '';

  let reason: string | undefined;
  if (urlCandidates.length === 0) reason = 'missing_url';
  else if (!urlCandidates.some(isHttp)) reason = 'invalid_url';
  else if (!validUrl) reason = 'placeholder_url';
  else if (!anonKey) reason = 'missing_anon_key';

  const configured = !reason;
  res.setHeader('Cache-Control', 'no-store');
  res.json(
    configured
      ? { configured: true, url: validUrl, anonKey }
      : { configured: false, url: '', anonKey: '', reason },
  );
});

app.delete('/api/account', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = req.ip || 'anonymous';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const bucket = accountDeleteBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    accountDeleteBuckets.set(key, { count: 1, resetAt: now + windowMs });
  } else if (bucket.count >= 5) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: 'Too many account deletion attempts. Please wait a few minutes and try again.',
    });
  } else {
    bucket.count += 1;
  }

  try {
    const result = await deleteVerifiedSupabaseAccount({
      authorizationHeader: req.headers.authorization,
      confirm: req.body?.confirm,
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof AccountDeleteError) {
      return res.status(err.status).json({ error: err.message });
    }
    return res.status(502).json({ error: 'Could not delete your account right now.' });
  }
});

app.post('/api/define', async (req, res) => {
  const clientIp = req.ip || 'anonymous';
  const minCheck = checkAiMinuteLimit('define', clientIp);
  res.setHeader('X-RateLimit-Remaining-Today', String(minCheck.remainingToday));
  if (!minCheck.allowed) {
    res.setHeader('Retry-After', String(minCheck.retryAfterSeconds ?? 60));
    return res.status(429).json({
      error: minCheck.message,
      retryAfterSeconds: minCheck.retryAfterSeconds,
    });
  }
  try {
    const result = await defineWordWithGemini({
      word: req.body?.word,
      targetLang: req.body?.targetLang,
      context: req.body?.context,
      bookTitle: req.body?.bookTitle,
      clientKey: clientIp,
    });
    if (typeof result.remainingToday === 'number') {
      res.setHeader('X-RateLimit-Remaining-Today', String(result.remainingToday));
    }
    return res.json(result);
  } catch (err) {
    if (err instanceof AiRateLimitError) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
      res.setHeader('X-RateLimit-Remaining-Today', '0');
      return res.status(429).json({
        error: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
      });
    }
    if (err instanceof WordDefineError) {
      return res.status(err.status).json({ error: err.message });
    }
    return res.status(502).json({ error: 'Could not look up that word right now.' });
  }
});

app.get('/api/search', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const langFilter = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : '';
  const smartRequested =
    req.query.smart === '1' || req.query.smart === 'true';

  if (!rawQuery || rawQuery.length < 2) {
    return res.status(400).json({ error: 'Please enter at least 2 characters to search.' });
  }
  if (rawQuery.length > 160) {
    return res.status(400).json({ error: 'Search query is too long.' });
  }

  const gutenbergFallbackUrl = buildGutenbergFallbackUrl(rawQuery);
  const cacheKey = `${rawQuery.toLowerCase()}::${langFilter}::smart=${smartRequested ? '1' : '0'}`;
  const cached = getCached(searchCache, cacheKey);
  if (cached) {
    return res.json({
      ...cached,
      cached: true,
      gutenbergFallbackUrl,
    });
  }

  // Kick off Gutendex independently with its own 15s timeout & 1h cache
  // so it never blocks Open Library or Google Books.
  const gutendexTask = startGutendexSearch(rawQuery);

  const clientIp = req.ip || 'anonymous';
  let smartRateLimitMsg: string | undefined;
  let allowSemanticCall = smartRequested;
  if (smartRequested) {
    const minCheck = checkAiMinuteLimit('smartSearch', clientIp);
    res.setHeader('X-RateLimit-Remaining-Today', String(minCheck.remainingToday));
    if (!minCheck.allowed) {
      allowSemanticCall = false;
      smartRateLimitMsg = minCheck.message || 'Smart search is temporarily limited. Showing regular book matches.';
    }
  }

  const semanticPromise = allowSemanticCall
    ? semanticSearchSupabase(rawQuery, 15, 0.35, clientIp)
    : smartRequested
      ? Promise.reject(new Error(smartRateLimitMsg || 'Smart search is temporarily limited. Showing regular book matches.'))
      : Promise.resolve<BookRecord[] | null>(null);

  // Wait ONLY for the fast providers + optional semantic search
  const [olSettled, gbSettled, semanticSettled] = await Promise.allSettled([
    searchOpenLibrary(rawQuery),
    searchGoogleBooks(rawQuery),
    semanticPromise,
  ]);

  const providers: ProviderStatus[] = [];
  const allRecords: BookRecord[] = [];
  let semanticRecords: BookRecord[] = [];
  let fallbackReason: string | undefined;
  let searchMode: 'standard' | 'semantic' | 'hybrid' = 'standard';
  let gutendexPending = false;

  const handleSettled = (provider: string, result: PromiseSettledResult<BookRecord[]>) => {
    if (result.status === 'fulfilled') {
      providers.push({ provider, ok: true, count: result.value.length });
      allRecords.push(...result.value);
    } else {
      const reason =
        result.reason instanceof Error ? result.reason.message : 'Upstream request failed';
      providers.push({ provider, ok: false, count: 0, error: reason });
    }
  };

  handleSettled('Open Library', olSettled);
  handleSettled('Google Books', gbSettled);

  // Include Gutendex immediately if cached or already finished — NEVER wait past fast sources.
  if (gutendexTask.cached !== null) {
    providers.push({
      provider: 'Gutendex',
      ok: true,
      count: gutendexTask.cached.length,
      cached: true,
    });
    allRecords.push(...gutendexTask.cached);
  } else if (gutendexTask.promise) {
    const PENDING = Symbol('pending');
    const raceOutcome = await Promise.race<
      { status: 'ok'; books: BookRecord[] } | { status: 'err'; error: string } | typeof PENDING
    >([
      gutendexTask.promise.then(
        (books) => ({ status: 'ok' as const, books }),
        (err) => ({
          status: 'err' as const,
          error: err instanceof Error ? err.message : 'Gutendex request failed',
        }),
      ),
      new Promise<typeof PENDING>((resolve) => setTimeout(() => resolve(PENDING), 0)),
    ]);

    if (raceOutcome === PENDING) {
      gutendexPending = true;
      providers.push({
        provider: 'Gutendex',
        ok: false,
        count: 0,
        pending: true,
      });
      console.info(`[gutendex] Background fetch running for "${rawQuery}" (${Math.round(GUTENDEX_TIMEOUT_MS / 1000)}s timeout).`);
      // When Gutendex finishes in the background, clear this fast-only cache entry so
      // the next identical search includes the freshly cached Gutendex results.
      void gutendexTask.promise.then((books) => {
        if (books.length > 0) {
          console.info(`[gutendex] Cached ${books.length} results for "${rawQuery}".`);
          searchCache.delete(cacheKey);
        }
      });
    } else if (raceOutcome.status === 'ok') {
      providers.push({ provider: 'Gutendex', ok: true, count: raceOutcome.books.length });
      allRecords.push(...raceOutcome.books);
    } else {
      console.info(`[gutendex] Fetch unavailable for "${rawQuery}": ${raceOutcome.error}`);
      providers.push({ provider: 'Gutendex', ok: false, count: 0 });
    }
  }

  if (smartRequested) {
    if (semanticSettled.status === 'fulfilled' && Array.isArray(semanticSettled.value)) {
      semanticRecords = semanticSettled.value;
      providers.push({
        provider: 'Supabase pgvector',
        ok: true,
        count: semanticRecords.length,
      });
      allRecords.unshift(...semanticRecords);
      searchMode = allRecords.length > semanticRecords.length ? 'hybrid' : 'semantic';
      if (semanticRecords.length === 0) {
        console.info(`[smart-search] No indexed vector matches found yet for "${rawQuery}".`);
        fallbackReason = 'Showing regular book matches while smart search builds its index.';
        searchMode = 'standard';
      }
    } else {
      const errMsg =
        semanticSettled.status === 'rejected' && semanticSettled.reason instanceof Error
          ? semanticSettled.reason.message
          : 'Smart search is unavailable right now. Showing regular book matches.';
      console.info(`[smart-search] Fallback triggered for "${rawQuery}".`);
      providers.push({
        provider: 'Supabase pgvector',
        ok: false,
        count: 0,
      });
      fallbackReason = errMsg;
      searchMode = 'standard';
    }
  }

  const pdfBooks = readPdfBooksConfig();
  let merged = mergeBooks(allRecords).map((book) => {
    const pdfMatch = findMatchingPdfBook(book, pdfBooks);
    return pdfMatch ? { ...book, pdfSlug: pdfMatch.slug, hasVerifiedFreeCopy: true } : book;
  });

  // Also include matching entries from the verified local Free Library so Hindi/classic
  // queries always surface local legal PDFs even if upstream APIs return alternate spellings.
  const normQuery = normalizeText(rawQuery);
  if (normQuery.length >= 2) {
    for (const entry of pdfBooks) {
      const matchesQuery =
        entry.matchTitles.some((t) => {
          const normTitle = normalizeText(t);
          return normTitle.length >= 2 && (normTitle.includes(normQuery) || normQuery.includes(normTitle));
        }) ||
        entry.matchAuthors.some((a) => {
          const normAuthor = normalizeText(a);
          return normAuthor.length >= 2 && (normQuery.includes(normAuthor) || normAuthor.includes(normQuery));
        });
      if (matchesQuery && !merged.some((book) => book.pdfSlug === entry.slug)) {
        merged.unshift(pdfEntryToRecord(entry));
      }
    }
  }

  if (langFilter && langFilter !== 'all') {
    merged = merged.filter((book) =>
      book.languages.some((l) => l.toLowerCase().startsWith(langFilter)),
    );
  }

  // Sort results: semantic matches surface first when smart search succeeds;
  // otherwise standard ranking applies unchanged (verified local PDFs get a small boost).
  merged.sort((a, b) => {
    if (smartRequested && searchMode !== 'standard') {
      const simA = a.similarityScore ?? -1;
      const simB = b.similarityScore ?? -1;
      if (simA !== simB) return simB - simA;
    }
    const score = (book: BookRecord) =>
      book.dataSources.length * 3 +
      (book.coverUrl ? 2 : 0) +
      (book.isbn13 ? 1 : 0) +
      (book.hasVerifiedFreeCopy ? 2 : 0) +
      (book.pdfSlug ? 4 : 0);
    return score(b) - score(a);
  });

  // Warm book detail cache so opening any search result is instant
  for (const book of merged) {
    setCached(bookCache, book.id, book, BOOK_CACHE_TTL_MS);
  }

  // Best-effort background embedding indexing only when smart search is opted in
  // and Supabase pgvector responded successfully for this request.
  if (
    smartRequested &&
    semanticSettled.status === 'fulfilled' &&
    Array.isArray(semanticSettled.value) &&
    getSmartSearchStatus().available &&
    merged.length > 0
  ) {
    scheduleBookEmbeddingIndex(merged);
  }

  const payload: SearchResponse = {
    query: rawQuery,
    total: merged.length,
    results: merged,
    providers,
    cached: false,
    searchMode,
    smartSearchRequested: smartRequested,
    gutenbergFallbackUrl,
    ...(fallbackReason ? { fallbackReason } : {}),
  };

  // Don't lock in a partial result while Gutendex is still completing in the background
  if (providers.some((p) => p.ok) && !fallbackReason && !gutendexPending) {
    setCached(searchCache, cacheKey, payload, SEARCH_CACHE_TTL_MS);
  }

  return res.json(payload);
});

app.get('/api/pdf-books', (_req, res) => {
  const books = readPdfBooksConfig();
  return res.json({ total: books.length, books });
});

app.get('/api/books/:id', async (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    return res.status(400).json({ error: 'Invalid book identifier.' });
  }

  try {
    const sourcesConfig = readSourcesConfig();
    const pdfBooks = readPdfBooksConfig();
    if (id.startsWith('pdf_')) {
      const slug = id.slice(4);
      const entry = pdfBooks.find((item) => item.slug === slug || item.id === slug);
      if (!entry) {
        return res.status(404).json({ error: 'PDF book not found.' });
      }
      const book = pdfEntryToRecord(entry);
      const links = buildLinksForBook(book, sourcesConfig.sources);
      return res.json({ book, links, cached: false });
    }

    const wasCached = bookCache.has(id);
    const rawBook = await fetchBookById(id);

    if (!rawBook) {
      return res.status(404).json({ error: 'Book not found in catalog.' });
    }

    const pdfMatch = findMatchingPdfBook(rawBook, pdfBooks);
    const book = pdfMatch
      ? { ...rawBook, pdfSlug: pdfMatch.slug, hasVerifiedFreeCopy: true }
      : rawBook;
    const links = buildLinksForBook(book, sourcesConfig.sources);
    return res.json({
      book,
      links,
      cached: wasCached,
    });
  } catch (err) {
    console.error('Error fetching book detail', err);
    return res.status(502).json({ error: 'Could not reach book catalog right now.' });
  }
});

// Privacy-respecting click tracking (no IP, no user ID, no cookies)
app.post('/api/click', (req, res) => {
  const bookId = typeof req.body?.book_id === 'string' ? req.body.book_id.slice(0, 80) : '';
  const sourceId = typeof req.body?.source_id === 'string' ? req.body.source_id.slice(0, 48) : '';
  const linkType = typeof req.body?.link_type === 'string' ? req.body.link_type : 'search';

  if (!sourceId || !['direct', 'isbn', 'search'].includes(linkType)) {
    return res.status(400).json({ error: 'Invalid click event payload.' });
  }

  const counterKey = `${sourceId}:${linkType}`;
  anonymousClickCounts.set(counterKey, (anonymousClickCounts.get(counterKey) ?? 0) + 1);
  return res.status(202).json({ recorded: true, book_id: bookId, source_id: sourceId });
});

async function startServer() {
  const setNoStoreHeaders = (res: express.Response) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  };

  // Always serve service worker, version metadata, and manifest fresh so app updates reach phones promptly
  app.use((req, res, next) => {
    if (req.path === '/sw.js') {
      setNoStoreHeaders(res);
      res.setHeader('Service-Worker-Allowed', '/');
      if (process.env.NODE_ENV !== 'production') {
        const swPath = path.resolve(__dirname, 'public/sw.js');
        if (fs.existsSync(swPath)) {
          const devSw = fs.readFileSync(swPath, 'utf8').replaceAll('__BUILD_VERSION__', 'dev');
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          return res.send(devSw);
        }
      }
    } else if (req.path === '/version.json') {
      setNoStoreHeaders(res);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (process.env.NODE_ENV !== 'production') {
        return res.json({ version: 'dev' });
      }
    } else if (req.path === '/manifest.webmanifest') {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const distAssetsPath = path.join(distPath, 'assets');

    // Hashed Vite bundles are immutable; if a stale client asks for an old missing chunk,
    // return 404 (never fall through to index.html, which would poison browser/SW caches).
    app.use('/assets', express.static(distAssetsPath, { immutable: true, maxAge: '1y' }));
    app.use('/assets', (_req, res) => {
      setNoStoreHeaders(res);
      res.status(404).end();
    });

    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (
            normalized.endsWith('.html') ||
            normalized.endsWith('/sw.js') ||
            normalized.endsWith('/version.json')
          ) {
            setNoStoreHeaders(res);
            if (normalized.endsWith('/sw.js')) {
              res.setHeader('Service-Worker-Allowed', '/');
            }
          } else if (normalized.endsWith('/manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      }),
    );

    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      setNoStoreHeaders(res);
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`GranthSetu server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GranthSetu server:', err);
  process.exit(1);
});
