export type AiFeature = 'define' | 'translate' | 'smartSearch' | 'embeddingIndex';

interface FeatureLimits {
  label: string;
  perIpPerMinute: number;
  perIpPerDay: number;
  globalPerDay: number;
}

function readPositiveInt(envName: string, fallback: number): number {
  const raw = process.env[envName];
  if (!raw) return fallback;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 1 ? Math.floor(num) : fallback;
}

const MINUTE_MS = 60 * 1000;
const MAX_TRACKED_KEYS = 5_000;

export function getGlobalDailyCap(): number {
  return readPositiveInt('AI_DAILY_GLOBAL_CAP', 500);
}

export function getFeatureLimits(feature: AiFeature): FeatureLimits {
  switch (feature) {
    case 'define':
      return {
        label: 'Word lookup',
        perIpPerMinute: readPositiveInt('AI_DEFINE_PER_MIN', 12),
        perIpPerDay: readPositiveInt('AI_DEFINE_PER_IP_DAY', 80),
        globalPerDay: readPositiveInt('AI_DEFINE_GLOBAL_DAY', 250),
      };
    case 'translate':
      return {
        label: 'Page translation',
        perIpPerMinute: readPositiveInt('AI_TRANSLATE_PER_MIN', 6),
        perIpPerDay: readPositiveInt('AI_TRANSLATE_PER_IP_DAY', 30),
        globalPerDay: readPositiveInt('AI_TRANSLATE_GLOBAL_DAY', 100),
      };
    case 'smartSearch':
      return {
        label: 'Smart search',
        perIpPerMinute: readPositiveInt('AI_SMART_SEARCH_PER_MIN', 8),
        perIpPerDay: readPositiveInt('AI_SMART_SEARCH_PER_IP_DAY', 40),
        globalPerDay: readPositiveInt('AI_SMART_SEARCH_GLOBAL_DAY', 150),
      };
    case 'embeddingIndex':
      return {
        label: 'Background indexing',
        perIpPerMinute: 60,
        perIpPerDay: readPositiveInt('AI_EMBED_INDEX_GLOBAL_DAY', 100),
        globalPerDay: readPositiveInt('AI_EMBED_INDEX_GLOBAL_DAY', 100),
      };
  }
}

export class AiRateLimitError extends Error {
  status = 429;
  retryAfterSeconds: number;
  scope: 'minute' | 'ip_day' | 'feature_day' | 'global_day';

  constructor(
    message: string,
    retryAfterSeconds: number,
    scope: 'minute' | 'ip_day' | 'feature_day' | 'global_day',
  ) {
    super(message);
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
    this.scope = scope;
  }
}

export interface QuotaCheckResult {
  allowed: boolean;
  remainingToday: number;
  retryAfterSeconds?: number;
  scope?: 'minute' | 'ip_day' | 'feature_day' | 'global_day';
  message?: string;
}

interface MinuteBucket {
  count: number;
  resetAt: number;
}

interface DayState {
  dayKey: string;
  globalCount: number;
  featureCounts: Map<AiFeature, number>;
  ipFeatureCounts: Map<string, number>;
}

const minuteBuckets = new Map<string, MinuteBucket>();
let dayState: DayState = createDayState(getUtcDayKey(Date.now()));

function getUtcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(nowMs: number): number {
  const d = new Date(nowMs);
  const nextMidnight = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
    0,
    0,
    0,
  );
  return Math.max(1, Math.ceil((nextMidnight - nowMs) / 1000));
}

function createDayState(dayKey: string): DayState {
  return {
    dayKey,
    globalCount: 0,
    featureCounts: new Map(),
    ipFeatureCounts: new Map(),
  };
}

function ensureCurrentDay(nowMs: number): DayState {
  const currentKey = getUtcDayKey(nowMs);
  if (dayState.dayKey !== currentKey) {
    dayState = createDayState(currentKey);
  }
  return dayState;
}

function pruneMapIfFull<K, V>(map: Map<K, V>, max: number): void {
  if (map.size < max) return;
  const oldest = map.keys().next().value;
  if (oldest !== undefined) map.delete(oldest);
}

function normalizeClientKey(raw: string | undefined): string {
  const cleaned = (raw || 'anonymous').trim().slice(0, 96);
  return cleaned || 'anonymous';
}

/**
 * Checks (and increments) the short per-IP burst rate limit for an AI route.
 * Safe to call at the Express middleware layer even for cache hits or bad inputs.
 */
export function checkAiMinuteLimit(
  feature: AiFeature,
  clientKey: string | undefined,
  nowMs = Date.now(),
): QuotaCheckResult {
  const limits = getFeatureLimits(feature);
  const safeIp = normalizeClientKey(clientKey);
  const bucketKey = `${feature}::${safeIp}`;
  const state = ensureCurrentDay(nowMs);
  const globalCap = getGlobalDailyCap();
  const globalRemaining = Math.max(0, globalCap - state.globalCount);
  const ipKey = `${feature}::${safeIp}`;
  const ipRemaining = Math.max(0, limits.perIpPerDay - (state.ipFeatureCounts.get(ipKey) ?? 0));
  const featureRemaining = Math.max(0, limits.globalPerDay - (state.featureCounts.get(feature) ?? 0));
  const remainingToday = Math.min(globalRemaining, ipRemaining, featureRemaining);

  const bucket = minuteBuckets.get(bucketKey);
  if (!bucket || nowMs >= bucket.resetAt) {
    pruneMapIfFull(minuteBuckets, MAX_TRACKED_KEYS);
    minuteBuckets.set(bucketKey, { count: 1, resetAt: nowMs + MINUTE_MS });
    return { allowed: true, remainingToday };
  }

  if (bucket.count >= limits.perIpPerMinute) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - nowMs) / 1000));
    return {
      allowed: false,
      remainingToday,
      retryAfterSeconds: retryAfter,
      scope: 'minute',
      message: `${limits.label} is limited to ${limits.perIpPerMinute} requests per minute. Please wait ${retryAfter}s and try again.`,
    };
  }

  bucket.count += 1;
  return { allowed: true, remainingToday };
}

/**
 * Consumes 1 unit of daily Gemini quota right before issuing a real upstream
 * Gemini API call (so validation errors and cache hits never waste daily cap).
 * Enforces per-IP daily cap, per-feature global daily cap, and combined global daily cap.
 */
export function consumeAiDailyQuota(
  feature: AiFeature,
  clientKey: string | undefined,
  nowMs = Date.now(),
): QuotaCheckResult {
  const limits = getFeatureLimits(feature);
  const safeIp = normalizeClientKey(clientKey);
  const state = ensureCurrentDay(nowMs);
  const globalCap = getGlobalDailyCap();
  const retryAfter = secondsUntilNextUtcDay(nowMs);

  if (state.globalCount >= globalCap) {
    return {
      allowed: false,
      remainingToday: 0,
      retryAfterSeconds: retryAfter,
      scope: 'global_day',
      message:
        'Daily AI limit reached for GranthSetu today. Regular book search and offline reading still work normally.',
    };
  }

  const featureCount = state.featureCounts.get(feature) ?? 0;
  if (featureCount >= limits.globalPerDay) {
    return {
      allowed: false,
      remainingToday: 0,
      retryAfterSeconds: retryAfter,
      scope: 'feature_day',
      message: `${limits.label} has reached its daily limit for today. Please try again tomorrow.`,
    };
  }

  const ipKey = `${feature}::${safeIp}`;
  const isBackground = feature === 'embeddingIndex';
  const ipCount = state.ipFeatureCounts.get(ipKey) ?? 0;
  if (!isBackground && ipCount >= limits.perIpPerDay) {
    return {
      allowed: false,
      remainingToday: 0,
      retryAfterSeconds: retryAfter,
      scope: 'ip_day',
      message: `You reached today's ${limits.label.toLowerCase()} limit (${limits.perIpPerDay}/day). It resets at 00:00 UTC.`,
    };
  }

  state.globalCount += 1;
  state.featureCounts.set(feature, featureCount + 1);
  if (!isBackground) {
    pruneMapIfFull(state.ipFeatureCounts, MAX_TRACKED_KEYS);
    state.ipFeatureCounts.set(ipKey, ipCount + 1);
  }

  const globalRemaining = Math.max(0, globalCap - state.globalCount);
  const featureRemaining = Math.max(0, limits.globalPerDay - (featureCount + 1));
  const ipRemaining = isBackground
    ? featureRemaining
    : Math.max(0, limits.perIpPerDay - (ipCount + 1));

  return {
    allowed: true,
    remainingToday: Math.min(globalRemaining, featureRemaining, ipRemaining),
  };
}

/**
 * Helper for tests to reset in-memory rate-limit counters cleanly.
 */
export function resetAiRateLimitsForTests(): void {
  minuteBuckets.clear();
  dayState = createDayState(getUtcDayKey(Date.now()));
}
