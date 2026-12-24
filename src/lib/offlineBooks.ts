import { useCallback, useEffect, useState } from 'react';
import { PDF_BOOKS, findPdfBookBySlug } from './pdfLibrary.ts';
import type { PdfBookRecord } from './types.ts';

export const OFFLINE_BOOKS_CACHE = 'granthsetu-offline-books-v1';
const META_KEY = 'granthsetu-offline-books-meta-v1';
const CHANGE_EVENT = 'granthsetu-offline-books-changed';

export interface OfflineBookEntry {
  slug: string;
  pdfUrl: string;
  title: string;
  author: string;
  sizeBytes: number;
  savedAt: number;
}

export interface StorageQuotaSummary {
  savedCount: number;
  totalSavedBytes: number;
  browserUsageBytes?: number;
  browserQuotaBytes?: number;
}

function canUseCacheApi(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

/**
 * Strictly verify a book is a curated, verified local legal PDF before allowing
 * offline saving. External URLs and non-local books are always refused.
 */
export function isEligibleForOffline(book?: PdfBookRecord | null): book is PdfBookRecord {
  if (!book) return false;
  if (!book.pdfUrl.startsWith('/books/') || !book.pdfUrl.toLowerCase().endsWith('.pdf')) {
    return false;
  }
  return Boolean(findPdfBookBySlug(book.slug));
}

function readOfflineMeta(): Record<string, OfflineBookEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const clean: Record<string, OfflineBookEntry> = {};
    for (const [slug, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Partial<OfflineBookEntry>;
      const verified = findPdfBookBySlug(slug);
      if (!verified) continue;
      if (
        typeof entry.sizeBytes !== 'number' ||
        !Number.isFinite(entry.sizeBytes) ||
        entry.sizeBytes <= 0
      ) {
        continue;
      }
      clean[verified.slug] = {
        slug: verified.slug,
        pdfUrl: verified.pdfUrl,
        title: verified.title,
        author: verified.author,
        sizeBytes: Math.floor(entry.sizeBytes),
        savedAt:
          typeof entry.savedAt === 'number' && Number.isFinite(entry.savedAt)
            ? entry.savedAt
            : Date.now(),
      };
    }
    return clean;
  } catch {
    return {};
  }
}

function writeOfflineMeta(map: Record<string, OfflineBookEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // Ignore storage errors
  }
}

function absolutePdfKey(pdfUrl: string): string {
  if (typeof window === 'undefined') return pdfUrl;
  return new URL(pdfUrl, window.location.origin).toString();
}

/**
 * Reconcile metadata with what is actually present in the browser Cache API.
 * If browser evicted a cached PDF, drop it from the displayed offline list so
 * the UI stays truthful.
 */
export async function syncOfflineBooksFromCache(): Promise<Record<string, OfflineBookEntry>> {
  const meta = readOfflineMeta();
  if (!canUseCacheApi()) return {};

  try {
    const cache = await window.caches.open(OFFLINE_BOOKS_CACHE);
    const synced: Record<string, OfflineBookEntry> = {};

    for (const book of PDF_BOOKS) {
      if (!isEligibleForOffline(book)) continue;
      const match = await cache.match(absolutePdfKey(book.pdfUrl));
      if (!match) continue;

      const existing = meta[book.slug];
      const headerLen = Number(match.headers.get('content-length') || 0);
      const sizeBytes =
        existing?.sizeBytes ||
        (Number.isFinite(headerLen) && headerLen > 0 ? headerLen : book.fileSizeBytes);

      synced[book.slug] = {
        slug: book.slug,
        pdfUrl: book.pdfUrl,
        title: book.title,
        author: book.author,
        sizeBytes,
        savedAt: existing?.savedAt || Date.now(),
      };
    }

    const prevKeys = Object.keys(meta).sort().join(',');
    const nextKeys = Object.keys(synced).sort().join(',');
    if (prevKeys !== nextKeys) {
      writeOfflineMeta(synced);
    }
    return synced;
  } catch {
    return meta;
  }
}

/**
 * Download and store a single verified legal PDF into the Cache API.
 * Streams progress if the server sends Content-Length.
 */
export async function saveBookOffline(
  book: PdfBookRecord,
  onProgress?: (percent: number) => void,
): Promise<{ ok: boolean; entry?: OfflineBookEntry; error?: string }> {
  if (!isEligibleForOffline(book)) {
    return {
      ok: false,
      error: 'Only verified public-domain PDFs from the Free Library can be saved offline.',
    };
  }
  if (!canUseCacheApi()) {
    return {
      ok: false,
      error: 'Offline storage is not supported in this browser.',
    };
  }

  try {
    const response = await fetch(book.pdfUrl, { cache: 'no-cache' });
    if (!response.ok) {
      return {
        ok: false,
        error: `Could not download this PDF right now (HTTP ${response.status}).`,
      };
    }

    const total = Number(response.headers.get('content-length') || book.fileSizeBytes || 0);
    let blob: Blob;

    if (response.body && typeof response.body.getReader === 'function' && onProgress) {
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (total > 0) {
            onProgress(Math.min(99, Math.round((received / total) * 100)));
          }
        }
      }
      blob = new Blob(chunks, { type: 'application/pdf' });
    } else {
      blob = await response.blob();
      if (blob.type !== 'application/pdf') {
        blob = new Blob([blob], { type: 'application/pdf' });
      }
    }

    if (blob.size <= 0) {
      return { ok: false, error: 'Downloaded file was empty. Please try again.' };
    }

    const cache = await window.caches.open(OFFLINE_BOOKS_CACHE);
    const cacheResponse = new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(blob.size),
        'Accept-Ranges': 'bytes',
        'X-GranthSetu-Saved-At': String(Date.now()),
      },
    });
    await cache.put(absolutePdfKey(book.pdfUrl), cacheResponse);

    const entry: OfflineBookEntry = {
      slug: book.slug,
      pdfUrl: book.pdfUrl,
      title: book.title,
      author: book.author,
      sizeBytes: blob.size,
      savedAt: Date.now(),
    };
    const next = { ...readOfflineMeta(), [book.slug]: entry };
    writeOfflineMeta(next);
    onProgress?.(100);
    return { ok: true, entry };
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    return {
      ok: false,
      error: isQuota
        ? 'Not enough browser storage space left. Remove a saved book and try again.'
        : 'Could not save this book offline. Check your connection and try again.',
    };
  }
}

export async function removeOfflineBook(slug: string): Promise<boolean> {
  const verified = findPdfBookBySlug(slug);
  if (!verified || !canUseCacheApi()) return false;
  try {
    const cache = await window.caches.open(OFFLINE_BOOKS_CACHE);
    await cache.delete(absolutePdfKey(verified.pdfUrl));
    const next = { ...readOfflineMeta() };
    delete next[verified.slug];
    writeOfflineMeta(next);
    return true;
  } catch {
    return false;
  }
}

export async function clearAllOfflineBooks(): Promise<boolean> {
  if (!canUseCacheApi()) return false;
  try {
    await window.caches.delete(OFFLINE_BOOKS_CACHE);
    writeOfflineMeta({});
    return true;
  } catch {
    return false;
  }
}

/**
 * Read a saved verified legal PDF directly from the browser Cache API.
 * Used by PdfReaderPage as a reliable fallback when offline or before a
 * service worker controls the current tab.
 */
export async function readOfflinePdfBytes(book: PdfBookRecord): Promise<Uint8Array | null> {
  if (!isEligibleForOffline(book) || !canUseCacheApi()) return null;
  try {
    const cache = await window.caches.open(OFFLINE_BOOKS_CACHE);
    const match = await cache.match(absolutePdfKey(book.pdfUrl));
    if (!match) return null;
    const buffer = await match.arrayBuffer();
    if (buffer.byteLength <= 0) return null;
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

export function computeStorageSummary(
  entries: Record<string, OfflineBookEntry>,
): { savedCount: number; totalSavedBytes: number } {
  const list = Object.values(entries);
  return {
    savedCount: list.length,
    totalSavedBytes: list.reduce((sum, item) => sum + item.sizeBytes, 0),
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function useOfflineBooks() {
  const [entries, setEntries] = useState<Record<string, OfflineBookEntry>>(() =>
    readOfflineMeta(),
  );
  const [supported] = useState<boolean>(() => canUseCacheApi());
  const [quota, setQuota] = useState<{ usage?: number; quota?: number }>({});

  const refresh = useCallback(async () => {
    const synced = await syncOfflineBooksFromCache();
    setEntries(synced);
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        setQuota({ usage: est.usage, quota: est.quota });
      } catch {
        // Ignore storage estimate failure
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onChange = () => {
      setEntries(readOfflineMeta());
      void (async () => {
        if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
          try {
            const est = await navigator.storage.estimate();
            setQuota({ usage: est.usage, quota: est.quota });
          } catch {
            // ignore
          }
        }
      })();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === META_KEY) onChange();
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  const { savedCount, totalSavedBytes } = computeStorageSummary(entries);
  const summary: StorageQuotaSummary = {
    savedCount,
    totalSavedBytes,
    browserUsageBytes: quota.usage,
    browserQuotaBytes: quota.quota,
  };

  return {
    entries,
    supported,
    summary,
    refresh,
    saveBook: saveBookOffline,
    removeBook: removeOfflineBook,
    clearAll: clearAllOfflineBooks,
  };
}

const RELOADED_VERSION_KEY = 'granthsetu-sw-reloaded-version';
const RELOADED_AT_KEY = 'granthsetu-sw-reloaded-at';
const RELOAD_COOLDOWN_MS = 15_000;
const VERSION_CHECK_INTERVAL_MS = 15 * 60 * 1000;

function isUserTypingInForm(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(active.isContentEditable);
}

function safeReloadForUpdate(targetVersion?: string): boolean {
  if (typeof window === 'undefined' || !navigator.onLine) return false;
  try {
    const now = Date.now();
    const lastVersion = window.sessionStorage.getItem(RELOADED_VERSION_KEY);
    const lastAt = Number(window.sessionStorage.getItem(RELOADED_AT_KEY) || 0);
    if (targetVersion && lastVersion === targetVersion) return false;
    if (Number.isFinite(lastAt) && now - lastAt < RELOAD_COOLDOWN_MS) return false;
    if (targetVersion) {
      window.sessionStorage.setItem(RELOADED_VERSION_KEY, targetVersion);
    }
    window.sessionStorage.setItem(RELOADED_AT_KEY, String(now));
  } catch {
    // sessionStorage unavailable (e.g. strict private browsing); still allow reload
  }
  window.location.reload();
  return true;
}

export function useServiceWorkerUpdate() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let cancelled = false;
    let hadController = Boolean(navigator.serviceWorker.controller);
    let registrationRef: ServiceWorkerRegistration | null = null;
    let loadedVersion: string | null = null;
    let latestRemoteVersion: string | undefined;
    let fallbackTimer: number | null = null;

    const clearFallbackTimer = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const triggerUpdateReload = (version?: string) => {
      if (cancelled || !navigator.onLine) return;
      if (isUserTypingInForm()) {
        // Don't interrupt someone typing in a form; let them tap "Update & reload".
        setUpdateReady(true);
        return;
      }
      clearFallbackTimer();
      safeReloadForUpdate(version || latestRemoteVersion);
    };

    const onControllerChange = () => {
      if (!hadController) {
        // First-ever SW install on a brand-new visitor — do not reload unnecessarily.
        hadController = true;
        return;
      }
      triggerUpdateReload(latestRemoteVersion);
    };

    const onWorkerMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; version?: unknown } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'SW_UPDATED') {
        const version = typeof data.version === 'string' ? data.version : undefined;
        if (!hadController) {
          hadController = true;
          return;
        }
        triggerUpdateReload(version);
      }
    };

    const checkRemoteVersion = async () => {
      if (cancelled || !navigator.onLine) return;
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const payload = (await res.json()) as { version?: unknown };
        const remote =
          typeof payload.version === 'string' ? payload.version.trim() : '';
        if (!remote || remote.length > 64 || remote === 'dev') return;

        if (!loadedVersion) {
          loadedVersion = remote;
          return;
        }
        if (remote === loadedVersion) return;

        latestRemoteVersion = remote;
        void registrationRef?.update().catch(() => {});

        if (isUserTypingInForm()) {
          setUpdateReady(true);
          return;
        }

        // If the browser hasn't swapped the SW controller shortly (common in iOS Safari),
        // reload once directly to pick up the fresh index.html and hashed bundles.
        clearFallbackTimer();
        fallbackTimer = window.setTimeout(() => {
          triggerUpdateReload(remote);
        }, 2500);
      } catch {
        // Offline or preview restriction — ignore safely
      }
    };

    const activateOrQueueWaiting = (worker: ServiceWorker) => {
      setWaitingWorker(worker);
      if (isUserTypingInForm()) {
        setUpdateReady(true);
        return;
      }
      worker.postMessage({ type: 'SKIP_WAITING' });
    };

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
        if (cancelled) return;
        registrationRef = reg;

        if (reg.waiting && navigator.serviceWorker.controller) {
          activateOrQueueWaiting(reg.waiting);
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              activateOrQueueWaiting(installing);
            }
          });
        });

        // Proactively check for updates on startup
        void reg.update().catch(() => {
          // Offline or restricted preview
        });
      } catch {
        // Service worker unsupported or blocked in restricted iframe
      }
    };

    const checkNow = () => {
      if (!navigator.onLine) return;
      void registrationRef?.update().catch(() => {});
      void checkRemoteVersion();
    };

    const checkOnResume = () => {
      if (document.visibilityState === 'visible') {
        checkNow();
      }
    };

    const checkOnPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        checkNow();
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    navigator.serviceWorker.addEventListener('message', onWorkerMessage);
    document.addEventListener('visibilitychange', checkOnResume);
    window.addEventListener('pageshow', checkOnPageShow);
    window.addEventListener('online', checkNow);
    const intervalId = window.setInterval(checkOnResume, VERSION_CHECK_INTERVAL_MS);

    void register();
    void checkRemoteVersion();

    return () => {
      cancelled = true;
      clearFallbackTimer();
      window.clearInterval(intervalId);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      navigator.serviceWorker.removeEventListener('message', onWorkerMessage);
      document.removeEventListener('visibilitychange', checkOnResume);
      window.removeEventListener('pageshow', checkOnPageShow);
      window.removeEventListener('online', checkNow);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      // Fallback in case the worker is already activating/redundant
      window.setTimeout(() => safeReloadForUpdate(), 800);
    } else {
      window.location.reload();
    }
  }, [waitingWorker]);

  return { updateReady, applyUpdate };
}

