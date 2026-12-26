import { useCallback, useEffect, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { Check, Copy, Languages, Loader2, RotateCw, X } from 'lucide-react';

export type PageTranslateLang = 'en' | 'hi' | 'de' | 'ja';

interface PageTranslateLangOption {
  code: PageTranslateLang;
  name: string;
  nativeName: string;
}

const LANGUAGES: PageTranslateLangOption[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
];

const STORAGE_LANG_KEY = 'granthsetu-page-translate-lang';

function loadSavedLang(): PageTranslateLang {
  if (typeof window === 'undefined') return 'hi';
  try {
    const saved = window.localStorage.getItem(STORAGE_LANG_KEY);
    if (saved === 'en' || saved === 'hi' || saved === 'de' || saved === 'ja') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'hi';
}

interface PageTranslateResponse {
  translatedText: string;
  targetLang: PageTranslateLang;
  targetLanguageName: string;
  sourceChars: number;
  truncated: boolean;
  cached: boolean;
}

async function extractTextFromPdfPage(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNum: number,
): Promise<string> {
  const page = await pdfDoc.getPage(pageNum);
  const content = await page.getTextContent();
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;

  for (const item of content.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    const transform = Array.isArray(item.transform) ? item.transform : null;
    const y = transform && typeof transform[5] === 'number' ? transform[5] : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 18 && currentLine.trim()) {
      lines.push(currentLine.trim());
      lines.push('');
      currentLine = '';
    } else if (lastY !== null && y !== null && Math.abs(y - lastY) > 5 && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
    }

    if (str) {
      if (currentLine && !currentLine.endsWith(' ') && !currentLine.endsWith('-') && !str.startsWith(' ')) {
        currentLine += ' ';
      } else if (currentLine.endsWith('-') && /^[a-z]/.test(str)) {
        currentLine = currentLine.slice(0, -1);
      }
      currentLine += str;
    }

    if ('hasEOL' in item && item.hasEOL && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
    }
    if (y !== null) {
      lastY = y;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

interface PageTranslatePopoverProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  currentPage: number;
  bookTitle: string;
  darkReading: boolean;
  onClose: () => void;
}

export function PageTranslatePopover({
  pdfDoc,
  currentPage,
  bookTitle,
  darkReading,
  onClose,
}: PageTranslatePopoverProps) {
  const [targetLang, setTargetLang] = useState<PageTranslateLang>(loadSavedLang);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PageTranslateResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const localCacheRef = useRef<Map<string, PageTranslateResponse>>(new Map());

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_LANG_KEY, targetLang);
    } catch {
      // Ignore storage errors
    }
  }, [targetLang]);

  const translateCurrentPage = useCallback(
    async (pageNum: number, lang: PageTranslateLang, bypassCache = false) => {
      const cacheKey = `${bookTitle}::${pageNum}::${lang}`;
      if (!bypassCache) {
        const cached = localCacheRef.current.get(cacheKey);
        if (cached) {
          setResult(cached);
          setError(null);
          setLoading(false);
          return;
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setResult(null);
        setError('You are offline. Reconnect to translate this page.');
        setLoading(false);
        return;
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setCopied(false);

      try {
        const pageText = await extractTextFromPdfPage(pdfDoc, pageNum);
        if (controller.signal.aborted) return;

        if (!pageText || pageText.length < 2) {
          setResult(null);
          setError(
            'This page does not contain selectable text (it may be blank or scanned).',
          );
          return;
        }

        const res = await fetch('/api/translate-page', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: pageText,
            targetLang: lang,
            bookTitle,
            pageNumber: pageNum,
          }),
          signal: controller.signal,
        });

        const data = (await res.json()) as PageTranslateResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not translate this page right now.');
        }

        localCacheRef.current.set(cacheKey, data);
        setResult(data);
      } catch (err) {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
          return;
        }
        setResult(null);
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not translate this page right now.',
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [bookTitle, pdfDoc],
  );

  useEffect(() => {
    void translateCurrentPage(currentPage, targetLang);
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [currentPage, targetLang, translateCurrentPage]);

  const handleCopy = async () => {
    if (!result?.translatedText) return;
    try {
      await navigator.clipboard.writeText(result.translatedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const selectedInfo = LANGUAGES.find((l) => l.code === targetLang) ?? LANGUAGES[1];

  const panelClasses = darkReading
    ? 'border-[#3A332B] bg-[#191613] text-[#EDE7DC]'
    : 'border-[#CFC5B5] bg-[#FBF9F5] text-[#1C1917]';
  const mutedText = darkReading ? 'text-[#A99F92]' : 'text-[#5C564E]';

  return (
    <div
      role="dialog"
      aria-label="Translate current page"
      className={`fixed inset-x-3 bottom-16 sm:inset-x-auto sm:right-5 sm:bottom-16 sm:w-[440px] z-40 flex max-h-[70vh] flex-col rounded-xl border shadow-2xl ${panelClasses}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-current/10 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Languages className="h-4 w-4 text-lapis shrink-0" aria-hidden="true" />
          <span className="font-serif text-sm font-semibold truncate tabular-nums">
            Translate page {currentPage}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close page translation"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md opacity-70 hover:opacity-100 hover:bg-current/5 cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Language selector (English, Hindi, German, Japanese) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-current/10 px-4 py-2.5">
        {LANGUAGES.map((lang) => {
          const active = targetLang === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              aria-pressed={active}
              onClick={() => setTargetLang(lang.code)}
              className={`min-h-[36px] rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                active
                  ? 'border-lapis bg-lapis text-white dark:text-[#0E0D0B]'
                  : 'border-current/15 hover:bg-current/5'
              }`}
            >
              {lang.name === lang.nativeName ? lang.name : `${lang.name} (${lang.nativeName})`}
            </button>
          );
        })}
      </div>

      {/* Translated output */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading && (
          <div className={`flex items-center gap-2 py-6 text-xs ${mutedText}`}>
            <Loader2 className="h-4 w-4 animate-spin text-lapis shrink-0" aria-hidden="true" />
            <span>
              Translating page {currentPage} into {selectedInfo.name}…
            </span>
          </div>
        )}

        {!loading && error && (
          <div className="space-y-3 py-2">
            <p role="alert" className="text-xs leading-relaxed text-bronze">
              {error}
            </p>
            <button
              type="button"
              onClick={() => void translateCurrentPage(currentPage, targetLang, true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-current/20 px-3 text-xs font-medium hover:bg-current/5 cursor-pointer"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        )}

        {!loading && !error && result && (
          <div className="space-y-3">
            {result.truncated && (
              <p className={`rounded-md border border-current/10 px-2.5 py-1.5 text-[11px] leading-snug ${mutedText}`}>
                Long page — showing the translation for the first 12,000 characters.
              </p>
            )}
            <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
              {result.translatedText}
            </div>
          </div>
        )}
      </div>

      {/* Footer actions */}
      {!loading && !error && result && (
        <div className="flex items-center justify-between gap-2 border-t border-current/10 px-4 py-2">
          <span className={`text-[11px] ${mutedText}`}>
            {result.targetLanguageName} · Page {currentPage}
          </span>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy translated page"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-current/15 px-2.5 text-xs font-medium opacity-85 hover:opacity-100 hover:bg-current/5 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-lapis" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
