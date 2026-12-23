import rawPdfCatalog from '../../config/pdf-books.json';
import type { BookRecord, PdfBookRecord } from './types.ts';

export const PDF_BOOKS: PdfBookRecord[] = rawPdfCatalog.books as PdfBookRecord[];

function normalizeLookupText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findPdfBookBySlug(slug: string): PdfBookRecord | undefined {
  const clean = slug.trim().toLowerCase();
  return PDF_BOOKS.find(
    (book) => book.slug.toLowerCase() === clean || book.id.toLowerCase() === clean,
  );
}

/**
 * Matches a catalog/search BookRecord to a verified local legal PDF only when
 * both title and author match reliably, avoiding false PDF buttons on unrelated editions.
 */
export function findPdfBookMatch(
  book: Pick<BookRecord, 'id' | 'title' | 'authors'>,
): PdfBookRecord | undefined {
  if (book.id.startsWith('pdf_')) {
    const byId = findPdfBookBySlug(book.id.slice(4));
    if (byId) return byId;
  }

  const normTitle = normalizeLookupText(book.title);
  if (normTitle.length < 2) return undefined;
  const normAuthors = book.authors.map(normalizeLookupText).join(' ');

  return PDF_BOOKS.find((entry) => {
    const titleMatched = entry.matchTitles.some((candidate) => {
      const normCand = normalizeLookupText(candidate);
      if (normCand.length < 2) return false;
      return (
        normTitle === normCand ||
        normTitle.startsWith(`${normCand} `) ||
        normTitle.includes(` ${normCand}`)
      );
    });
    if (!titleMatched) return false;

    return entry.matchAuthors.some((candidate) => {
      const normAuthor = normalizeLookupText(candidate);
      return normAuthor.length >= 2 && normAuthors.includes(normAuthor);
    });
  });
}

export function pdfEntryToBookRecord(entry: PdfBookRecord): BookRecord {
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

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
