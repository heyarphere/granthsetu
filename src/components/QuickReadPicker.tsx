import { useMemo, useState } from 'react';
import { BookOpen, Clock, CloudOff, Shuffle } from 'lucide-react';
import { useOfflineBooks } from '../lib/offlineBooks.ts';
import {
  ESTIMATED_WPM,
  QUICK_READ_BUCKETS,
  type QuickReadBucket,
  type QuickReadLanguageFilter,
  filterQuickReads,
} from '../lib/quickReads.ts';

interface QuickReadPickerProps {
  onReadAtPage: (slug: string, startPage: number) => void;
  compact?: boolean;
  defaultBucket?: QuickReadBucket;
}

const LANG_OPTIONS: QuickReadLanguageFilter[] = ['All', 'English', 'Hindi'];

export function QuickReadPicker({
  onReadAtPage,
  compact = false,
  defaultBucket = 15,
}: QuickReadPickerProps) {
  const [bucket, setBucket] = useState<QuickReadBucket>(defaultBucket);
  const [lang, setLang] = useState<QuickReadLanguageFilter>('All');
  const [pickIndex, setPickIndex] = useState(0);
  const { entries: offlineEntries } = useOfflineBooks();

  const matches = useMemo(() => filterQuickReads(bucket, lang), [bucket, lang]);
  const active = matches.length > 0 ? matches[pickIndex % matches.length] : undefined;

  const handleSelectBucket = (next: QuickReadBucket) => {
    setBucket(next);
    setPickIndex(0);
  };

  const handleSelectLang = (next: QuickReadLanguageFilter) => {
    setLang(next);
    setPickIndex(0);
  };

  const handlePickAnother = () => {
    if (matches.length <= 1) return;
    setPickIndex((prev) => (prev + 1) % matches.length);
  };

  const isSavedOffline = active ? Boolean(offlineEntries[active.slug]) : false;
  const displayTitle = active
    ? active.book.originalTitle
      ? `${active.book.title} (${active.book.originalTitle})`
      : active.book.title
    : '';
  const displaySection = active
    ? active.language === 'Hindi' && active.sectionLabelHi
      ? `${active.sectionLabelHi} · ${active.sectionLabel}`
      : active.sectionLabel
    : '';
  const displaySummary = active
    ? active.language === 'Hindi' && active.summaryHi
      ? active.summaryHi
      : active.summary
    : '';

  return (
    <section
      aria-labelledby="quick-read-heading"
      className={`rounded-xl border border-hairline bg-surface-elevated ${
        compact ? 'p-5 sm:p-6' : 'p-6 sm:p-7'
      }`}
    >
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-bronze">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Short legal reads · Times are estimates</span>
          </p>
          <h2
            id="quick-read-heading"
            className="mt-1.5 font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-ink"
          >
            {bucket === 5
              ? 'Have 5 minutes?'
              : bucket === 30
                ? 'Have 30 minutes?'
                : 'Have 15 minutes?'}
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-ink-muted leading-relaxed">
            Pick a time and language. We suggest a real chapter or excerpt only from verified public-domain books in the Free Library — estimated at ~{ESTIMATED_WPM.English} words/min (English) and ~{ESTIMATED_WPM.Hindi} words/min (Hindi).
          </p>
        </div>

        {/* Time & Language controls */}
        <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
          <div
            role="tablist"
            aria-label="Choose available reading time"
            className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface p-1 self-start"
          >
            {QUICK_READ_BUCKETS.map((mins) => {
              const selected = bucket === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectBucket(mins)}
                  className={`min-h-[40px] rounded-md px-3 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors ${
                    selected
                      ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {mins} min
                </button>
              );
            })}
          </div>

          <div
            role="tablist"
            aria-label="Choose reading language"
            className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface p-1 self-start"
          >
            {LANG_OPTIONS.map((option) => {
              const selected = lang === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectLang(option)}
                  className={`min-h-[40px] rounded-md px-3 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selected
                      ? 'bg-surface-elevated text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {option === 'Hindi' ? 'हिंदी' : option}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active suggestion */}
      {active ? (
        <div className="mt-6 flex flex-col sm:flex-row gap-5 border-t border-hairline pt-5">
          {/* Mini archival cover */}
          <button
            type="button"
            onClick={() => onReadAtPage(active.slug, active.startPage)}
            aria-label={`Open ${active.book.title} at page ${active.startPage}`}
            className="hidden sm:flex h-36 w-24 shrink-0 flex-col justify-between rounded-r-md rounded-l-xs p-2.5 text-left shadow-sm transition-transform hover:-translate-y-0.5 cursor-pointer"
            style={{
              backgroundColor: active.book.spineColor,
              color: active.book.accentColor,
            }}
          >
            <span className="text-[9px] opacity-85">{active.language}</span>
            <p className="font-serif text-xs font-semibold leading-snug line-clamp-3">
              {active.book.originalTitle || active.book.title}
            </p>
            <span className="text-[9px] opacity-80 line-clamp-1">{active.book.author}</span>
          </button>

          <div className="min-w-0 flex-1 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs text-ink-muted tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-ink">
                  ~{active.estimatedMinutes} min est.
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {active.startPage === active.endPage
                    ? `Page ${active.startPage}`
                    : `Pages ${active.startPage}–${active.endPage}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{active.language}</span>
                <span aria-hidden="true">·</span>
                <span>{active.book.license}</span>
                {isSavedOffline && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-lapis font-medium">
                      <CloudOff className="h-3 w-3" aria-hidden="true" />
                      Saved offline
                    </span>
                  </>
                )}
              </p>

              <h3 className="mt-1.5 font-serif text-xl sm:text-2xl font-semibold text-ink leading-snug">
                {displayTitle}
              </h3>
              <p className="mt-0.5 text-sm font-medium text-ink">
                {displaySection}{' '}
                <span className="font-normal text-ink-muted">by {active.book.author}</span>
              </p>
              <p className="mt-2 text-xs sm:text-sm leading-relaxed text-ink-muted max-w-2xl">
                {displaySummary}
              </p>
              {active.language === 'Hindi' && (
                <p className="mt-1 text-xs text-ink-muted leading-relaxed max-w-2xl">
                  {active.summary}
                </p>
              )}
              <p className="mt-2 text-[11px] text-ink-muted tabular-nums">
                Based on ~{active.measuredWords.toLocaleString()} words inside this PDF section at ~{active.wpmBasis} words/min — actual reading pace varies.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onReadAtPage(active.slug, active.startPage)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Start reading (p. {active.startPage})</span>
              </button>

              {matches.length > 1 && (
                <button
                  type="button"
                  onClick={handlePickAnother}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-lapis transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Pick another ({(pickIndex % matches.length) + 1}/{matches.length})
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-6 border-t border-hairline pt-5 text-xs text-ink-muted">
          No matching legal short read for this selection yet.
        </p>
      )}
    </section>
  );
}
