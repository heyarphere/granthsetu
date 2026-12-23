import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, BookOpen, Download, ExternalLink, RotateCcw, Sparkles } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { SaveToShelfButton } from '../components/SaveToShelfButton.tsx';
import { SearchBar } from '../components/SearchBar.tsx';
import { searchBooksApi } from '../lib/api.ts';
import { bookRecordToShelfSnapshot } from '../lib/myShelf.ts';
import { findPdfBookMatch } from '../lib/pdfLibrary.ts';
import type { BookRecord, ProviderStatus } from '../lib/types.ts';

interface ResultsPageProps {
  query: string;
  smartSearch: boolean;
  onToggleSmartSearch: (enabled: boolean) => void;
  onSearch: (query: string) => void;
  onSelectBook: (id: string) => void;
  onReadPdf: (slug: string) => void;
}

const LANGUAGE_FILTERS = [
  { code: 'all', label: 'All languages' },
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'sa', label: 'Sanskrit' },
  { code: 'fr', label: 'French' },
];

export function ResultsPage({
  query,
  smartSearch,
  onToggleSmartSearch,
  onSearch,
  onSelectBook,
  onReadPdf,
}: ResultsPageProps) {
  const [results, setResults] = useState<BookRecord[]>([]);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [searchMode, setSearchMode] = useState<'standard' | 'semantic' | 'hybrid'>('standard');
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [gutenbergFallbackUrl, setGutenbergFallbackUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [langFilter, setLangFilter] = useState('all');
  const [onlyFreeOrBorrow, setOnlyFreeOrBorrow] = useState(false);

  const requestIdRef = useRef(0);

  const runSearch = async (q: string, useSmart: boolean) => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setFallbackReason(null);
    setGutenbergFallbackUrl(null);
    try {
      const data = await searchBooksApi(q, '', useSmart);
      if (reqId !== requestIdRef.current) return;
      setResults(data.results);
      setProviders(data.providers);
      setSearchMode(data.searchMode ?? 'standard');
      setFallbackReason(data.fallbackReason ?? null);
      setGutenbergFallbackUrl(data.gutenbergFallbackUrl ?? null);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to search books right now.');
      setResults([]);
      setProviders([]);
      setSearchMode('standard');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (query.trim().length >= 2) {
      void runSearch(query, smartSearch);
    }
  }, [query, smartSearch]);

  const filteredResults = useMemo(() => {
    return results.filter((book) => {
      if (langFilter !== 'all') {
        const hasLang = book.languages.some((l) => l.toLowerCase().startsWith(langFilter));
        if (!hasLang) return false;
      }
      if (onlyFreeOrBorrow && !book.hasVerifiedFreeCopy && !book.hasBorrowableCopy) {
        return false;
      }
      return true;
    });
  }, [results, langFilter, onlyFreeOrBorrow]);

  const failedProviders = providers.filter(
    (p) => !p.ok && p.provider !== 'Supabase pgvector' && p.provider !== 'Gutendex',
  );
  const okProviders = providers.filter((p) => p.ok);
  const visibleCheckedProviders = okProviders
    .filter((p) => p.provider !== 'Supabase pgvector' && p.provider !== 'Gutendex')
    .map((p) => p.provider);
  const projectGutenbergHref =
    gutenbergFallbackUrl ||
    `https://www.gutenberg.org/ebooks/search/?query=${encodeURIComponent(query.trim())}`;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-8 pb-20">
      <div className="max-w-3xl">
        <SearchBar
          initialQuery={query}
          compact
          smartSearch={smartSearch}
          onToggleSmartSearch={onToggleSmartSearch}
          onSearch={onSearch}
        />
      </div>

      {/* Filters & honest provider summary */}
      <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-hairline pb-4">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter results by language">
          {LANGUAGE_FILTERS.map((item) => (
            <button
              key={item.code}
              type="button"
              role="tab"
              aria-selected={langFilter === item.code}
              onClick={() => setLangFilter(item.code)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                langFilter === item.code
                  ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                  : 'bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={onlyFreeOrBorrow}
            onChange={(e) => setOnlyFreeOrBorrow(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-lapis"
          />
          <span>Free or borrowable proof only</span>
        </label>
      </div>

      {/* Smart search active or friendly fallback notice (no technical jargon) */}
      {!loading && !error && smartSearch && searchMode !== 'standard' && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-hairline bg-surface-elevated px-3.5 py-2.5 text-xs text-ink-muted">
          <Sparkles className="h-4 w-4 shrink-0 text-lapis" aria-hidden="true" />
          <p>Smart search is on — showing books closest in meaning.</p>
        </div>
      )}

      {!loading && !error && smartSearch && fallbackReason && (
        <div
          data-testid="smart-search-fallback"
          className="mt-5 flex items-start gap-3 rounded-lg border border-hairline bg-surface p-4 text-xs text-ink-muted"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-bronze mt-0.5" aria-hidden="true" />
          <p>
            <strong className="font-medium text-ink">Using regular search:</strong> {fallbackReason}
          </p>
        </div>
      )}

      {/* Partial provider outage notice (only shown for unexpected outages) */}
      {!loading && failedProviders.length > 0 && okProviders.length > 0 && (
        <div className="mt-5 flex items-start gap-3 rounded-lg border border-hairline bg-surface p-4 text-xs text-ink-muted">
          <AlertCircle className="h-4 w-4 shrink-0 text-bronze mt-0.5" aria-hidden="true" />
          <p>
            Showing available results from {visibleCheckedProviders.join(', ') || 'our catalog'}. Some sources did not respond right now.
          </p>
        </div>
      )}

      {/* Always-available Project Gutenberg fallback link (plain language only) */}
      {!loading && query.trim().length >= 2 && (
        <div className="mt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-lg border border-hairline bg-surface-elevated px-4 py-3 text-xs text-ink-muted">
          <p className="min-w-0">Looking for free public-domain ebooks?</p>
          <a
            href={projectGutenbergHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="gutenberg-fallback-link"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 font-medium text-lapis hover:underline whitespace-nowrap"
          >
            <span>Search on Project Gutenberg</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      )}

      {/* Results header */}
      {!loading && !error && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <p className="tabular-nums">
            {filteredResults.length} {filteredResults.length === 1 ? 'book' : 'books'} for &ldquo;
            <span className="text-ink font-medium">{query}</span>&rdquo;
          </p>
          {visibleCheckedProviders.length > 0 && (
            <p>Checked: {visibleCheckedProviders.join(' · ')}</p>
          )}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="mt-8 divide-y divide-hairline" aria-busy="true" aria-label="Searching book catalogs">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex gap-5 py-6 animate-pulse">
              <div className="w-20 sm:w-24 aspect-[2/3] rounded-md bg-surface shrink-0" />
              <div className="flex-1 space-y-3 py-1">
                <div className="h-5 w-2/3 rounded bg-surface" />
                <div className="h-4 w-1/3 rounded bg-surface" />
                <div className="h-3 w-1/2 rounded bg-surface" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error state */}
      {!loading && error && (
        <div className="mt-12 rounded-xl border border-hairline bg-surface-elevated p-8 text-center">
          <AlertCircle className="mx-auto h-6 w-6 text-bronze" />
          <h2 className="mt-3 font-serif text-xl font-semibold text-ink">Search hit a snag</h2>
          <p className="mt-2 text-sm text-ink-muted max-w-md mx-auto">{error}</p>
          <button
            type="button"
            onClick={() => void runSearch(query, smartSearch)}
            className="mt-5 inline-flex items-center gap-2 rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Try again</span>
          </button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && filteredResults.length === 0 && (
        <div className="mt-12 rounded-xl border border-hairline bg-surface-elevated p-10 text-center">
          <h2 className="font-serif text-2xl font-semibold text-ink">No matching editions found</h2>
          <p className="mt-2 text-sm text-ink-muted max-w-md mx-auto">
            {onlyFreeOrBorrow || langFilter !== 'all'
              ? 'Try clearing your language or availability filter to view every match.'
              : 'Try searching by a shorter title, author surname, or 10/13-digit ISBN.'}
          </p>
          {(onlyFreeOrBorrow || langFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setLangFilter('all');
                setOnlyFreeOrBorrow(false);
              }}
              className="mt-5 rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-surface-elevated cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      )}

      {/* Merged deduplicated book rows */}
      {!loading && !error && filteredResults.length > 0 && (
        <ul className="mt-4 divide-y divide-hairline">
          {filteredResults.map((book, idx) => {
            const pdfMatch = book.pdfSlug ? findPdfBookMatch({ id: `pdf_${book.pdfSlug}`, title: book.title, authors: book.authors }) : findPdfBookMatch(book);
            return (
              <motion.li
                key={book.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(idx * 0.03, 0.25) }}
                className="py-6"
              >
                <button
                  type="button"
                  onClick={() => onSelectBook(book.id)}
                  className="group flex w-full gap-5 text-left transition-colors hover:bg-surface/40 px-2 -mx-2 rounded-lg cursor-pointer"
                >
                  <BookCover title={book.title} coverUrl={book.coverUrl} size="sm" />

                  <div className="flex flex-1 flex-col justify-between min-w-0">
                    <div>
                      <div className="flex items-start justify-between gap-4">
                        <h2 className="font-serif text-xl font-semibold text-ink group-hover:text-lapis transition-colors leading-snug">
                          {book.title}
                        </h2>
                        <ArrowRight
                          className="h-4 w-4 shrink-0 text-ink-muted opacity-0 transition-all group-hover:opacity-100 group-hover:translate-x-0.5 mt-1"
                          aria-hidden="true"
                        />
                      </div>

                      <p className="mt-1 text-sm text-ink-muted">
                        {book.authors.join(', ')}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted tabular-nums">
                        {book.firstPublishYear && <span>{book.firstPublishYear}</span>}
                        {book.firstPublishYear && book.languages.length > 0 && (
                          <span aria-hidden="true">·</span>
                        )}
                        {book.languages.length > 0 && (
                          <span className="uppercase">{book.languages.slice(0, 3).join(', ')}</span>
                        )}
                        {book.isbn13 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">ISBN {book.isbn13}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="text-ink-muted">
                        {book.dataSources.join(' · ')}
                      </span>
                      {book.similarityScore !== undefined && (
                        <>
                          <span className="text-ink-muted" aria-hidden="true">·</span>
                          <span className="font-medium text-lapis tabular-nums">
                            {Math.round(book.similarityScore * 100)}% meaning match
                          </span>
                        </>
                      )}
                      {pdfMatch ? (
                        <>
                          <span className="text-ink-muted" aria-hidden="true">·</span>
                          <span className="font-medium text-lapis">Verified legal PDF</span>
                        </>
                      ) : book.hasVerifiedFreeCopy ? (
                        <>
                          <span className="text-ink-muted" aria-hidden="true">·</span>
                          <span className="font-medium text-bronze">Public-domain copy listed</span>
                        </>
                      ) : book.hasBorrowableCopy ? (
                        <>
                          <span className="text-ink-muted" aria-hidden="true">·</span>
                          <span className="font-medium text-lapis">Borrow record listed</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </button>

                <div className="mt-3 flex flex-wrap items-center gap-2.5 pl-[calc(5rem+1.25rem)] sm:pl-[calc(6rem+1.25rem)]">
                  {pdfMatch && (
                    <>
                      <button
                        type="button"
                        onClick={() => onReadPdf(pdfMatch.slug)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-lapis px-3.5 py-1.5 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Read PDF</span>
                      </button>
                      <a
                        href={pdfMatch.pdfUrl}
                        download={pdfMatch.fileName}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-surface transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download PDF ({pdfMatch.fileSizeLabel})</span>
                      </a>
                    </>
                  )}
                  <SaveToShelfButton
                    book={bookRecordToShelfSnapshot(book, pdfMatch)}
                    compact
                  />
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
