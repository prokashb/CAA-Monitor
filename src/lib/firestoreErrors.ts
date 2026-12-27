import { auth } from './supabase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const FIRESTORE_UPGRADE_URL = 'https://supabase.com/dashboard';

let quotaExceededFlag = false;
const quotaListeners = new Set<(exceeded: boolean) => void>();

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return msg.includes('over_request_rate_limit') || msg.includes('quota exceeded');
}

export function isFirestoreQuotaExceeded(): boolean {
  return quotaExceededFlag;
}

export function markFirestoreQuotaExceeded(): void {
  if (quotaExceededFlag) return;
  quotaExceededFlag = true;
  for (const listener of quotaListeners) {
    try {
      listener(true);
    } catch {
      // ignore
    }
  }
}

export function resetFirestoreQuotaState(): void {
  if (!quotaExceededFlag) return;
  quotaExceededFlag = false;
  for (const listener of quotaListeners) {
    try {
      listener(false);
    } catch {
      // ignore
    }
  }
}

export function subscribeFirestoreQuotaState(listener: (exceeded: boolean) => void): () => void {
  quotaListeners.add(listener);
  listener(quotaExceededFlag);
  return () => {
    quotaListeners.delete(listener);
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isQuotaExceededError(error)) {
    markFirestoreQuotaExceeded();
    console.warn('Supabase rate limit reached on', operationType, path);
    throw new Error('Supabase request rate limit reached. Please wait a moment and try again.');
  }

  const rawMsg = error instanceof Error ? error.message : String(error);
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: rawMsg,
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo: user?.providerData || [],
    },
    operationType,
    path,
  };
  console.error('Supabase Error:', JSON.stringify(errInfo));
  throw new Error(rawMsg || 'Database operation failed.');
}
