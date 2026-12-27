import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  FileDown,
  FileSpreadsheet,
  FileText,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiClient } from '../lib/apiClient';
import {
  computeCallingReportSummaries,
  exportAbsenteeCallingDetailedBeneficiaryPdf,
  exportAbsenteeCallingDetailedBeneficiaryXlsx,
  exportAbsenteeCallingOnePagerPdf,
  exportAbsenteeCallingOnePagerXlsx,
} from '../lib/callingReportExport';
import {
  CALLING_ELIGIBLE_CATEGORIES,
  CALLING_OUTCOMES,
  DISTRICT_NAME,
  OFFICE_NAME,
  formatCallingCategoryLabel,
  formatCallingOutcomeLabel,
  formatExactTimestamp,
  formatReportDateDisplay,
  getTodayIsoDate,
  type CallingEligibleCategory,
  type CallingLogRecord,
  type CallingOutcome,
  type CallingQueueItem,
} from '../types/caa';

interface AbsenteeCallingReportViewProps {
  callingQueueItems: CallingQueueItem[];
  callingLogs: CallingLogRecord[];
  callingDataLoaded: boolean;
  token?: string | null;
  canSyncDatabase?: boolean;
  isAdmin?: boolean;
  officerName: string;
  initialReportType?: 'one-pager' | 'detailed';
  onOpenCallingDesk?: () => void;
}

export function AbsenteeCallingReportView({
  callingQueueItems,
  callingLogs,
  callingDataLoaded,
  token = null,
  canSyncDatabase = false,
  isAdmin = false,
  officerName,
  initialReportType = 'one-pager',
  onOpenCallingDesk,
}: AbsenteeCallingReportViewProps) {
  const [reportType, setReportType] = useState<'one-pager' | 'detailed'>(initialReportType);
  const [categoryFilter, setCategoryFilter] = useState<'all' | CallingEligibleCategory>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | CallingOutcome>('all');
  const [callerFilter, setCallerFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [syncing, setSyncing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setReportType(initialReportType);
  }, [initialReportType]);

  const uniqueCallers = useMemo(() => {
    const names = new Set<string>();
    for (const log of callingLogs) {
      if (log.callerName.trim()) names.add(log.callerName.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [callingLogs]);

  // Shared scope filter (date/category/caller/outcome) for summaries; search applies additionally to detailed log
  const scopedLogs = useMemo(() => {
    return callingLogs.filter((log) => {
      if (categoryFilter !== 'all' && log.category !== categoryFilter) return false;
      if (outcomeFilter !== 'all' && log.callOutcome !== outcomeFilter) return false;
      if (callerFilter !== 'all' && log.callerName.trim() !== callerFilter) return false;
      if (dateFilter && log.callDate !== dateFilter) return false;
      return true;
    });
  }, [callingLogs, categoryFilter, outcomeFilter, callerFilter, dateFilter]);

  const detailedLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return scopedLogs;
    return scopedLogs.filter((log) => {
      const hay = `${log.applicantName} ${log.mobileNo} ${log.callerName} ${log.remarks}`.toLowerCase();
      return hay.includes(q);
    });
  }, [scopedLogs, searchQuery]);

  const { categoryRows, categoryTotals, callerRows } = useMemo(
    () => computeCallingReportSummaries(callingQueueItems, scopedLogs),
    [callingQueueItems, scopedLogs]
  );

  const unsyncedCount = useMemo(
    () => callingLogs.filter((l) => !l.syncedToRegistry).length,
    [callingLogs]
  );

  const filterDescription = useMemo(() => {
    const parts: string[] = [];
    if (categoryFilter !== 'all') parts.push(formatCallingCategoryLabel(categoryFilter));
    if (outcomeFilter !== 'all') parts.push(formatCallingOutcomeLabel(outcomeFilter));
    if (callerFilter !== 'all') parts.push(`Caller: ${callerFilter}`);
    if (dateFilter) parts.push(`Date: ${dateFilter}`);
    return parts.length > 0 ? parts.join(' · ') : 'All Categories & Dates';
  }, [categoryFilter, outcomeFilter, callerFilter, dateFilter]);

  const handleSyncToDatabase = async () => {
    if (!token) return;
    setSyncing(true);
    setStatusNotice(null);
    try {
      const res = await apiClient.syncPendingAttendedCallLogs(token);
      setStatusNotice({
        type: 'success',
        message: `Synchronized ${res.markedSyncedLogs} calling log(s) (${res.syncedAttendedCount} applicant attendance record(s) marked Attended in Case Registry & Live Database).`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to sync calling logs to database.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    if (!token) return;
    setDeletingId(id);
    setStatusNotice(null);
    try {
      await apiClient.deleteCallingLog(token, id);
      setConfirmDeleteId(null);
      setStatusNotice({ type: 'success', message: 'Calling log entry deleted.' });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to delete calling log.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const hasFilters =
    categoryFilter !== 'all' ||
    outcomeFilter !== 'all' ||
    callerFilter !== 'all' ||
    Boolean(dateFilter) ||
    Boolean(searchQuery);

  return (
    <div className="space-y-5">
      {/* Header Bar with Dual-Report Direct Downloads */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Absentee Calling Reports</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Two official report formats: (1) One-Page Executive Summary without Applicant Names,
              and (2) Detailed Called Beneficiary Log with all called names, remarks &amp; outcomes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenCallingDesk && (
              <button
                type="button"
                onClick={onOpenCallingDesk}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Open Calling Desk
              </button>
            )}

            {canSyncDatabase && unsyncedCount > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncToDatabase()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : `Sync ${unsyncedCount} Pending to DB`}
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                exportAbsenteeCallingOnePagerPdf({
                  queueItems: callingQueueItems,
                  logs: scopedLogs,
                  generatedBy: officerName,
                  filterDescription,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              One-Pager PDF (No Names)
            </button>

            <button
              type="button"
              onClick={() =>
                exportAbsenteeCallingDetailedBeneficiaryPdf({
                  queueItems: callingQueueItems,
                  logs: detailedLogs,
                  generatedBy: officerName,
                  filterDescription,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              Detailed Beneficiary PDF
            </button>
          </div>
        </div>

        {/* Two-Report Segmented Switcher + Excel Export for Active Report */}
        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => setReportType('one-pager')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                reportType === 'one-pager'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#1E3A8A]" />
              Report 1: One-Pager Summary (No Applicant Names)
            </button>
            <button
              type="button"
              onClick={() => setReportType('detailed')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                reportType === 'detailed'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 text-emerald-700" />
              Report 2: Called Beneficiary Details Log ({detailedLogs.length.toLocaleString('en-IN')})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {reportType === 'one-pager' ? (
              <button
                type="button"
                onClick={() =>
                  exportAbsenteeCallingOnePagerXlsx({
                    queueItems: callingQueueItems,
                    logs: scopedLogs,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                Export One-Pager Excel
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  exportAbsenteeCallingDetailedBeneficiaryXlsx({
                    queueItems: callingQueueItems,
                    logs: detailedLogs,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                Export Detailed Beneficiary Excel
              </button>
            )}
          </div>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            statusNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{statusNotice.message}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="font-semibold hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Shared Report Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">
            Report Scope Filters · <span className="font-normal text-slate-500">{filterDescription}</span>
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setOutcomeFilter('all');
                setCallerFilter('all');
                setDateFilter('');
                setSearchQuery('');
              }}
              className="text-xs font-semibold text-[#1E3A8A] hover:underline"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | CallingEligibleCategory)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
          >
            <option value="all">All Categories</option>
            {CALLING_ELIGIBLE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value as 'all' | CallingOutcome)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
          >
            <option value="all">All Call Statuses</option>
            {CALLING_OUTCOMES.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>

          <select
            value={callerFilter}
            onChange={(e) => setCallerFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
          >
            <option value="all">All Callers</option>
            {uniqueCallers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by call date"
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
          />

          {reportType === 'detailed' ? (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search beneficiary, phone, remarks..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
          ) : (
            <div className="px-3 py-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg flex items-center">
              Privacy: Applicant names hidden
            </div>
          )}
        </div>
      </div>

      {/* REPORT 1: ONE-PAGER EXECUTIVE SUMMARY (STRICTLY WITHOUT APPLICANT NAMES) */}
      {reportType === 'one-pager' && (
        <div className="space-y-5">
          {/* Official One-Pager Header Sheet */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {OFFICE_NAME} · {DISTRICT_NAME}
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Absentee Calling Executive Summary (One-Pager — Without Applicant Names)
                </h3>
              </div>
              <div className="text-right text-xs text-slate-600">
                <div>
                  Report Date:{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {formatReportDateDisplay(getTodayIsoDate())}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">Scope: {filterDescription}</div>
              </div>
            </div>

            {/* 6-KPI Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
                <div className="text-[11px] font-medium text-slate-500">Eligible Pool</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {categoryTotals.queuedCount.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
                <div className="text-[11px] font-medium text-slate-500">Pending Calls</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-700 mt-0.5">
                  {categoryTotals.pendingCount.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
                <div className="text-[11px] font-medium text-slate-500">Total Calls</div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#1E3A8A] mt-0.5">
                  {categoryTotals.totalCalls.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
                <div className="text-[11px] font-medium text-slate-500">Marked Attended</div>
                <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                  {categoryTotals.attendedCount.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
                <div className="text-[11px] font-medium text-slate-500">Will Attend Next Day</div>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                  {categoryTotals.willAttendNextDayCount.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
                <div className="text-[11px] font-medium text-slate-500">Not Received</div>
                <div className="text-lg font-bold font-mono tabular-nums text-red-700 mt-0.5">
                  {categoryTotals.notReceivedCount.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            {/* Section 1: Category-Wise Calling Summary */}
            <div className="space-y-2">
              <h4 className="text-sm font-bold text-slate-900">1. Category-Wise Calling Summary</h4>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="text-left font-semibold px-4 py-2.5">Applicant Category</th>
                      <th className="text-right font-semibold px-4 py-2.5">Calling Pool</th>
                      <th className="text-right font-semibold px-4 py-2.5">Pending Call</th>
                      <th className="text-right font-semibold px-4 py-2.5">Unique Called</th>
                      <th className="text-right font-semibold px-4 py-2.5">Total Calls</th>
                      <th className="text-right font-semibold px-4 py-2.5 text-emerald-700">
                        Attended
                      </th>
                      <th className="text-right font-semibold px-4 py-2.5 text-amber-700">
                        Will Attend Next Day
                      </th>
                      <th className="text-right font-semibold px-4 py-2.5 text-red-700">
                        Not Received
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {categoryRows.map((row) => (
                      <tr key={row.category} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-slate-900">{row.label}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {row.queuedCount.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {row.pendingCount.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {row.uniqueCalledCount.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {row.totalCalls.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {row.attendedCount.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-amber-700">
                          {row.willAttendNextDayCount.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-red-700">
                          {row.notReceivedCount.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100/80 font-bold text-slate-900">
                      <td className="px-4 py-2.5">All Categories Total</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {categoryTotals.queuedCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {categoryTotals.pendingCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {categoryTotals.uniqueCalledCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {categoryTotals.totalCalls.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-800">
                        {categoryTotals.attendedCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-800">
                        {categoryTotals.willAttendNextDayCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-800">
                        {categoryTotals.notReceivedCount.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 2: Caller-Wise Productivity Summary */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  2. Caller-Wise Productivity Summary
                </h4>
                <span className="text-xs font-mono text-slate-500">
                  {callerRows.length} active caller{callerRows.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                {callerRows.length === 0 ? (
                  <div className="px-5 py-6 text-xs text-slate-500 text-center">
                    No calls have been logged under the selected filters yet.
                  </div>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="text-left font-semibold px-4 py-2.5">Caller Name</th>
                        <th className="text-right font-semibold px-4 py-2.5">Total Calls</th>
                        <th className="text-right font-semibold px-4 py-2.5 text-emerald-700">
                          Attended
                        </th>
                        <th className="text-right font-semibold px-4 py-2.5 text-amber-700">
                          Will Attend Next Day
                        </th>
                        <th className="text-right font-semibold px-4 py-2.5 text-red-700">
                          Not Received
                        </th>
                        <th className="text-right font-semibold px-4 py-2.5">Last Call Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {callerRows.map((c) => (
                        <tr key={c.callerName} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {c.callerName}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {c.totalCalls.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                            {c.attendedCount.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">
                            {c.willAttendNextDayCount.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-700">
                            {c.notReceivedCount.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-600">
                            {formatExactTimestamp(c.lastCallIso)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REPORT 2: ALL CALLED BENEFICIARY NAMES WITH DETAILED LOG */}
      {reportType === 'detailed' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Detailed Called Beneficiary Log ({detailedLogs.length.toLocaleString('en-IN')} Entries)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Complete call register showing every called beneficiary name, contact number, caller
                name, outcome status, calling remarks, and database sync status.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono text-slate-600">
              <span className="text-emerald-700 font-semibold">
                Attended: {detailedLogs.filter((l) => l.callOutcome === 'attended').length}
              </span>
              <span className="text-amber-700 font-semibold">
                Next Day:{' '}
                {detailedLogs.filter((l) => l.callOutcome === 'will_attend_next_day').length}
              </span>
              <span className="text-red-700 font-semibold">
                Not Recv: {detailedLogs.filter((l) => l.callOutcome === 'not_received').length}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            {!callingDataLoaded ? (
              <div className="p-6 space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : detailedLogs.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                No called beneficiary records match the selected filters. Open the Absentee &amp;
                Deficiency Calling Desk to place and record calls.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="text-left font-semibold px-3 py-2.5">Sl</th>
                    <th className="text-left font-semibold px-4 py-2.5">Timestamp</th>
                    <th className="text-left font-semibold px-4 py-2.5">Caller Name</th>
                    <th className="text-left font-semibold px-4 py-2.5">Category</th>
                    <th className="text-left font-semibold px-4 py-2.5">Called Beneficiary Name</th>
                    <th className="text-left font-semibold px-4 py-2.5">Contact No</th>
                    <th className="text-left font-semibold px-4 py-2.5">Call Status</th>
                    <th className="text-left font-semibold px-4 py-2.5">Calling Remarks</th>
                    <th className="text-center font-semibold px-4 py-2.5">DB Status</th>
                    {isAdmin && <th className="text-right font-semibold px-4 py-2.5">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {detailedLogs.map((log, idx) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 font-mono text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {formatExactTimestamp(log.calledAtIso)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {log.callerName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {formatCallingCategoryLabel(log.category)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {log.applicantName}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {log.mobileNo || '—'}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {log.callOutcome === 'attended' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Attended
                          </span>
                        ) : log.callOutcome === 'will_attend_next_day' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            Will be attend on next day
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <PhoneOff className="w-3.5 h-3.5" />
                            Not Received
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-xs break-words">
                        {log.remarks || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold ${
                            log.syncedToRegistry ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {log.syncedToRegistry ? 'Synced' : 'Pending Sync'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {confirmDeleteId === log.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingId === log.id}
                                onClick={() => void handleDeleteLog(log.id)}
                                className="text-red-700 font-semibold hover:underline"
                              >
                                {deletingId === log.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(log.id)}
                              aria-label={`Delete calling log for ${log.applicantName}`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
