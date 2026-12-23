import { findPdfBookBySlug } from './pdfLibrary.ts';
import type { PdfBookRecord } from './types.ts';

export type QuickReadBucket = 5 | 15 | 30;
export type QuickReadLanguageFilter = 'All' | 'English' | 'Hindi';

export const QUICK_READ_BUCKETS: QuickReadBucket[] = [5, 15, 30];

export const ESTIMATED_WPM: Record<'English' | 'Hindi', number> = {
  English: 200,
  Hindi: 150,
};

export interface QuickReadEntry {
  id: string;
  slug: string;
  bucket: QuickReadBucket;
  language: 'English' | 'Hindi';
  sectionLabel: string;
  sectionLabelHi?: string;
  summary: string;
  summaryHi?: string;
  startPage: number;
  endPage: number;
  /** Word count measured directly from the bundled PDF text layer. */
  measuredWords: number;
}

export interface ResolvedQuickRead extends QuickReadEntry {
  book: PdfBookRecord;
  estimatedMinutes: number;
  wpmBasis: number;
  pageCountInSlice: number;
}

/**
 * Every entry below maps strictly to a verified legal public-domain PDF in
 * config/pdf-books.json. Page ranges and word counts were measured directly
 * from the bundled PDFs in /public/books/.
 */
export const QUICK_READ_CATALOG: QuickReadEntry[] = [
  // --- 5-minute estimates ---
  {
    id: 'sevasadan-5-opening',
    slug: 'sevasadan-premchand-hindi',
    bucket: 5,
    language: 'Hindi',
    sectionLabel: 'Opening pages',
    sectionLabelHi: 'शुरुआती पृष्ठ',
    summary: 'Begin Premchand’s social novel with the opening pages introducing Krishnachandra and his family.',
    summaryHi: 'प्रेमचंद के प्रसिद्ध सामाजिक उपन्यास की शुरुआत — कृष्णचंद्र और उनके परिवार का परिचय।',
    startPage: 3,
    endPage: 4,
    measuredWords: 919,
  },
  {
    id: 'pp-5-ch1',
    slug: 'pride-and-prejudice-austen',
    bucket: 5,
    language: 'English',
    sectionLabel: 'Chapter I',
    summary: 'The famous opening conversation between Mr. and Mrs. Bennet about their new wealthy neighbor.',
    startPage: 4,
    endPage: 6,
    measuredWords: 855,
  },
  {
    id: 'pp-5-ch2',
    slug: 'pride-and-prejudice-austen',
    bucket: 5,
    language: 'English',
    sectionLabel: 'Chapter II',
    summary: 'A brisk, witty chapter revealing Mr. Bennet’s quiet visit to Mr. Bingley.',
    startPage: 7,
    endPage: 9,
    measuredWords: 799,
  },
  {
    id: 'tm-5-ch2-open',
    slug: 'the-time-machine-wells',
    bucket: 5,
    language: 'English',
    sectionLabel: 'Chapter 2 opening',
    summary: 'The Time Traveller returns shaken after his first journey and asks his dinner guests to listen.',
    startPage: 11,
    endPage: 12,
    measuredWords: 1046,
  },
  {
    id: 'tm-5-epilogue',
    slug: 'the-time-machine-wells',
    bucket: 5,
    language: 'English',
    sectionLabel: 'Epilogue',
    summary: 'H. G. Wells’ brief, haunting closing reflection on time, memory, and human kindness.',
    startPage: 73,
    endPage: 73,
    measuredWords: 279,
  },

  // --- 15-minute estimates ---
  {
    id: 'sevasadan-15-part1',
    slug: 'sevasadan-premchand-hindi',
    bucket: 15,
    language: 'Hindi',
    sectionLabel: 'Opening section',
    sectionLabelHi: 'प्रारंभिक अंश',
    summary: 'Read through the opening chapter of Sevasadan before section 2 begins.',
    summaryHi: '‘सेवासदन’ का पहला पूरा अंश पढ़िए (दूसरे खंड से ठीक पहले तक)।',
    startPage: 3,
    endPage: 6,
    measuredWords: 1891,
  },
  {
    id: 'tm-15-ch1',
    slug: 'the-time-machine-wells',
    bucket: 15,
    language: 'English',
    sectionLabel: 'Chapter 1',
    summary: 'The complete opening chapter explaining the fourth dimension and demonstrating the model machine.',
    startPage: 5,
    endPage: 10,
    measuredWords: 3035,
  },
  {
    id: 'med-15-book2',
    slug: 'meditations-marcus-aurelius-1887',
    bucket: 15,
    language: 'English',
    sectionLabel: 'Book II',
    summary: 'Marcus Aurelius’ complete second book of Stoic reminders on duty, patience, and self-control.',
    startPage: 47,
    endPage: 59,
    measuredWords: 2432,
  },
  {
    id: 'pp-15-ch1-3',
    slug: 'pride-and-prejudice-austen',
    bucket: 15,
    language: 'English',
    sectionLabel: 'Chapters I–III',
    summary: 'From the Bennets’ parlor straight through the Meryton assembly where Elizabeth first hears Darcy.',
    startPage: 4,
    endPage: 15,
    measuredWords: 3358,
  },

  // --- 30-minute estimates ---
  {
    id: 'sevasadan-30-opening',
    slug: 'sevasadan-premchand-hindi',
    bucket: 30,
    language: 'Hindi',
    sectionLabel: 'Opening chapters',
    sectionLabelHi: 'प्रारंभिक अध्याय',
    summary: 'An immersive half-hour read across the opening chapters of Premchand’s Sevasadan.',
    summaryHi: 'प्रेमचंद के ‘सेवासदन’ के शुरुआती अध्यायों का शांत और गहरा पठन।',
    startPage: 3,
    endPage: 11,
    measuredWords: 4340,
  },
  {
    id: 'tm-30-ch3-4',
    slug: 'the-time-machine-wells',
    bucket: 30,
    language: 'English',
    sectionLabel: 'Chapters 3–4',
    summary: 'The launch into the future and first arrival in the strange garden world of 802,701 AD.',
    startPage: 15,
    endPage: 26,
    measuredWords: 5962,
  },
  {
    id: 'pp-30-ch1-5',
    slug: 'pride-and-prejudice-austen',
    bucket: 30,
    language: 'English',
    sectionLabel: 'Chapters I–V',
    summary: 'Settle in for five crisp chapters introducing the Bennets, Bingleys, Lucases, and Mr. Darcy.',
    startPage: 4,
    endPage: 23,
    measuredWords: 5364,
  },
  {
    id: 'holmes-30-case-identity',
    slug: 'adventures-of-sherlock-holmes-doyle',
    bucket: 30,
    language: 'English',
    sectionLabel: 'A Case of Identity (full story)',
    summary: 'A complete Sherlock Holmes mystery about a vanished fiancé (runs slightly over 30 min at 200 wpm).',
    startPage: 35,
    endPage: 44,
    measuredWords: 7107,
  },
];

export function estimateReadingMinutes(measuredWords: number, language: 'English' | 'Hindi'): number {
  const wpm = ESTIMATED_WPM[language];
  if (!Number.isFinite(measuredWords) || measuredWords <= 0 || wpm <= 0) return 1;
  return Math.max(1, Math.round(measuredWords / wpm));
}

export function getResolvedQuickReads(): ResolvedQuickRead[] {
  const resolved: ResolvedQuickRead[] = [];
  for (const entry of QUICK_READ_CATALOG) {
    const book = findPdfBookBySlug(entry.slug);
    if (!book) continue;
    // Clamp strictly within verified PDF page bounds
    const startPage = Math.max(1, Math.min(entry.startPage, book.pageCount));
    const endPage = Math.max(startPage, Math.min(entry.endPage, book.pageCount));
    resolved.push({
      ...entry,
      startPage,
      endPage,
      book,
      wpmBasis: ESTIMATED_WPM[entry.language],
      estimatedMinutes: estimateReadingMinutes(entry.measuredWords, entry.language),
      pageCountInSlice: endPage - startPage + 1,
    });
  }
  return resolved;
}

export function filterQuickReads(
  bucket: QuickReadBucket,
  language: QuickReadLanguageFilter,
): ResolvedQuickRead[] {
  return getResolvedQuickReads().filter((item) => {
    if (item.bucket !== bucket) return false;
    if (language !== 'All' && item.language !== language) return false;
    return true;
  });
}
