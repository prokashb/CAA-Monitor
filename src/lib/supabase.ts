import { createClient, type SupabaseClient, type User as SupabaseAuthUser } from '@supabase/supabase-js';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'prokashbarman@gmail.com';

function stripQuotes(val: string | undefined): string {
  if (typeof val !== 'string') return '';
  return val
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function readProcessEnv(name: string): string {
  if (typeof process === 'undefined' || !process.env) return '';
  return stripQuotes(process.env[name]);
}

function normalizeSupabaseUrl(raw: string): { url: string; error: string | null } {
  const cleaned = stripQuotes(raw);
  if (!cleaned) return { url: '', error: null };

  // Ignore common placeholder values instead of crashing or making bad network calls
  if (/^(your|replace|example|<|\$)/i.test(cleaned) || /your[-_ ]?project/i.test(cleaned)) {
    return {
      url: '',
      error:
        'VITE_SUPABASE_URL is still a placeholder. Set it to your real Project URL (https://<project-ref>.supabase.co).',
    };
  }

  let candidate = cleaned;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^localhost(:\d+)?(\/.*)?$/i.test(candidate)) {
      candidate = `http://${candidate}`;
    } else {
      return {
        url: '',
        error:
          'VITE_SUPABASE_URL must be a valid HTTP or HTTPS URL (for example: https://<project-ref>.supabase.co).',
      };
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        url: '',
        error: 'VITE_SUPABASE_URL must start with https:// or http://.',
      };
    }
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return {
        url: '',
        error: 'VITE_SUPABASE_URL has an invalid hostname.',
      };
    }
    const cleanPath = parsed.pathname
      .replace(/\/+$/, '')
      .replace(/\/(rest|auth|realtime|storage|functions|graphql)\/v\d+$/i, '');
    return { url: `${parsed.origin}${cleanPath}`, error: null };
  } catch {
    return {
      url: '',
      error:
        'VITE_SUPABASE_URL must be a valid HTTP or HTTPS URL (for example: https://<project-ref>.supabase.co).',
    };
  }
}

// Use explicit static import.meta.env references so Vite reliably inlines them in dev and production builds,
// while guarding against undefined import.meta.env when evaluated under Node/tsx.
const hasMetaEnv = typeof import.meta !== 'undefined' && Boolean(import.meta.env);

const rawSupabaseUrl =
  stripQuotes(hasMetaEnv ? import.meta.env.VITE_SUPABASE_URL : undefined) ||
  stripQuotes(hasMetaEnv ? import.meta.env.NEXT_PUBLIC_SUPABASE_URL : undefined) ||
  readProcessEnv('VITE_SUPABASE_URL') ||
  readProcessEnv('NEXT_PUBLIC_SUPABASE_URL');

const rawSupabaseAnonKey =
  stripQuotes(hasMetaEnv ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined) ||
  stripQuotes(hasMetaEnv ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY : undefined) ||
  stripQuotes(hasMetaEnv ? import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : undefined) ||
  stripQuotes(hasMetaEnv ? import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY : undefined) ||
  readProcessEnv('VITE_SUPABASE_ANON_KEY') ||
  readProcessEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ||
  readProcessEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY') ||
  readProcessEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');

const normalizedUrlResult = normalizeSupabaseUrl(rawSupabaseUrl);

export const SUPABASE_URL = normalizedUrlResult.url;
export const SUPABASE_ANON_KEY = rawSupabaseAnonKey;
export const supabaseConfigError: string | null = normalizedUrlResult.error;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Safe fallback URL/key guarantees createClient never throws at module load even if env vars are missing or malformed.
const SAFE_FALLBACK_URL = 'https://placeholder.supabase.co';
const SAFE_FALLBACK_KEY = 'public-anon-placeholder';

export const supabase: SupabaseClient = createClient(
  SUPABASE_URL || SAFE_FALLBACK_URL,
  SUPABASE_ANON_KEY || SAFE_FALLBACK_KEY,
  {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  }
);

export interface AppAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoURL: string | null;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: Array<{
    providerId: string;
    email: string | null;
  }>;
}

let cachedAuthUser: AppAuthUser | null = null;

export function getCurrentAuthUser(): AppAuthUser | null {
  return cachedAuthUser;
}

export function setCurrentAuthUser(user: AppAuthUser | null): void {
  cachedAuthUser = user;
}

export function mapSupabaseUser(user: SupabaseAuthUser | null | undefined): AppAuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const provider =
    typeof appMeta.provider === 'string' && appMeta.provider
      ? appMeta.provider
      : user.identities?.[0]?.provider ?? 'google';
  const emailVerified = Boolean(
    user.email_confirmed_at ||
      user.confirmed_at ||
      meta.email_verified === true ||
      provider === 'google'
  );
  const displayName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (user.email ? user.email.split('@')[0] : null);
  const photoURL =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;
  return {
    uid: user.id,
    email: user.email ?? null,
    emailVerified,
    displayName,
    photoURL,
    isAnonymous: Boolean(user.is_anonymous),
    tenantId: null,
    providerData: [
      {
        providerId: provider === 'google' ? 'google.com' : provider,
        email: user.email ?? null,
      },
    ],
  };
}

export const auth = {
  get currentUser(): AppAuthUser | null {
    return cachedAuthUser;
  },
};

export async function signInWithGoogleSupabase(): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error(
      supabaseConfigError ||
        'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Settings -> Secrets and reload.'
    );
  }
  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw new Error(error.message || 'Unable to start Google Sign-In.');
  }
}

export async function signOutSupabase(): Promise<void> {
  cachedAuthUser = null;
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(error.message || 'Unable to sign out.');
  }
}
