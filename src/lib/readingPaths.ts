import { useCallback, useEffect, useState } from 'react';
import { findPdfBookBySlug } from './pdfLibrary.ts';
import type { PdfBookRecord } from './types.ts';

export type PathLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export interface ReadingPathStep {
  id: string;
  level: PathLevel;
  title: string;
  author: string;
  reason: string;
  searchQuery: string;
  /** Present only when a verified legal PDF exists in config/pdf-books.json. */
  pdfSlug?: string;
}

export interface ReadingPath {
  id: string;
  goal: string;
  subtitle: string;
  description: string;
  steps: ReadingPathStep[];
  isCustom?: boolean;
}

export interface ResolvedReadingPathStep extends ReadingPathStep {
  verifiedPdf?: PdfBookRecord;
}

export interface ResolvedReadingPath extends Omit<ReadingPath, 'steps'> {
  steps: ResolvedReadingPathStep[];
}

const PROGRESS_KEY = 'granthsetu-reading-paths-v1';
const CUSTOM_PATHS_KEY = 'granthsetu-custom-paths-v1';
const CHANGE_EVENT = 'granthsetu-reading-paths-changed';
const CUSTOM_CHANGE_EVENT = 'granthsetu-custom-paths-changed';

export const MAX_SHARE_PARAM_LENGTH = 4096;
export const MAX_CUSTOM_STEPS = 10;

export const READING_PATHS: ReadingPath[] = [
  {
    id: 'discipline',
    goal: 'Build daily discipline & focus',
    subtitle: 'From tiny habits to deep focus and Stoic self-mastery',
    description:
      'Start with practical systems anyone can apply today, understand why habits stick, learn to guard your attention, and finish with a timeless public-domain philosophy classic.',
    steps: [
      {
        id: 'disc-1',
        level: 'Beginner',
        title: 'Atomic Habits',
        author: 'James Clear',
        reason:
          'Gives you the simplest mental model first: make good actions obvious, easy, and small enough to repeat every day.',
        searchQuery: 'Atomic Habits James Clear',
      },
      {
        id: 'disc-2',
        level: 'Intermediate',
        title: 'The Power of Habit',
        author: 'Charles Duhigg',
        reason:
          'Explains the cue–routine–reward loop behind daily behavior so you can troubleshoot stubborn habits instead of relying on willpower.',
        searchQuery: 'The Power of Habit Charles Duhigg',
      },
      {
        id: 'disc-3',
        level: 'Intermediate',
        title: 'Deep Work',
        author: 'Cal Newport',
        reason:
          'Builds on consistent habits by showing how to schedule distraction-free blocks for meaningful study or creative output.',
        searchQuery: 'Deep Work Cal Newport',
      },
      {
        id: 'disc-4',
        level: 'Advanced',
        title: 'Meditations',
        author: 'Marcus Aurelius',
        reason:
          'A calm, philosophical capstone on duty, patience, and self-command — available here as a verified public-domain PDF you can read inside GranthSetu or save offline.',
        searchQuery: 'Meditations Marcus Aurelius',
        pdfSlug: 'meditations-marcus-aurelius-1887',
      },
    ],
  },
  {
    id: 'psychology',
    goal: 'Understand how people think',
    subtitle: 'Mindset, everyday choices, persuasion, and cognitive biases',
    description:
      'Move gradually from accessible stories about beliefs and money to the deeper research behind persuasion and human judgment.',
    steps: [
      {
        id: 'psy-1',
        level: 'Beginner',
        title: 'Mindset',
        author: 'Carol S. Dweck',
        reason:
          'An approachable starting point contrasting fixed and growth mindsets so you notice how beliefs shape effort and learning.',
        searchQuery: 'Mindset Carol S Dweck',
      },
      {
        id: 'psy-2',
        level: 'Beginner',
        title: 'The Psychology of Money',
        author: 'Morgan Housel',
        reason:
          'Short, memorable essays showing how emotion, patience, and environment matter more than spreadsheets in real decisions.',
        searchQuery: 'The Psychology of Money Morgan Housel',
      },
      {
        id: 'psy-3',
        level: 'Intermediate',
        title: 'Influence',
        author: 'Robert B. Cialdini',
        reason:
          'Introduces the core psychological triggers behind persuasion — useful both for everyday communication and spotting manipulation.',
        searchQuery: 'Influence Robert B Cialdini',
      },
      {
        id: 'psy-4',
        level: 'Advanced',
        title: 'Thinking, Fast and Slow',
        author: 'Daniel Kahneman',
        reason:
          'The dense, rewarding capstone uniting intuition, heuristics, and analytical thought with decades of behavioral experiments.',
        searchQuery: 'Thinking Fast and Slow Daniel Kahneman',
      },
    ],
  },
  {
    id: 'classics-free',
    goal: 'Read free Hindi & English classics',
    subtitle: 'Every step is a verified public-domain PDF right inside GranthSetu',
    description:
      'A gentle ladder from a brisk science-fiction novella to detective stories, classic social comedy, and Premchand’s landmark Hindi novel — all readable offline.',
    steps: [
      {
        id: 'cls-1',
        level: 'Beginner',
        title: 'The Time Machine',
        author: 'H. G. Wells',
        reason:
          'Short, vivid, and fast-paced (73 pages) — an encouraging first classic you can finish over a few short sessions.',
        searchQuery: 'The Time Machine H G Wells',
        pdfSlug: 'the-time-machine-wells',
      },
      {
        id: 'cls-2',
        level: 'Beginner',
        title: 'The Adventures of Sherlock Holmes',
        author: 'Arthur Conan Doyle',
        reason:
          'Twelve self-contained mysteries let you enjoy clever observation and Victorian storytelling one story at a time.',
        searchQuery: 'The Adventures of Sherlock Holmes Arthur Conan Doyle',
        pdfSlug: 'adventures-of-sherlock-holmes-doyle',
      },
      {
        id: 'cls-3',
        level: 'Intermediate',
        title: 'Pride and Prejudice',
        author: 'Jane Austen',
        reason:
          'Sharp dialogue and layered character growth build comfort with longer 19th-century prose and social satire.',
        searchQuery: 'Pride and Prejudice Jane Austen',
        pdfSlug: 'pride-and-prejudice-austen',
      },
      {
        id: 'cls-4',
        level: 'Advanced',
        title: 'Sevasadan (सेवासदन)',
        author: 'Munshi Premchand',
        reason:
          'A rich 560-page milestone of modern Hindi literature exploring marriage, dignity, and social reform in North India.',
        searchQuery: 'Sevasadan Premchand',
        pdfSlug: 'sevasadan-premchand-hindi',
      },
    ],
  },
];

export function resolveReadingPath(path: ReadingPath): ResolvedReadingPath {
  return {
    ...path,
    steps: path.steps.map((step) => ({
      ...step,
      verifiedPdf: step.pdfSlug ? findPdfBookBySlug(step.pdfSlug) : undefined,
    })),
  };
}

export function getResolvedReadingPaths(): ResolvedReadingPath[] {
  return READING_PATHS.map(resolveReadingPath);
}

// ---------------------------------------------------------------------------
// Shareable link encoding & strict decoding (no backend, no login, UTF-8 safe)
// ---------------------------------------------------------------------------

interface CompactSharedStep {
  l: 'B' | 'I' | 'A';
  t: string;
  a: string;
  r: string;
  p?: string;
}

interface CompactSharedPath {
  v: 1;
  g: string;
  s?: string;
  d?: string;
  steps: CompactSharedStep[];
}

const LEVEL_TO_SHORT: Record<PathLevel, 'B' | 'I' | 'A'> = {
  Beginner: 'B',
  Intermediate: 'I',
  Advanced: 'A',
};

const SHORT_TO_LEVEL: Record<string, PathLevel> = {
  B: 'Beginner',
  I: 'Intermediate',
  A: 'Advanced',
};

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): string | null {
  if (!encoded || encoded.length > MAX_SHARE_PARAM_LENGTH) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function encodeSharedReadingPath(path: ReadingPath): string {
  const compact: CompactSharedPath = {
    v: 1,
    g: sanitizeText(path.goal, 90),
    ...(path.subtitle.trim() ? { s: sanitizeText(path.subtitle, 140) } : {}),
    ...(path.description.trim() ? { d: sanitizeText(path.description, 320) } : {}),
    steps: path.steps.slice(0, MAX_CUSTOM_STEPS).map((step) => {
      const verified = step.pdfSlug ? findPdfBookBySlug(step.pdfSlug) : undefined;
      return {
        l: LEVEL_TO_SHORT[step.level] ?? 'B',
        t: sanitizeText(step.title, 120),
        a: sanitizeText(step.author, 90),
        r: sanitizeText(step.reason, 260),
        ...(verified ? { p: verified.slug } : {}),
      };
    }),
  };
  return toBase64Url(JSON.stringify(compact));
}

export function decodeSharedReadingPath(encoded: string | null | undefined): ReadingPath | null {
  if (!encoded) return null;
  const json = fromBase64Url(encoded);
  if (!json) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }

  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1) return null;

  const goal = sanitizeText(obj.g, 90);
  if (!goal) return null;

  if (!Array.isArray(obj.steps) || obj.steps.length === 0 || obj.steps.length > MAX_CUSTOM_STEPS) {
    return null;
  }

  const subtitle = sanitizeText(obj.s, 140) || 'Shared beginner → advanced reading sequence';
  const description =
    sanitizeText(obj.d, 320) ||
    'Follow the steps in order and tap any book to read verified free PDFs or find legal copies.';

  const pathHash = stableHash(`${goal}|${obj.steps.length}`);
  const steps: ReadingPathStep[] = [];

  for (let i = 0; i < obj.steps.length; i += 1) {
    const entry = obj.steps[i];
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;
    const level = typeof item.l === 'string' ? SHORT_TO_LEVEL[item.l] : undefined;
    const title = sanitizeText(item.t, 120);
    const author = sanitizeText(item.a, 90);
    const reason = sanitizeText(item.r, 260);
    if (!level || !title || !reason) return null;

    // Only accept pdfSlug if it matches a verified public-domain PDF in this library.
    const verifiedPdf =
      typeof item.p === 'string' ? findPdfBookBySlug(item.p.trim()) : undefined;

    steps.push({
      id: `shared-${pathHash}-${i + 1}`,
      level,
      title,
      author: author || 'Unknown author',
      reason,
      searchQuery: `${title} ${author}`.trim().slice(0, 140),
      ...(verifiedPdf ? { pdfSlug: verifiedPdf.slug } : {}),
    });
  }

  return {
    id: `custom-${pathHash}`,
    goal,
    subtitle,
    description,
    steps,
    isCustom: true,
  };
}

export interface BuildShareUrlOptions {
  completedStepIds?: string[];
  includeProgress?: boolean;
}

export function buildReadingPathShareUrl(
  path: ReadingPath,
  baseUrl?: string,
  options?: BuildShareUrlOptions,
): string {
  const origin =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://granthsetu.example/');

  const normalizedBase = origin.split('#')[0];
  const params = new URLSearchParams();

  if (path.isCustom || !READING_PATHS.some((p) => p.id === path.id)) {
    params.set('share', encodeSharedReadingPath(path));
  } else {
    params.set('goal', path.id);
    if (options?.includeProgress && options.completedStepIds?.length) {
      const validIds = path.steps
        .map((s) => s.id)
        .filter((id) => options.completedStepIds!.includes(id));
      if (validIds.length > 0) {
        params.set('done', validIds.join(','));
      }
    }
  }

  return `${normalizedBase}#/paths?${params.toString()}`;
}

export function parseSharedDoneParam(
  rawDone: string | null | undefined,
  path: ReadingPath | undefined,
): string[] {
  if (!rawDone || !path) return [];
  const allowed = new Set(path.steps.map((s) => s.id));
  return Array.from(
    new Set(
      rawDone
        .split(',')
        .map((id) => id.trim())
        .filter((id) => allowed.has(id)),
    ),
  );
}

// ---------------------------------------------------------------------------
// Local storage persistence for completion & saved custom paths (no login)
// ---------------------------------------------------------------------------

function readCompletedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((id): id is string => typeof id === 'string')));
  } catch {
    return [];
  }
}

function writeCompletedIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function toggleReadingPathStep(stepId: string): string[] {
  const current = readCompletedIds();
  const next = current.includes(stepId)
    ? current.filter((id) => id !== stepId)
    : [...current, stepId];
  writeCompletedIds(next);
  return next;
}

export function useReadingPathProgress() {
  const [completedIds, setCompletedIds] = useState<string[]>(() => readCompletedIds());

  useEffect(() => {
    const sync = () => setCompletedIds(readCompletedIds());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === PROGRESS_KEY) sync();
    };
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggle = useCallback((stepId: string) => {
    setCompletedIds(toggleReadingPathStep(stepId));
  }, []);

  return {
    completedIds,
    toggle,
    isDone: useCallback((stepId: string) => completedIds.includes(stepId), [completedIds]),
  };
}

function readCustomPaths(): ReadingPath[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PATHS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ReadingPath[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as ReadingPath;
      if (
        typeof candidate.id === 'string' &&
        typeof candidate.goal === 'string' &&
        Array.isArray(candidate.steps) &&
        candidate.steps.length > 0
      ) {
        out.push({
          ...candidate,
          isCustom: true,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function writeCustomPaths(paths: ReadingPath[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_PATHS_KEY, JSON.stringify(paths));
    window.dispatchEvent(new CustomEvent(CUSTOM_CHANGE_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveCustomReadingPath(path: ReadingPath): ReadingPath[] {
  const current = readCustomPaths();
  const normalized: ReadingPath = {
    ...path,
    id: path.id || `custom-${stableHash(`${path.goal}-${Date.now()}`)}`,
    goal: sanitizeText(path.goal, 90),
    subtitle: sanitizeText(path.subtitle, 140) || 'Custom beginner → advanced path',
    description:
      sanitizeText(path.description, 320) ||
      'A personal reading order saved locally on this device.',
    isCustom: true,
    steps: path.steps.slice(0, MAX_CUSTOM_STEPS).map((step, idx) => {
      const verified = step.pdfSlug ? findPdfBookBySlug(step.pdfSlug) : undefined;
      return {
        id: step.id || `custom-${stableHash(path.goal)}-${idx + 1}`,
        level: step.level,
        title: sanitizeText(step.title, 120),
        author: sanitizeText(step.author, 90) || 'Unknown author',
        reason: sanitizeText(step.reason, 260),
        searchQuery: sanitizeText(step.searchQuery || `${step.title} ${step.author}`, 140),
        ...(verified ? { pdfSlug: verified.slug } : {}),
      };
    }),
  };
  const next = [normalized, ...current.filter((p) => p.id !== normalized.id)].slice(0, 20);
  writeCustomPaths(next);
  return next;
}

export function deleteCustomReadingPath(pathId: string): ReadingPath[] {
  const current = readCustomPaths();
  const next = current.filter((p) => p.id !== pathId);
  writeCustomPaths(next);
  return next;
}

export function useCustomReadingPaths() {
  const [customPaths, setCustomPaths] = useState<ReadingPath[]>(() => readCustomPaths());

  useEffect(() => {
    const sync = () => setCustomPaths(readCustomPaths());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === CUSTOM_PATHS_KEY) sync();
    };
    window.addEventListener(CUSTOM_CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CUSTOM_CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const save = useCallback((path: ReadingPath) => {
    setCustomPaths(saveCustomReadingPath(path));
  }, []);

  const remove = useCallback((pathId: string) => {
    setCustomPaths(deleteCustomReadingPath(pathId));
  }, []);

  return {
    customPaths,
    save,
    remove,
  };
}
