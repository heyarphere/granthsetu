import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, X } from 'lucide-react';
import {
  SHELF_BOOKS,
  SHELF_FILTER_GROUPS,
  type ShelfBook,
  type ShelfFilterGroup,
} from '../lib/shelfBooks.ts';

interface MobileBookshelfProps {
  isDark: boolean;
  onSelectQuery: (query: string) => void;
}

const TRANSITION_MS = 400;
const TRANSITION_CURVE = [0.22, 1, 0.36, 1] as const;

function getSpineLayout(book: ShelfBook, index: number): { widthPx: number; heightPx: number } {
  const len = book.title.length;
  const baseHeights = [156, 170, 148, 164, 176, 152, 166];
  const baseH = book.height
    ? Math.round(134 + (book.height - 1.1) * 92)
    : baseHeights[index % baseHeights.length];

  if (len > 21) {
    return { widthPx: 66, heightPx: Math.max(baseH, 176) };
  }
  if (len > 14) {
    return { widthPx: 58, heightPx: Math.max(baseH, 164) };
  }
  return { widthPx: 52, heightPx: Math.max(baseH, 148) };
}

function detectWebglSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function detectLowEndDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency;
  return (typeof mem === 'number' && mem <= 4) || (typeof cores === 'number' && cores <= 4);
}

interface MobileShelfRowProps {
  books: ShelfBook[];
  selectedKey: string | null;
  onSelect: (key: string, book: ShelfBook) => void;
  use3d: boolean;
  reducedMotion: boolean;
  lowEnd: boolean;
  isDark: boolean;
  ariaLabel: string;
}

function MobileShelfRow({
  books,
  selectedKey,
  onSelect,
  use3d,
  reducedMotion,
  lowEnd,
  isDark,
  ariaLabel,
}: MobileShelfRowProps) {
  return (
    <div className="relative">
      <div
        role="region"
        aria-label={ariaLabel}
        className="no-scrollbar flex items-end gap-2 overflow-x-auto overflow-y-hidden px-2 pt-7 pb-1.5 snap-x snap-proximity touch-pan-x overscroll-x-contain"
        style={{
          WebkitOverflowScrolling: 'touch',
          perspective: use3d ? '800px' : undefined,
        }}
      >
        {books.map((book, idx) => {
          const key = `${book.title}::${book.author}`;
          const isSelected = selectedKey === key;
          const { widthPx, heightPx } = getSpineLayout(book, idx);
          const accent = book.accentColor || '#E8CC8C';

          const shadowStyle =
            !use3d || lowEnd
              ? 'none'
              : isSelected
                ? '0 14px 22px rgba(0,0,0,0.36)'
                : isDark
                  ? '0 4px 8px rgba(0,0,0,0.30)'
                  : '0 4px 8px rgba(28,25,23,0.20)';

          const transformStyle = reducedMotion
            ? isSelected
              ? 'translateY(-8px)'
              : 'none'
            : use3d
              ? isSelected
                ? 'translateY(-16px) translateZ(18px) rotateY(-24deg) scale(1.03)'
                : 'translateZ(0) rotateY(-4deg)'
              : isSelected
                ? 'translateY(-10px)'
                : 'none';

          return (
            <button
              key={key}
              type="button"
              data-testid="mobile-book-spine"
              aria-pressed={isSelected}
              aria-label={`${book.title} by ${book.author}${book.isAdult ? ' (18+)' : ''}`}
              onClick={() => onSelect(key, book)}
              className="relative flex shrink-0 snap-start flex-col items-center justify-between rounded-[4px] px-1 py-2 text-center select-none focus-visible:outline-2 focus-visible:outline-lapis"
              style={{
                width: `${widthPx}px`,
                minWidth: `${widthPx}px`,
                height: `${heightPx}px`,
                backgroundColor: book.spineColor,
                color: accent,
                boxShadow: shadowStyle,
                transform: transformStyle,
                transformOrigin: 'left center',
                transition: reducedMotion
                  ? 'none'
                  : `transform ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${TRANSITION_MS}ms ease`,
                borderRight: use3d ? '3px solid rgba(0,0,0,0.24)' : '1px solid rgba(0,0,0,0.2)',
                borderLeft: use3d ? '1px solid rgba(255,255,255,0.16)' : 'none',
                zIndex: isSelected ? 10 : 1,
                willChange: 'transform',
              }}
            >
              {/* Recessed top page-edge hint */}
              <span
                aria-hidden="true"
                className="w-full h-[3px] rounded-full opacity-75 shrink-0"
                style={{ backgroundColor: '#EAE3D2' }}
              />

              {/* Top gold foil band */}
              <span
                aria-hidden="true"
                className="mt-1 w-[78%] h-[2px] opacity-85 shrink-0"
                style={{ backgroundColor: accent }}
              />

              {/* Full readable wrapped spine title (NO ellipsis truncation) */}
              <span
                className="my-auto flex items-center justify-center py-1 font-serif text-[12px] font-semibold leading-[1.12] whitespace-normal break-words text-center"
                style={{
                  writingMode: 'vertical-rl',
                  transform: 'rotate(180deg)',
                  maxHeight: `${heightPx - 44}px`,
                  maxWidth: `${widthPx - 8}px`,
                  color: accent,
                }}
              >
                {book.title}
              </span>

              {/* Bottom gold foil band */}
              <span
                aria-hidden="true"
                className="w-[78%] h-[2px] opacity-85 shrink-0"
                style={{ backgroundColor: accent }}
              />
            </button>
          );
        })}
      </div>

      {/* Wooden shelf plank + subtle brass lip */}
      <div
        aria-hidden="true"
        className="mx-1 h-3 rounded-sm border-t border-[#C9A054]/70"
        style={{
          backgroundColor: isDark ? '#3B2C22' : '#6A4D38',
        }}
      />
    </div>
  );
}

export function MobileBookshelf({ isDark, onSelectQuery }: MobileBookshelfProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<ShelfFilterGroup>('All');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [inView, setInView] = useState(true);
  const [webglReady, setWebglReady] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [lowEnd, setLowEnd] = useState(false);

  useEffect(() => {
    setWebglReady(detectWebglSupport());
    setReducedMotion(detectReducedMotion());
    setLowEnd(detectLowEndDevice());

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onMqChange);

    // Pause 3D transforms when the mobile bookshelf scrolls off screen
    let observer: IntersectionObserver | null = null;
    if (rootRef.current && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          setInView(Boolean(entries[0]?.isIntersecting));
        },
        { threshold: 0.05 },
      );
      observer.observe(rootRef.current);
    }

    return () => {
      mq.removeEventListener('change', onMqChange);
      observer?.disconnect();
    };
  }, []);

  // Tapping outside the bookshelf or preview card slides the book back
  useEffect(() => {
    if (!selectedKey) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setSelectedKey(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [selectedKey]);

  const filteredBooks = useMemo(() => {
    if (filter === 'All') return SHELF_BOOKS;
    return SHELF_BOOKS.filter((book) => book.filterGroup === filter);
  }, [filter]);

  const { topRow, bottomRow } = useMemo(() => {
    if (filteredBooks.length <= 8) {
      return { topRow: filteredBooks, bottomRow: [] as ShelfBook[] };
    }
    const mid = Math.ceil(filteredBooks.length / 2);
    return {
      topRow: filteredBooks.slice(0, mid),
      bottomRow: filteredBooks.slice(mid),
    };
  }, [filteredBooks]);

  const selectedBook = useMemo(() => {
    if (!selectedKey) return null;
    return (
      filteredBooks.find((b) => `${b.title}::${b.author}` === selectedKey) ?? null
    );
  }, [filteredBooks, selectedKey]);

  const handleSelect = (key: string) => {
    setSelectedKey((prev) => (prev === key ? null : key));
  };

  const handleFilterChange = (group: ShelfFilterGroup) => {
    setFilter(group);
    setSelectedKey(null);
  };

  const use3d = webglReady && !reducedMotion && inView;

  return (
    <div ref={rootRef} className="w-full" data-testid="mobile-bookshelf">
      {/* Filter chips (min 44px touch target, hidden scrollbars, smooth swipe) */}
      <div
        role="tablist"
        aria-label="Filter bookshelf books"
        className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-3 touch-pan-x overscroll-x-contain"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {SHELF_FILTER_GROUPS.map((group) => {
          const active = filter === group;
          const count =
            group === 'All'
              ? SHELF_BOOKS.length
              : SHELF_BOOKS.filter((b) => b.filterGroup === group).length;

          return (
            <button
              key={group}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleFilterChange(group)}
              className={`min-h-[44px] px-4 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                  : 'bg-surface border border-hairline text-ink'
              }`}
            >
              {group === 'Dark Romance' ? 'Dark Romance (18+)' : group} ({count})
            </button>
          );
        })}
      </div>

      {/* Wooden bookshelf cabinet (flat 2D automatically when WebGL fails or reduced motion) */}
      <div className="rounded-xl border border-hairline bg-surface px-1 py-3">
        <MobileShelfRow
          books={topRow}
          selectedKey={selectedKey}
          onSelect={handleSelect}
          use3d={use3d}
          reducedMotion={reducedMotion}
          lowEnd={lowEnd}
          isDark={isDark}
          ariaLabel="Top bookshelf row — swipe sideways to browse books"
        />

        {bottomRow.length > 0 && (
          <div className="mt-2">
            <MobileShelfRow
              books={bottomRow}
              selectedKey={selectedKey}
              onSelect={handleSelect}
              use3d={use3d}
              reducedMotion={reducedMotion}
              lowEnd={lowEnd}
              isDark={isDark}
              ariaLabel="Bottom bookshelf row — swipe sideways to browse books"
            />
          </div>
        )}
      </div>

      {/* Helper line strictly BELOW the shelf — never overlapping books */}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span>Swipe sideways · Tap a book to turn its cover</span>
        <span className="tabular-nums shrink-0">{filteredBooks.length} books</span>
      </div>

      {/* Turned front-cover reveal + detail card (400ms smooth transition) */}
      <AnimatePresence mode="wait">
        {selectedBook && (
          <motion.div
            key={`${selectedBook.title}::${selectedBook.author}`}
            role="region"
            aria-label={`Selected book: ${selectedBook.title}`}
            data-testid="mobile-book-card"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: reducedMotion ? 0.01 : TRANSITION_MS / 1000, ease: TRANSITION_CURVE }}
            className="mt-4 rounded-xl border border-hairline bg-surface-elevated p-4"
            style={{ perspective: use3d ? '900px' : undefined }}
          >
            <div className="flex items-start gap-4">
              {/* Front cover that turns open from the spine edge (~400ms) */}
              <motion.div
                aria-hidden="true"
                initial={
                  reducedMotion
                    ? { opacity: 1 }
                    : use3d
                      ? { rotateY: -82, scale: 0.94, opacity: 0.65 }
                      : { scale: 0.94, opacity: 0.65 }
                }
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : use3d
                      ? { rotateY: 0, scale: 1, opacity: 1 }
                      : { scale: 1, opacity: 1 }
                }
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : use3d
                      ? { rotateY: -70, scale: 0.94, opacity: 0.4 }
                      : { scale: 0.94, opacity: 0.4 }
                }
                transition={{
                  duration: reducedMotion ? 0.01 : TRANSITION_MS / 1000,
                  ease: TRANSITION_CURVE,
                }}
                className="flex w-[88px] shrink-0 aspect-[2/3] flex-col justify-between rounded-[5px] p-2.5 text-center"
                style={{
                  backgroundColor: selectedBook.spineColor,
                  color: selectedBook.accentColor || '#E8CC8C',
                  transformOrigin: 'left center',
                  borderLeft: '4px solid rgba(0,0,0,0.28)',
                  boxShadow: lowEnd ? 'none' : '0 8px 18px rgba(0,0,0,0.24)',
                  willChange: 'transform',
                }}
              >
                <span
                  className="h-[1.5px] w-full opacity-75"
                  style={{ backgroundColor: selectedBook.accentColor || '#E8CC8C' }}
                />
                <span className="my-auto font-serif text-[12px] font-semibold leading-snug break-words">
                  {selectedBook.title}
                </span>
                <span className="text-[9px] leading-tight opacity-85 break-words">
                  {selectedBook.author}
                </span>
              </motion.div>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-ink-muted">
                      {selectedBook.language} · {selectedBook.filterGroup}
                      {selectedBook.isAdult ? ' · 18+' : ''}
                    </p>
                    <h3 className="mt-1 font-serif text-xl font-semibold text-ink leading-snug">
                      {selectedBook.title}
                    </h3>
                    <p className="mt-0.5 text-sm text-ink-muted">{selectedBook.author}</p>
                    {selectedBook.note && (
                      <p className="mt-1.5 text-xs text-ink-muted">{selectedBook.note}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedKey(null)}
                    aria-label="Close book preview"
                    className="flex h-11 w-11 -mt-2 -mr-2 shrink-0 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {selectedBook.isAdult && selectedBook.contentWarning && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-hairline bg-surface px-3 py-2.5 text-xs text-ink-muted">
                <AlertTriangle className="h-4 w-4 shrink-0 text-bronze mt-0.5" aria-hidden="true" />
                <p>
                  <strong className="text-ink font-semibold">18+ Content Warning:</strong>{' '}
                  {selectedBook.contentWarning}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                onSelectQuery(
                  selectedBook.query || `${selectedBook.title} ${selectedBook.author}`,
                )
              }
              className="mt-4 inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg bg-lapis px-4 py-2.5 text-sm font-medium text-white dark:text-[#0E0D0B] transition-colors hover:bg-lapis-hover cursor-pointer"
            >
              <span>Find this book</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
