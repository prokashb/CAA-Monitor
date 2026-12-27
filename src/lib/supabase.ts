import { createClient, type SupabaseClient, type User as SupabaseAuthUser } from '@supabase/supabase-js';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'prokashbarman@gmail.com';

function readEnv(names: string[]): string {
  const metaEnv = (typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env as Record<string, string | undefined>)
    : {}) as Record<string, string | undefined>;
  const procEnv =
    typeof process !== 'undefined' && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  for (const name of names) {
    const val = (metaEnv[name] ?? procEnv[name] ?? '').trim();
    if (val) return val;
  }
  return '';
}

export const SUPABASE_URL = readEnv(['VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']);
export const SUPABASE_ANON_KEY = readEnv([
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
]);

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Safe placeholder URL/key prevents module-load crash when env vars are not yet added.
// All auth/DB calls check isSupabaseConfigured and display a clear setup notice instead.
export const supabase: SupabaseClient = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'public-anon-placeholder',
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
