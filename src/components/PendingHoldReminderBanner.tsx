import React from 'react';
import { AlertTriangle, ArrowRight, Ban, Clock, Download, GitBranch } from 'lucide-react';

interface PendingHoldReminderBannerProps {
  /** Number of cleared cases currently pending to be forwarded to DM */
  pendingDmCount: number;
  /** Old cases (<= Sep 2026) ready to forward to DM */
  pendingDmOld?: number;
  /** New cases (SIB + SP/DCP complete) ready to forward to DM */
  pendingDmNewBoth?: number;
  /** Cases currently blocked at Stage 04 awaiting SP/DCP report */
  pendingSpDcpCount?: number;
  /** Total applicants currently placed ON HOLD (blocked from DM) */
  onHoldCount: number;
  /** Subset of held cases that would otherwise be eligible for DM forwarding */
  onHoldEligiblePendingDm?: number;
  /** Optional scope text such as "Both IAS Officers" or "Mohd Suboor Khan, IAS" */
  scopeLabel?: string;
  /** Whether to show a quick button to open the 7-Stage Pipeline page */
  showOpenPipelineButton?: boolean;
  onOpenPipeline?: () => void;
  /** Quick filter buttons into Case Registry */
  onViewPending?: () => void;
  onViewHeld?: () => void;
  /** Optional direct Excel export actions */
  exportingKey?: string | null;
  onDownloadPendingExcel?: () => void;
  onDownloadHeldExcel?: () => void;
}

export function PendingHoldReminderBanner({
  pendingDmCount,
  pendingDmOld = 0,
  pendingDmNewBoth = 0,
  pendingSpDcpCount = 0,
  onHoldCount,
  onHoldEligiblePendingDm = 0,
  scopeLabel,
  showOpenPipelineButton = false,
  onOpenPipeline,
  onViewPending,
  onViewHeld,
  exportingKey = null,
  onDownloadPendingExcel,
  onDownloadHeldExcel,
}: PendingHoldReminderBannerProps) {
  const showPending = pendingDmCount > 0 || pendingSpDcpCount > 0;
  const showHold = onHoldCount > 0;

  if (!showPending && !showHold) {
    return null;
  }

  return (
    <section
      aria-label="Pending and On Hold case reminders"
      className={`no-print grid grid-cols-1 gap-3.5 ${
        showPending && showHold ? 'lg:grid-cols-2' : ''
      }`}
    >
      {showPending && (
        <div
          role="alert"
          className="reminder-blink-amber rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="mt-1 flex items-center justify-center shrink-0">
              <span
                className="w-2.5 h-2.5 rounded-full bg-amber-600 reminder-dot-blink"
                aria-hidden="true"
              />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-900">
                <span className="reminder-dot-blink inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Reminder · Pending Cases
                </span>
                {scopeLabel && (
                  <span className="font-medium normal-case tracking-normal text-amber-800">
                    · {scopeLabel}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm font-semibold text-amber-950 leading-snug">
                {pendingDmCount > 0 ? (
                  <>
                    <span className="font-mono tabular-nums text-base font-bold">
                      {pendingDmCount.toLocaleString('en-IN')}
                    </span>{' '}
                    pending case{pendingDmCount === 1 ? ' is' : 's are'} waiting to be forwarded to
                    DM.
                  </>
                ) : (
                  <>
                    <span className="font-mono tabular-nums text-base font-bold">
                      {pendingSpDcpCount.toLocaleString('en-IN')}
                    </span>{' '}
                    case{pendingSpDcpCount === 1 ? ' is' : 's are'} pending SP/DCP report at Stage
                    04.
                  </>
                )}
              </p>
              <p className="text-[11px] text-amber-900/90">
                {pendingDmOld > 0 || pendingDmNewBoth > 0 ? (
                  <>
                    Old (SIB only):{' '}
                    <strong className="font-mono">{pendingDmOld.toLocaleString('en-IN')}</strong> ·
                    New (Both SIB &amp; SP/DCP):{' '}
                    <strong className="font-mono">
                      {pendingDmNewBoth.toLocaleString('en-IN')}
                    </strong>
                  </>
                ) : (
                  'Cleared cases excluding already forwarded, granted, and on-hold applicants.'
                )}
                {pendingDmCount > 0 && pendingSpDcpCount > 0 && (
                  <>
                    {' '}
                    · Awaiting SP/DCP:{' '}
                    <strong className="font-mono">
                      {pendingSpDcpCount.toLocaleString('en-IN')}
                    </strong>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {showOpenPipelineButton && onOpenPipeline && (
              <button
                type="button"
                onClick={onOpenPipeline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 transition-colors whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5" />
                7-Stage Pipeline
              </button>
            )}
            {onViewPending && pendingDmCount > 0 && (
              <button
                type="button"
                onClick={onViewPending}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-400 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap"
              >
                View Pending
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onDownloadPendingExcel && pendingDmCount > 0 && (
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={onDownloadPendingExcel}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-400 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingKey === 'pending_forward_dm' ? '...' : '.xlsx'}
              </button>
            )}
          </div>
        </div>
      )}

      {showHold && (
        <div
          role="alert"
          className="reminder-blink-rose rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="mt-1 flex items-center justify-center shrink-0">
              <span
                className="w-2.5 h-2.5 rounded-full bg-rose-600 reminder-dot-blink"
                aria-hidden="true"
              />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-900">
                <span className="reminder-dot-blink inline-flex items-center gap-1">
                  <Ban className="w-3.5 h-3.5" />
                  Reminder · Hold Cases
                </span>
                {scopeLabel && (
                  <span className="font-medium normal-case tracking-normal text-rose-800">
                    · {scopeLabel}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm font-semibold text-rose-950 leading-snug">
                <span className="font-mono tabular-nums text-base font-bold">
                  {onHoldCount.toLocaleString('en-IN')}
                </span>{' '}
                applicant{onHoldCount === 1 ? ' is' : 's are'} currently ON HOLD &amp; blocked from
                DM forwarding.
              </p>
              <p className="text-[11px] text-rose-900/90 flex flex-wrap items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                Excluded from pending downloads until unheld
                {onHoldEligiblePendingDm > 0
                  ? ` (${onHoldEligiblePendingDm.toLocaleString('en-IN')} otherwise ready for DM)`
                  : ''}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onViewHeld && (
              <button
                type="button"
                onClick={onViewHeld}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 transition-colors whitespace-nowrap"
              >
                View / Unhold
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onDownloadHeldExcel && (
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={onDownloadHeldExcel}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-950 bg-white border border-rose-400 rounded-lg hover:bg-rose-100 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingKey === 'on_hold' ? '...' : '.xlsx'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
