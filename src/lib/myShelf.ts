import { useCallback, useEffect, useState } from 'react';
import type { BookRecord, PdfBookRecord } from './types.ts';

export type ShelfStatus = 'want_to_read' | 'reading' | 'finished';

export const SHELF_STATUS_OPTIONS: Array<{ value: ShelfStatus; label: string }> = [
  { value: 'want_to_read', label: 'Want to read' },
  { value: 'reading', label: 'Reading' },
  { value: 'finished', label: 'Finished' },
];

export const SHELF_STATUS_LABELS: Record<ShelfStatus, string> = {
  want_to_read: 'Want to read',
  reading: 'Reading',
  finished: 'Finished',
};

export interface ShelfBookSnapshot {
  id: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  firstPublishYear?: number;
  language?: string;
  pdfSlug?: string;
  spineColor?: string;
  accentColor?: string;
}

export interface ShelfBookItem extends ShelfBookSnapshot {
  status: ShelfStatus | null;
  listIds: string[];
  addedAt: number;
  updatedAt: number;
}

export interface CustomShelfList {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
}

export interface MyShelfState {
  version: 1;
  items: ShelfBookItem[];
  lists: CustomShelfList[];
}

const STORAGE_KEY = 'granthsetu-my-shelf-v1';
const CHANGE_EVENT = 'granthsetu-my-shelf-changed';
const MAX_LIST_NAME_LENGTH = 50;
const MAX_LIST_DESC_LENGTH = 140;

const EMPTY_STATE: MyShelfState = {
  version: 1,
  items: [],
  lists: [],
};

function isValidStatus(value: unknown): value is ShelfStatus {
  return value === 'want_to_read' || value === 'reading' || value === 'finished';
}

function sanitizeBookItem(raw: unknown, validListIds: Set<string>): ShelfBookItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  const title = typeof entry.title === 'string' ? entry.title.trim() : '';
  if (!id || !title) return null;

  const authors = Array.isArray(entry.authors)
    ? entry.authors.filter((a): a is string => typeof a === 'string' && a.trim().length > 0).slice(0, 5)
    : ['Unknown author'];

  const status = isValidStatus(entry.status) ? entry.status : null;
  const listIds = Array.isArray(entry.listIds)
    ? Array.from(
        new Set(
          entry.listIds.filter(
            (lid): lid is string => typeof lid === 'string' && validListIds.has(lid),
          ),
        ),
      )
    : [];

  if (!status && listIds.length === 0) return null;

  const now = Date.now();
  const addedAt = typeof entry.addedAt === 'number' && Number.isFinite(entry.addedAt) ? entry.addedAt : now;
  const updatedAt =
    typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : addedAt;

  return {
    id,
    title,
    authors: authors.length > 0 ? authors : ['Unknown author'],
    coverUrl: typeof entry.coverUrl === 'string' && /^https?:\/\//i.test(entry.coverUrl) ? entry.coverUrl : undefined,
    firstPublishYear:
      typeof entry.firstPublishYear === 'number' && Number.isFinite(entry.firstPublishYear)
        ? entry.firstPublishYear
        : undefined,
    language: typeof entry.language === 'string' && entry.language.trim() ? entry.language.trim() : undefined,
    pdfSlug: typeof entry.pdfSlug === 'string' && entry.pdfSlug.trim() ? entry.pdfSlug.trim() : undefined,
    spineColor:
      typeof entry.spineColor === 'string' && /^#[0-9a-f]{6}$/i.test(entry.spineColor)
        ? entry.spineColor
        : undefined,
    accentColor:
      typeof entry.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(entry.accentColor)
        ? entry.accentColor
        : undefined,
    status,
    listIds,
    addedAt,
    updatedAt,
  };
}

function sanitizeList(raw: unknown): CustomShelfList | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, MAX_LIST_NAME_LENGTH) : '';
  if (!id || !name) return null;

  const description =
    typeof entry.description === 'string' && entry.description.trim()
      ? entry.description.trim().slice(0, MAX_LIST_DESC_LENGTH)
      : undefined;
  const createdAt =
    typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : Date.now();

  return { id, name, description, createdAt };
}

export function loadMyShelfState(): MyShelfState {
  if (typeof window === 'undefined') return EMPTY_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as { items?: unknown[]; lists?: unknown[] };
    const lists = Array.isArray(parsed.lists)
      ? parsed.lists.map(sanitizeList).filter((l): l is CustomShelfList => l !== null)
      : [];
    const validListIds = new Set(lists.map((l) => l.id));
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((item) => sanitizeBookItem(item, validListIds))
          .filter((i): i is ShelfBookItem => i !== null)
      : [];
    return { version: 1, items, lists };
  } catch {
    return EMPTY_STATE;
  }
}

function saveMyShelfState(state: MyShelfState): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

function makeListId(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const rand = Math.random().toString(36).slice(2, 7);
  return `list_${base || 'custom'}_${rand}`;
}

export function bookRecordToShelfSnapshot(
  book: BookRecord,
  matchedPdf?: PdfBookRecord,
): ShelfBookSnapshot {
  return {
    id: book.id,
    title: book.title,
    authors: book.authors.length > 0 ? book.authors : ['Unknown author'],
    coverUrl: book.coverUrl,
    firstPublishYear: book.firstPublishYear,
    language: book.language || book.languages[0] || matchedPdf?.languageCode,
    pdfSlug: matchedPdf?.slug ?? book.pdfSlug,
    spineColor: matchedPdf?.spineColor,
    accentColor: matchedPdf?.accentColor,
  };
}

export function pdfBookToShelfSnapshot(book: PdfBookRecord): ShelfBookSnapshot {
  return {
    id: `pdf_${book.slug}`,
    title: book.title,
    authors: [book.author],
    firstPublishYear: book.firstPublishedYear,
    language: book.language,
    pdfSlug: book.slug,
    spineColor: book.spineColor,
    accentColor: book.accentColor,
  };
}

function mergeSnapshot(existing: ShelfBookItem, incoming: ShelfBookSnapshot): ShelfBookItem {
  return {
    ...existing,
    title: incoming.title || existing.title,
    authors: incoming.authors.length > 0 ? incoming.authors : existing.authors,
    coverUrl: incoming.coverUrl ?? existing.coverUrl,
    firstPublishYear: incoming.firstPublishYear ?? existing.firstPublishYear,
    language: incoming.language ?? existing.language,
    pdfSlug: incoming.pdfSlug ?? existing.pdfSlug,
    spineColor: incoming.spineColor ?? existing.spineColor,
    accentColor: incoming.accentColor ?? existing.accentColor,
    updatedAt: Date.now(),
  };
}

export function setShelfBookStatus(
  snapshot: ShelfBookSnapshot,
  nextStatus: ShelfStatus | null,
): MyShelfState {
  const current = loadMyShelfState();
  const idx = current.items.findIndex((item) => item.id === snapshot.id);
  const items = [...current.items];

  if (idx === -1) {
    if (nextStatus === null) return current;
    const now = Date.now();
    items.unshift({
      ...snapshot,
      status: nextStatus,
      listIds: [],
      addedAt: now,
      updatedAt: now,
    });
  } else {
    const updated = {
      ...mergeSnapshot(items[idx], snapshot),
      status: nextStatus,
    };
    if (!updated.status && updated.listIds.length === 0) {
      items.splice(idx, 1);
    } else {
      items[idx] = updated;
    }
  }

  const next: MyShelfState = { ...current, items };
  saveMyShelfState(next);
  return next;
}

export function toggleShelfBookInList(
  snapshot: ShelfBookSnapshot,
  listId: string,
): MyShelfState {
  const current = loadMyShelfState();
  if (!current.lists.some((l) => l.id === listId)) return current;

  const idx = current.items.findIndex((item) => item.id === snapshot.id);
  const items = [...current.items];

  if (idx === -1) {
    const now = Date.now();
    items.unshift({
      ...snapshot,
      status: null,
      listIds: [listId],
      addedAt: now,
      updatedAt: now,
    });
  } else {
    const existing = items[idx];
    const hasList = existing.listIds.includes(listId);
    const listIds = hasList
      ? existing.listIds.filter((id) => id !== listId)
      : [...existing.listIds, listId];
    const updated = {
      ...mergeSnapshot(existing, snapshot),
      listIds,
    };
    if (!updated.status && updated.listIds.length === 0) {
      items.splice(idx, 1);
    } else {
      items[idx] = updated;
    }
  }

  const next: MyShelfState = { ...current, items };
  saveMyShelfState(next);
  return next;
}

export function removeShelfBook(bookId: string): MyShelfState {
  const current = loadMyShelfState();
  const next: MyShelfState = {
    ...current,
    items: current.items.filter((item) => item.id !== bookId),
  };
  saveMyShelfState(next);
  return next;
}

export function createCustomShelfList(
  rawName: string,
  rawDescription?: string,
): { list?: CustomShelfList; error?: string; state: MyShelfState } {
  const current = loadMyShelfState();
  const name = rawName.trim().slice(0, MAX_LIST_NAME_LENGTH);
  if (!name) {
    return { error: 'Enter a name for your list.', state: current };
  }
  const duplicate = current.lists.some(
    (l) => l.name.toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    return { error: 'You already have a list with that name.', state: current };
  }

  const description = rawDescription?.trim().slice(0, MAX_LIST_DESC_LENGTH) || undefined;
  const list: CustomShelfList = {
    id: makeListId(name),
    name,
    description,
    createdAt: Date.now(),
  };

  const next: MyShelfState = {
    ...current,
    lists: [...current.lists, list],
  };
  saveMyShelfState(next);
  return { list, state: next };
}

export function updateCustomShelfList(
  listId: string,
  rawName: string,
  rawDescription?: string,
): { error?: string; state: MyShelfState } {
  const current = loadMyShelfState();
  const name = rawName.trim().slice(0, MAX_LIST_NAME_LENGTH);
  if (!name) {
    return { error: 'List name cannot be empty.', state: current };
  }
  const duplicate = current.lists.some(
    (l) => l.id !== listId && l.name.toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    return { error: 'Another list already uses that name.', state: current };
  }

  const description = rawDescription?.trim().slice(0, MAX_LIST_DESC_LENGTH) || undefined;
  const next: MyShelfState = {
    ...current,
    lists: current.lists.map((l) =>
      l.id === listId ? { ...l, name, description } : l,
    ),
  };
  saveMyShelfState(next);
  return { state: next };
}

export function deleteCustomShelfList(listId: string): MyShelfState {
  const current = loadMyShelfState();
  const lists = current.lists.filter((l) => l.id !== listId);
  const items = current.items
    .map((item) => ({
      ...item,
      listIds: item.listIds.filter((id) => id !== listId),
    }))
    .filter((item) => item.status !== null || item.listIds.length > 0);

  const next: MyShelfState = { ...current, lists, items };
  saveMyShelfState(next);
  return next;
}

export function useMyShelf() {
  const [state, setState] = useState<MyShelfState>(() => loadMyShelfState());

  useEffect(() => {
    const sync = () => setState(loadMyShelfState());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) sync();
    };
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const getItem = useCallback(
    (bookId: string): ShelfBookItem | undefined =>
      state.items.find((item) => item.id === bookId),
    [state.items],
  );

  const setStatus = useCallback(
    (snapshot: ShelfBookSnapshot, status: ShelfStatus | null) => {
      setState(setShelfBookStatus(snapshot, status));
    },
    [],
  );

  const toggleList = useCallback((snapshot: ShelfBookSnapshot, listId: string) => {
    setState(toggleShelfBookInList(snapshot, listId));
  }, []);

  const removeBook = useCallback((bookId: string) => {
    setState(removeShelfBook(bookId));
  }, []);

  const createList = useCallback((name: string, description?: string) => {
    const result = createCustomShelfList(name, description);
    setState(result.state);
    return result;
  }, []);

  const updateList = useCallback(
    (listId: string, name: string, description?: string) => {
      const result = updateCustomShelfList(listId, name, description);
      setState(result.state);
      return result;
    },
    [],
  );

  const deleteList = useCallback((listId: string) => {
    setState(deleteCustomShelfList(listId));
  }, []);

  return {
    items: state.items,
    lists: state.lists,
    getItem,
    setStatus,
    toggleList,
    removeBook,
    createList,
    updateList,
    deleteList,
  };
}
