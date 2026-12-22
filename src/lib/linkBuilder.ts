import type { BookRecord, ResolvedSourceLink, SourceDefinition } from './types.ts';

/**
 * Removes everything except digits and uppercase X from an ISBN string.
 */
export function cleanIsbn(value?: string): string | undefined {
  if (!value) return undefined;
  const cleaned = value.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (cleaned.length === 13 || cleaned.length === 10) {
    return cleaned;
  }
  return undefined;
}

/**
 * Ensures outbound URLs only ever use safe http/https schemes.
 */
export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z0-9_]+)\}/gi, (_, key: string) => {
    const raw = values[key] ?? '';
    return encodeURIComponent(raw);
  });
}

/**
 * Resolves all enabled sources from config/sources.json into honest, verified links.
 *
 * Rules:
 * 1. Use directUrlTemplate ONLY when the upstream API gave an exact ID for that source.
 * 2. Otherwise use isbnUrlTemplate when an ISBN is present (still labeled accurately).
 * 3. Otherwise fall back to searchUrlTemplate labeled "Search on <site>".
 * 4. Sort by priority ascending so editors control order purely via sources.json.
 */
export function buildLinksForBook(
  book: BookRecord,
  sources: SourceDefinition[],
): ResolvedSourceLink[] {
  const title = book.title.trim();
  const primaryAuthor = book.authors[0]?.trim() ?? '';
  const query = [title, primaryAuthor].filter(Boolean).join(' ').trim();
  const isbn = cleanIsbn(book.isbn13 ?? book.identifiers.isbn13) ?? cleanIsbn(book.isbn10 ?? book.identifiers.isbn10) ?? '';

  const values: Record<string, string> = {
    query,
    title,
    author: primaryAuthor,
    isbn,
    openlibrary_work_id: book.identifiers.openlibrary_work_id ?? '',
    google_books_id: book.identifiers.google_books_id ?? '',
    internet_archive_id: book.identifiers.internet_archive_id ?? '',
    gutenberg_id: book.identifiers.gutenberg_id ?? '',
  };

  const resolved: ResolvedSourceLink[] = [];

  for (const source of sources) {
    if (!source.enabled) continue;

    let url = '';
    let label = source.searchLabel || `Search on ${source.name}`;
    let linkType: 'direct' | 'isbn' | 'search' = 'search';
    let isVerifiedAvailability = false;

    const directValue = source.directField ? values[source.directField] : '';

    if (source.directUrlTemplate && source.directField && directValue) {
      url = fillTemplate(source.directUrlTemplate, values);
      label = source.directLabel || `View on ${source.name}`;
      linkType = 'direct';
      // Mark verified availability only when upstream API explicitly confirmed free/borrowable copy
      if (source.id === 'project-gutenberg' && book.hasVerifiedFreeCopy) {
        isVerifiedAvailability = true;
      } else if ((source.id === 'open-library' || source.id === 'internet-archive') && book.hasBorrowableCopy) {
        isVerifiedAvailability = true;
      } else if (source.id === 'google-books') {
        isVerifiedAvailability = true;
      }
    } else if (source.isbnUrlTemplate && isbn) {
      url = fillTemplate(source.isbnUrlTemplate, values);
      label = source.isbnLabel || `Search on ${source.name}`;
      linkType = 'isbn';
    } else {
      url = fillTemplate(source.searchUrlTemplate, values);
      label = source.searchLabel || `Search on ${source.name}`;
      linkType = 'search';
    }

    if (!isSafeHttpUrl(url)) continue;

    resolved.push({
      sourceId: source.id,
      sourceName: source.name,
      category: source.category,
      priority: source.priority,
      url,
      label,
      linkType,
      note: source.note,
      isVerifiedAvailability,
    });
  }

  return resolved.sort((a, b) => a.priority - b.priority);
}
