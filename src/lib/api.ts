import type { BookDetailResponse, SearchResponse, SmartSearchStatus, SourceDefinition } from './types.ts';

function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, '') ?? '';
  if (!configured) return '';

  if (typeof window !== 'undefined') {
    const appHost = window.location.hostname;
    const isAppLocal =
      appHost === 'localhost' || appHost === '127.0.0.1' || appHost === '[::1]';

    try {
      const target = new URL(configured);
      const isTargetLocal =
        target.hostname === 'localhost' ||
        target.hostname === '127.0.0.1' ||
        target.hostname === '0.0.0.0' ||
        target.hostname === '[::1]';

      // When the app runs in an online preview / hosted domain, a localhost API URL
      // points to the viewer's own device and fails with "Failed to fetch".
      // Use relative same-origin /api paths instead.
      if (!isAppLocal && isTargetLocal) return '';
      if (window.location.protocol === 'https:' && target.protocol === 'http:') return '';
    } catch {
      // Relative path or malformed URL: default to same-origin /api paths
      if (!configured.startsWith('/')) return '';
    }
  }

  return configured;
}

const API_BASE = resolveApiBase();

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string; detail?: string };
      message = data.error || data.detail || message;
    } catch {
      // Keep fallback status message
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export async function searchBooksApi(
  query: string,
  lang = '',
  smart = false,
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query });
  if (lang && lang !== 'all') params.set('lang', lang);
  if (smart) params.set('smart', '1');
  return fetchJson<SearchResponse>(`/api/search?${params.toString()}`);
}

export async function getSmartSearchStatusApi(): Promise<SmartSearchStatus> {
  return fetchJson<SmartSearchStatus>('/api/smart-search/status');
}

export async function getBookDetailApi(bookId: string): Promise<BookDetailResponse> {
  return fetchJson<BookDetailResponse>(`/api/books/${encodeURIComponent(bookId)}`);
}

export async function getSourcesApi(): Promise<{
  version: string;
  description: string;
  sources: SourceDefinition[];
}> {
  return fetchJson('/api/sources');
}

export function recordClickApi(bookId: string, sourceId: string, linkType: 'direct' | 'isbn' | 'search'): void {
  const body = JSON.stringify({
    book_id: bookId,
    source_id: sourceId,
    link_type: linkType,
  });

  // Non-blocking fire-and-forget; never delays opening the reader's chosen site
  try {
    void fetch(`${API_BASE}/api/click`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
  } catch {
    // Ignore telemetry network issues silently
  }
}
