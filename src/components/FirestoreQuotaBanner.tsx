import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { resetFirestoreQuotaState } from '../lib/firestoreErrors';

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
            <strong className="font-semibold">Supabase rate limit reached.</strong> Writes are
            temporarily paused. Please wait a moment and retry.
          </p>
        </div>
        <button
          type="button"
          onClick={() => resetFirestoreQuotaState()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 bg-white text-amber-950 font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Retry Writes
        </button>
      </div>
    </div>
  );
}
