import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Phone,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Search,
  UserCheck,
  UserRound,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { apiClient } from '../lib/apiClient';
import { buildCallingDeskStandaloneHtml } from '../lib/callingDeskStandaloneHtml';
import {
  CALLING_ELIGIBLE_CATEGORIES,
  CALLING_OUTCOMES,
  DESK_ID,
  DISTRICT_NAME,
  OFFICE_NAME,
  PORTAL_TITLE,
  formatCallingCategoryLabel,
  formatCallingCategoryShortLabel,
  formatCallingOutcomeLabel,
  formatExactTimestamp,
  sanitizePhoneForTel,
  type CallingEligibleCategory,
  type CallingLogRecord,
  type CallingOutcome,
  type CallingQueueItem,
} from '../types/caa';

interface AbsenteeCallingDeskViewProps {
  callingQueueItems: CallingQueueItem[];
  callingLogs: CallingLogRecord[];
  callingDataLoaded: boolean;
  callingDataError?: string | null;
  onRetryCallingData?: () => void;
  defaultCallerName?: string;
  canPublishQueue?: boolean;
  token?: string | null;
  hasExcelRecords?: boolean;
  publicMode?: boolean;
  onOpenReport?: () => void;
}

const CALLER_SESSION_KEY = 'caa_active_caller_name_v1';
const PAGE_SIZE = 50;

type StatusFilter = 'pending' | 'will_attend_next_day' | 'not_received' | 'attended' | 'all';

export function AbsenteeCallingDeskView({
  callingQueueItems,
  callingLogs,
  callingDataLoaded,
  callingDataError = null,
  onRetryCallingData,
  defaultCallerName = '',
  canPublishQueue = false,
  token = null,
  hasExcelRecords = false,
  publicMode = false,
  onOpenReport,
}: AbsenteeCallingDeskViewProps) {
  const [activeCallerName, setActiveCallerName] = useState<string>(() => {
    try {
      const saved =
        localStorage.getItem(CALLER_SESSION_KEY) ?? sessionStorage.getItem(CALLER_SESSION_KEY);
      if (saved && saved.trim().length >= 2) return saved.trim();
    } catch {
      // ignore storage restrictions
    }
    return '';
  });
  const [callerInput, setCallerInput] = useState<string>(() => {
    try {
      const saved =
        localStorage.getItem(CALLER_SESSION_KEY) ?? sessionStorage.getItem(CALLER_SESSION_KEY);
      if (saved && saved.trim().length >= 2) return saved.trim();
    } catch {
      // ignore
    }
    return defaultCallerName;
  });
  const [callerError, setCallerError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | CallingEligibleCategory>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [selectedOutcome, setSelectedOutcome] = useState<CallingOutcome>('will_attend_next_day');
  const [remarksDraft, setRemarksDraft] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [publishingQueue, setPublishingQueue] = useState(false);
  const [copiedDirectLink, setCopiedDirectLink] = useState(false);
  const [copiedDownloadLink, setCopiedDownloadLink] = useState(false);

  // Build map of latest calling log per applicant (key = officer:appId)
  const latestLogByApplicant = useMemo(() => {
    const map = new Map<string, CallingLogRecord>();
    const asc = [...callingLogs].sort((a, b) => a.calledAtIso.localeCompare(b.calledAtIso));
    for (const log of asc) {
      const key = `${log.iasOfficer}:${log.appId.trim().toLowerCase()}`;
      map.set(key, log);
    }
    return map;
  }, [callingLogs]);

  // Combine calling queue items with their latest call status
  const enrichedItems = useMemo(() => {
    return callingQueueItems.map((item) => {
      const key = `${item.iasOfficer}:${item.appId.trim().toLowerCase()}`;
      const latestLog = latestLogByApplicant.get(key) ?? null;
      const effectiveStatus: 'pending' | CallingOutcome =
        latestLog?.callOutcome ?? (item.attendance === 'Attended' ? 'attended' : 'pending');
      return {
        key,
        item,
        latestLog,
        effectiveStatus,
      };
    });
  }, [callingQueueItems, latestLogByApplicant]);

  // Live summary counts
  const counts = useMemo(() => {
    let absentee = 0;
    let defBefore = 0;
    let defAfter = 0;
    let pending = 0;
    let attended = 0;
    let nextDay = 0;
    let notReceived = 0;

    for (const row of enrichedItems) {
      if (row.item.category === 'rescheduled_normal') absentee += 1;
      else if (row.item.category === 'deficiency_before_verification') defBefore += 1;
      else if (row.item.category === 'deficiency_after_verification') defAfter += 1;

      if (row.effectiveStatus === 'attended') attended += 1;
      else if (row.effectiveStatus === 'will_attend_next_day') nextDay += 1;
      else if (row.effectiveStatus === 'not_received') notReceived += 1;
      else pending += 1;
    }

    return {
      total: enrichedItems.length,
      absentee,
      defBefore,
      defAfter,
      pending,
      attended,
      nextDay,
      notReceived,
    };
  }, [enrichedItems]);

  // Filtered list
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qCompact = q.replace(/[\s\-_/]+/g, '');
    return enrichedItems.filter(({ item, effectiveStatus }) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && effectiveStatus !== statusFilter) return false;
      if (q) {
        const appIdLower = item.appId.toLowerCase();
        const appIdMatch =
          appIdLower.includes(q) ||
          (qCompact.length > 0 && appIdLower.replace(/[\s\-_/]+/g, '').includes(qCompact));
        const nameMatch = item.name.toLowerCase().includes(q);
        const phoneLower = item.mobileNo.toLowerCase();
        const phoneMatch =
          phoneLower.includes(q) ||
          (qCompact.length > 0 && phoneLower.replace(/[\s\-_/]+/g, '').includes(qCompact));
        const catMatch = formatCallingCategoryLabel(item.category).toLowerCase().includes(q);
        if (!appIdMatch && !nameMatch && !phoneMatch && !catMatch) return false;
      }
      return true;
    });
  }, [enrichedItems, categoryFilter, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, statusFilter, searchQuery]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, page]);

  const handleConfirmCaller = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = callerInput.trim();
    if (trimmed.length < 2) {
      setCallerError('Please enter your full name (at least 2 characters) to begin calling.');
      return;
    }
    setCallerError(null);
    setActiveCallerName(trimmed);
    try {
      localStorage.setItem(CALLER_SESSION_KEY, trimmed);
      sessionStorage.setItem(CALLER_SESSION_KEY, trimmed);
    } catch {
      // ignore
    }
  };

  const handleSwitchCaller = () => {
    setCallerInput(activeCallerName);
    setActiveCallerName('');
    setExpandedKey(null);
  };

  const openUpdateDrawer = (
    key: string,
    latestLog: CallingLogRecord | null,
    defaultOutcome: CallingOutcome = 'will_attend_next_day'
  ) => {
    setExpandedKey(key);
    setSelectedOutcome(latestLog?.callOutcome ?? defaultOutcome);
    setRemarksDraft(latestLog?.remarks ?? '');
    setActionBanner(null);
  };

  const handleSaveCallResult = async (item: CallingQueueItem, rowKey: string) => {
    if (!activeCallerName) {
      setCallerError('Enter your name before recording call updates.');
      return;
    }
    setSavingKey(rowKey);
    setActionBanner(null);
    try {
      const res = await apiClient.submitCallingLog({
        appId: item.appId,
        iasOfficer: item.iasOfficer,
        applicantName: item.name,
        mobileNo: item.mobileNo,
        category: item.category,
        callOutcome: selectedOutcome,
        remarks: remarksDraft.trim(),
        callerName: activeCallerName,
      });
      setExpandedKey(null);
      setRemarksDraft('');
      setActionBanner({
        type: 'success',
        message: `Updated ${item.name} as "${formatCallingOutcomeLabel(selectedOutcome)}" (Caller: ${activeCallerName})${
          res.syncedToRegistry
            ? ' — Database attendance updated immediately.'
            : ' — Saved to database and queued for live registry sync.'
        }`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save call status. Please try again.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handlePublishQueue = async () => {
    if (!token) return;
    setPublishingQueue(true);
    setActionBanner(null);
    try {
      const res = await apiClient.syncCallingQueue(token);
      setActionBanner({
        type: 'success',
        message: `Calling list synced from Case Registry (${res.totalQueued.toLocaleString('en-IN')} eligible applicants published).`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to publish calling list.',
      });
    } finally {
      setPublishingQueue(false);
    }
  };

  const handleDownloadStandaloneHtml = () => {
    const portalBaseUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const portalReturnUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
    const html = buildCallingDeskStandaloneHtml({
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
      apiKey: firebaseConfig.apiKey,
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

  const handleCopyDirectLink = async () => {
    const targetUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/calling-desk.html` : '/calling-desk.html';
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedDirectLink(true);
      setTimeout(() => setCopiedDirectLink(false), 2500);
    } catch {
      setActionBanner({
        type: 'success',
        message: `Direct Calling Desk link: ${targetUrl}`,
      });
    }
  };

  const handleCopyDownloadLink = async () => {
    const targetUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/api/calling-desk/download`
        : '/api/calling-desk/download';
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedDownloadLink(true);
      setTimeout(() => setCopiedDownloadLink(false), 2500);
    } catch {
      setActionBanner({
        type: 'success',
        message: `Downloadable HTML link: ${targetUrl}`,
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Caller Identity Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <PhoneCall className="w-5 h-5 text-[#1E3A8A]" />
            <h2 className="text-lg font-bold text-slate-900">
              Absentee &amp; Deficiency Calling Desk
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            Open calling desk for Absentee Applicants, Deficiency Before Verification, and
            Deficiency After Verification. Displays Category, Application No, Applicant Name, and Contact No.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeCallerName && (
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span className="text-slate-500">Caller:</span>
              <span className="font-semibold text-slate-900">{activeCallerName}</span>
              <button
                type="button"
                onClick={handleSwitchCaller}
                className="ml-1 text-[#1E3A8A] hover:underline font-medium"
              >
                Change
              </button>
            </div>
          )}

          {canPublishQueue && hasExcelRecords && (
            <button
              type="button"
              disabled={publishingQueue}
              onClick={handlePublishQueue}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${publishingQueue ? 'animate-spin' : ''}`} />
              {publishingQueue ? 'Syncing List...' : 'Refresh Calling List'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyDirectLink()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            {copiedDirectLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedDirectLink ? 'Link Copied' : 'Copy Direct Link'}
          </button>

          <button
            type="button"
            onClick={() => void handleCopyDownloadLink()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            {copiedDownloadLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedDownloadLink ? 'Download Link Copied' : 'Copy Download Link'}
          </button>

          <button
            type="button"
            onClick={handleDownloadStandaloneHtml}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Single-Page HTML
          </button>

          {onOpenReport && (
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] whitespace-nowrap"
            >
              View Absentee Calling Report
            </button>
          )}
        </div>
      </div>

      {callingDataError && (
        <div className="px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-red-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <span>Unable to sync live calling records: {callingDataError}</span>
          {onRetryCallingData && (
            <button
              type="button"
              onClick={onRetryCallingData}
              className="inline-flex items-center gap-1 font-semibold px-2.5 py-1 rounded bg-white border border-red-300 text-red-800 hover:bg-red-100"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
        </div>
      )}

      {/* Mandatory Caller Name Entry Gate (Required before placing/logging calls) */}
      {!activeCallerName ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8 max-w-xl mx-auto space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
              <UserRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Enter Your Name to Start Calling
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                No password or login is required. Every call status and remark will be logged under
                your name in the Absentee Calling Report and synced to the attendance database.
              </p>
            </div>
          </div>

          <form onSubmit={handleConfirmCaller} className="space-y-4">
            <div>
              <label
                htmlFor="caller-name-input"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Caller Full Name *
              </label>
              <input
                id="caller-name-input"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={callerInput}
                onChange={(e) => {
                  setCallerInput(e.target.value);
                  if (callerError) setCallerError(null);
                }}
                placeholder="e.g. Subhajit Das / Moumita Roy"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
                autoFocus
              />
              {callerError && <p className="mt-1.5 text-xs text-red-600">{callerError}</p>}
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1 text-center border-t border-slate-100">
              <div className="p-2.5 rounded-lg bg-slate-50">
                <div className="text-[11px] text-slate-500">Absentee Pool</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {counts.absentee.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50">
                <div className="text-[11px] text-slate-500">Def. Before Verif.</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {counts.defBefore.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50">
                <div className="text-[11px] text-slate-500">Def. After Verif.</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {counts.defAfter.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-2"
            >
              <PhoneCall className="w-4 h-4" />
              Start Calling Session
            </button>
          </form>
        </div>
      ) : (
        <>
          {/* Compact KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
              <div className="text-[11px] font-medium text-slate-500">Pending Calls</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {counts.pending.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500">
                Out of {counts.total.toLocaleString('en-IN')} eligible
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
              <div className="text-[11px] font-medium text-slate-500">Marked Attended</div>
              <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                {counts.attended.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500">Confirmed present</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
              <div className="text-[11px] font-medium text-slate-500">Will Attend Next Day</div>
              <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                {counts.nextDay.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500">Scheduled follow-up</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
              <div className="text-[11px] font-medium text-slate-500">Not Received</div>
              <div className="text-xl font-bold font-mono tabular-nums text-red-700 mt-0.5">
                {counts.notReceived.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500">Needs retry call</div>
            </div>
          </div>

          {actionBanner && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                actionBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{actionBanner.message}</span>
              <button
                type="button"
                onClick={() => setActionBanner(null)}
                className="font-semibold hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                All Categories ({counts.total.toLocaleString('en-IN')})
              </button>
              {CALLING_ELIGIBLE_CATEGORIES.map((cat) => {
                const catCount =
                  cat.id === 'rescheduled_normal'
                    ? counts.absentee
                    : cat.id === 'deficiency_before_verification'
                    ? counts.defBefore
                    : counts.defAfter;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                      categoryFilter === cat.id
                        ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {cat.shortLabel} ({catCount.toLocaleString('en-IN')})
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-7 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by Application No, Applicant Name, or Contact No..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>
              <div className="md:col-span-5 flex items-center gap-2">
                <label
                  htmlFor="calling-status-filter"
                  className="text-xs font-medium text-slate-600 shrink-0"
                >
                  Call Status:
                </label>
                <select
                  id="calling-status-filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                >
                  <option value="pending">Pending Call ({counts.pending})</option>
                  <option value="not_received">Not Received ({counts.notReceived})</option>
                  <option value="will_attend_next_day">
                    Will be attend on next day ({counts.nextDay})
                  </option>
                  <option value="attended">Marked Attended ({counts.attended})</option>
                  <option value="all">All Statuses ({counts.total})</option>
                </select>
              </div>
            </div>
          </div>

          {/* Calling List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing{' '}
                <strong className="font-mono text-slate-900">
                  {filteredRows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–
                  {Math.min(page * PAGE_SIZE, filteredRows.length)}
                </strong>{' '}
                of <strong className="font-mono text-slate-900">{filteredRows.length}</strong>{' '}
                applicants
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded border border-slate-300 bg-white disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-slate-800">
                    Page {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1 rounded border border-slate-300 bg-white disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {!callingDataLoaded ? (
              <div className="p-6 space-y-3">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div key={idx} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : pagedRows.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <p className="text-sm font-semibold text-slate-800">
                  {callingQueueItems.length === 0
                    ? 'No Absentee or Deficiency applicants are currently loaded in the calling list.'
                    : 'No applicants match the selected category, status, or search filter.'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {callingQueueItems.length === 0
                    ? publicMode
                      ? 'Once Desk Admin or a DEO uploads/publishes the Absentee or Deficiency Excel sheets, eligible applicant names and contact numbers will appear here automatically.'
                      : 'Upload Absentee or Deficiency Excel sheets in Excel Data Mapping, or click Refresh Calling List above to publish existing records.'
                    : 'Try switching the Call Status filter to "All Statuses" or clearing the search box.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {pagedRows.map(({ key, item, latestLog, effectiveStatus }, idx) => {
                  const dialNumber = sanitizePhoneForTel(item.mobileNo);
                  const isExpanded = expandedKey === key;
                  const rowNum = (page - 1) * PAGE_SIZE + idx + 1;

                  return (
                    <div
                      key={key}
                      className={`px-4 py-3.5 transition-colors ${
                        isExpanded ? 'bg-slate-50/90' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        {/* Strictly Category, Applicant Name, Contact No + Current Call Status */}
                        <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:items-center">
                          <div className="sm:col-span-5 min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                                {rowNum}.
                              </span>
                              <span className="text-sm font-semibold text-slate-900 truncate">
                                {item.name}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 pl-5">
                              {formatCallingCategoryLabel(item.category)}
                              {item.appId ? (
                                <>
                                  {' · App No: '}
                                  <span className="font-mono text-slate-700">{item.appId}</span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          <div className="sm:col-span-3">
                            <div className="text-[10px] uppercase tracking-wide text-slate-400 sm:hidden">
                              Contact No
                            </div>
                            <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                              {item.mobileNo || 'Not Available'}
                            </div>
                          </div>

                          <div className="sm:col-span-4 text-xs">
                            {effectiveStatus === 'attended' ? (
                              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Attended
                              </span>
                            ) : effectiveStatus === 'will_attend_next_day' ? (
                              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Will be attend on next day
                              </span>
                            ) : effectiveStatus === 'not_received' ? (
                              <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                                <PhoneOff className="w-3.5 h-3.5 shrink-0" />
                                Not Received
                              </span>
                            ) : (
                              <span className="text-slate-500 font-medium">Pending Call</span>
                            )}
                            {latestLog && (
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                By {latestLog.callerName} · {formatExactTimestamp(latestLog.calledAtIso)}
                                {latestLog.remarks ? ` · "${latestLog.remarks}"` : ''}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Call Button + Mark Status Button beside each applicant */}
                        <div className="flex items-center gap-2 shrink-0">
                          {dialNumber ? (
                            <a
                              href={`tel:${dialNumber}`}
                              onClick={() => openUpdateDrawer(key, latestLog)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              Call
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-400 bg-slate-100 rounded-lg whitespace-nowrap">
                              <PhoneOff className="w-3.5 h-3.5" />
                              No No.
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              isExpanded
                                ? setExpandedKey(null)
                                : openUpdateDrawer(key, latestLog)
                            }
                            className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                              isExpanded
                                ? 'bg-slate-800 text-white border-slate-800'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {isExpanded ? 'Close' : 'Update Status'}
                          </button>
                        </div>
                      </div>

                      {/* Inline Calling Outcome & Remarks Form */}
                      {isExpanded && (
                        <div className="mt-3.5 pt-3.5 border-t border-slate-200 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-800">
                              Record Call Outcome for {item.name} ({formatCallingCategoryShortLabel(item.category)})
                            </span>
                            <span className="text-slate-500">
                              Logging as <strong className="text-slate-800">{activeCallerName}</strong>
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {CALLING_OUTCOMES.map((opt) => {
                              const active = selectedOutcome === opt.id;
                              const activeClasses =
                                opt.id === 'attended'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : opt.id === 'not_received'
                                  ? 'bg-red-700 text-white border-red-700'
                                  : 'bg-amber-600 text-white border-amber-600';
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setSelectedOutcome(opt.id)}
                                  className={`px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors ${
                                    active
                                      ? activeClasses
                                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2.5">
                            <input
                              type="text"
                              maxLength={500}
                              value={remarksDraft}
                              onChange={(e) => setRemarksDraft(e.target.value)}
                              placeholder="Enter calling remarks (e.g. Confirmed attendance tomorrow, phone switched off, already attended)..."
                              className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
                            />
                            <button
                              type="button"
                              disabled={savingKey === key}
                              onClick={() => void handleSaveCallResult(item, key)}
                              className="px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] hover:bg-[#172E6E] rounded-lg disabled:opacity-60 whitespace-nowrap"
                            >
                              {savingKey === key ? 'Saving...' : 'Save Status & Remarks'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
