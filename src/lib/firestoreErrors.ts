import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';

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

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

const QUOTA_STORAGE_KEY = `caa_firestore_quota_exceeded_pt_${firebaseConfig.firestoreDatabaseId}`;

function getCurrentPacificDateKey(): string {
  try {
    // Quota resets daily at midnight Pacific time
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function readPersistedQuotaFlag(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(QUOTA_STORAGE_KEY) === getCurrentPacificDateKey();
  } catch {
    return false;
  }
}

function writePersistedQuotaFlag(exceeded: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (exceeded) {
      window.localStorage.setItem(QUOTA_STORAGE_KEY, getCurrentPacificDateKey());
    } else {
      window.localStorage.removeItem(QUOTA_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

let quotaExceededFlag = readPersistedQuotaFlag();
const quotaListeners = new Set<(exceeded: boolean) => void>();

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  );
}

export function isFirestoreQuotaExceeded(): boolean {
  if (quotaExceededFlag && !readPersistedQuotaFlag()) {
    // Midnight Pacific passed while the tab stayed open — reset automatically
    quotaExceededFlag = false;
  }
  return quotaExceededFlag;
}

export function markFirestoreQuotaExceeded(): void {
  writePersistedQuotaFlag(true);
  if (quotaExceededFlag) return;
  quotaExceededFlag = true;
  for (const listener of quotaListeners) {
    try {
      listener(true);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function resetFirestoreQuotaState(): void {
  writePersistedQuotaFlag(false);
  if (!quotaExceededFlag) return;
  quotaExceededFlag = false;
  for (const listener of quotaListeners) {
    try {
      listener(false);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeFirestoreQuotaState(listener: (exceeded: boolean) => void): () => void {
  quotaListeners.add(listener);
  listener(isFirestoreQuotaExceeded());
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
    console.warn('Firestore daily quota reached on', operationType, path);
    throw new Error(
      'Daily Firestore free-tier write quota limit has been reached. Quota resets at midnight Pacific time, or you can upgrade the database plan in the Firebase Console.'
    );
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
