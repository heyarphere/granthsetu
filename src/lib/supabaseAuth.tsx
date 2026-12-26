import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

export interface PublicAuthConfig {
  configured: boolean;
  url: string;
  anonKey: string;
}

let cachedConfigPromise: Promise<PublicAuthConfig> | null = null;
let cachedClient: SupabaseClient | null = null;
let cachedClientKey = '';

function readBuildTimeConfig(): PublicAuthConfig | null {
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const url = metaEnv?.VITE_SUPABASE_URL?.trim() ?? '';
  const anonKey = metaEnv?.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  if (url && anonKey && /^https?:\/\//i.test(url)) {
    return { configured: true, url: url.replace(/\/$/, ''), anonKey };
  }
  return null;
}

export async function loadPublicAuthConfig(): Promise<PublicAuthConfig> {
  const buildConfig = readBuildTimeConfig();
  if (buildConfig) return buildConfig;

  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch('/api/auth/config')
      .then(async (res) => {
        if (!res.ok) return { configured: false, url: '', anonKey: '' };
        const data = (await res.json()) as Partial<PublicAuthConfig>;
        if (data.configured && data.url && data.anonKey && /^https?:\/\//i.test(data.url)) {
          return {
            configured: true,
            url: data.url.replace(/\/$/, ''),
            anonKey: data.anonKey,
          };
        }
        return { configured: false, url: '', anonKey: '' };
      })
      .catch(() => ({ configured: false, url: '', anonKey: '' }));
  }

  return cachedConfigPromise;
}

export async function getSupabaseAuthClient(): Promise<SupabaseClient | null> {
  const cfg = await loadPublicAuthConfig();
  if (!cfg.configured) return null;

  const key = `${cfg.url}::${cfg.anonKey.slice(0, 12)}`;
  if (!cachedClient || cachedClientKey !== key) {
    cachedClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    });
    cachedClientKey = key;
  }

  return cachedClient;
}

export function getDisplayNameFromUser(user: User | null | undefined): string {
  if (!user) return '';
  const meta = user.user_metadata as Record<string, unknown> | undefined;
  const fromMeta =
    (typeof meta?.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta?.name === 'string' && meta.name.trim()) ||
    '';
  if (fromMeta) return fromMeta;
  const email = user.email ?? '';
  return email.includes('@') ? email.split('@')[0] : 'Reader';
}

export interface AuthContextValue {
  configured: boolean | null;
  loading: boolean;
  session: Session | null;
  user: User | null;
  displayName: string;
  passwordRecovery: boolean;
  clearPasswordRecovery: () => void;
  getClient: () => Promise<SupabaseClient | null>;
  signOut: () => Promise<{ error: string | null }>;
  deleteAccount: () => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const init = async () => {
      const client = await getSupabaseAuthClient();
      if (!active) return;

      if (!client) {
        setConfigured(false);
        setLoading(false);
        return;
      }

      setConfigured(true);

      const { data: sessionData } = await client.auth.getSession();
      if (!active) return;
      setSession(sessionData.session ?? null);
      setLoading(false);

      const params = new URLSearchParams(window.location.search);
      if (params.get('auth') === 'reset') {
        setPasswordRecovery(true);
      }

      const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
        if (!active) return;
        setSession(nextSession ?? null);
        if (event === 'PASSWORD_RECOVERY') {
          setPasswordRecovery(true);
        }
        if (event === 'SIGNED_OUT') {
          setPasswordRecovery(false);
        }
      });
      unsubscribe = () => listener.subscription.unsubscribe();
    };

    void init();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const signOut = useCallback(async () => {
    const client = await getSupabaseAuthClient();
    if (!client) {
      setSession(null);
      return { error: null };
    }
    const { error } = await client.auth.signOut();
    if (error) {
      return { error: error.message };
    }
    setSession(null);
    setPasswordRecovery(false);
    return { error: null };
  }, []);

  const deleteAccount = useCallback(async () => {
    const client = await getSupabaseAuthClient();
    if (!client) {
      return { error: 'Supabase Auth is not connected right now.' };
    }
    const { data: freshSession } = await client.auth.getSession();
    const accessToken = freshSession.session?.access_token || session?.access_token || '';
    if (!accessToken) {
      return { error: 'Please sign in again before deleting your account.' };
    }

    try {
      const res = await fetch('/api/account', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ confirm: 'DELETE' }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; deleted?: boolean };
      if (!res.ok || !payload.deleted) {
        return {
          error: payload.error || 'Could not delete your account right now. Please try again.',
        };
      }
    } catch {
      return { error: 'Could not reach the server to delete your account.' };
    }

    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    setSession(null);
    setPasswordRecovery(false);
    return { error: null };
  }, [session]);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecovery(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured,
      loading,
      session,
      user: session?.user ?? null,
      displayName: getDisplayNameFromUser(session?.user),
      passwordRecovery,
      clearPasswordRecovery,
      getClient: getSupabaseAuthClient,
      signOut,
      deleteAccount,
    }),
    [configured, loading, session, passwordRecovery, clearPasswordRecovery, signOut, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
