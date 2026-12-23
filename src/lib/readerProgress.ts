import { useCallback, useEffect, useState } from 'react';

export type ReaderMode = 'flip' | 'scroll';
export type HighlightColor = 'amber' | 'sage' | 'lapis';

export interface HighlightRect {
  x: number; // 0..1 relative to page width
  y: number; // 0..1 relative to page height
  w: number; // 0..1 relative to page width
  h: number; // 0..1 relative to page height
}

export interface ReaderHighlight {
  id: string;
  page: number;
  quote: string;
  note?: string;
  color: HighlightColor;
  rects?: HighlightRect[];
  createdAt: number;
}

export interface StoredReaderState {
  lastPage: number;
  totalPages?: number;
  updatedAt?: number;
  bookmarks: number[];
  highlights: ReaderHighlight[];
  darkReading?: boolean;
  mode?: ReaderMode;
}

export const HIGHLIGHT_COLORS: Array<{
  value: HighlightColor;
  label: string;
  swatch: string;
  overlayLight: string;
}> = [
  {
    value: 'amber',
    label: 'Amber',
    swatch: '#D9A429',
    overlayLight: 'rgba(245, 198, 72, 0.36)',
  },
  {
    value: 'sage',
    label: 'Sage',
    swatch: '#3E8E68',
    overlayLight: 'rgba(72, 178, 126, 0.30)',
  },
  {
    value: 'lapis',
    label: 'Lapis',
    swatch: '#3658B8',
    overlayLight: 'rgba(66, 118, 224, 0.26)',
  },
];

export const HIGHLIGHT_COLOR_MAP: Record<
  HighlightColor,
  { label: string; swatch: string; overlayLight: string }
> = {
  amber: {
    label: 'Amber',
    swatch: '#D9A429',
    overlayLight: 'rgba(245, 198, 72, 0.36)',
  },
  sage: {
    label: 'Sage',
    swatch: '#3E8E68',
    overlayLight: 'rgba(72, 178, 126, 0.30)',
  },
  lapis: {
    label: 'Lapis',
    swatch: '#3658B8',
    overlayLight: 'rgba(66, 118, 224, 0.26)',
  },
};

export const READER_KEY_PREFIX = 'granthsetu-reader-';
const CHANGE_EVENT = 'granthsetu-reader-changed';
const MAX_QUOTE_LENGTH = 600;
const MAX_NOTE_LENGTH = 500;

export function readerStorageKey(slug: string): string {
  return `${READER_KEY_PREFIX}${slug}`;
}

function isValidHighlightColor(value: unknown): value is HighlightColor {
  return value === 'amber' || value === 'sage' || value === 'lapis';
}

function clamp01(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}

function sanitizeRects(raw: unknown): HighlightRect[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rects: HighlightRect[] = [];
  for (const r of raw.slice(0, 40)) {
    if (!r || typeof r !== 'object') continue;
    const obj = r as Record<string, unknown>;
    const x = clamp01(obj.x);
    const y = clamp01(obj.y);
    const w = clamp01(obj.w);
    const h = clamp01(obj.h);
    if (x === null || y === null || w === null || h === null) continue;
    if (w < 0.002 || h < 0.002) continue;
    rects.push({ x, y, w, h });
  }
  return rects.length > 0 ? rects : undefined;
}

function sanitizeHighlight(raw: unknown): ReaderHighlight | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : '';
  const page =
    typeof entry.page === 'number' && Number.isFinite(entry.page) && entry.page >= 1
      ? Math.floor(entry.page)
      : 0;
  const quote =
    typeof entry.quote === 'string' ? entry.quote.trim().slice(0, MAX_QUOTE_LENGTH) : '';
  if (!id || page < 1 || !quote) return null;

  const note =
    typeof entry.note === 'string' && entry.note.trim()
      ? entry.note.trim().slice(0, MAX_NOTE_LENGTH)
      : undefined;
  const color: HighlightColor = isValidHighlightColor(entry.color) ? entry.color : 'amber';
  const rects = sanitizeRects(entry.rects);
  const createdAt =
    typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
      ? entry.createdAt
      : Date.now();

  return { id, page, quote, note, color, rects, createdAt };
}

export function loadReaderState(slug: string): StoredReaderState {
  if (typeof window === 'undefined') {
    return { lastPage: 1, bookmarks: [], highlights: [] };
  }
  try {
    const raw = window.localStorage.getItem(readerStorageKey(slug));
    if (!raw) return { lastPage: 1, bookmarks: [], highlights: [] };
    const parsed = JSON.parse(raw) as Partial<StoredReaderState>;

    const lastPage =
      typeof parsed.lastPage === 'number' && Number.isFinite(parsed.lastPage) && parsed.lastPage >= 1
        ? Math.floor(parsed.lastPage)
        : 1;
    const totalPages =
      typeof parsed.totalPages === 'number' &&
      Number.isFinite(parsed.totalPages) &&
      parsed.totalPages >= 1
        ? Math.floor(parsed.totalPages)
        : undefined;
    const updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : undefined;
    const bookmarks = Array.isArray(parsed.bookmarks)
      ? Array.from(
          new Set(
            parsed.bookmarks.filter(
              (n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 1,
            ),
          ),
        ).sort((a, b) => a - b)
      : [];
    const highlights = Array.isArray(parsed.highlights)
      ? parsed.highlights
          .map(sanitizeHighlight)
          .filter((h): h is ReaderHighlight => h !== null)
          .sort((a, b) => (a.page !== b.page ? a.page - b.page : a.createdAt - b.createdAt))
      : [];

    return {
      lastPage,
      totalPages,
      updatedAt,
      bookmarks,
      highlights,
      darkReading: typeof parsed.darkReading === 'boolean' ? parsed.darkReading : undefined,
      mode: parsed.mode === 'flip' || parsed.mode === 'scroll' ? parsed.mode : undefined,
    };
  } catch {
    return { lastPage: 1, bookmarks: [], highlights: [] };
  }
}

export function saveReaderState(slug: string, state: StoredReaderState): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(readerStorageKey(slug), JSON.stringify(state));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { slug } }));
    return true;
  } catch {
    return false;
  }
}

export function makeHighlightId(): string {
  return `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function computeProgressPercent(lastPage: number, totalPages?: number): number {
  if (!totalPages || !Number.isFinite(totalPages) || totalPages <= 0) return 0;
  if (!Number.isFinite(lastPage) || lastPage <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((lastPage / totalPages) * 100)));
}

export function createHighlightObject(input: {
  page: number;
  quote: string;
  note?: string;
  color: HighlightColor;
  rects?: HighlightRect[];
}): ReaderHighlight | null {
  const quote = input.quote.trim().slice(0, MAX_QUOTE_LENGTH);
  const page = Math.floor(input.page);
  if (!quote || !Number.isFinite(page) || page < 1) return null;
  const note = input.note?.trim().slice(0, MAX_NOTE_LENGTH) || undefined;
  return {
    id: makeHighlightId(),
    page,
    quote,
    note,
    color: input.color,
    rects: sanitizeRects(input.rects),
    createdAt: Date.now(),
  };
}

export function loadAllReaderProgress(): Record<string, StoredReaderState> {
  const map: Record<string, StoredReaderState> = {};
  if (typeof window === 'undefined') return map;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(READER_KEY_PREFIX)) continue;
      const slug = key.slice(READER_KEY_PREFIX.length);
      if (!slug) continue;
      const state = loadReaderState(slug);
      if (state.updatedAt || state.lastPage > 1 || state.bookmarks.length > 0 || state.highlights.length > 0) {
        map[slug] = state;
      }
    }
  } catch {
    // Ignore storage access issues
  }
  return map;
}

export function hasRealReadingProgress(state?: StoredReaderState): boolean {
  if (!state) return false;
  return Boolean(state.updatedAt || state.lastPage > 1 || state.highlights.length > 0 || state.bookmarks.length > 0);
}

export function formatHighlightsForCopy(
  bookTitle: string,
  author: string,
  highlights: ReaderHighlight[],
): string {
  const lines = [`${bookTitle} — ${author}`, 'Private highlights from GranthSetu', ''];
  for (const h of highlights) {
    lines.push(`[Page ${h.page}] (${HIGHLIGHT_COLOR_MAP[h.color].label})`);
    lines.push(`"${h.quote}"`);
    if (h.note) lines.push(`Note: ${h.note}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function useAllReaderProgress(): Record<string, StoredReaderState> {
  const [map, setMap] = useState<Record<string, StoredReaderState>>(() =>
    loadAllReaderProgress(),
  );

  useEffect(() => {
    const sync = () => setMap(loadAllReaderProgress());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith(READER_KEY_PREFIX)) sync();
    };
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return map;
}

export function useReaderProgress(slug?: string): StoredReaderState | undefined {
  const [state, setState] = useState<StoredReaderState | undefined>(() => {
    if (!slug) return undefined;
    const loaded = loadReaderState(slug);
    return hasRealReadingProgress(loaded) ? loaded : undefined;
  });

  const refresh = useCallback(() => {
    if (!slug) {
      setState(undefined);
      return;
    }
    const loaded = loadReaderState(slug);
    setState(hasRealReadingProgress(loaded) ? loaded : undefined);
  }, [slug]);

  useEffect(() => {
    refresh();
    if (!slug) return;
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<{ slug?: string }>).detail;
      if (!detail?.slug || detail.slug === slug) refresh();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === readerStorageKey(slug)) refresh();
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [slug, refresh]);

  return state;
}
