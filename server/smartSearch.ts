import { GoogleGenAI } from '@google/genai';
import type { BookRecord } from '../src/lib/types.ts';
import { consumeAiDailyQuota } from './aiRateLimit.ts';

export const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL?.trim() || 'gemini-embedding-2';
export const EMBEDDING_DIMENSIONS = Number(process.env.EMBEDDING_DIMENSIONS || 768);
const SUPABASE_TIMEOUT_MS = Number(process.env.SUPABASE_TIMEOUT_MS || 8000);
const SUPABASE_BACKOFF_MS = 5 * 60 * 1000;
const SUPABASE_RETRY_DELAY_MS = 150;
const MAX_BOOKS_TO_INDEX_PER_SEARCH = 6;
const MAX_EMBEDDED_CACHE_SIZE = 1000;

// Tracks book IDs already queued/indexed during this server process lifetime
const indexedBookIds = new Set<string>();
// Pauses Supabase calls temporarily after network/auth/missing-migration errors
let supabaseBackoffUntil = 0;

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function getSupabaseConfig(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;
  if (!/^https?:\/\//i.test(url)) return null;
  return { url, serviceRoleKey };
}

export interface SmartSearchStatus {
  available: boolean;
  geminiConfigured: boolean;
  supabaseConfigured: boolean;
  model: string;
  dimensions: number;
}

export function getSmartSearchStatus(): SmartSearchStatus {
  const geminiConfigured = Boolean(getGeminiClient());
  const supabaseConfigured = Boolean(getSupabaseConfig());
  return {
    available: geminiConfigured && supabaseConfigured,
    geminiConfigured,
    supabaseConfigured,
    model: EMBEDDING_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
  };
}

function buildBookEmbeddingText(book: BookRecord): string {
  const parts = [
    book.title,
    book.subtitle ? `Subtitle: ${book.subtitle}` : '',
    book.authors.length > 0 ? `Author: ${book.authors.join(', ')}` : '',
    book.subjects.length > 0 ? `Topics: ${book.subjects.slice(0, 8).join(', ')}` : '',
    book.description ? `Summary: ${book.description.slice(0, 900)}` : '',
    book.language ? `Language: ${book.language}` : '',
  ].filter(Boolean);
  return parts.join('. ').slice(0, 2000);
}

function normalizeVector(values: number[] | undefined): number[] {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('Embedding response was empty.');
  }
  if (values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Unexpected embedding size (${values.length}, expected ${EMBEDDING_DIMENSIONS}).`,
    );
  }
  for (const n of values) {
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw new Error('Embedding vector contained an invalid number.');
    }
  }
  return values;
}

function describeNetworkError(err: unknown): { code: string; message: string; isTimeout: boolean; isCancelled: boolean } {
  if (!(err instanceof Error)) {
    return { code: 'UNKNOWN', message: String(err), isTimeout: false, isCancelled: false };
  }
  const cause = (err as Error & { cause?: unknown }).cause as
    | (Error & { code?: string })
    | undefined;
  const code =
    cause?.code ||
    (err as Error & { code?: string }).code ||
    err.name ||
    'ERROR';
  const detail = cause?.message || err.message || 'Unknown error';
  const isTimeout =
    err.name === 'TimeoutError' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    code === 'ETIMEDOUT' ||
    /timed?\s*out/i.test(detail);
  const isCancelled =
    err.name === 'AbortError' || /cancel+ed|aborted/i.test(detail);
  return { code, message: detail.slice(0, 180), isTimeout, isCancelled };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function buildSupabaseHeaders(serviceRoleKey: string, extra?: Record<string, string>): Record<string, string> {
  // Supabase's newer `sb_secret_...` keys should be sent via `apikey` only
  // (not as a JWT in Authorization: Bearer), while legacy `eyJ...` JWT keys use both.
  const base: Record<string, string> = serviceRoleKey.startsWith('sb_secret_')
    ? {
        'Content-Type': 'application/json',
        apikey: serviceRoleKey,
      }
    : {
        'Content-Type': 'application/json',
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      };
  return extra ? { ...base, ...extra } : base;
}

export async function generateTextEmbedding(text: string): Promise<number[]> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  const cleanText = text.trim().slice(0, 2000);
  if (!cleanText) {
    throw new Error('Cannot embed empty text.');
  }

  let response;
  try {
    response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: cleanText,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : '';
    const d = describeNetworkError(err);
    console.warn(`[smart-search] Gemini embedding error (${d.code}): ${d.message}`);
    if (/429|RESOURCE_EXHAUSTED/i.test(raw)) {
      throw new Error('Smart search is temporarily busy. Showing regular book matches.');
    }
    if (/403|401|API_KEY/i.test(raw)) {
      throw new Error('Smart search is unavailable right now. Showing regular book matches.');
    }
    throw new Error('Smart search is unavailable right now. Showing regular book matches.');
  }

  const first = response.embeddings?.[0];
  return normalizeVector(first?.values);
}

interface SupabaseBookRow {
  id: string;
  title: string;
  subtitle?: string | null;
  authors?: string[] | null;
  first_publish_year?: number | null;
  language?: string | null;
  languages?: string[] | null;
  isbn13?: string | null;
  isbn10?: string | null;
  publisher?: string | null;
  page_count?: number | null;
  description?: string | null;
  subjects?: string[] | null;
  cover_url?: string | null;
  identifiers?: Record<string, string | undefined> | null;
  data_sources?: string[] | null;
  has_verified_free_copy?: boolean | null;
  has_borrowable_copy?: boolean | null;
  similarity?: number | null;
}

function rowToBookRecord(row: SupabaseBookRow): BookRecord {
  const similarity =
    typeof row.similarity === 'number' && Number.isFinite(row.similarity)
      ? Math.max(0, Math.min(1, row.similarity))
      : undefined;

  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle ?? undefined,
    authors: Array.isArray(row.authors) && row.authors.length > 0 ? row.authors : ['Unknown author'],
    firstPublishYear: row.first_publish_year ?? undefined,
    language: row.language ?? undefined,
    languages: Array.isArray(row.languages) ? row.languages : [],
    isbn13: row.isbn13 ?? undefined,
    isbn10: row.isbn10 ?? undefined,
    publisher: row.publisher ?? undefined,
    pageCount: row.page_count ?? undefined,
    description: row.description ?? undefined,
    subjects: Array.isArray(row.subjects) ? row.subjects : [],
    coverUrl: row.cover_url ?? undefined,
    identifiers: {
      isbn13: row.identifiers?.isbn13 ?? row.isbn13 ?? undefined,
      isbn10: row.identifiers?.isbn10 ?? row.isbn10 ?? undefined,
      openlibrary_work_id: row.identifiers?.openlibrary_work_id,
      google_books_id: row.identifiers?.google_books_id,
      internet_archive_id: row.identifiers?.internet_archive_id,
      gutenberg_id: row.identifiers?.gutenberg_id,
    },
    dataSources: Array.isArray(row.data_sources) ? row.data_sources : ['Catalog'],
    hasVerifiedFreeCopy: Boolean(row.has_verified_free_copy),
    hasBorrowableCopy: Boolean(row.has_borrowable_copy),
    similarityScore: similarity,
    matchType: 'semantic',
  };
}

function formatPgVector(values: number[]): string {
  return `[${values.map((n) => n.toFixed(6)).join(',')}]`;
}

export async function semanticSearchSupabase(
  query: string,
  matchCount = 15,
  matchThreshold = 0.35,
  clientKey?: string,
): Promise<BookRecord[]> {
  const status = getSmartSearchStatus();
  if (!status.geminiConfigured) {
    console.warn('[smart-search] GEMINI_API_KEY is missing on the server.');
    throw new Error('Smart search is unavailable right now. Showing regular book matches.');
  }
  const supa = getSupabaseConfig();
  if (!supa) {
    console.warn('[smart-search] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing or invalid on the server.');
    throw new Error('Smart search is unavailable right now. Showing regular book matches.');
  }

  if (Date.now() < supabaseBackoffUntil) {
    throw new Error('Smart search is unavailable right now. Showing regular book matches.');
  }

  const quota = consumeAiDailyQuota('smartSearch', clientKey);
  if (!quota.allowed) {
    throw new Error(
      quota.message || 'Smart search daily limit reached. Showing regular book matches.',
    );
  }

  const queryEmbedding = await generateTextEmbedding(query);

  const requestUrl = `${supa.url}/rest/v1/rpc/match_books`;
  const requestInit: RequestInit = {
    method: 'POST',
    headers: buildSupabaseHeaders(supa.serviceRoleKey),
    body: JSON.stringify({
      query_embedding: formatPgVector(queryEmbedding),
      match_threshold: matchThreshold,
      match_count: Math.min(Math.max(matchCount, 1), 30),
    }),
  };

  let response: Response | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetchWithTimeout(requestUrl, requestInit, SUPABASE_TIMEOUT_MS);
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      const d = describeNetworkError(err);
      // Retry once on transient cancellation/socket drop (not on hard timeout)
      if (attempt === 0 && !d.isTimeout) {
        await new Promise((resolve) => setTimeout(resolve, SUPABASE_RETRY_DELAY_MS));
        continue;
      }
      break;
    }
  }

  if (!response) {
    const d = describeNetworkError(lastError);
    const reason = d.isTimeout
      ? 'timed out'
      : d.isCancelled
        ? 'request was cancelled by network or upstream'
        : `${d.code}: ${d.message}`;
    console.info(
      `[smart-search] Supabase match_books unavailable (${reason}); pausing optional semantic search for 5 min and using regular search.`,
    );
    supabaseBackoffUntil = Date.now() + SUPABASE_BACKOFF_MS;
    throw new Error('Smart search is unavailable right now. Showing regular book matches.');
  }

  if (!response.ok) {
    const body = (await response.text().catch(() => '')).slice(0, 220).replace(/eyJ[A-Za-z0-9._-]+/g, '[redacted]');
    console.warn(`[smart-search] Supabase match_books HTTP ${response.status}: ${body}`);
    if (response.status === 404 || response.status === 401 || response.status === 403) {
      supabaseBackoffUntil = Date.now() + SUPABASE_BACKOFF_MS;
    }
    throw new Error('Smart search is unavailable right now. Showing regular book matches.');
  }

  // Healthy response resets backoff
  supabaseBackoffUntil = 0;

  const rows = (await response.json()) as SupabaseBookRow[];
  if (!Array.isArray(rows)) return [];
  return rows.map(rowToBookRecord);
}

/**
 * Best-effort background indexing: stores embeddings for up to 6 books per
 * smart search into Supabase `public.books` so future meaning searches improve
 * automatically without slowing down user requests or burning free-tier quota.
 */
export function scheduleBookEmbeddingIndex(books: BookRecord[]): void {
  const status = getSmartSearchStatus();
  if (!status.available || books.length === 0 || Date.now() < supabaseBackoffUntil) return;

  const candidates = books
    .filter((b) => b.id && !indexedBookIds.has(b.id))
    .slice(0, MAX_BOOKS_TO_INDEX_PER_SEARCH);

  if (candidates.length === 0) return;

  const supa = getSupabaseConfig();
  if (!supa) return;

  for (const book of candidates) {
    if (indexedBookIds.size >= MAX_EMBEDDED_CACHE_SIZE) {
      const oldest = indexedBookIds.values().next().value;
      if (oldest) indexedBookIds.delete(oldest);
    }
    indexedBookIds.add(book.id);
  }

  void (async () => {
    for (const book of candidates) {
      if (Date.now() < supabaseBackoffUntil) {
        indexedBookIds.delete(book.id);
        continue;
      }
      const indexQuota = consumeAiDailyQuota('embeddingIndex', 'system');
      if (!indexQuota.allowed) {
        indexedBookIds.delete(book.id);
        break;
      }
      try {
        const text = buildBookEmbeddingText(book);
        const vector = await generateTextEmbedding(text);

        const row = {
          id: book.id,
          title: book.title,
          subtitle: book.subtitle ?? null,
          authors: book.authors,
          first_publish_year: book.firstPublishYear ?? null,
          language: book.language ?? null,
          languages: book.languages,
          isbn13: book.isbn13 ?? null,
          isbn10: book.isbn10 ?? null,
          publisher: book.publisher ?? null,
          page_count: book.pageCount ?? null,
          description: book.description ?? null,
          subjects: book.subjects,
          cover_url: book.coverUrl ?? null,
          identifiers: book.identifiers,
          data_sources: book.dataSources,
          has_verified_free_copy: book.hasVerifiedFreeCopy,
          has_borrowable_copy: book.hasBorrowableCopy,
          embedding: formatPgVector(vector),
          embedding_model: EMBEDDING_MODEL,
          embedding_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        const upsertRes = await fetchWithTimeout(
          `${supa.url}/rest/v1/books?on_conflict=id`,
          {
            method: 'POST',
            headers: buildSupabaseHeaders(supa.serviceRoleKey, {
              Prefer: 'resolution=merge-duplicates,return=minimal',
            }),
            body: JSON.stringify(row),
          },
          SUPABASE_TIMEOUT_MS,
        );

        if (!upsertRes.ok) {
          indexedBookIds.delete(book.id);
          if (
            upsertRes.status === 401 ||
            upsertRes.status === 403 ||
            upsertRes.status === 404
          ) {
            supabaseBackoffUntil = Date.now() + SUPABASE_BACKOFF_MS;
          }
          break;
        }
      } catch {
        // Release IDs and pause background indexing quietly so unreachable Supabase
        // or transient Gemini errors never flood runtime error logs.
        indexedBookIds.delete(book.id);
        supabaseBackoffUntil = Date.now() + SUPABASE_BACKOFF_MS;
        break;
      }
    }
  })();
}
