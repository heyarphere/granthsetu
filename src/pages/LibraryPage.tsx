import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { BookOpen, CloudOff, Download, ExternalLink, Trash2 } from 'lucide-react';
import { OfflineBookButton } from '../components/OfflineBookButton.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { QuickReadPicker } from '../components/QuickReadPicker.tsx';
import { SaveToShelfButton } from '../components/SaveToShelfButton.tsx';
import { pdfBookToShelfSnapshot } from '../lib/myShelf.ts';
import { useOfflineBooks } from '../lib/offlineBooks.ts';
import { PDF_BOOKS, formatBytes } from '../lib/pdfLibrary.ts';
import { warmPdfWorker } from '../lib/pdfWorkerWarm.ts';
import { computeProgressPercent, useAllReaderProgress } from '../lib/readerProgress.ts';

interface LibraryPageProps {
  onReadPdf: (slug: string, startPage?: number) => void;
  onOpenBookDetails: (slug: string) => void;
}

type LangFilter = 'All' | 'Hindi' | 'English' | 'Offline';

const FILTERS: LangFilter[] = ['All', 'Hindi', 'English', 'Offline'];

export function LibraryPage({ onReadPdf, onOpenBookDetails }: LibraryPageProps) {
  const [filter, setFilter] = useState<LangFilter>('All');
  const [confirmClearOffline, setConfirmClearOffline] = useState(false);
  const allProgress = useAllReaderProgress();
  const { entries: offlineEntries, summary: offlineSummary, supported: offlineSupported, clearAll: clearAllOffline } =
    useOfflineBooks();

  const visibleBooks = useMemo(() => {
    if (filter === 'All') return PDF_BOOKS;
    if (filter === 'Offline') return PDF_BOOKS.filter((book) => Boolean(offlineEntries[book.slug]));
    return PDF_BOOKS.filter((book) => book.language === filter);
  }, [filter, offlineEntries]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-10 pb-20"
    >
      <div className="max-w-3xl">
        <p className="text-xs text-ink-muted">
          Free public-domain collection · {PDF_BOOKS.length} verified PDFs · India &amp; US rights checked
        </p>
        <h1 className="mt-2 font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-ink">
          Free Library
        </h1>
        <p className="mt-3 text-sm sm:text-base leading-relaxed text-ink-muted">
          Read verified public-domain classics directly inside GranthSetu with page-turning, bookmarks,
          resume reading, and dark reading mode — or download the PDF directly. No modern copyrighted
          editions, no ads, and no login required.
        </p>
      </div>

      {/* Offline storage summary strip (only legal public-domain PDFs) */}
      {offlineSupported && (
        <section
          aria-label="Offline storage summary"
          className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-hairline bg-surface-elevated p-4 text-xs"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-ink flex items-center gap-1.5 tabular-nums">
              <CloudOff className="h-3.5 w-3.5 text-lapis shrink-0" aria-hidden="true" />
              <span>
                {offlineSummary.savedCount > 0
                  ? `Saved offline: ${offlineSummary.savedCount} legal ${offlineSummary.savedCount === 1 ? 'book' : 'books'} (${formatBytes(offlineSummary.totalSavedBytes)})`
                  : 'Offline reading: choose any legal book below to save it on this device.'}
              </span>
            </p>
            <p className="text-ink-muted leading-relaxed tabular-nums">
              Total if all {PDF_BOOKS.length} legal PDFs are saved:{' '}
              {formatBytes(PDF_BOOKS.reduce((sum, b) => sum + b.fileSizeBytes, 0))}
              {offlineSummary.browserQuotaBytes
                ? ` · Browser space available: ~${formatBytes(Math.max(0, offlineSummary.browserQuotaBytes - (offlineSummary.browserUsageBytes ?? 0)))}`
                : ''}
              . App updates never delete your saved books.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PWAInstallButton />
            {offlineSummary.savedCount > 0 &&
              (confirmClearOffline ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void clearAllOffline();
                      setConfirmClearOffline(false);
                      if (filter === 'Offline') setFilter('All');
                    }}
                    className="min-h-[40px] rounded-md bg-bronze px-3 text-xs font-medium text-white cursor-pointer"
                  >
                    Confirm remove all
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOffline(false)}
                    className="min-h-[40px] rounded-md border border-hairline bg-surface px-3 text-xs text-ink cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearOffline(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-xs text-ink-muted hover:text-ink cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove all</span>
                </button>
              ))}
          </div>
        </section>
      )}

      {/* Time-based legal quick-read suggestions (5 / 15 / 30 min) */}
      <div className="mt-8">
        <QuickReadPicker compact onReadAtPage={(slug, page) => onReadPdf(slug, page)} />
      </div>

      {/* Interactive language / offline filter */}
      <div
        role="tablist"
        aria-label="Filter library by language or offline availability"
        className="mt-6 no-scrollbar inline-flex max-w-full flex-nowrap overflow-x-auto items-center gap-1 rounded-lg bg-surface p-1 border border-hairline"
      >
        {FILTERS.map((lang) => {
          const active = filter === lang;
          const count =
            lang === 'All'
              ? PDF_BOOKS.length
              : lang === 'Offline'
                ? offlineSummary.savedCount
                : PDF_BOOKS.filter((b) => b.language === lang).length;
          return (
            <button
              key={lang}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(lang)}
              className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                active
                  ? 'bg-surface-elevated text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {lang === 'Offline' ? `Saved offline (${count})` : `${lang} (${count})`}
            </button>
          );
        })}
      </div>

      {/* Editorial catalog list */}
      {visibleBooks.length === 0 ? (
        <div className="mt-10 rounded-xl border border-hairline bg-surface-elevated p-8 text-center text-sm text-ink-muted">
          No legal books are saved for offline reading yet. Switch to <button type="button" onClick={() => setFilter('All')} className="text-lapis font-medium underline cursor-pointer">All</button> and choose &ldquo;Save offline&rdquo; on any book you want to keep on this device.
        </div>
      ) : (
      <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-8">
        {visibleBooks.map((book) => (
          <article
            key={book.id}
            className="flex flex-col sm:flex-row gap-5 border-t border-hairline pt-6"
          >
            {/* Archival cloth book cover */}
            <button
              type="button"
              onClick={() => onReadPdf(book.slug)}
              aria-label={`Read ${book.title}`}
              className="group relative flex h-48 w-32 shrink-0 flex-col justify-between rounded-r-md rounded-l-xs p-3.5 text-left shadow-md transition-transform hover:-translate-y-0.5 cursor-pointer"
              style={{
                backgroundColor: book.spineColor,
                color: book.accentColor,
              }}
            >
              <span className="text-[10px] tracking-wider opacity-80">
                {book.language} · {book.firstPublishedYear}
              </span>
              <div>
                <p className="font-serif text-sm font-semibold leading-snug line-clamp-3">
                  {book.title}
                </p>
                {book.originalTitle && (
                  <p className="mt-0.5 text-xs opacity-90">{book.originalTitle}</p>
                )}
              </div>
              <span className="text-[10px] opacity-80 line-clamp-1">{book.author}</span>
            </button>

            <div className="flex min-w-0 flex-1 flex-col">
              <p className="text-xs text-ink-muted tabular-nums">
                {book.language} · {book.firstPublishedYear} · {book.pageCount} pages · {book.fileSizeLabel}
              </p>
              <h2 className="mt-1.5 font-serif text-2xl font-semibold leading-snug text-ink">
                <button
                  type="button"
                  onClick={() => onOpenBookDetails(book.slug)}
                  className="text-left hover:underline underline-offset-4 cursor-pointer"
                >
                  {book.title}
                  {book.originalTitle ? ` (${book.originalTitle})` : ''}
                </button>
              </h2>
              <p className="mt-1 text-sm text-ink">{book.author}</p>
              {book.translator && (
                <p className="mt-0.5 text-xs text-ink-muted">Translator: {book.translator}</p>
              )}
              <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-ink-muted line-clamp-3">
                {book.description}
              </p>

              <p className="mt-3 text-[11px] text-ink-muted leading-relaxed">
                {book.license} ·{' '}
                <a
                  href={book.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:text-ink"
                >
                  {book.sourceName}
                </a>
              </p>

              {(() => {
                const progress = allProgress[book.slug];
                const total = progress?.totalPages || book.pageCount;
                const pct = progress ? computeProgressPercent(progress.lastPage, total) : 0;
                return (
                  <>
                    {progress && (
                      <div className="mt-3 max-w-xs space-y-1.5">
                        <p className="text-[11px] text-ink tabular-nums">
                          Page {progress.lastPage} of {total} · {pct}%
                          {progress.highlights.length > 0
                            ? ` · ${progress.highlights.length} ${progress.highlights.length === 1 ? 'highlight' : 'highlights'}`
                            : ''}
                        </p>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-hairline">
                          <div
                            className="h-full bg-lapis transition-[width] duration-200"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onReadPdf(book.slug)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>{progress ? 'Resume PDF' : 'Read PDF'}</span>
                      </button>
                      <a
                        href={book.pdfUrl}
                        download={book.fileName}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-4 py-2 text-xs font-medium text-ink hover:bg-surface transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download PDF</span>
                      </a>
                      <OfflineBookButton book={book} onWarmReader={warmPdfWorker} />
                      <SaveToShelfButton book={pdfBookToShelfSnapshot(book)} />
                {book.epubUrl && (
                  <a
                    href={book.epubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs text-ink-muted hover:text-ink transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>EPUB ({book.epubSourceName || 'external'})</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                    </div>
                  </>
                );
              })()}
            </div>
          </article>
        ))}
      </div>
      )}

      {/* Rights verification notice */}
      <section className="mt-16 border-t border-hairline pt-8 text-xs sm:text-sm text-ink-muted max-w-3xl space-y-2">
        <h2 className="font-serif text-lg font-semibold text-ink">Rights &amp; hosting transparency</h2>
        <p>
          Every file above was checked for both Indian copyright law (life of author, translator, and
          editor plus 60 years) and US public-domain status (published 1930 or earlier, or CC0). Full
          provenance, edition checks, SHA-256 checksums, and instructions for adding new legal PDFs are
          recorded in <code className="font-mono text-xs text-ink">config/pdf-books.json</code> and{' '}
          <code className="font-mono text-xs text-ink">docs/PDF_RIGHTS.md</code>.
        </p>
      </section>
    </motion.div>
  );
}
