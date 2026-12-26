import { GoogleGenAI } from '@google/genai';
import {
  SUPPORTED_LANGUAGES,
  findLanguageByCode,
  normalizeLanguageCode,
} from '../src/lib/languages.ts';
import { AiRateLimitError, consumeAiDailyQuota } from './aiRateLimit.ts';

export const WORD_DEFINE_MODEL = 'gemini-helium';
const MAX_WORD_LENGTH = 64;
const MAX_CONTEXT_LENGTH = 260;
const MAX_BOOK_TITLE_LENGTH = 120;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

export interface WordDefinitionResult {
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
  remainingToday?: number;
}

interface CacheEntry {
  value: Omit<WordDefinitionResult, 'cached'>;
  expiresAt: number;
}

const definitionCache = new Map<string, CacheEntry>();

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

export function isWordDefineConfigured(): boolean {
  return Boolean(getGeminiClient());
}

export function getWordDefineStatus() {
  return {
    configured: isWordDefineConfigured(),
    languageCount: SUPPORTED_LANGUAGES.length,
    model: WORD_DEFINE_MODEL,
  };
}

export function sanitizeLookupWord(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 1 || cleaned.length > MAX_WORD_LENGTH) return null;
  if (/https?:\/\//i.test(cleaned)) return null;
  if (!/[\p{L}\p{N}]/u.test(cleaned)) return null;
  return cleaned;
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function makeCacheKey(word: string, targetLang: string, context: string): string {
  const normWord = word.toLowerCase();
  const normContext = context.toLowerCase().slice(0, 80);
  return `${targetLang}::${normWord}::${normContext}`;
}

function getCachedDefinition(key: string): Omit<WordDefinitionResult, 'cached'> | null {
  const entry = definitionCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    definitionCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedDefinition(key: string, value: Omit<WordDefinitionResult, 'cached'>): void {
  if (definitionCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = definitionCache.keys().next().value;
    if (oldest) definitionCache.delete(oldest);
  }
  definitionCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export interface DefineWordInput {
  word: unknown;
  targetLang: unknown;
  context?: unknown;
  bookTitle?: unknown;
  clientKey?: string;
}

export class WordDefineError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function defineWordWithGemini(
  input: DefineWordInput,
): Promise<WordDefinitionResult> {
  const word = sanitizeLookupWord(input.word);
  if (!word) {
    throw new WordDefineError('Please select or enter a valid word (up to 64 characters).', 400);
  }

  const rawLang = typeof input.targetLang === 'string' ? input.targetLang : 'hi';
  const targetLang = normalizeLanguageCode(rawLang, 'hi');
  if (!targetLang) {
    throw new WordDefineError('Unsupported target language selected.', 400);
  }

  const langInfo = findLanguageByCode(targetLang)!;
  const context = sanitizeOptionalText(input.context, MAX_CONTEXT_LENGTH);
  const bookTitle = sanitizeOptionalText(input.bookTitle, MAX_BOOK_TITLE_LENGTH);

  const cacheKey = makeCacheKey(word, targetLang, context);
  const cached = getCachedDefinition(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new WordDefineError('Word lookup is not configured on the server yet.', 503);
  }

  const quota = consumeAiDailyQuota('define', input.clientKey);
  if (!quota.allowed) {
    throw new AiRateLimitError(
      quota.message || 'Daily word lookup limit reached.',
      quota.retryAfterSeconds || 60,
      quota.scope || 'ip_day',
    );
  }

  const promptParts = [
    `Define the word or short phrase: "${word}".`,
    `Explain its meaning in ${langInfo.name} (${langInfo.nativeName}, code: ${langInfo.code}).`,
    bookTitle ? `Book title: "${bookTitle}".` : '',
    context ? `Context sentence from the book: "${context}".` : '',
    'Keep every field concise, accurate, and easy for a reader to understand.',
    `Write meaning, simpleExplanation, partOfSpeech, example, and synonyms in ${langInfo.name}.`,
    'If the word is archaic or literary, clarify its meaning in modern everyday words.',
  ].filter(Boolean);

  let rawJson = '';
  try {
    const interaction = await ai.interactions.create({
      model: WORD_DEFINE_MODEL,
      system_instruction:
        'You are a careful multilingual reading dictionary. Return clear, accurate, concise JSON matching the requested schema. Do not invent facts or add markdown.',
      input: promptParts.join('\n'),
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            partOfSpeech: {
              type: 'string',
              description: 'Part of speech (e.g. noun, verb, adjective) in the target language.',
            },
            meaning: {
              type: 'string',
              description: 'Direct, crisp meaning of the word in the target language (1 short sentence or gloss).',
            },
            simpleExplanation: {
              type: 'string',
              description: 'Short plain-language explanation fitted to the book context if provided (1-2 sentences).',
            },
            example: {
              type: 'string',
              description: 'One short natural example sentence illustrating the word in the target language.',
            },
            pronunciation: {
              type: 'string',
              description: 'Simple phonetic pronunciation guide for the queried word (or empty string if unnecessary).',
            },
            synonyms: {
              type: 'array',
              items: { type: 'string' },
              description: 'Up to 4 short synonyms or closely related words in the target language.',
            },
          },
          required: ['partOfSpeech', 'meaning', 'simpleExplanation', 'example', 'pronunciation', 'synonyms'],
        },
      },
    });
    rawJson = interaction.output_text?.trim() ?? '';
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
      throw new WordDefineError('Word lookup is busy right now. Please wait a moment and try again.', 429);
    }
    if (/403|401|API_KEY/i.test(msg)) {
      throw new WordDefineError('Word lookup key is unavailable on the server.', 502);
    }
    throw new WordDefineError('Could not look up that word right now. Please try again.', 502);
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new WordDefineError('Received an unreadable dictionary response. Please try again.', 502);
  }

  const meaning = typeof parsed.meaning === 'string' ? parsed.meaning.trim().slice(0, 400) : '';
  if (!meaning) {
    throw new WordDefineError('No clear meaning was returned for that word.', 502);
  }

  const synonyms = Array.isArray(parsed.synonyms)
    ? parsed.synonyms
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 60))
        .slice(0, 4)
    : [];

  const result: Omit<WordDefinitionResult, 'cached'> = {
    word,
    targetLang,
    targetLanguageName: langInfo.name,
    partOfSpeech: typeof parsed.partOfSpeech === 'string' ? parsed.partOfSpeech.trim().slice(0, 60) : '',
    meaning,
    simpleExplanation:
      typeof parsed.simpleExplanation === 'string'
        ? parsed.simpleExplanation.trim().slice(0, 500)
        : '',
    example: typeof parsed.example === 'string' ? parsed.example.trim().slice(0, 300) : '',
    pronunciation:
      typeof parsed.pronunciation === 'string' ? parsed.pronunciation.trim().slice(0, 120) : '',
    synonyms,
  };

  setCachedDefinition(cacheKey, result);
  return { ...result, cached: false, remainingToday: quota.remainingToday };
}
