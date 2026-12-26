import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { AiRateLimitError, consumeAiDailyQuota } from './aiRateLimit.ts';

export const PAGE_TRANSLATE_MODEL = 'gemini-helium';
export const MAX_PAGE_TEXT_LENGTH = 12_000;
const MAX_BOOK_TITLE_LENGTH = 120;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

export type PageTranslateLang = 'en' | 'hi' | 'de' | 'ja';

export interface PageTranslateLanguageOption {
  code: PageTranslateLang;
  name: string;
  nativeName: string;
}

export const PAGE_TRANSLATE_LANGUAGES: PageTranslateLanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
];

const LANG_MAP = new Map<string, PageTranslateLanguageOption>(
  PAGE_TRANSLATE_LANGUAGES.map((l) => [l.code, l]),
);

export interface PageTranslateResult {
  translatedText: string;
  targetLang: PageTranslateLang;
  targetLanguageName: string;
  sourceChars: number;
  truncated: boolean;
  cached: boolean;
  remainingToday?: number;
}

interface CacheEntry {
  value: Omit<PageTranslateResult, 'cached'>;
  expiresAt: number;
}

const translationCache = new Map<string, CacheEntry>();

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

export function isPageTranslateConfigured(): boolean {
  return Boolean(getGeminiClient());
}

export function getPageTranslateStatus() {
  return {
    configured: isPageTranslateConfigured(),
    languages: PAGE_TRANSLATE_LANGUAGES,
    model: PAGE_TRANSLATE_MODEL,
  };
}

export function normalizePageTranslateLang(raw: unknown): PageTranslateLang | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toLowerCase();
  return LANG_MAP.has(code) ? (code as PageTranslateLang) : null;
}

export function sanitizePageText(raw: unknown): {
  text: string;
  truncated: boolean;
  sourceChars: number;
} | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .normalize('NFKC')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length < 1) return null;
  const truncated = cleaned.length > MAX_PAGE_TEXT_LENGTH;
  const text = truncated ? cleaned.slice(0, MAX_PAGE_TEXT_LENGTH).trim() : cleaned;
  return { text, truncated, sourceChars: cleaned.length };
}

function sanitizeBookTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_BOOK_TITLE_LENGTH);
}

function makeCacheKey(targetLang: PageTranslateLang, text: string): string {
  const digest = crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
  return `${targetLang}::${digest}`;
}

function getCachedTranslation(key: string): Omit<PageTranslateResult, 'cached'> | null {
  const entry = translationCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    translationCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedTranslation(key: string, value: Omit<PageTranslateResult, 'cached'>): void {
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = translationCache.keys().next().value;
    if (oldest) translationCache.delete(oldest);
  }
  translationCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export class PageTranslateError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface TranslatePageInput {
  text: unknown;
  targetLang: unknown;
  bookTitle?: unknown;
  clientKey?: string;
}

export async function translatePageWithGemini(
  input: TranslatePageInput,
): Promise<PageTranslateResult> {
  const targetLang = normalizePageTranslateLang(input.targetLang);
  if (!targetLang) {
    throw new PageTranslateError(
      'Please choose English, Hindi, German, or Japanese.',
      400,
    );
  }

  const sanitized = sanitizePageText(input.text);
  if (!sanitized) {
    throw new PageTranslateError(
      'No readable text was found on this page to translate.',
      400,
    );
  }

  const cacheKey = makeCacheKey(targetLang, sanitized.text);
  const cached = getCachedTranslation(cacheKey);
  if (cached) {
    return {
      ...cached,
      sourceChars: sanitized.sourceChars,
      truncated: sanitized.truncated,
      cached: true,
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new PageTranslateError(
      'Page translation is not configured on the server yet.',
      503,
    );
  }

  const quota = consumeAiDailyQuota('translate', input.clientKey);
  if (!quota.allowed) {
    throw new AiRateLimitError(
      quota.message || 'Daily page translation limit reached.',
      quota.retryAfterSeconds || 60,
      quota.scope || 'ip_day',
    );
  }

  const langInfo = LANG_MAP.get(targetLang)!;
  const bookTitle = sanitizeBookTitle(input.bookTitle);

  const instructionLines = [
    `You are a careful, faithful literary translator.`,
    `Translate the provided book page into natural, clear ${langInfo.name} (${langInfo.nativeName}).`,
    'Preserve paragraph breaks and tone closely. Do not summarize, omit sentences, or add commentary, headings, markdown fences, or notes.',
    'If the text is already mostly in the target language, return a clean, readable version preserving the original meaning.',
  ];

  const userPrompt = [
    bookTitle ? `Book: ${bookTitle}` : '',
    `Target language: ${langInfo.name} (${langInfo.nativeName})`,
    '---',
    sanitized.text,
  ]
    .filter(Boolean)
    .join('\n');

  let translatedText = '';
  try {
    const interaction = await ai.interactions.create({
      model: PAGE_TRANSLATE_MODEL,
      system_instruction: instructionLines.join(' '),
      input: userPrompt,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });
    translatedText = interaction.output_text?.trim() ?? '';
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
      throw new PageTranslateError(
        'Page translation is busy right now. Please wait a moment and try again.',
        429,
      );
    }
    if (/403|401|API_KEY/i.test(msg)) {
      throw new PageTranslateError(
        'Page translation key is unavailable on the server.',
        502,
      );
    }
    throw new PageTranslateError(
      'Could not translate this page right now. Please try again.',
      502,
    );
  }

  if (!translatedText) {
    throw new PageTranslateError(
      'No translation was returned for this page. Please try again.',
      502,
    );
  }

  const result: Omit<PageTranslateResult, 'cached'> = {
    translatedText,
    targetLang,
    targetLanguageName: langInfo.name,
    sourceChars: sanitized.sourceChars,
    truncated: sanitized.truncated,
  };

  setCachedTranslation(cacheKey, result);
  return { ...result, cached: false, remainingToday: quota.remainingToday };
}
