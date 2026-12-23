import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookA, Check, Copy, Loader2, Search, X } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  filterLanguages,
  findLanguageByCode,
} from '../lib/languages.ts';

export interface WordDefinitionResponse {
  word: string;
  targetLang: string;
  targetLanguageName: string;
  partOfSpeech: string;
  meaning: string;
  simpleExplanation: string;
  example: string;
  pronunciation: string;
  synonyms: string[];
  cached: boolean;
}

const STORAGE_LANG_KEY = 'granthsetu-dictionary-lang';

function loadSavedLang(): string {
  if (typeof window === 'undefined') return 'hi';
  try {
    const saved = window.localStorage.getItem(STORAGE_LANG_KEY);
    return findLanguageByCode(saved)?.code ?? 'hi';
  } catch {
    return 'hi';
  }
}

interface WordLookupPopoverProps {
  initialWord: string;
  context?: string;
  bookTitle?: string;
  darkReading: boolean;
  onClose: () => void;
}

export function WordLookupPopover({
  initialWord,
  context,
  bookTitle,
  darkReading,
  onClose,
}: WordLookupPopoverProps) {
  const [wordInput, setWordInput] = useState(initialWord);
  const [activeWord, setActiveWord] = useState(initialWord);
  const [targetLang, setTargetLang] = useState<string>(loadSavedLang);
  const [langSearch, setLangSearch] = useState('');
  const [showLangPicker, setShowLangPicker] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WordDefinitionResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setWordInput(initialWord);
    setActiveWord(initialWord);
  }, [initialWord]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_LANG_KEY, targetLang);
    } catch {
      // Ignore storage errors
    }
  }, [targetLang]);

  const fetchMeaning = useCallback(
    async (queryWord: string, langCode: string) => {
      const trimmed = queryWord.trim();
      if (!trimmed) return;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setResult(null);
        setError('You are offline. Reconnect to look up word meanings.');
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
        const res = await fetch('/api/define', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            word: trimmed,
            targetLang: langCode,
            context: trimmed === initialWord ? context : undefined,
            bookTitle,
          }),
          signal: controller.signal,
        });
        const data = (await res.json()) as WordDefinitionResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not look up that word.');
        }
        setResult(data);
      } catch (err) {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
          return;
        }
        setResult(null);
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not look up that word right now.',
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [bookTitle, context, initialWord],
  );

  useEffect(() => {
    if (activeWord.trim()) {
      void fetchMeaning(activeWord, targetLang);
    } else {
      setResult(null);
      setError(null);
      inputRef.current?.focus();
    }
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [activeWord, targetLang, fetchMeaning]);

  const filteredLanguages = useMemo(() => filterLanguages(langSearch), [langSearch]);
  const selectedLangInfo = findLanguageByCode(targetLang) ?? SUPPORTED_LANGUAGES[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = wordInput.trim();
    if (!cleaned) return;
    if (cleaned === activeWord) {
      void fetchMeaning(cleaned, targetLang);
    } else {
      setActiveWord(cleaned);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    const text = [
      `${result.word}${result.partOfSpeech ? ` (${result.partOfSpeech})` : ''} — ${result.meaning}`,
      result.simpleExplanation,
      result.example ? `Example: ${result.example}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const panelClasses = darkReading
    ? 'border-[#3A332B] bg-[#191613] text-[#EDE7DC]'
    : 'border-[#CFC5B5] bg-[#FBF9F5] text-[#1C1917]';

  const inputClasses = darkReading
    ? 'border-[#3A332B] bg-[#12100E] text-[#EDE7DC] placeholder:text-[#8E8478]'
    : 'border-[#CFC5B5] bg-white text-[#1C1917] placeholder:text-[#78716C]';

  const mutedText = darkReading ? 'text-[#A99F92]' : 'text-[#5C564E]';

  return (
    <div
      role="dialog"
      aria-label="Word meaning lookup"
      className={`fixed inset-x-3 bottom-16 sm:inset-x-auto sm:right-5 sm:bottom-16 sm:w-[400px] z-40 flex max-h-[72vh] flex-col rounded-xl border shadow-2xl ${panelClasses}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-current/10 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <BookA className="h-4 w-4 text-lapis shrink-0" aria-hidden="true" />
          <span className="font-serif text-sm font-semibold truncate">
            Word meaning · {SUPPORTED_LANGUAGES.length} languages
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close word lookup"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md opacity-70 hover:opacity-100 hover:bg-current/5 cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {/* Word input */}
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={wordInput}
            onChange={(e) => setWordInput(e.target.value)}
            maxLength={64}
            placeholder="Tap a word or type one…"
            aria-label="Word to define"
            className={`min-h-[40px] flex-1 min-w-0 rounded-md border px-2.5 text-sm focus:outline-none focus:border-lapis ${inputClasses}`}
          />
          <button
            type="submit"
            disabled={!wordInput.trim() || loading}
            className="min-h-[40px] rounded-md bg-lapis px-3.5 text-xs font-medium text-white dark:text-[#0E0D0B] disabled:opacity-50 cursor-pointer shrink-0"
          >
            Look up
          </button>
        </form>

        {/* Quick Hindi / English chips + 70-language selector */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTargetLang('hi');
                setShowLangPicker(false);
              }}
              aria-pressed={targetLang === 'hi'}
              className={`min-h-[34px] rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                targetLang === 'hi'
                  ? 'border-lapis bg-lapis text-white dark:text-[#0E0D0B]'
                  : 'border-current/15 hover:bg-current/5'
              }`}
            >
              हिन्दी (Hindi)
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetLang('en');
                setShowLangPicker(false);
              }}
              aria-pressed={targetLang === 'en'}
              className={`min-h-[34px] rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                targetLang === 'en'
                  ? 'border-lapis bg-lapis text-white dark:text-[#0E0D0B]'
                  : 'border-current/15 hover:bg-current/5'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setShowLangPicker((prev) => !prev)}
              aria-expanded={showLangPicker}
              className={`min-h-[34px] flex-1 min-w-[115px] rounded-md border px-2.5 text-left text-xs font-medium truncate cursor-pointer transition-colors ${
                targetLang !== 'hi' && targetLang !== 'en'
                  ? 'border-lapis bg-lapis/10 text-lapis'
                  : 'border-current/15 hover:bg-current/5'
              }`}
            >
              {targetLang !== 'hi' && targetLang !== 'en'
                ? selectedLangInfo.label
                : `All ${SUPPORTED_LANGUAGES.length} languages…`}
            </button>
          </div>

          {showLangPicker && (
            <div
              className={`rounded-lg border p-2 space-y-2 ${
                darkReading ? 'border-[#3A332B] bg-[#12100E]' : 'border-[#D4CBBC] bg-white'
              }`}
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
                <input
                  type="text"
                  value={langSearch}
                  onChange={(e) => setLangSearch(e.target.value)}
                  placeholder="Filter 70 languages…"
                  aria-label="Filter languages"
                  className={`min-h-[36px] w-full rounded-md border pl-8 pr-2.5 text-xs focus:outline-none focus:border-lapis ${inputClasses}`}
                />
              </div>
              <div
                role="listbox"
                aria-label="Choose meaning language"
                className="max-h-40 overflow-y-auto divide-y divide-current/5"
              >
                {filteredLanguages.length === 0 ? (
                  <p className={`py-2 px-2 text-xs ${mutedText}`}>No matching languages.</p>
                ) : (
                  filteredLanguages.map((item) => {
                    const selected = item.code === targetLang;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setTargetLang(item.code);
                          setShowLangPicker(false);
                          setLangSearch('');
                        }}
                        className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-xs rounded hover:bg-current/5 cursor-pointer ${
                          selected ? 'font-semibold text-lapis' : ''
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Result area */}
        <div className="border-t border-current/10 pt-3 min-h-[84px]">
          {loading && (
            <div className={`flex items-center gap-2 text-xs ${mutedText}`}>
              <Loader2 className="h-4 w-4 animate-spin text-lapis" aria-hidden="true" />
              <span>
                Looking up &ldquo;{activeWord}&rdquo; in {selectedLangInfo.name}…
              </span>
            </div>
          )}

          {!loading && error && (
            <p role="alert" className="text-xs leading-relaxed text-bronze">
              {error}
            </p>
          )}

          {!loading && !error && !result && (
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              Tap any word on a scrolling page, select a word, or type one above to see its meaning in Hindi, English, or any of {SUPPORTED_LANGUAGES.length} languages.
            </p>
          )}

          {!loading && !error && result && (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-serif text-lg font-semibold leading-snug break-words">
                    {result.word}
                  </h3>
                  <p className={`text-[11px] ${mutedText}`}>
                    {[result.partOfSpeech, result.pronunciation].filter(Boolean).join(' · ') ||
                      result.targetLanguageName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  aria-label="Copy word meaning"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-current/15 px-2 text-[11px] opacity-80 hover:opacity-100 cursor-pointer shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-lapis" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-sm font-medium leading-relaxed">{result.meaning}</p>

              {result.simpleExplanation && (
                <p className={`text-xs leading-relaxed ${mutedText}`}>
                  {result.simpleExplanation}
                </p>
              )}

              {result.example && (
                <p className="text-xs italic leading-relaxed border-l-2 border-lapis/50 pl-2.5 opacity-90">
                  {result.example}
                </p>
              )}

              {result.synonyms.length > 0 && (
                <p className={`text-[11px] leading-relaxed ${mutedText}`}>
                  <span className="font-medium text-current">Related:</span>{' '}
                  {result.synonyms.join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
