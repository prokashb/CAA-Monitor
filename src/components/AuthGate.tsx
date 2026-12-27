import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileDown,
  GitBranch,
  LogIn,
  LogOut,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import type { AppAuthUser as User } from '../lib/supabase';
import {
  DESK_ID,
  DISTRICT_NAME,
  OFFICE_NAME,
  PIPELINE_STAGES,
  PORTAL_TITLE,
  SHIFTS,
  STAKEHOLDER_UNITS,
  deriveDmForwardingStatusFromDesk,
  formatReportDateDisplay,
  formatSavedTimestamp,
  getCurrentShiftByClock,
  getTodayIsoDate,
  type CallingLogRecord,
  type CallingQueueItem,
  type DeskState,
  type MorningSnapshot,
  type StakeholderUnit,
} from '../types/caa';
import type { AccessGateState } from '../hooks/useCaaDesk';
import type { MemberRequestRecord } from '../lib/firestoreStore';
import {
  buildDailyIncrementCycles,
  exportDailyIncrementPdf,
  formatSignedIncrement,
} from '../lib/dailyIncrementReport';
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  consumeOAuthErrorFromUrl,
  isEmbeddedInIframe,
  isSupabaseConfigured,
  supabaseConfigError,
} from '../lib/supabase';
import { buildCallingDeskStandaloneHtml } from '../lib/callingDeskStandaloneHtml';
import { DailyIncrementReportView } from './DailyIncrementReportView';
import { AbsenteeCallingDeskView } from './AbsenteeCallingDeskView';
import { AbsenteeCallingReportView } from './AbsenteeCallingReportView';
import { FirestoreQuotaBanner } from './FirestoreQuotaBanner';
import { PendingHoldReminderBanner } from './PendingHoldReminderBanner';

interface AuthGateProps {
  statusLoading: boolean;
  accessGateState: AccessGateState;
  firebaseUser: User | null;
  myMemberRequest: MemberRequestRecord | null;
  desk: DeskState;
  morningSnapshots: MorningSnapshot[];
  publicDataLoaded: boolean;
  callingQueueItems: CallingQueueItem[];
  callingLogs: CallingLogRecord[];
  callingDataLoaded: boolean;
  callingDataError?: string | null;
  onRetryCallingData?: () => void;
  redirectedFromOldUrl: boolean;
  quotaExceeded: boolean;
  onDismissRedirectBanner: () => void;
  onSignInWithGoogle: () => Promise<void>;
  onSubmitMemberRequest: (input: {
    displayName: string;
    designation: string;
    requestedUnit: StakeholderUnit;
    requestedAccessLevel: 'view' | 'full' | 'deo';
    note: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

const ROLE_PRESETS: {
  label: string;
  designation: string;
  unit: StakeholderUnit;
  accessLevel: 'view' | 'full' | 'deo';
}[] = [
  {
    label: 'Mohd Suboor Khan, IAS (View Access)',
    designation: 'IAS Hearing Officer',
    unit: 'IAS Nodal',
    accessLevel: 'view',
  },
  {
    label: 'Saksham Bhatia, IAS (View Access)',
    designation: 'IAS Hearing Officer',
    unit: 'IAS Nodal',
    accessLevel: 'view',
  },
  {
    label: 'BDO / BDMO Officer (View or Editor)',
    designation: 'Block Officer',
    unit: 'BDO Desk',
    accessLevel: 'view',
  },
  {
    label: 'Operational Desk Coordinator (Editor)',
    designation: 'Desk Coordinator',
    unit: 'BDO Desk',
    accessLevel: 'full',
  },
  {
    label: 'Data Entry Operator (DEO Entry & Attendance)',
    designation: 'Data Entry Operator',
    unit: 'BDO Desk',
    accessLevel: 'deo',
  },
];

export function AuthGate({
  statusLoading,
  accessGateState,
  firebaseUser,
  myMemberRequest,
  desk,
  morningSnapshots,
  publicDataLoaded,
  callingQueueItems,
  callingLogs,
  callingDataLoaded,
  callingDataError = null,
  onRetryCallingData,
  redirectedFromOldUrl,
  quotaExceeded,
  onDismissRedirectBanner,
  onSignInWithGoogle,
  onSubmitMemberRequest,
  onSignOut,
}: AuthGateProps) {
  const [publicViewMode, setPublicViewMode] = useState<
    'signin' | 'pipeline' | 'increment-report' | 'calling-desk' | 'calling-report'
  >(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = (params.get('view') || '').toLowerCase();
      const h = window.location.hash.replace(/^#/, '').toLowerCase();
      const key = q || h;
      if (key === 'pipeline' || key === '7-stage-pipeline') return 'pipeline';
      if (key === 'calling-desk' || key === 'calling' || key === 'absentee-calling') {
        return 'calling-desk';
      }
      if (key === 'calling-report') return 'calling-report';
      if (key === 'increment-report') return 'increment-report';
    } catch {
      // ignore URL parsing errors
    }
    return 'signin';
  });

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const currentView = url.searchParams.get('view');
      const nextView = publicViewMode === 'signin' ? null : publicViewMode;
      if (currentView === nextView) return;
      if (nextView === null) {
        url.searchParams.delete('view');
      } else {
        url.searchParams.set('view', nextView);
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore history restrictions
    }
  }, [publicViewMode]);
  const [signingIn, setSigningIn] = useState(false);
  const [submittingReq, setSubmittingReq] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const oauthErr = consumeOAuthErrorFromUrl();
    if (oauthErr) {
      setErrorMsg(oauthErr);
    }
  }, []);

  const [displayName, setDisplayName] = useState(firebaseUser?.displayName ?? '');
  const [designation, setDesignation] = useState('Data Entry Operator');
  const [requestedUnit, setRequestedUnit] = useState<StakeholderUnit>('BDO Desk');
  const [requestedAccessLevel, setRequestedAccessLevel] = useState<'view' | 'full' | 'deo'>('deo');
  const [note, setNote] = useState('');
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const liveTodayIso = getTodayIsoDate(now);
  const liveReportDateDisplay = formatReportDateDisplay(liveTodayIso);
  const liveShift = getCurrentShiftByClock(now);
  const liveShiftMeta = SHIFTS.find((s) => s.id === liveShift);
  const lastSavedDisplay = formatSavedTimestamp(desk.updatedAtIso, liveTodayIso);

  // Live reconciled figures directly from portalState/live (identical to Overview, SITREP, and Daily Increment Report)
  const reconciledStats = useMemo(() => {
    const suboorTotal = desk.suboorBaselineTotal;
    const suboorAttended = desk.suboorBaselineAttended;
    const suboorPendingHearing = Math.max(0, suboorTotal - suboorAttended);
    const suboorAttPct = suboorTotal > 0 ? (suboorAttended / suboorTotal) * 100 : 0;

    const sakshamTotal = desk.sakshamBaselineTotal;
    const sakshamAttended = desk.sakshamBaselineAttended;
    const sakshamPendingHearing = Math.max(0, sakshamTotal - sakshamAttended);
    const sakshamAttPct = sakshamTotal > 0 ? (sakshamAttended / sakshamTotal) * 100 : 0;

    const combinedTotal = suboorTotal + sakshamTotal;
    const combinedAttended = suboorAttended + sakshamAttended;
    const combinedPendingHearing = suboorPendingHearing + sakshamPendingHearing;
    const combinedAttPct = combinedTotal > 0 ? (combinedAttended / combinedTotal) * 100 : 0;

    const combinedScanning = desk.suboorScanning + desk.sakshamScanning;
    const pendingScanning = Math.max(0, combinedAttended - combinedScanning);
    const combinedUploading = desk.suboorUploading + desk.sakshamUploading;
    const pendingUploading = Math.max(0, combinedAttended - combinedUploading);
    const combinedSib = desk.suboorForwardedSib + desk.sakshamForwardedSib;
    const combinedDm = desk.suboorForwardedDm + desk.sakshamForwardedDm;
    const combinedGranted = desk.suboorCitizenshipGranted + desk.sakshamCitizenshipGranted;

    return {
      suboorTotal,
      suboorAttended,
      suboorPendingHearing,
      suboorAttPct,
      sakshamTotal,
      sakshamAttended,
      sakshamPendingHearing,
      sakshamAttPct,
      combinedTotal,
      combinedAttended,
      combinedPendingHearing,
      combinedAttPct,
      combinedScanning,
      pendingScanning,
      combinedUploading,
      pendingUploading,
      combinedSib,
      combinedDm,
      combinedGranted,
    };
  }, [desk]);

  const latestCycle = useMemo(() => {
    const { activeCycle } = buildDailyIncrementCycles(morningSnapshots, desk);
    return activeCycle;
  }, [morningSnapshots, desk]);

  const publicDmStatus = useMemo(() => deriveDmForwardingStatusFromDesk(desk), [desk]);

  const handlePublicPdfDownload = () => {
    exportDailyIncrementPdf({
      morningSnapshots,
      desk,
      generatedBy: 'Public Report Download',
    });
  };

  const handleDownloadCallingHtml = () => {
    const portalBaseUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const portalReturnUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
    const html = buildCallingDeskStandaloneHtml({
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_ANON_KEY,
      deskId: DESK_ID,
      officeName: OFFICE_NAME,
      districtName: DISTRICT_NAME,
      portalTitle: PORTAL_TITLE,
      portalReturnUrl,
      portalBaseUrl,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CAA_Absentee_Deficiency_Calling_Desk.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (statusLoading || accessGateState === 'loading') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <div className="w-10 h-10 mx-auto rounded-lg bg-[#1E3A8A] text-white flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900">{PORTAL_TITLE}</h1>
          <p className="text-sm text-slate-500">
            Restoring your session and live database records...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between">
      <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-5 lg:px-10 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => setPublicViewMode('signin')}
            className="text-left min-w-0"
          >
            <span className="text-base lg:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap block">
              {PORTAL_TITLE}
            </span>
            <span className="text-xs text-slate-500 hidden sm:block truncate">
              {OFFICE_NAME} · {DISTRICT_NAME}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {publicViewMode !== 'pipeline' && (
            <button
              type="button"
              onClick={() => setPublicViewMode('pipeline')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 transition-colors whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5" />
              7-Stage Pipeline
            </button>
          )}
          {publicViewMode !== 'calling-desk' && (
            <button
              type="button"
              onClick={() => setPublicViewMode('calling-desk')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Absentee Calling Desk
            </button>
          )}
          {publicViewMode !== 'calling-report' && (
            <button
              type="button"
              onClick={() => setPublicViewMode('calling-report')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <ClipboardList className="w-3.5 h-3.5 text-emerald-700" />
              Calling Report
            </button>
          )}
          {publicViewMode === 'signin' ? (
            <button
              type="button"
              onClick={() => setPublicViewMode('increment-report')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#1E3A8A]" />
              Daily Increment Report
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPublicViewMode('signin')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Portal Sign-In
            </button>
          )}
          <button
            type="button"
            onClick={handlePublicPdfDownload}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Download Increment PDF
          </button>
        </div>
      </header>

      {quotaExceeded && <FirestoreQuotaBanner />}

      {!isSupabaseConfigured && (
        <div
          role="alert"
          className="no-print bg-amber-50 border-b border-amber-300 px-6 lg:px-10 py-3 text-xs text-amber-950"
        >
          <strong>Supabase setup required:</strong>{' '}
          {supabaseConfigError ? (
            <>
              <span>{supabaseConfigError} </span>
            </>
          ) : null}
          Add <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> and{' '}
          <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> to your
          environment variables (Settings &rarr; Secrets), run{' '}
          <code className="font-mono font-semibold">supabase/schema.sql</code> in your Supabase SQL
          Editor, and enable the Google provider under Authentication &rarr; Providers.
        </div>
      )}

      {redirectedFromOldUrl && (
        <div className="no-print bg-amber-50 border-b border-amber-200 px-6 lg:px-10 py-2.5 flex items-center justify-between gap-4 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              You have been directed to the active portal link for {OFFICE_NAME}, {DISTRICT_NAME}.
            </span>
          </div>
          <button
            type="button"
            onClick={onDismissRedirectBanner}
            aria-label="Dismiss redirect notice"
            className="text-amber-700 hover:text-amber-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {publicViewMode === 'pipeline' ? (
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 lg:px-8 py-6 space-y-5">
          <div className="no-print bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-slate-900">
                7-Stage Pipeline — Public Summary (No Login Required)
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                Live aggregate counts for {OFFICE_NAME}, {DISTRICT_NAME} · Sign in for Excel
                downloads, PDF export, and Hold/Unhold actions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPublicViewMode('signin')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200/70 transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              Official Portal Sign-In
            </button>
          </div>

          <PendingHoldReminderBanner
            pendingDmCount={publicDmStatus.pendingForwardToDm}
            onHoldCount={0}
            scopeLabel="Combined Public Aggregate (Sign in for Hold details)"
          />

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {PIPELINE_STAGES.map((stage, idx) => {
              const combinedVal = desk[stage.suboorField] + desk[stage.sakshamField];
              const prevVal =
                idx === 0
                  ? reconciledStats.combinedAttended
                  : desk[PIPELINE_STAGES[idx - 1].suboorField] +
                    desk[PIPELINE_STAGES[idx - 1].sakshamField];
              const backlog = Math.max(0, prevVal - combinedVal);
              const pct = Math.min(
                100,
                (combinedVal / Math.max(1, reconciledStats.combinedAttended)) * 100
              );
              return (
                <div
                  key={stage.key}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-3"
                >
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-mono font-semibold" style={{ color: stage.colorHex }}>
                        Stage 0{stage.order}
                      </span>
                      <span>{stage.ownerUnit}</span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900 mt-1">{stage.label}</h2>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                        {combinedVal.toLocaleString('en-IN')}
                      </span>
                      <span
                        className="text-xs font-mono tabular-nums font-semibold"
                        style={{ color: stage.colorHex }}
                      >
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: stage.colorHex }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Pending from prior stage</span>
                      <span className="font-mono tabular-nums font-semibold text-amber-700">
                        {backlog.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      ) : publicViewMode === 'calling-desk' ? (
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 lg:px-8 py-6">
          <AbsenteeCallingDeskView
            callingQueueItems={callingQueueItems}
            callingLogs={callingLogs}
            callingDataLoaded={callingDataLoaded}
            callingDataError={callingDataError}
            onRetryCallingData={onRetryCallingData}
            publicMode
            onOpenReport={() => setPublicViewMode('calling-report')}
          />
        </main>
      ) : publicViewMode === 'calling-report' ? (
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 lg:px-8 py-6">
          <AbsenteeCallingReportView
            callingQueueItems={callingQueueItems}
            callingLogs={callingLogs}
            callingDataLoaded={callingDataLoaded}
            officerName="Public Report Viewer"
            onOpenCallingDesk={() => setPublicViewMode('calling-desk')}
          />
        </main>
      ) : publicViewMode === 'increment-report' ? (
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 lg:px-8 py-6 space-y-5">
          <div className="no-print bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Public Daily Increment Report (No Login Required)
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                Live reconciled figures from {OFFICE_NAME}, {DISTRICT_NAME} · Report Date:{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {liveReportDateDisplay}
                </span>{' '}
                · Current Shift:{' '}
                <span className="font-semibold text-slate-800">
                  {liveShift} Shift{liveShiftMeta ? ` (${liveShiftMeta.shortWindow})` : ''}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setPublicViewMode('signin')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200/70 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Official Portal Sign-In
              </button>
            </div>
          </div>

          <DailyIncrementReportView
            token=""
            desk={desk}
            morningSnapshots={morningSnapshots}
            canEdit={false}
            isAdmin={false}
            officerName="Public Report Viewer"
            publicMode
            onDataChanged={async () => {}}
          />
        </main>
      ) : (
        <main className="flex-1 flex items-center justify-center px-5 lg:px-8 py-8 lg:py-10">
          <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
            {/* Left Executive Overview — Live Reconciled Figures */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-7 lg:p-9 flex flex-col justify-between space-y-6">
              <div className="space-y-3.5">
                <p className="text-xs font-medium text-slate-500">
                  {OFFICE_NAME} · {DISTRICT_NAME} · Government of West Bengal
                </p>
                <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                  {PORTAL_TITLE}
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Live reconciled monitoring across IAS hearings, 7-stage file movement, DEO shift
                  schedules, memo-numbered dispatch lots, Excel case records, Daily Increment
                  Reports, and Situation Reports.
                </p>

                <PendingHoldReminderBanner
                  pendingDmCount={publicDmStatus.pendingForwardToDm}
                  onHoldCount={0}
                  scopeLabel="Aggregate Summary · Sign in for Hold & Unhold counts"
                  showOpenPipelineButton
                  onOpenPipeline={() => setPublicViewMode('pipeline')}
                />

                {/* Dedicated Live Report Date, Active Shift & Last Sync Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/90 flex items-center gap-2.5">
                    <Calendar className="w-4 h-4 text-[#1E3A8A] shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Report Date
                      </span>
                      <span className="block text-xs font-mono font-bold text-slate-900 truncate">
                        {liveReportDateDisplay}
                      </span>
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/90 flex items-center gap-2.5">
                    <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Active Shift
                      </span>
                      <span className="block text-xs font-bold text-slate-900 truncate">
                        {liveShift} Shift{' '}
                        {liveShiftMeta && (
                          <span className="font-mono font-normal text-slate-500">
                            ({liveShiftMeta.shortWindow})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/90 flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Last Data Update
                      </span>
                      <span className="block text-xs font-mono font-semibold text-slate-800 truncate">
                        {lastSavedDisplay}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Reconciled Hearing Summary (Matches Overview, SITREP, and Daily Increment Report) */}
              <div className="border-t border-slate-200 pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Reconciled IAS Hearing Summary
                  </h2>
                  {!publicDataLoaded && (
                    <span className="text-[11px] text-slate-400">Syncing live figures...</span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-3.5 rounded-lg bg-slate-50/80 border border-slate-200/80">
                    <p className="text-xs font-medium text-slate-600">Mohd Suboor Khan, IAS</p>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums text-blue-700">
                      {reconciledStats.suboorAttended.toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-slate-500">
                        {' '}
                        / {reconciledStats.suboorTotal.toLocaleString('en-IN')}
                      </span>
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        Pending:{' '}
                        <strong className="font-mono text-slate-800">
                          {reconciledStats.suboorPendingHearing.toLocaleString('en-IN')}
                        </strong>
                      </span>
                      <span className="font-mono font-semibold text-blue-700">
                        {reconciledStats.suboorAttPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/80 border border-slate-200/80">
                    <p className="text-xs font-medium text-slate-600">Saksham Bhatia, IAS</p>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums text-teal-700">
                      {reconciledStats.sakshamAttended.toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-slate-500">
                        {' '}
                        / {reconciledStats.sakshamTotal.toLocaleString('en-IN')}
                      </span>
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        Pending:{' '}
                        <strong className="font-mono text-slate-800">
                          {reconciledStats.sakshamPendingHearing.toLocaleString('en-IN')}
                        </strong>
                      </span>
                      <span className="font-mono font-semibold text-teal-700">
                        {reconciledStats.sakshamAttPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg bg-[#1E3A8A]/[0.04] border border-[#1E3A8A]/20">
                    <p className="text-xs font-semibold text-slate-800">Combined Desk Total</p>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                      {reconciledStats.combinedAttended.toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-slate-500">
                        {' '}
                        / {reconciledStats.combinedTotal.toLocaleString('en-IN')}
                      </span>
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        Pending:{' '}
                        <strong className="font-mono text-slate-900">
                          {reconciledStats.combinedPendingHearing.toLocaleString('en-IN')}
                        </strong>
                      </span>
                      <span className="font-mono font-semibold text-[#1E3A8A]">
                        {reconciledStats.combinedAttPct.toFixed(2)}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Reconciled Post-Hearing Operational Progress */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                  <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] font-medium text-slate-500">Scanned</div>
                    <div className="text-base font-bold font-mono tabular-nums text-blue-700 mt-0.5">
                      {reconciledStats.combinedScanning.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      Pend: {reconciledStats.pendingScanning.toLocaleString('en-IN')}
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] font-medium text-slate-500">Uploaded</div>
                    <div className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                      {reconciledStats.combinedUploading.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      Pend: {reconciledStats.pendingUploading.toLocaleString('en-IN')}
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] font-medium text-slate-500">Forwarded to SIB</div>
                    <div className="text-base font-bold font-mono tabular-nums text-indigo-700 mt-0.5">
                      {reconciledStats.combinedSib.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-slate-500">Stage 3 live total</div>
                  </div>

                  <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] font-medium text-slate-500">Forwarded to DM</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {reconciledStats.combinedDm.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-slate-500">Stage 6 live total</div>
                  </div>

                  <div className="px-3.5 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50/40 col-span-2 sm:col-span-1">
                    <div className="text-[11px] font-medium text-emerald-800">
                      Citizenship Granted
                    </div>
                    <div className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                      {reconciledStats.combinedGranted.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-emerald-700/80">Stage 7 live total</div>
                  </div>
                </div>
              </div>

              {/* Public Daily Increment Report & Direct PDF Access (No Login Required) */}
              <div className="border-t border-slate-200 pt-5">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Daily Increment Report — Open Public Access
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        View the full morning-to-morning ledger and download the official A4 PDF
                        directly without signing in.
                      </p>
                    </div>
                    {latestCycle && (
                      <span className="text-[11px] font-mono font-medium text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-md">
                        {latestCycle.periodLabel}
                      </span>
                    )}
                  </div>

                  {latestCycle && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs bg-white border border-slate-200/80 rounded-lg p-3">
                      <div>
                        <span className="text-slate-500 block">Scanning Increment</span>
                        <span className="font-mono font-bold text-sm text-blue-700 tabular-nums">
                          {formatSignedIncrement(latestCycle.combined.scanning.increment)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Uploading Increment</span>
                        <span className="font-mono font-bold text-sm text-cyan-700 tabular-nums">
                          {formatSignedIncrement(latestCycle.combined.uploading.increment)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">SIB Forwarding Inc.</span>
                        <span className="font-mono font-bold text-sm text-amber-700 tabular-nums">
                          {formatSignedIncrement(latestCycle.combined.forwardedSib.increment)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Forwarded DM Inc.</span>
                        <span className="font-mono font-bold text-sm text-indigo-700 tabular-nums">
                          {formatSignedIncrement(latestCycle.combined.forwardedDm.increment)}
                        </span>
                        <span className="block text-[10px] font-mono text-slate-500 tabular-nums">
                          Total: {latestCycle.combined.forwardedDm.closing.toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-slate-500 block">Granted Inc.</span>
                        <span className="font-mono font-bold text-sm text-emerald-700 tabular-nums">
                          {formatSignedIncrement(latestCycle.combined.citizenshipGranted.increment)}
                        </span>
                        <span className="block text-[10px] font-mono text-slate-500 tabular-nums">
                          Total:{' '}
                          {latestCycle.combined.citizenshipGranted.closing.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setPublicViewMode('increment-report')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
                    >
                      <TrendingUp className="w-3.5 h-3.5 text-[#1E3A8A]" />
                      View Full Daily Increment Report
                    </button>
                    <button
                      type="button"
                      onClick={handlePublicPdfDownload}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Download Daily Increment PDF
                    </button>
                  </div>
                </div>

                {/* Open-Access Absentee & Deficiency Calling Desk (No Password / No Login Required) */}
                <div className="mt-4 rounded-xl bg-emerald-50/60 border border-emerald-200 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Absentee &amp; Deficiency Calling Desk — No Password Required
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Call Absentee, Deficiency Before Verification, and Deficiency After
                        Verification applicants directly, record Attended / Not Received / Next Day
                        status and remarks.
                      </p>
                    </div>
                    <span className="text-[11px] font-mono font-semibold text-emerald-900 bg-white border border-emerald-200 px-2.5 py-1 rounded-md">
                      {callingQueueItems.length.toLocaleString('en-IN')} queued ·{' '}
                      {callingLogs.length.toLocaleString('en-IN')} calls
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPublicViewMode('calling-desk')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      Start Absentee Calling
                    </button>
                    <button
                      type="button"
                      onClick={() => setPublicViewMode('calling-report')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
                    >
                      <ClipboardList className="w-3.5 h-3.5 text-emerald-700" />
                      Open Absentee Calling Report
                    </button>
                    <a
                      href="/calling-desk.html"
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-50 transition-colors"
                    >
                      <PhoneCall className="w-3.5 h-3.5 text-emerald-700" />
                      Open Single-Page HTML
                    </a>
                    <button
                      type="button"
                      onClick={handleDownloadCallingHtml}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-100/80 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-800" />
                      Download Calling HTML
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Sign-In / Access Approval Panel */}
            <div className="lg:col-span-5 bg-[#0F172A] text-white rounded-xl p-7 lg:p-8 flex flex-col justify-between space-y-6">
              {accessGateState === 'signed_out' && (
                <div className="space-y-6 flex-1 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5 text-emerald-300" />
                      </div>
                      <div>
                        <h2 className="text-lg font-semibold tracking-tight">
                          Official Portal Sign-In
                        </h2>
                        <p className="text-xs text-slate-400">
                          Sign in with Google for full desk operations, Excel mapping & SITREP
                        </p>
                      </div>
                    </div>

                    <div className="p-4 rounded-lg bg-slate-900/80 border border-slate-800 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                      <p>
                        <strong className="text-white">Super Admin (Prokash Barman):</strong> Sign
                        in with your authorized Google account for full administrative access,
                        Excel reconciliation, and backup management.
                      </p>
                      <p>
                        <strong className="text-white">Officers & DEOs:</strong> Sign in with
                        Google once. After Admin approval, your session and live figures remain
                        synced across every refresh and report tab.
                      </p>
                      <p className="text-slate-400 pt-1 border-t border-slate-800">
                        Need only the Daily Increment Report? Use the{' '}
                        <strong className="text-slate-200">View Daily Increment Report</strong> or{' '}
                        <strong className="text-slate-200">Download Increment PDF</strong> buttons
                        without signing in.
                      </p>
                    </div>

                    {errorMsg && (
                      <div className="p-3 rounded-lg bg-red-950/70 border border-red-800 text-xs text-red-200 space-y-2">
                        <p>{errorMsg}</p>
                        {isEmbeddedInIframe() && typeof window !== 'undefined' && (
                          <a
                            href={`${window.location.origin}${window.location.pathname}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block underline font-semibold text-white hover:text-amber-200"
                          >
                            Open app in a full browser tab &rarr;
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={async () => {
                        setErrorMsg(null);
                        setSigningIn(true);
                        try {
                          await onSignInWithGoogle();
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error
                              ? err.message
                              : 'Unable to complete Google sign-in. Please allow the sign-in popup and try again.'
                          );
                        } finally {
                          setSigningIn(false);
                        }
                      }}
                      className="w-full py-3 px-4 rounded-lg bg-white text-slate-900 font-semibold text-sm hover:bg-slate-100 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      <LogIn className="w-4 h-4" />
                      {signingIn ? 'Signing in...' : 'Sign in with Google'}
                    </button>
                  </div>
                </div>
              )}

              {accessGateState === 'needs_request' && firebaseUser && (
                <form
                  className="space-y-4 flex-1 flex flex-col justify-between"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    setSubmittingReq(true);
                    try {
                      await onSubmitMemberRequest({
                        displayName: displayName.trim() || firebaseUser.displayName || 'Officer',
                        designation: designation.trim() || 'Stakeholder Officer',
                        requestedUnit,
                        requestedAccessLevel,
                        note: note.trim(),
                      });
                      setSuccessMsg('Access request submitted. Waiting for Admin approval.');
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit request.');
                    } finally {
                      setSubmittingReq(false);
                    }
                  }}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <UserPlus className="w-5 h-5 text-blue-300 shrink-0" />
                        <div>
                          <h2 className="text-base font-semibold">Request Portal Access</h2>
                          <p className="text-xs text-slate-400 truncate max-w-[230px]">
                            Signed in as {firebaseUser.email}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onSignOut()}
                        className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Switch
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Quick Role Preset
                      </label>
                      <select
                        onChange={(e) => {
                          const preset = ROLE_PRESETS[Number(e.target.value)];
                          if (!preset) return;
                          setDesignation(preset.designation);
                          setRequestedUnit(preset.unit);
                          setRequestedAccessLevel(preset.accessLevel);
                        }}
                        defaultValue="4"
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 text-white rounded-lg"
                      >
                        {ROLE_PRESETS.map((p, idx) => (
                          <option key={p.label} value={idx}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Enter your official full name"
                        className="w-full px-3 py-2 text-sm bg-slate-900 border border-slate-700 text-white rounded-lg"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Designation *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={120}
                          value={designation}
                          onChange={(e) => setDesignation(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 text-white rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Reporting Unit
                        </label>
                        <select
                          value={requestedUnit}
                          onChange={(e) => setRequestedUnit(e.target.value as StakeholderUnit)}
                          className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 text-white rounded-lg"
                        >
                          {STAKEHOLDER_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Requested Role
                      </label>
                      <select
                        value={requestedAccessLevel}
                        onChange={(e) =>
                          setRequestedAccessLevel(e.target.value as 'view' | 'full' | 'deo')
                        }
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 text-white rounded-lg"
                      >
                        <option value="view">View Only (IAS Officer / BDO / BDMO Monitoring)</option>
                        <option value="deo">DEO Entry (Scanning, Uploading & Attendance)</option>
                        <option value="full">Operational Editor (Schedules, Dispatch & Excel)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Note for Admin (Optional)
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g. Morning shift DEO or IAS Nodal Officer"
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 text-white rounded-lg"
                      />
                    </div>

                    {errorMsg && (
                      <div className="p-2.5 rounded-lg bg-red-950/70 border border-red-800 text-xs text-red-200">
                        {errorMsg}
                      </div>
                    )}
                    {successMsg && (
                      <div className="p-2.5 rounded-lg bg-emerald-950/70 border border-emerald-700 text-xs text-emerald-200">
                        {successMsg}
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submittingReq}
                    className="w-full py-2.5 px-4 rounded-lg bg-white text-slate-900 font-semibold text-sm hover:bg-slate-100 disabled:opacity-60"
                  >
                    {submittingReq ? 'Submitting Request...' : 'Submit Access Request'}
                  </button>
                </form>
              )}

              {accessGateState === 'pending_approval' && firebaseUser && (
                <div className="space-y-6 flex-1 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-amber-500/20 flex items-center justify-center shrink-0">
                        <Clock className="w-5 h-5 text-amber-300" />
                      </div>
                      <div>
                        <h2 className="text-lg font-semibold">Pending Admin Approval</h2>
                        <p className="text-xs text-slate-400">{firebaseUser.email}</p>
                      </div>
                    </div>

                    <div className="p-4 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2 text-xs text-slate-300">
                      <p className="flex items-center gap-2 text-emerald-300 font-medium">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Access request sent to Prokash Barman, Admin
                      </p>
                      <p>
                        <strong>Requested Profile:</strong> {myMemberRequest?.displayName} (
                        {myMemberRequest?.designation}) · {myMemberRequest?.requestedUnit}
                      </p>
                      <p className="text-slate-400">
                        Keep this window open — the portal unlocks automatically the moment Admin
                        approves your access in User Management.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="w-full py-2.5 px-4 rounded-lg border border-slate-700 text-slate-200 text-sm font-medium hover:bg-slate-800 inline-flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out / Switch Account
                  </button>
                </div>
              )}

              {accessGateState === 'revoked' && firebaseUser && (
                <div className="space-y-6 flex-1 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-red-500/20 flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-5 h-5 text-red-300" />
                      </div>
                      <div>
                        <h2 className="text-lg font-semibold">Access Revoked</h2>
                        <p className="text-xs text-slate-400">{firebaseUser.email}</p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Your access to the {PORTAL_TITLE} has been paused by the System Administrator.
                      Contact Prokash Barman, Admin to reactivate your account.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="w-full py-2.5 px-4 rounded-lg border border-slate-700 text-slate-200 text-sm font-medium hover:bg-slate-800 inline-flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      <footer className="no-print px-6 lg:px-10 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <span>
          {PORTAL_TITLE} · {OFFICE_NAME}, {DISTRICT_NAME}
        </span>
        <span>
          Cloud Reconciled Database · Desk ID: {DESK_ID}
        </span>
      </footer>
    </div>
  );
}
