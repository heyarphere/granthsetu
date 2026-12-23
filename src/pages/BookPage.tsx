import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowLeft, ArrowUpRight, BookOpen, Download, ExternalLink, RotateCcw } from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { OfflineBookButton } from '../components/OfflineBookButton.tsx';
import { SaveToShelfButton } from '../components/SaveToShelfButton.tsx';
import { getBookDetailApi, recordClickApi } from '../lib/api.ts';
import { bookRecordToShelfSnapshot } from '../lib/myShelf.ts';
import { findPdfBookMatch } from '../lib/pdfLibrary.ts';
import { warmPdfWorker } from '../lib/pdfWorkerWarm.ts';
import { computeProgressPercent, useReaderProgress } from '../lib/readerProgress.ts';
import type { BookRecord, ResolvedSourceLink, SourceCategory } from '../lib/types.ts';

interface BookPageProps {
  bookId: string;
  onBack: () => void;
  onReadPdf: (slug: string) => void;
}

const CATEGORY_ORDER: SourceCategory[] = ['Read free', 'Borrow', 'Buy', 'Info'];

export function BookPage({ bookId, onBack, onReadPdf }: BookPageProps) {
  const [book, setBook] = useState<BookRecord | null>(null);
  const [links, setLinks] = useState<ResolvedSourceLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBook = async (isCancelled?: () => boolean) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getBookDetailApi(bookId);
      if (isCancelled?.()) return;
      setBook(data.book);
      setLinks(data.links);
    } catch (err) {
      if (isCancelled?.()) return;
      setError(err instanceof Error ? err.message : 'Unable to load book details.');
    } finally {
      if (!isCancelled?.()) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void loadBook(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  const matchedPdf = useMemo(() => (book ? findPdfBookMatch(book) : undefined), [book]);
  const pdfProgress = useReaderProgress(matchedPdf?.slug);

  const groupedLinks = useMemo(() => {
    const groups: Record<SourceCategory, ResolvedSourceLink[]> = {
      'Read free': [],
      Borrow: [],
      Buy: [],
      Info: [],
    };
    for (const link of links) {
      groups[link.category].push(link);
    }
    return groups;
  }, [links]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-10 pb-20 animate-pulse">
        <div className="h-4 w-28 rounded bg-surface" />
        <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-10">
          <div className="md:col-span-4 aspect-[2/3] rounded-lg bg-surface" />
          <div className="md:col-span-8 space-y-4">
            <div className="h-10 w-3/4 rounded bg-surface" />
            <div className="h-5 w-1/2 rounded bg-surface" />
            <div className="h-24 w-full rounded bg-surface mt-6" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !book) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 pt-16 pb-20 text-center">
        <AlertCircle className="mx-auto h-6 w-6 text-bronze" />
        <h1 className="mt-3 font-serif text-2xl font-semibold text-ink">
          Could not open this book record
        </h1>
        <p className="mt-2 text-sm text-ink-muted">{error ?? 'Book not found.'}</p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-md border border-hairline bg-surface-elevated px-4 py-2 text-xs font-medium text-ink hover:bg-surface cursor-pointer"
          >
            Go back
          </button>
          <button
            type="button"
            onClick={() => void loadBook()}
            className="inline-flex items-center gap-1.5 rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const metadataRows = [
    { label: 'Authors', value: book.authors.join(', ') },
    { label: 'First published', value: book.firstPublishYear ? String(book.firstPublishYear) : undefined },
    {
      label: 'Languages',
      value: book.languages.length > 0 ? book.languages.map((l) => l.toUpperCase()).join(', ') : undefined,
    },
    { label: 'Publisher', value: book.publisher },
    { label: 'Pages', value: book.pageCount ? String(book.pageCount) : undefined },
    { label: 'ISBN-13', value: book.isbn13, mono: true },
    { label: 'ISBN-10', value: book.isbn10, mono: true },
    { label: 'Catalog sources', value: book.dataSources.join(' · ') },
  ].filter((row) => Boolean(row.value));

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-8 pb-20"
    >
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back</span>
      </button>

      {/* Book accession overview */}
      <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="md:col-span-4 flex justify-start">
          <BookCover
            title={book.title}
            author={book.authors[0]}
            coverUrl={book.coverUrl}
            size="lg"
          />
        </div>

        <div className="md:col-span-8">
          <p className="text-xs text-ink-muted">
            {book.dataSources.join(' · ')}
            {book.firstPublishYear ? ` · ${book.firstPublishYear}` : ''}
          </p>

          <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold leading-tight text-ink">
            {book.title}
          </h1>
          {book.subtitle && (
            <p className="mt-2 text-lg text-ink-muted leading-snug">{book.subtitle}</p>
          )}
          <p className="mt-3 text-base text-ink">{book.authors.join(', ')}</p>

          <div className="mt-5">
            <SaveToShelfButton book={bookRecordToShelfSnapshot(book, matchedPdf)} />
          </div>

          {book.description && (
            <p className="mt-6 max-w-prose text-sm sm:text-base leading-relaxed text-ink-muted">
              {book.description}
            </p>
          )}

          {/* Hairline metadata grid */}
          <dl className="mt-8 divide-y divide-hairline border-y border-hairline">
            {metadataRows.map((row) => (
              <div key={row.label} className="grid grid-cols-3 gap-4 py-3 text-sm">
                <dt className="text-ink-muted">{row.label}</dt>
                <dd
                  className={`col-span-2 text-ink break-words ${
                    row.mono ? 'font-mono text-xs sm:text-sm tabular-nums' : ''
                  }`}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>

          {book.subjects.length > 0 && (
            <p className="mt-4 text-xs text-ink-muted leading-relaxed">
              Subjects: {book.subjects.slice(0, 6).join(' · ')}
            </p>
          )}

          {/* Strictly conditional legal PDF actions: only shown when a verified legal PDF exists */}
          {matchedPdf && (
            <div
              data-testid="verified-pdf-panel"
              className="mt-8 border-t border-hairline pt-6"
            >
              <p className="text-xs font-medium text-ink">
                Verified public-domain PDF available ({matchedPdf.fileSizeLabel} · {matchedPdf.pageCount} pages)
              </p>
              <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                {matchedPdf.license} · {matchedPdf.sourceName}
                {matchedPdf.translator ? ` · Translator: ${matchedPdf.translator}` : ''}
                {matchedPdf.editor ? ` · Editor: ${matchedPdf.editor}` : ''}
              </p>
              {pdfProgress && (
                <div className="mt-3 max-w-sm space-y-1.5">
                  <p className="text-xs text-ink tabular-nums">
                    Last read: page {pdfProgress.lastPage} of{' '}
                    {pdfProgress.totalPages || matchedPdf.pageCount} (
                    {computeProgressPercent(
                      pdfProgress.lastPage,
                      pdfProgress.totalPages || matchedPdf.pageCount,
                    )}
                    %)
                    {pdfProgress.highlights.length > 0
                      ? ` · ${pdfProgress.highlights.length} private ${pdfProgress.highlights.length === 1 ? 'highlight' : 'highlights'}`
                      : ''}
                  </p>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-hairline">
                    <div
                      className="h-full bg-lapis transition-[width] duration-200"
                      style={{
                        width: `${computeProgressPercent(
                          pdfProgress.lastPage,
                          pdfProgress.totalPages || matchedPdf.pageCount,
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onReadPdf(matchedPdf.slug)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-lapis px-5 py-2.5 text-sm font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover transition-colors cursor-pointer"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>{pdfProgress ? 'Resume PDF' : 'Read PDF'}</span>
                </button>
                <a
                  href={matchedPdf.pdfUrl}
                  download={matchedPdf.fileName}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-hairline bg-surface-elevated px-5 py-2.5 text-sm font-medium text-ink hover:bg-surface transition-colors"
                >
                  <Download className="h-4 w-4" />
                  <span>Download PDF</span>
                </a>
                <OfflineBookButton book={matchedPdf} onWarmReader={warmPdfWorker} />
                {matchedPdf.epubUrl && (
                  <a
                    href={matchedPdf.epubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-xs text-ink-muted hover:text-ink transition-colors"
                  >
                    <span>Legal EPUB ({matchedPdf.epubSourceName || 'external'})</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <p className="mt-3 text-[11px] text-ink-muted leading-relaxed">
                {matchedPdf.rightsIndia} {matchedPdf.rightsUS}{' '}
                <a
                  href={matchedPdf.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:text-ink"
                >
                  View source
                </a>
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Outbound Links Section (grouped by category, ordered by priority from sources.json) */}
      <section className="mt-14 border-t border-hairline pt-10" aria-labelledby="links-heading">
        <div className="max-w-2xl">
          <h2 id="links-heading" className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
            Where to read, borrow, or buy
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            {matchedPdf
              ? 'You can also find legal EPUB copies, library editions, or printed copies on these external sites.'
              : 'No verified legal PDF is hosted for this book. Below are the legal options where you can check for an EPUB, borrow it, or buy a copy.'}
          </p>
        </div>

        <div className="mt-8 space-y-10">
          {CATEGORY_ORDER.map((category) => {
            const categoryLinks = groupedLinks[category];
            if (categoryLinks.length === 0) return null;

            return (
              <div key={category}>
                <h3 className="font-serif text-xl font-semibold text-ink border-b border-hairline pb-2.5">
                  {category}
                </h3>
                <ul className="divide-y divide-hairline">
                  {categoryLinks.map((link) => (
                    <li
                      key={link.sourceId}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span className="font-medium text-ink">{link.sourceName}</span>
                          <span className="text-xs text-ink-muted" aria-hidden="true">·</span>
                          <span className="text-xs text-ink-muted">
                            {link.linkType === 'direct'
                              ? link.isVerifiedAvailability
                                ? 'Direct book page'
                                : 'Catalog record'
                              : link.linkType === 'isbn'
                                ? 'ISBN search link'
                                : 'Title & author search'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">{link.note}</p>
                      </div>

                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => recordClickApi(book.id, link.sourceId, link.linkType)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          link.linkType === 'direct' && category === 'Read free'
                            ? 'bg-lapis text-white dark:text-[#0E0D0B] hover:bg-lapis-hover'
                            : 'border border-hairline bg-surface-elevated text-ink hover:bg-surface hover:border-lapis'
                        }`}
                      >
                        <span>{link.label}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </motion.div>
  );
}
