import React from 'react';
import { AlertTriangle, ExternalLink, RotateCcw } from 'lucide-react';
import { FIRESTORE_UPGRADE_URL, resetFirestoreQuotaState } from '../lib/firestoreErrors';

export function FirestoreQuotaBanner() {
  return (
    <div
      role="alert"
      className="no-print bg-amber-50 border-b border-amber-300 px-5 lg:px-8 py-3 text-amber-950"
    >
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="font-semibold">
              Daily Firestore free-tier write limit reached.
            </strong>{' '}
            Writes are paused to prevent errors. Free-tier write quota resets automatically at{' '}
            <strong className="font-semibold">midnight Pacific time</strong>, or upgrade your
            Firestore database plan to resume saving immediately.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => resetFirestoreQuotaState()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 bg-white text-amber-950 font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry Writes
          </button>
          <a
            href={FIRESTORE_UPGRADE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold hover:bg-amber-950 transition-colors whitespace-nowrap"
          >
            Upgrade Database in Firebase Console
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
