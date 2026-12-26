const SUPABASE_TIMEOUT_MS = Number(process.env.SUPABASE_TIMEOUT_MS || 8000);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AccountDeleteError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function getSupabaseAdminConfig(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
} | null {
  const isPlaceholder = (v: string) => /\/\/(xxxx|your[-_]?project|example)\./i.test(v);
  const urlCandidates = [process.env.SUPABASE_URL, process.env.VITE_SUPABASE_URL]
    .map((v) => (v || '').trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const url = urlCandidates.find((v) => /^https?:\/\//i.test(v) && !isPlaceholder(v)) ?? '';
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey =
    (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim() ||
    serviceRoleKey;

  if (!url || !serviceRoleKey) return null;
  return { url, anonKey, serviceRoleKey };
}

export function extractBearerToken(headerValue: unknown): string | null {
  if (typeof headerValue !== 'string') return null;
  const match = headerValue.match(/^Bearer\s+([^\s]{20,})$/i);
  return match ? match[1].trim() : null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = SUPABASE_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    timeoutMs,
  );
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies the caller's Supabase access token with Supabase Auth and permanently
 * deletes ONLY that verified user's Auth account using the server-side
 * SUPABASE_SERVICE_ROLE_KEY. Never trusts a user ID from the request body.
 */
export async function deleteVerifiedSupabaseAccount(input: {
  authorizationHeader: unknown;
  confirm: unknown;
}): Promise<{ deleted: true }> {
  const confirmStr = typeof input.confirm === 'string' ? input.confirm.trim() : '';
  if (confirmStr !== 'DELETE') {
    throw new AccountDeleteError('Please type DELETE to confirm account deletion.', 400);
  }

  const accessToken = extractBearerToken(input.authorizationHeader);
  if (!accessToken) {
    throw new AccountDeleteError('Please sign in again before deleting your account.', 401);
  }

  const config = getSupabaseAdminConfig();
  if (!config) {
    throw new AccountDeleteError(
      'Account deletion is not configured on the server yet (missing server Supabase key).',
      503,
    );
  }

  // Step 1: Verify the token directly against Supabase Auth /auth/v1/user
  let userRes: Response;
  try {
    userRes = await fetchWithTimeout(`${config.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: config.anonKey,
      },
    });
  } catch {
    throw new AccountDeleteError('Could not verify your session right now. Please try again.', 502);
  }

  if (userRes.status === 401 || userRes.status === 403) {
    throw new AccountDeleteError('Your session expired or is invalid. Please sign in again.', 401);
  }
  if (!userRes.ok) {
    throw new AccountDeleteError('Could not verify your session right now. Please try again.', 502);
  }

  let verifiedUserId = '';
  try {
    const userPayload = (await userRes.json()) as { id?: unknown };
    verifiedUserId = typeof userPayload.id === 'string' ? userPayload.id.trim() : '';
  } catch {
    throw new AccountDeleteError('Could not verify your account identity.', 502);
  }

  if (!UUID_RE.test(verifiedUserId)) {
    throw new AccountDeleteError('Could not verify your account identity.', 401);
  }

  // Step 2: Permanently delete ONLY the verified user ID via Supabase Admin API
  // Newer sb_secret_ keys use `apikey` only; legacy JWT service_role keys use both headers.
  const adminHeaders: Record<string, string> = config.serviceRoleKey.startsWith('sb_secret_')
    ? { apikey: config.serviceRoleKey }
    : {
        Authorization: `Bearer ${config.serviceRoleKey}`,
        apikey: config.serviceRoleKey,
      };

  let deleteRes: Response;
  try {
    deleteRes = await fetchWithTimeout(
      `${config.url}/auth/v1/admin/users/${encodeURIComponent(verifiedUserId)}`,
      {
        method: 'DELETE',
        headers: adminHeaders,
      },
    );
  } catch {
    throw new AccountDeleteError('Could not reach authentication service to delete your account.', 502);
  }

  if (!deleteRes.ok && deleteRes.status !== 404) {
    throw new AccountDeleteError('Could not delete your account right now. Please try again.', 502);
  }

  return { deleted: true };
}
