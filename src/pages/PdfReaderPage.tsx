import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PageFlip } from 'page-flip';
import {
  AlertCircle,
  ArrowLeft,
  BookA,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Highlighter,
  Info,
  Languages,
  Maximize2,
  Minimize2,
  Moon,
  Pencil,
  RotateCcw,
  ScrollText,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { OfflineBookButton } from '../components/OfflineBookButton.tsx';
import { PageTranslatePopover } from '../components/PageTranslatePopover.tsx';
import { WordLookupPopover } from '../components/WordLookupPopover.tsx';
import { readOfflinePdfBytes } from '../lib/offlineBooks.ts';
import { findPdfBookBySlug } from '../lib/pdfLibrary.ts';
import { PDF_WORKER_URL, warmPdfWorker } from '../lib/pdfWorkerWarm.ts';
import {
  HIGHLIGHT_COLOR_MAP,
  HIGHLIGHT_COLORS,
  type HighlightColor,
  type HighlightRect,
  type ReaderHighlight,
  type ReaderMode,
  computeProgressPercent,
  createHighlightObject,
  formatHighlightsForCopy,
  loadReaderState,
  saveReaderState,
} from '../lib/readerProgress.ts';
import type { PdfBookRecord } from '../lib/types.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;

interface PendingSelection {
  page: number;
  quote: string;
  rects: HighlightRect[];
}

interface PdfReaderPageProps {
  slug: string;
  startPage?: number;
  onBack: () => void;
  onGoLibrary: () => void;
}

const PREFETCH_BEFORE = 2;
const PREFETCH_AFTER = 3;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function computeIsSpread(width: number, height: number): boolean {
  // Phone: always single page. Tablet/laptop: 2 pages in landscape, 1 in portrait.
  return width >= 768 && width >= height;
}

const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}'’-]/u;

function extractWordAtPoint(
  clientX: number,
  clientY: number,
): { word: string; context?: string } | null {
  if (typeof document === 'undefined') return null;

  let node: Node | null = null;
  let offset = 0;

  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };

  if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (!pos) return null;
    node = pos.offsetNode;
    offset = pos.offset;
  } else if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (!range) return null;
    node = range.startContainer;
    offset = range.startOffset;
  } else {
    return null;
  }

  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent ?? '';
  if (!text.trim()) return null;

  let idx = Math.min(Math.max(0, offset), text.length - 1);
  if (!WORD_CHAR_RE.test(text[idx]) && idx > 0 && WORD_CHAR_RE.test(text[idx - 1])) {
    idx -= 1;
  }
  if (!WORD_CHAR_RE.test(text[idx])) return null;

  let start = idx;
  let end = idx + 1;
  while (start > 0 && WORD_CHAR_RE.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD_CHAR_RE.test(text[end])) end += 1;

  const rawWord = text.slice(start, end).replace(/^['’-]+|['’-]+$/g, '').trim();
  if (!rawWord || rawWord.length > 64 || !/[\p{L}\p{N}]/u.test(rawWord)) return null;

  // Gather short surrounding context from neighboring text spans in the page layer
  const parentLine = node.parentElement?.parentElement;
  const rawContext = (parentLine?.textContent ?? text).replace(/\s+/g, ' ').trim();
  const context = rawContext.length > 240 ? rawContext.slice(0, 240) : rawContext;

  return { word: rawWord, context: context || undefined };
}

function useViewportMetrics() {
  const [size, setSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  return size;
}

export function PdfReaderPage({ slug, startPage, onBack, onGoLibrary }: PdfReaderPageProps) {
  const book: PdfBookRecord | undefined = useMemo(() => findPdfBookBySlug(slug), [slug]);
  const viewport = useViewportMetrics();
  const isSpread = computeIsSpread(viewport.width, viewport.height);

  const initialStored = useMemo(() => loadReaderState(slug), [slug]);
  const resolvedInitialPage =
    typeof startPage === 'number' && Number.isFinite(startPage) && startPage >= 1
      ? Math.floor(startPage)
      : initialStored.lastPage || 1;
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [mode, setMode] = useState<ReaderMode>(() =>
    prefersReducedMotion() ? 'scroll' : initialStored.mode ?? 'flip',
  );
  const [darkReading, setDarkReading] = useState<boolean>(() =>
    typeof initialStored.darkReading === 'boolean'
      ? initialStored.darkReading
      : typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  const [zoom, setZoom] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageRatio, setPageRatio] = useState(0.68); // width / height fallback
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [currentPage, setCurrentPage] = useState(resolvedInitialPage);
  const [jumpValue, setJumpValue] = useState(String(resolvedInitialPage));
  const [bookmarks, setBookmarks] = useState<number[]>(initialStored.bookmarks);
  const [highlights, setHighlights] = useState<ReaderHighlight[]>(initialStored.highlights);
  const [resumedNotice, setResumedNotice] = useState<number | null>(
    startPage ? null : initialStored.lastPage > 1 ? initialStored.lastPage : null,
  );
  const [drawer, setDrawer] = useState<'saved' | 'info' | null>(null);
  const [savedTab, setSavedTab] = useState<'bookmarks' | 'highlights'>('bookmarks');
  const [coverOpened, setCoverOpened] = useState(false);

  // Private highlight creation/editing state
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [selectionColor, setSelectionColor] = useState<HighlightColor>('amber');
  const [selectionNote, setSelectionNote] = useState('');
  const [showManualHighlight, setShowManualHighlight] = useState(false);
  const [manualQuote, setManualQuote] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualColor, setManualColor] = useState<HighlightColor>('amber');
  const [editingHighlightId, setEditingHighlightId] = useState<string | null>(null);
  const [editQuote, setEditQuote] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editColor, setEditColor] = useState<HighlightColor>('amber');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [wordLookup, setWordLookup] = useState<{ word: string; context?: string } | null>(null);
  const [showPageTranslate, setShowPageTranslate] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const flipHostRef = useRef<HTMLDivElement | null>(null);
  const pageFlipRef = useRef<PageFlip | null>(null);
  const flipCanvasMapRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const scrollCanvasMapRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const scrollTextLayerMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const textLayerTaskRef = useRef<Map<number, pdfjsLib.TextLayer>>(new Map());
  const renderedTextMetaRef = useRef<Map<number, string>>(new Map());
  const renderTaskRef = useRef<Map<number, pdfjsLib.RenderTask>>(new Map());
  const renderedMetaRef = useRef<Map<number, string>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollPageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const selectionBarRef = useRef<HTMLDivElement | null>(null);
  const initialPageRef = useRef<number>(resolvedInitialPage);

  // Respect system reduced-motion updates live
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => {
      setReducedMotion(e.matches);
      if (e.matches) setMode('scroll');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Track fullscreen changes cleanly
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Persist reading state (progress, resume page, bookmarks, highlights, dark reading, mode)
  useEffect(() => {
    if (!book) return;
    const total = numPages > 0 ? numPages : initialStored.totalPages ?? book.pageCount;
    saveReaderState(slug, {
      lastPage: currentPage,
      totalPages: total,
      updatedAt: Date.now(),
      bookmarks,
      highlights,
      darkReading,
      mode: reducedMotion ? undefined : mode,
    });
  }, [
    book,
    slug,
    currentPage,
    numPages,
    initialStored.totalPages,
    bookmarks,
    highlights,
    darkReading,
    mode,
    reducedMotion,
  ]);

  useEffect(() => {
    setJumpValue(String(currentPage));
  }, [currentPage]);

  // Load PDF document with PDF.js
  useEffect(() => {
    if (!book) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);
    setCoverOpened(false);
    renderedMetaRef.current.clear();

    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    const startLoading = async () => {
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      const uncontrolled =
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        !navigator.serviceWorker.controller;

      let cachedBytes: Uint8Array | null = null;
      if (offline || uncontrolled) {
        cachedBytes = await readOfflinePdfBytes(book);
      }
      if (cancelled) return;

      if (offline && !cachedBytes) {
        setError(
          'You are offline and this book has not been saved for offline reading yet. Reconnect once and tap "Save offline" in the Free Library.',
        );
        setLoading(false);
        return;
      }

      const loadingTask = cachedBytes
        ? pdfjsLib.getDocument({ data: cachedBytes })
        : pdfjsLib.getDocument({
            url: book.pdfUrl,
            rangeChunkSize: 65536,
            disableAutoFetch: true,
            disableStream: false,
          });
      activeTask = loadingTask;

      try {
        const doc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        try {
          const firstPage = await doc.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (!cancelled && vp.width > 0 && vp.height > 0) {
            setPageRatio(vp.width / vp.height);
          }
        } catch {
          // Keep default portrait aspect ratio
        }
        if (cancelled) return;
        const safeResume = Math.min(Math.max(1, initialPageRef.current), doc.numPages);
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(safeResume);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        // Network dropped mid-open: retry from Cache API if this legal book was saved offline
        if (!cachedBytes) {
          const fallbackBytes = await readOfflinePdfBytes(book);
          if (cancelled) return;
          if (fallbackBytes) {
            try {
              const fbTask = pdfjsLib.getDocument({ data: fallbackBytes });
              activeTask = fbTask;
              const fbDoc = await fbTask.promise;
              if (cancelled) {
                void fbTask.destroy();
                return;
              }
              const safeResume = Math.min(Math.max(1, initialPageRef.current), fbDoc.numPages);
              setPdfDoc(fbDoc);
              setNumPages(fbDoc.numPages);
              setCurrentPage(safeResume);
              setLoading(false);
              return;
            } catch {
              // Fall through to honest error state
            }
          }
        }
        console.warn('[pdf-reader] Failed to load PDF:', err);
        setError(
          typeof navigator !== 'undefined' && !navigator.onLine
            ? 'You are offline and this PDF is not saved on your device yet. Reconnect once to read or save it offline.'
            : 'Could not load this PDF inside the reader. You can retry or download it directly.',
        );
        setLoading(false);
      }
    };

    void startLoading();

    return () => {
      cancelled = true;
      if (activeTask) {
        void activeTask.destroy();
      }
      for (const task of renderTaskRef.current.values()) {
        try {
          task.cancel();
        } catch {
          // Ignore already completed render tasks
        }
      }
      for (const tl of textLayerTaskRef.current.values()) {
        try {
          tl.cancel();
        } catch {
          // Ignore already completed text layer tasks
        }
      }
      renderTaskRef.current.clear();
      textLayerTaskRef.current.clear();
      renderedMetaRef.current.clear();
      renderedTextMetaRef.current.clear();
    };
  }, [book, reloadNonce]);

  // Compute crisp target page dimensions that fit the current viewport comfortably
  const pageSize = useMemo(() => {
    const availW = Math.max(260, viewport.width - (isSpread ? 88 : 32));
    const availH = Math.max(320, viewport.height - 148);
    const maxSingleW = isSpread ? availW / 2 : availW;
    let h = availH;
    let w = h * pageRatio;
    if (w > maxSingleW) {
      w = maxSingleW;
      h = w / pageRatio;
    }
    return {
      width: Math.max(220, Math.round(w)),
      height: Math.max(300, Math.round(h)),
    };
  }, [viewport.width, viewport.height, isSpread, pageRatio]);

  // Render a sliding window of nearby PDF pages and clear far canvases to save memory
  const renderWindow = useCallback(
    async (centerPage: number) => {
      if (!pdfDoc || numPages === 0) return;

      const minPage = Math.max(1, centerPage - PREFETCH_BEFORE);
      const maxPage = Math.min(numPages, centerPage + PREFETCH_AFTER);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetCssWidth =
        mode === 'scroll'
          ? Math.min(Math.round(pageSize.width * zoom), Math.max(260, viewport.width - 24))
          : Math.round(pageSize.width * Math.min(zoom, 2.2));
      const renderKey = `${targetCssWidth}x${dpr}`;
      const textRenderKey = `${targetCssWidth}`;

      const activeCanvasMap =
        mode === 'flip' ? flipCanvasMapRef.current : scrollCanvasMapRef.current;

      // Release canvases far away from the current reading window
      for (const [pageNum, canvas] of activeCanvasMap.entries()) {
        if (pageNum < minPage - 1 || pageNum > maxPage + 1) {
          const running = renderTaskRef.current.get(pageNum);
          if (running) {
            try {
              running.cancel();
            } catch {
              // ignore
            }
            renderTaskRef.current.delete(pageNum);
          }
          const runningTl = textLayerTaskRef.current.get(pageNum);
          if (runningTl) {
            try {
              runningTl.cancel();
            } catch {
              // ignore
            }
            textLayerTaskRef.current.delete(pageNum);
          }
          if (canvas.width !== 0 || canvas.height !== 0) {
            canvas.width = 0;
            canvas.height = 0;
          }
          const tlEl = scrollTextLayerMapRef.current.get(pageNum);
          if (tlEl) tlEl.innerHTML = '';
          renderedMetaRef.current.delete(pageNum);
          renderedTextMetaRef.current.delete(pageNum);
        }
      }

      // Render active spread first, then adjacent buffer pages
      const order: number[] = [];
      for (let p = minPage; p <= maxPage; p++) order.push(p);
      order.sort((a, b) => Math.abs(a - centerPage) - Math.abs(b - centerPage));

      for (const pageNum of order) {
        const canvas = activeCanvasMap.get(pageNum);
        if (!canvas) continue;
        const needCanvas = renderedMetaRef.current.get(pageNum) !== renderKey;
        const tlEl = mode === 'scroll' ? scrollTextLayerMapRef.current.get(pageNum) : undefined;
        const needText = Boolean(tlEl && renderedTextMetaRef.current.get(pageNum) !== textRenderKey);
        if (!needCanvas && !needText) continue;

        try {
          const page = await pdfDoc.getPage(pageNum);
          const unscaled = page.getViewport({ scale: 1 });

          if (needCanvas) {
            const existingTask = renderTaskRef.current.get(pageNum);
            if (existingTask) {
              try {
                existingTask.cancel();
              } catch {
                // ignore
              }
            }
            const scale = (targetCssWidth / unscaled.width) * dpr;
            const vp = page.getViewport({ scale });
            const ctx = canvas.getContext('2d');
            if (ctx) {
              canvas.width = Math.max(1, Math.floor(vp.width));
              canvas.height = Math.max(1, Math.floor(vp.height));

              const task = page.render({ canvasContext: ctx, viewport: vp, canvas });
              renderTaskRef.current.set(pageNum, task);
              await task.promise;
              renderTaskRef.current.delete(pageNum);
              renderedMetaRef.current.set(pageNum, renderKey);
            }
          }

          if (needText && tlEl) {
            const prevTl = textLayerTaskRef.current.get(pageNum);
            if (prevTl) {
              try {
                prevTl.cancel();
              } catch {
                // ignore
              }
            }
            const cssScale = targetCssWidth / unscaled.width;
            const textVp = page.getViewport({ scale: cssScale });
            tlEl.innerHTML = '';
            tlEl.style.setProperty('--total-scale-factor', String(cssScale));
            const textContent = await page.getTextContent();
            const textLayer = new pdfjsLib.TextLayer({
              textContentSource: textContent,
              container: tlEl,
              viewport: textVp,
            });
            textLayerTaskRef.current.set(pageNum, textLayer);
            await textLayer.render();
            textLayerTaskRef.current.delete(pageNum);
            renderedTextMetaRef.current.set(pageNum, textRenderKey);
          }
        } catch (err) {
          renderTaskRef.current.delete(pageNum);
          textLayerTaskRef.current.delete(pageNum);
          if (err && typeof err === 'object' && 'name' in err && err.name === 'RenderingCancelledException') {
            continue;
          }
        }
      }
    },
    [pdfDoc, numPages, pageSize.width, zoom, mode, viewport.width],
  );

  // Build PageFlip book DOM when in flip mode
  useEffect(() => {
    if (mode !== 'flip' || !pdfDoc || numPages === 0 || !flipHostRef.current) {
      if (pageFlipRef.current) {
        try {
          pageFlipRef.current.destroy();
        } catch {
          // ignore
        }
        pageFlipRef.current = null;
      }
      return;
    }

    const host = flipHostRef.current;
    host.innerHTML = '';
    flipCanvasMapRef.current.clear();
    renderedMetaRef.current.clear();

    const bookEl = document.createElement('div');
    const pageEls: HTMLElement[] = [];

    for (let p = 1; p <= numPages; p++) {
      const pageEl = document.createElement('div');
      pageEl.className = 'gs-flip-page';
      pageEl.style.width = `${pageSize.width}px`;
      pageEl.style.height = `${pageSize.height}px`;
      pageEl.style.backgroundColor = '#FCFBF8';
      pageEl.style.overflow = 'hidden';
      pageEl.style.position = 'relative';
      pageEl.style.display = 'flex';
      pageEl.style.alignItems = 'center';
      pageEl.style.justifyContent = 'center';

      // Front and back covers use hard density for realistic hardcover opening
      if (p === 1 || p === numPages) {
        pageEl.setAttribute('data-density', 'hard');
      }

      const canvas = document.createElement('canvas');
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.objectFit = 'contain';
      canvas.style.display = 'block';
      pageEl.appendChild(canvas);

      const pageTag = document.createElement('span');
      pageTag.textContent = String(p);
      pageTag.style.position = 'absolute';
      pageTag.style.bottom = '6px';
      pageTag.style.right = '10px';
      pageTag.style.fontSize = '10px';
      pageTag.style.opacity = '0.38';
      pageTag.style.color = '#1C1917';
      pageTag.style.pointerEvents = 'none';
      pageEl.appendChild(pageTag);

      flipCanvasMapRef.current.set(p, canvas);
      pageEls.push(pageEl);
      bookEl.appendChild(pageEl);
    }

    host.appendChild(bookEl);

    const startIndex = Math.max(0, Math.min(numPages - 1, currentPage - 1));
    const pageFlip = new PageFlip(bookEl, {
      width: pageSize.width,
      height: pageSize.height,
      size: 'fixed',
      usePortrait: !isSpread,
      showCover: true,
      startPage: startIndex,
      maxShadowOpacity: 0.45,
      drawShadow: true,
      flippingTime: 650,
      mobileScrollSupport: false,
      swipeDistance: 24,
      clickEventForward: true,
      useMouseEvents: true,
      autoSize: false,
    });

    pageFlip.on('flip', (evt) => {
      const nextPage = Number(evt.data) + 1;
      setCurrentPage(nextPage);
    });

    pageFlip.loadFromHTML(pageEls);
    pageFlipRef.current = pageFlip;
    void renderWindow(startIndex + 1);

    // Subtle cover-opening animation when opening fresh at page 1 (if not reduced motion)
    let openTimer: number | undefined;
    if (startIndex === 0 && !coverOpened && !reducedMotion && numPages > 1) {
      openTimer = window.setTimeout(() => {
        setCoverOpened(true);
        if (isSpread && pageFlip.getCurrentPageIndex() === 0) {
          try {
            pageFlip.flipNext('top');
          } catch {
            // ignore
          }
        }
      }, 650);
    }

    return () => {
      if (openTimer) window.clearTimeout(openTimer);
      flipCanvasMapRef.current.clear();
      try {
        pageFlip.destroy();
      } catch {
        // ignore
      }
      pageFlipRef.current = null;
      host.innerHTML = '';
    };
    // Rebuild flipbook only when structural mode, document, or viewport orientation/size changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pdfDoc, numPages, pageSize.width, pageSize.height, isSpread]);

  // Trigger nearby-page render whenever current page or zoom changes
  useEffect(() => {
    if (!pdfDoc || numPages === 0) return;
    void renderWindow(currentPage);
  }, [pdfDoc, numPages, currentPage, zoom, renderWindow]);

  // Scroll mode: observe visible page so currentPage stays in sync and nearby pages render lazily
  useEffect(() => {
    if (mode !== 'scroll' || !pdfDoc || numPages === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    renderedMetaRef.current.clear();
    renderedTextMetaRef.current.clear();
    void renderWindow(currentPage);

    const targetEl = scrollPageRefs.current.get(currentPage);
    if (targetEl) {
      targetEl.scrollIntoView({ block: 'start', behavior: 'auto' });
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const p = Number(visible[0].target.getAttribute('data-page'));
          if (Number.isFinite(p) && p >= 1) {
            setCurrentPage(p);
          }
        }
      },
      { root: container, threshold: [0.25, 0.5, 0.75] },
    );

    for (const el of scrollPageRefs.current.values()) {
      observer.observe(el);
    }

    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pdfDoc, numPages]);

  // Capture text selections in Simple scroll mode for one-tap private highlighting
  useEffect(() => {
    if (mode !== 'scroll' || loading || error) {
      setPendingSelection(null);
      return;
    }

    let timer: number | undefined;
    const handleSelectionChange = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          selectionBarRef.current &&
          selectionBarRef.current.contains(activeEl)
        ) {
          return;
        }
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

        const quote = sel.toString().replace(/\s+/g, ' ').trim();
        if (quote.length < 2) return;

        const range = sel.getRangeAt(0);
        const startNode =
          range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement;
        const pageEl = startNode?.closest('[data-page]') as HTMLElement | null;
        if (!pageEl || !scrollContainerRef.current?.contains(pageEl)) return;

        const pageNum = Number(pageEl.getAttribute('data-page'));
        if (!Number.isFinite(pageNum) || pageNum < 1) return;

        const pageBounds = pageEl.getBoundingClientRect();
        if (pageBounds.width <= 0 || pageBounds.height <= 0) return;

        const rawRects = Array.from(range.getClientRects());
        const rects: HighlightRect[] = [];
        for (const r of rawRects) {
          if (r.width < 2 || r.height < 2) continue;
          const x = Math.max(0, Math.min(1, (r.left - pageBounds.left) / pageBounds.width));
          const y = Math.max(0, Math.min(1, (r.top - pageBounds.top) / pageBounds.height));
          const w = Math.max(0, Math.min(1 - x, r.width / pageBounds.width));
          const h = Math.max(0, Math.min(1 - y, r.height / pageBounds.height));
          if (w < 0.002 || h < 0.002) continue;
          const dup = rects.some(
            (prev) =>
              Math.abs(prev.x - x) < 0.004 &&
              Math.abs(prev.y - y) < 0.004 &&
              Math.abs(prev.w - w) < 0.008,
          );
          if (!dup) rects.push({ x, y, w, h });
          if (rects.length >= 40) break;
        }

        setPendingSelection({ page: pageNum, quote: quote.slice(0, 600), rects });
      }, 120);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [mode, loading, error]);

  const goToPage = useCallback(
    (target: number) => {
      if (numPages === 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.floor(target)));
      setCurrentPage(clamped);
      setResumedNotice(null);

      if (mode === 'flip' && pageFlipRef.current) {
        try {
          pageFlipRef.current.turnToPage(clamped - 1);
        } catch {
          // ignore
        }
      } else if (mode === 'scroll') {
        const el = scrollPageRefs.current.get(clamped);
        el?.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    },
    [mode, numPages, reducedMotion],
  );

  const handlePrev = useCallback(() => {
    if (mode === 'flip' && pageFlipRef.current) {
      try {
        pageFlipRef.current.flipPrev('top');
        return;
      } catch {
        // fallback below
      }
    }
    goToPage(currentPage - (isSpread && mode === 'flip' ? 2 : 1));
  }, [mode, currentPage, isSpread, goToPage]);

  const handleNext = useCallback(() => {
    if (mode === 'flip' && pageFlipRef.current) {
      try {
        pageFlipRef.current.flipNext('top');
        return;
      } catch {
        // fallback below
      }
    }
    goToPage(currentPage + (isSpread && mode === 'flip' ? 2 : 1));
  }, [mode, currentPage, isSpread, goToPage]);

  // Keyboard navigation: arrows, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') target.blur();
        return;
      }
      if (e.key === 'Escape' && showPageTranslate) {
        setShowPageTranslate(false);
      } else if (e.key === 'Escape' && wordLookup) {
        setWordLookup(null);
      } else if (e.key === 'Escape' && drawer) {
        setDrawer(null);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer, wordLookup, showPageTranslate, handlePrev, handleNext]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted browsers/iframes
    }
  };

  const toggleBookmark = () => {
    setBookmarks((prev) =>
      prev.includes(currentPage)
        ? prev.filter((p) => p !== currentPage)
        : [...prev, currentPage].sort((a, b) => a - b),
    );
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(jumpValue);
    if (Number.isFinite(num) && num >= 1) {
      goToPage(num);
    } else {
      setJumpValue(String(currentPage));
    }
  };

  const openHighlightsPanel = (openForm = false) => {
    setSavedTab('highlights');
    setDrawer('saved');
    if (openForm) {
      setShowManualHighlight(true);
      setEditingHighlightId(null);
    }
  };

  const handleSaveSelectionHighlight = () => {
    if (!pendingSelection) return;
    const item = createHighlightObject({
      page: pendingSelection.page,
      quote: pendingSelection.quote,
      note: selectionNote,
      color: selectionColor,
      rects: pendingSelection.rects,
    });
    if (item) {
      setHighlights((prev) =>
        [...prev, item].sort((a, b) => (a.page !== b.page ? a.page - b.page : a.createdAt - b.createdAt)),
      );
    }
    setPendingSelection(null);
    setSelectionNote('');
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
  };

  const handleSaveManualHighlight = (e: React.FormEvent) => {
    e.preventDefault();
    const item = createHighlightObject({
      page: currentPage,
      quote: manualQuote,
      note: manualNote,
      color: manualColor,
    });
    if (!item) return;
    setHighlights((prev) =>
      [...prev, item].sort((a, b) => (a.page !== b.page ? a.page - b.page : a.createdAt - b.createdAt)),
    );
    setManualQuote('');
    setManualNote('');
    setShowManualHighlight(false);
  };

  const startEditHighlight = (h: ReaderHighlight) => {
    setEditingHighlightId(h.id);
    setEditQuote(h.quote);
    setEditNote(h.note ?? '');
    setEditColor(h.color);
    setShowManualHighlight(false);
  };

  const handleUpdateHighlight = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHighlightId) return;
    const cleanedQuote = editQuote.trim().slice(0, 600);
    if (!cleanedQuote) return;
    const cleanedNote = editNote.trim().slice(0, 500) || undefined;
    setHighlights((prev) =>
      prev.map((h) =>
        h.id === editingHighlightId
          ? { ...h, quote: cleanedQuote, note: cleanedNote, color: editColor }
          : h,
      ),
    );
    setEditingHighlightId(null);
  };

  const handleCopyText = async (text: string, marker: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(marker);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === marker ? null : prev));
      }, 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const isBookmarked = bookmarks.includes(currentPage);
  const progressPct = computeProgressPercent(currentPage, numPages || book?.pageCount);
  const highlightsByPage = useMemo(() => {
    const map = new Map<number, ReaderHighlight[]>();
    for (const h of highlights) {
      if (!h.rects || h.rects.length === 0) continue;
      const list = map.get(h.page) ?? [];
      list.push(h);
      map.set(h.page, list);
    }
    return map;
  }, [highlights]);
  const totalSavedCount = bookmarks.length + highlights.length;

  if (!book) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <AlertCircle className="mx-auto h-7 w-7 text-bronze" />
        <h1 className="mt-4 font-serif text-2xl font-semibold text-ink">
          PDF book not found
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Only verified public-domain books listed in our Free Library can be opened in the built-in reader.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onGoLibrary}
            className="min-h-[44px] rounded-md bg-lapis px-5 py-2.5 text-sm font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
          >
            Browse Free Library
          </button>
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] rounded-md border border-hairline bg-surface-elevated px-5 py-2.5 text-sm font-medium text-ink hover:bg-surface cursor-pointer"
          >
            Go back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-50 flex flex-col ${
        darkReading ? 'bg-[#12100E] text-[#EDE7DC]' : 'bg-[#EAE4D9] text-[#1C1917]'
      }`}
    >
      {/* Slim Top Reader Bar */}
      <header
        className={`relative flex h-14 shrink-0 items-center justify-between gap-2 border-b px-2 sm:px-4 ${
          darkReading
            ? 'border-[#2D2822] bg-[#191613]/95'
            : 'border-[#D4CBBC] bg-[#F7F4EE]/95'
        } backdrop-blur-sm`}
      >
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Close reader"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              darkReading ? 'hover:bg-[#2B251F]' : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-serif text-sm sm:text-base font-semibold leading-tight">
              {book.originalTitle ? `${book.title} (${book.originalTitle})` : book.title}
            </h1>
            <p className={`truncate text-[11px] leading-tight ${darkReading ? 'text-[#A99F92]' : 'text-[#5C564E]'}`}>
              {book.author} · {book.license}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {/* Flip vs Simple scroll */}
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'flip' ? 'scroll' : 'flip'))}
            title={mode === 'flip' ? 'Switch to simple scroll' : 'Switch to page-flip mode'}
            aria-label={mode === 'flip' ? 'Switch to simple scroll' : 'Switch to page-flip mode'}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              darkReading ? 'hover:bg-[#2B251F]' : 'hover:bg-[#E7E0D3]'
            }`}
          >
            {mode === 'flip' ? (
              <>
                <ScrollText className="h-4 w-4" />
                <span className="hidden md:inline">Simple scroll</span>
              </>
            ) : (
              <>
                <BookOpen className="h-4 w-4" />
                <span className="hidden md:inline">Page flip</span>
              </>
            )}
          </button>

          {/* Dark reading mode */}
          <button
            type="button"
            onClick={() => setDarkReading((d) => !d)}
            aria-label={darkReading ? 'Light reading mode' : 'Dark reading mode'}
            title={darkReading ? 'Light reading mode' : 'Dark reading mode'}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              darkReading ? 'hover:bg-[#2B251F]' : 'hover:bg-[#E7E0D3]'
            }`}
          >
            {darkReading ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Bookmark toggle */}
          <button
            type="button"
            onClick={toggleBookmark}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              isBookmarked
                ? darkReading
                  ? 'text-[#E5B46A]'
                  : 'text-[#1E3A8A]'
                : darkReading
                  ? 'hover:bg-[#2B251F]'
                  : 'hover:bg-[#E7E0D3]'
            }`}
          >
            {isBookmarked ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          </button>

          {/* Word meaning lookup (70 languages) */}
          <button
            type="button"
            onClick={() => {
              setShowPageTranslate(false);
              setWordLookup((prev) => (prev ? null : { word: '' }));
            }}
            aria-label="Look up word meaning"
            title="Look up word meaning (70 languages)"
            className={`hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              wordLookup
                ? darkReading
                  ? 'bg-[#2B251F]'
                  : 'bg-[#E1D9C9]'
                : darkReading
                  ? 'hover:bg-[#2B251F]'
                  : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <BookA className="h-4 w-4" />
          </button>

          {/* Translate current page (English, Hindi, German, Japanese) */}
          <button
            type="button"
            onClick={() => {
              setWordLookup(null);
              setShowPageTranslate((prev) => !prev);
            }}
            disabled={!pdfDoc || loading}
            aria-label="Translate current page"
            aria-pressed={showPageTranslate}
            title="Translate current page (English, Hindi, German, Japanese)"
            className={`hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer disabled:opacity-40 ${
              showPageTranslate
                ? darkReading
                  ? 'bg-[#2B251F] text-[#E5B46A]'
                  : 'bg-[#E1D9C9] text-[#1E3A8A]'
                : darkReading
                  ? 'hover:bg-[#2B251F]'
                  : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <Languages className="h-4 w-4" />
          </button>

          {/* Add private highlight (visible sm+; phones open via Saved button in footer) */}
          <button
            type="button"
            onClick={() => openHighlightsPanel(true)}
            aria-label="Add private highlight"
            title="Add private highlight"
            className={`hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              drawer === 'saved' && savedTab === 'highlights'
                ? darkReading
                  ? 'bg-[#2B251F]'
                  : 'bg-[#E1D9C9]'
                : darkReading
                  ? 'hover:bg-[#2B251F]'
                  : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <Highlighter className="h-4 w-4" />
          </button>

          {/* Saved (Bookmarks & Highlights) drawer trigger */}
          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'saved' ? null : 'saved'))}
            aria-label="Open saved bookmarks and highlights"
            title="Bookmarks & private highlights"
            className={`hidden sm:inline-flex min-h-[44px] items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer tabular-nums ${
              drawer === 'saved'
                ? darkReading
                  ? 'bg-[#2B251F]'
                  : 'bg-[#E1D9C9]'
                : darkReading
                  ? 'hover:bg-[#2B251F]'
                  : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <span>Saved ({totalSavedCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'info' ? null : 'info'))}
            aria-label="Book license and source info"
            title="License & source info"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              drawer === 'info'
                ? darkReading
                  ? 'bg-[#2B251F]'
                  : 'bg-[#E1D9C9]'
                : darkReading
                  ? 'hover:bg-[#2B251F]'
                  : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <Info className="h-4 w-4" />
          </button>

          <a
            href={book.pdfUrl}
            download={book.fileName}
            aria-label="Download PDF"
            title={`Download PDF (${book.fileSizeLabel})`}
            className={`hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors ${
              darkReading ? 'hover:bg-[#2B251F]' : 'hover:bg-[#E7E0D3]'
            }`}
          >
            <Download className="h-4 w-4" />
          </a>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            className={`hidden md:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md transition-colors cursor-pointer ${
              darkReading ? 'hover:bg-[#2B251F]' : 'hover:bg-[#E7E0D3]'
            }`}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Slim live reading progress bar along bottom edge of top bar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-current/10"
        >
          <div
            className={`h-full transition-[width] duration-200 ${
              darkReading ? 'bg-[#E5B46A]' : 'bg-[#1E3A8A]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Subtle Resume Notice */}
      {resumedNotice !== null && !loading && !error && (
        <div
          className={`flex shrink-0 items-center justify-center gap-3 border-b px-4 py-1.5 text-xs ${
            darkReading
              ? 'border-[#2D2822] bg-[#1E1A16] text-[#D8D0C3]'
              : 'border-[#D4CBBC] bg-[#F1ECE2] text-[#4A443D]'
          }`}
        >
          <span className="tabular-nums">Resumed at page {resumedNotice}</span>
          <button
            type="button"
            onClick={() => goToPage(1)}
            className="underline underline-offset-2 font-medium cursor-pointer"
          >
            Start from cover
          </button>
          <button
            type="button"
            onClick={() => setResumedNotice(null)}
            aria-label="Dismiss notice"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Reading Canvas */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {loading && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
            <div
              className={`h-64 w-44 animate-pulse rounded-md border ${
                darkReading ? 'border-[#2D2822] bg-[#1D1915]' : 'border-[#D4CBBC] bg-[#F7F4EE]'
              }`}
            />
            <p className="text-sm opacity-75">Opening {book.title}…</p>
          </div>
        )}

        {error && !loading && (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <AlertCircle className="h-7 w-7 text-bronze" />
            <h2 className="mt-3 font-serif text-xl font-semibold">Unable to display this PDF</h2>
            <p className="mt-2 max-w-md text-sm opacity-80">{error}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-lapis px-4 py-2 text-sm font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                Retry
              </button>
              <a
                href={book.pdfUrl}
                download={book.fileName}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-4 py-2 text-sm font-medium ${
                  darkReading ? 'border-[#3A332B] bg-[#1E1A16]' : 'border-[#CFC5B5] bg-[#F7F4EE]'
                }`}
              >
                <Download className="h-4 w-4" />
                Download PDF ({book.fileSizeLabel})
              </a>
            </div>
          </div>
        )}

        {/* Realistic StPageFlip View */}
        {!loading && !error && mode === 'flip' && (
          <div className="relative flex flex-1 overflow-auto p-3 sm:p-6">
            <div
              className="m-auto flex shrink-0 items-center justify-center"
              style={{
                width: `${Math.round(pageSize.width * (isSpread ? 2 : 1) * Math.max(1, zoom))}px`,
                height: `${Math.round(pageSize.height * Math.max(1, zoom))}px`,
              }}
            >
              <div
                className="flex items-center justify-center transition-transform duration-150"
                style={{
                  transform: zoom !== 1 ? `scale(${zoom})` : undefined,
                  transformOrigin: 'center center',
                  filter: darkReading ? 'invert(0.89) hue-rotate(180deg) contrast(0.94)' : undefined,
                }}
              >
                <div
                  ref={flipHostRef}
                  className="shadow-2xl rounded-sm"
                  aria-label={`${book.title} interactive page flip reader`}
                />
              </div>
            </div>

            {/* Subtle left/right click edge buttons on tablet & desktop */}
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              className={`hidden md:inline-flex absolute left-3 top-1/2 -translate-y-1/2 h-12 w-12 items-center justify-center rounded-full border transition-opacity cursor-pointer disabled:opacity-20 ${
                darkReading
                  ? 'border-[#3A332B] bg-[#1A1613]/85 hover:bg-[#2A241E]'
                  : 'border-[#CFC5B5] bg-[#F7F4EE]/90 hover:bg-white'
              }`}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={currentPage >= numPages}
              aria-label="Next page"
              className={`hidden md:inline-flex absolute right-3 top-1/2 -translate-y-1/2 h-12 w-12 items-center justify-center rounded-full border transition-opacity cursor-pointer disabled:opacity-20 ${
                darkReading
                  ? 'border-[#3A332B] bg-[#1A1613]/85 hover:bg-[#2A241E]'
                  : 'border-[#CFC5B5] bg-[#F7F4EE]/90 hover:bg-white'
              }`}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Simple Scroll View (also auto-used for reduced motion) */}
        {!loading && !error && mode === 'scroll' && (
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-3 py-5 sm:px-6"
            aria-label={`${book.title} scrolling PDF reader`}
          >
            <div className="mx-auto flex flex-col items-center gap-4">
              {Array.from({ length: numPages }, (_, idx) => {
                const p = idx + 1;
                const pageHighlights = highlightsByPage.get(p) ?? [];
                return (
                  <div
                    key={p}
                    data-page={p}
                    ref={(el) => {
                      if (el) scrollPageRefs.current.set(p, el);
                      else scrollPageRefs.current.delete(p);
                    }}
                    className="relative overflow-hidden rounded-sm shadow-md bg-[#FCFBF8]"
                    style={{
                      width: `${Math.min(Math.round(pageSize.width * zoom), Math.max(260, viewport.width - 24))}px`,
                      aspectRatio: `${pageRatio}`,
                      filter: darkReading
                        ? 'invert(0.89) hue-rotate(180deg) contrast(0.94)'
                        : undefined,
                    }}
                  >
                    <canvas
                      ref={(el) => {
                        if (el) scrollCanvasMapRef.current.set(p, el);
                        else scrollCanvasMapRef.current.delete(p);
                      }}
                      className="block h-full w-full"
                    />

                    {/* Private visual highlight overlays */}
                    {pageHighlights.length > 0 && (
                      <div className="pointer-events-none absolute inset-0 z-[1]" aria-hidden="true">
                        {pageHighlights.map((hl) =>
                          hl.rects?.map((r, rIdx) => (
                            <span
                              key={`${hl.id}-${rIdx}`}
                              style={{
                                position: 'absolute',
                                left: `${r.x * 100}%`,
                                top: `${r.y * 100}%`,
                                width: `${r.w * 100}%`,
                                height: `${r.h * 100}%`,
                                backgroundColor: HIGHLIGHT_COLOR_MAP[hl.color].overlayLight,
                                mixBlendMode: 'multiply',
                                borderRadius: '2px',
                              }}
                            />
                          )),
                        )}
                      </div>
                    )}

                    {/* PDF.js selectable text layer (tap any word for meaning) */}
                    <div
                      ref={(el) => {
                        if (el) scrollTextLayerMapRef.current.set(p, el);
                        else scrollTextLayerMapRef.current.delete(p);
                      }}
                      onClick={(e) => {
                        const sel = window.getSelection();
                        if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
                          return;
                        }
                        const tapped = extractWordAtPoint(e.clientX, e.clientY);
                        if (tapped) {
                          setWordLookup(tapped);
                        }
                      }}
                      className="gs-text-layer cursor-pointer"
                    />

                    <span className="pointer-events-none absolute bottom-2 right-3 z-[3] font-mono text-[10px] text-[#1C1917]/40 tabular-nums">
                      {p}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Floating Selection Highlight Bar (Simple scroll mode) */}
        {pendingSelection && mode === 'scroll' && !loading && !error && (
          <div
            ref={selectionBarRef}
            role="dialog"
            aria-label="Save private highlight"
            className={`absolute inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[420px] z-30 rounded-xl border p-3.5 shadow-xl ${
              darkReading
                ? 'border-[#3A332B] bg-[#191613] text-[#EDE7DC]'
                : 'border-[#D4CBBC] bg-[#F7F4EE] text-[#1C1917]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium tabular-nums">
                Highlight page {pendingSelection.page} (private)
              </p>
              <button
                type="button"
                onClick={() => {
                  setPendingSelection(null);
                  setSelectionNote('');
                }}
                aria-label="Cancel highlight"
                className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-xs italic opacity-80 line-clamp-2">
              &ldquo;{pendingSelection.quote}&rdquo;
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {HIGHLIGHT_COLORS.map((c) => {
                const active = selectionColor === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setSelectionColor(c.value)}
                    aria-pressed={active}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium cursor-pointer ${
                      active
                        ? 'border-lapis bg-lapis/10'
                        : 'border-current/15 hover:bg-current/5'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: c.swatch }}
                      aria-hidden="true"
                    />
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={selectionNote}
              onChange={(e) => setSelectionNote(e.target.value)}
              maxLength={500}
              placeholder="Optional private note…"
              aria-label="Optional private note"
              className={`mt-2.5 w-full min-h-[38px] rounded-md border px-2.5 text-xs focus:outline-none focus:border-lapis ${
                darkReading
                  ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC] placeholder:text-[#8E8478]'
                  : 'border-[#CFC5B5] bg-white text-[#1C1917] placeholder:text-[#78716C]'
              }`}
            />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const shortPhrase = pendingSelection.quote.slice(0, 64);
                  setShowPageTranslate(false);
                  setWordLookup({ word: shortPhrase });
                  setPendingSelection(null);
                  setSelectionNote('');
                  try {
                    window.getSelection()?.removeAllRanges();
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-current/20 px-3 text-xs font-medium hover:bg-current/5 cursor-pointer"
              >
                <BookA className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Meaning</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingSelection(null);
                    setSelectionNote('');
                  }}
                  className="min-h-[36px] rounded-md px-3 text-xs opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveSelectionHighlight}
                  className="min-h-[36px] rounded-md bg-lapis px-3.5 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                >
                  Save highlight
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Slide-over Drawer: Saved (Bookmarks & Private Highlights) or Book License Info */}
        {drawer && (
          <aside
            aria-label={drawer === 'saved' ? 'Saved bookmarks and private highlights' : 'Book source and license'}
            className={`absolute right-0 top-0 bottom-0 z-20 flex w-full max-w-xs flex-col border-l shadow-xl ${
              darkReading
                ? 'border-[#2D2822] bg-[#191613] text-[#EDE7DC]'
                : 'border-[#D4CBBC] bg-[#F7F4EE] text-[#1C1917]'
            }`}
          >
            <div className="flex items-center justify-between border-b border-current/10 px-4 py-3">
              <h2 className="font-serif text-base font-semibold">
                {drawer === 'saved' ? 'Saved on this device' : 'Source & License'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                aria-label="Close panel"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md hover:bg-current/5 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {drawer === 'saved' ? (
              <div className="flex flex-1 min-h-0 flex-col">
                <div
                  role="tablist"
                  aria-label="Bookmarks and private highlights"
                  className="grid grid-cols-2 border-b border-current/10 px-4 py-2 gap-1.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={savedTab === 'bookmarks'}
                    onClick={() => setSavedTab('bookmarks')}
                    className={`min-h-[38px] rounded-md text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                      savedTab === 'bookmarks'
                        ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                        : 'hover:bg-current/5 opacity-75'
                    }`}
                  >
                    Bookmarks ({bookmarks.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={savedTab === 'highlights'}
                    onClick={() => setSavedTab('highlights')}
                    className={`min-h-[38px] rounded-md text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                      savedTab === 'highlights'
                        ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                        : 'hover:bg-current/5 opacity-75'
                    }`}
                  >
                    Highlights ({highlights.length})
                  </button>
                </div>

                {savedTab === 'bookmarks' ? (
                  <div className="flex-1 overflow-y-auto p-4">
                    <button
                      type="button"
                      onClick={toggleBookmark}
                      className="mb-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-lapis px-4 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                    >
                      {isBookmarked ? (
                        <>
                          <BookmarkCheck className="h-4 w-4" />
                          Remove bookmark (page {currentPage})
                        </>
                      ) : (
                        <>
                          <Bookmark className="h-4 w-4" />
                          Bookmark page {currentPage}
                        </>
                      )}
                    </button>

                    {bookmarks.length === 0 ? (
                      <p className="text-xs opacity-70">
                        No bookmarks saved yet. Tap the bookmark button to remember any page on this device.
                      </p>
                    ) : (
                      <ul className="divide-y divide-current/10">
                        {bookmarks.map((p) => (
                          <li key={p} className="flex items-center justify-between py-2">
                            <button
                              type="button"
                              onClick={() => {
                                goToPage(p);
                                setDrawer(null);
                              }}
                              className="flex-1 min-h-[44px] text-left text-sm font-mono tabular-nums hover:underline cursor-pointer"
                            >
                              Page {p}
                            </button>
                            <button
                              type="button"
                              onClick={() => setBookmarks((prev) => prev.filter((item) => item !== p))}
                              aria-label={`Delete bookmark page ${p}`}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    <p className="text-[11px] opacity-70 leading-relaxed">
                      Private to this browser — never uploaded or shared.
                      {mode === 'flip'
                        ? ' Switch to Simple scroll to select text directly on the page.'
                        : ' Select text on any page, or add a quote below.'}
                    </p>

                    {showManualHighlight ? (
                      <form
                        onSubmit={handleSaveManualHighlight}
                        className="rounded-lg border border-current/15 p-3 space-y-2.5"
                      >
                        <p className="text-xs font-medium tabular-nums">
                          New highlight on page {currentPage}
                        </p>
                        <textarea
                          value={manualQuote}
                          onChange={(e) => setManualQuote(e.target.value)}
                          maxLength={600}
                          rows={3}
                          required
                          placeholder="Paste or type a quote/passage…"
                          aria-label="Highlight quote"
                          className={`w-full rounded-md border px-2.5 py-2 text-xs focus:outline-none focus:border-lapis ${
                            darkReading
                              ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC] placeholder:text-[#8E8478]'
                              : 'border-[#CFC5B5] bg-white text-[#1C1917] placeholder:text-[#78716C]'
                          }`}
                        />
                        <input
                          type="text"
                          value={manualNote}
                          onChange={(e) => setManualNote(e.target.value)}
                          maxLength={500}
                          placeholder="Optional private note…"
                          aria-label="Private note"
                          className={`w-full min-h-[38px] rounded-md border px-2.5 text-xs focus:outline-none focus:border-lapis ${
                            darkReading
                              ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC] placeholder:text-[#8E8478]'
                              : 'border-[#CFC5B5] bg-white text-[#1C1917] placeholder:text-[#78716C]'
                          }`}
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {HIGHLIGHT_COLORS.map((c) => {
                            const active = manualColor === c.value;
                            return (
                              <button
                                key={c.value}
                                type="button"
                                onClick={() => setManualColor(c.value)}
                                aria-pressed={active}
                                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium cursor-pointer ${
                                  active
                                    ? 'border-lapis bg-lapis/10'
                                    : 'border-current/15 hover:bg-current/5'
                                }`}
                              >
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: c.swatch }}
                                  aria-hidden="true"
                                />
                                <span>{c.label}</span>
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setShowManualHighlight(false);
                              setManualQuote('');
                              setManualNote('');
                            }}
                            className="min-h-[36px] rounded-md px-2.5 text-xs opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="min-h-[36px] rounded-md bg-lapis px-3.5 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setShowManualHighlight(true);
                          setEditingHighlightId(null);
                        }}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-lapis px-4 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                      >
                        <Highlighter className="h-4 w-4" />
                        <span>Add highlight (page {currentPage})</span>
                      </button>
                    )}

                    {highlights.length > 0 && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText(
                              formatHighlightsForCopy(book.title, book.author, highlights),
                              'all',
                            )
                          }
                          className="inline-flex min-h-[34px] items-center gap-1.5 text-[11px] font-medium opacity-80 hover:opacity-100 cursor-pointer"
                        >
                          {copiedId === 'all' ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Copied all</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy all highlights</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {highlights.length === 0 ? (
                      <p className="text-xs opacity-70">
                        No private highlights saved for this book yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-current/10">
                        {highlights.map((h) => {
                          const meta = HIGHLIGHT_COLOR_MAP[h.color];
                          const isEditing = editingHighlightId === h.id;
                          return (
                            <li key={h.id} className="py-3 space-y-2">
                              {isEditing ? (
                                <form onSubmit={handleUpdateHighlight} className="space-y-2">
                                  <textarea
                                    value={editQuote}
                                    onChange={(e) => setEditQuote(e.target.value)}
                                    maxLength={600}
                                    rows={3}
                                    required
                                    aria-label="Edit highlight quote"
                                    className={`w-full rounded-md border px-2.5 py-1.5 text-xs focus:outline-none focus:border-lapis ${
                                      darkReading
                                        ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC]'
                                        : 'border-[#CFC5B5] bg-white text-[#1C1917]'
                                    }`}
                                  />
                                  <input
                                    type="text"
                                    value={editNote}
                                    onChange={(e) => setEditNote(e.target.value)}
                                    maxLength={500}
                                    placeholder="Optional private note…"
                                    aria-label="Edit private note"
                                    className={`w-full min-h-[36px] rounded-md border px-2.5 text-xs focus:outline-none focus:border-lapis ${
                                      darkReading
                                        ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC]'
                                        : 'border-[#CFC5B5] bg-white text-[#1C1917]'
                                    }`}
                                  />
                                  <div className="flex flex-wrap gap-1.5">
                                    {HIGHLIGHT_COLORS.map((c) => (
                                      <button
                                        key={c.value}
                                        type="button"
                                        onClick={() => setEditColor(c.value)}
                                        aria-pressed={editColor === c.value}
                                        className={`inline-flex min-h-[30px] items-center gap-1 rounded border px-2 text-[11px] cursor-pointer ${
                                          editColor === c.value
                                            ? 'border-lapis bg-lapis/10'
                                            : 'border-current/15'
                                        }`}
                                      >
                                        <span
                                          className="h-2 w-2 rounded-full"
                                          style={{ backgroundColor: c.swatch }}
                                          aria-hidden="true"
                                        />
                                        <span>{c.label}</span>
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingHighlightId(null)}
                                      className="min-h-[32px] px-2 text-xs opacity-75 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      className="min-h-[32px] rounded bg-lapis px-3 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <>
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        goToPage(h.page);
                                        if (viewport.width < 768) setDrawer(null);
                                      }}
                                      className="inline-flex items-center gap-1.5 font-mono tabular-nums hover:underline cursor-pointer"
                                    >
                                      <span
                                        className="h-2.5 w-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: meta.swatch }}
                                        aria-hidden="true"
                                      />
                                      <span>Page {h.page}</span>
                                      <span className="opacity-60 font-sans">· {meta.label}</span>
                                    </button>
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleCopyText(
                                            `"${h.quote}"${h.note ? `\nNote: ${h.note}` : ''} — ${book.title}, p. ${h.page}`,
                                            h.id,
                                          )
                                        }
                                        aria-label="Copy quote"
                                        className="inline-flex h-8 w-8 items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                                      >
                                        {copiedId === h.id ? (
                                          <Check className="h-3.5 w-3.5" />
                                        ) : (
                                          <Copy className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => startEditHighlight(h)}
                                        aria-label="Edit highlight"
                                        className="inline-flex h-8 w-8 items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setHighlights((prev) => prev.filter((item) => item.id !== h.id))
                                        }
                                        aria-label="Delete highlight"
                                        className="inline-flex h-8 w-8 items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  <p className="text-xs leading-relaxed">&ldquo;{h.quote}&rdquo;</p>
                                  {h.note && (
                                    <p className="text-[11px] opacity-75 leading-relaxed">
                                      Note: {h.note}
                                    </p>
                                  )}
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs leading-relaxed">
                <dl className="space-y-3">
                  <div>
                    <dt className="opacity-60">Author</dt>
                    <dd className="font-medium mt-0.5">{book.author} (d. {book.authorDeathYear})</dd>
                  </div>
                  {book.translator && (
                    <div>
                      <dt className="opacity-60">Translator</dt>
                      <dd className="font-medium mt-0.5">{book.translator}</dd>
                    </div>
                  )}
                  {book.editor && (
                    <div>
                      <dt className="opacity-60">Series editor</dt>
                      <dd className="font-medium mt-0.5">{book.editor}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="opacity-60">Edition</dt>
                    <dd className="mt-0.5">{book.edition}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">License</dt>
                    <dd className="mt-0.5">
                      <a
                        href={book.licenseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 inline-flex items-center gap-1"
                      >
                        {book.license}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt className="opacity-60">India rights</dt>
                    <dd className="mt-0.5">{book.rightsIndia}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">Hosting country (US) rights</dt>
                    <dd className="mt-0.5">{book.rightsUS}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">Source archive</dt>
                    <dd className="mt-0.5">
                      <a
                        href={book.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 inline-flex items-center gap-1"
                      >
                        {book.sourceName}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt className="opacity-60">File details</dt>
                    <dd className="mt-0.5 tabular-nums">
                      {book.fileSizeLabel} · {book.pageCount} pages
                    </dd>
                  </div>
                </dl>

                <div className="pt-3 border-t border-current/10 flex flex-col gap-2">
                  <OfflineBookButton book={book} onWarmReader={warmPdfWorker} />
                  <a
                    href={book.pdfUrl}
                    download={book.fileName}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-lapis px-4 text-xs font-medium text-white dark:text-[#0E0D0B]"
                  >
                    <Download className="h-4 w-4" />
                    Download PDF ({book.fileSizeLabel})
                  </a>
                  {book.epubUrl && (
                    <a
                      href={book.epubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-current/20 px-4 text-xs font-medium"
                    >
                      <span>Legal EPUB on {book.epubSourceName || 'archive'}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Tap-a-word multilingual meaning popover */}
      {wordLookup && (
        <WordLookupPopover
          initialWord={wordLookup.word}
          context={wordLookup.context}
          bookTitle={book.title}
          darkReading={darkReading}
          onClose={() => setWordLookup(null)}
        />
      )}

      {/* Current-page translation popover (English, Hindi, German, Japanese) */}
      {showPageTranslate && pdfDoc && !loading && !error && (
        <PageTranslatePopover
          pdfDoc={pdfDoc}
          currentPage={currentPage}
          bookTitle={book.title}
          darkReading={darkReading}
          onClose={() => setShowPageTranslate(false)}
        />
      )}

      {/* Slim Bottom Controls Bar */}
      <footer
        className={`flex h-14 shrink-0 items-center justify-between gap-1 sm:gap-2 border-t px-1.5 sm:px-4 ${
          darkReading
            ? 'border-[#2D2822] bg-[#191613]/95'
            : 'border-[#D4CBBC] bg-[#F7F4EE]/95'
        }`}
      >
        <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentPage <= 1 || loading}
            aria-label="Previous page"
            className="inline-flex min-h-[44px] min-w-[38px] sm:min-w-[44px] items-center justify-center rounded-md hover:bg-current/5 disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1 sm:gap-1.5 text-xs">
            <label htmlFor="reader-page-jump" className="sr-only">
              Jump to page
            </label>
            <input
              id="reader-page-jump"
              type="number"
              min={1}
              max={numPages || 1}
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              className={`w-11 sm:w-14 min-h-[36px] rounded border px-1 text-center font-mono text-xs tabular-nums ${
                darkReading
                  ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC]'
                  : 'border-[#CFC5B5] bg-white text-[#1C1917]'
              }`}
            />
            <span className="font-mono tabular-nums opacity-70 whitespace-nowrap">
              / {numPages || book.pageCount}
              <span className="hidden sm:inline"> · {progressPct}%</span>
            </span>
          </form>

          <button
            type="button"
            onClick={handleNext}
            disabled={currentPage >= numPages || loading}
            aria-label="Next page"
            className="inline-flex min-h-[44px] min-w-[38px] sm:min-w-[44px] items-center justify-center rounded-md hover:bg-current/5 disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Zoom & Mobile Saved Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="inline-flex min-h-[44px] min-w-[38px] sm:min-w-[44px] items-center justify-center rounded-md hover:bg-current/5 cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Reset zoom"
            className="hidden sm:inline-flex min-h-[36px] items-center rounded px-1.5 font-mono text-xs tabular-nums opacity-80 hover:opacity-100 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="inline-flex min-h-[44px] min-w-[38px] sm:min-w-[44px] items-center justify-center rounded-md hover:bg-current/5 cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setShowPageTranslate(false);
              setWordLookup((prev) => (prev ? null : { word: '' }));
            }}
            aria-label="Look up word meaning"
            title="Word meaning (70 languages)"
            className="sm:hidden inline-flex min-h-[44px] min-w-[38px] items-center justify-center rounded-md hover:bg-current/5 cursor-pointer"
          >
            <BookA className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setWordLookup(null);
              setShowPageTranslate((prev) => !prev);
            }}
            disabled={!pdfDoc || loading}
            aria-label="Translate current page"
            aria-pressed={showPageTranslate}
            title="Translate current page"
            className={`sm:hidden inline-flex min-h-[44px] min-w-[38px] items-center justify-center rounded-md hover:bg-current/5 disabled:opacity-40 cursor-pointer ${
              showPageTranslate ? (darkReading ? 'text-[#E5B46A]' : 'text-[#1E3A8A]') : ''
            }`}
          >
            <Languages className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setDrawer((d) => (d === 'saved' ? null : 'saved'))}
            aria-label="Open saved bookmarks and private highlights"
            title="Bookmarks & private highlights"
            className="relative sm:hidden inline-flex min-h-[44px] min-w-[38px] items-center justify-center rounded-md hover:bg-current/5 cursor-pointer"
          >
            <Highlighter className="h-4 w-4" />
            {totalSavedCount > 0 && (
              <span
                className={`absolute right-1.5 top-2 h-2 w-2 rounded-full ${
                  darkReading ? 'bg-[#E5B46A]' : 'bg-[#1E3A8A]'
                }`}
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
