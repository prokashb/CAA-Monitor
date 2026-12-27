import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  GitBranch,
  PackageCheck,
  Plus,
  RefreshCw,
  ScanLine,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  deriveDmForwardingStatusFromDesk,
  formatReportDateDisplay,
  type AccessLevel,
  type DeoSchedule,
  type DeskState,
  type DispatchLot,
  type ExcelImportRecord,
  type ExcelReconciliationSummary,
  type IasOfficerKey,
  type ShiftHandover,
  type ShiftLog,
} from '../types/caa';
import { apiClient } from '../lib/apiClient';
import {
  checkOfficerOutOfSync,
  getDmForwardingSummaryFromCache,
} from '../lib/firestoreStore';
import {
  STAGE_EXPORT_META,
  exportStageRecordsExcel,
  type StageExportKey,
} from '../lib/excelMapper';
import { PendingHoldReminderBanner } from './PendingHoldReminderBanner';

interface OverviewDashboardProps {
  token: string;
  desk: DeskState;
  dispatchLots: DispatchLot[];
  shiftLogs: ShiftLog[];
  handovers: ShiftHandover[];
  deoSchedules: DeoSchedule[];
  excelImports: ExcelImportRecord[];
  excelSummary: ExcelReconciliationSummary;
  caseChunksVersion?: number;
  accessLevel: AccessLevel;
  onNavigate: (tab: string) => void;
  onOpenRegistryFilter?: (stage: 'on_hold' | 'pending_forward_dm', officer?: 'all' | IasOfficerKey) => void;
  onDataChanged: () => Promise<void>;
}

const ATTENDANCE_PIE_COLORS = ['#2563EB', '#0D9488', '#F59E0B'];

export function OverviewDashboard({
  token,
  desk,
  dispatchLots,
  shiftLogs,
  handovers,
  deoSchedules,
  excelImports,
  excelSummary,
  caseChunksVersion = 0,
  accessLevel,
  onNavigate,
  onOpenRegistryFilter,
  onDataChanged,
}: OverviewDashboardProps) {
  const canFullEdit = accessLevel === 'admin' || accessLevel === 'full';
  const isDeo = accessLevel === 'deo';
  const [reconciling, setReconciling] = useState(false);
  const [reconcileMsg, setReconcileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [exportingStage, setExportingStage] = useState<string | null>(null);
  const [stageExportMsg, setStageExportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const handleStageExport = async (stageKey: StageExportKey) => {
    setExportingStage(stageKey);
    setStageExportMsg(null);
    try {
      const res = await apiClient.searchCaseRecords(token, {
        q: '',
        officer: 'all',
        stage: stageKey,
        exportAll: true,
      });
      if (res.records.length === 0) {
        setStageExportMsg({
          type: 'err',
          text: `No archived Excel case records found for ${STAGE_EXPORT_META[stageKey].displayLabel}.`,
        });
        return;
      }
      const filename = exportStageRecordsExcel(stageKey, res.records, 'combined');
      setStageExportMsg({
        type: 'ok',
        text: `Downloaded ${res.records.length.toLocaleString('en-IN')} records for ${STAGE_EXPORT_META[stageKey].displayLabel} (${filename}).`,
      });
    } catch (err) {
      setStageExportMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to export stage Excel file.',
      });
    } finally {
      setExportingStage(null);
    }
  };

  const suboorOutOfSync = checkOfficerOutOfSync(desk, excelSummary.suboor);
  const sakshamOutOfSync = checkOfficerOutOfSync(desk, excelSummary.saksham);
  const anyOutOfSync = suboorOutOfSync || sakshamOutOfSync;

  const handleReconcileExcel = async () => {
    setReconciling(true);
    setReconcileMsg(null);
    try {
      const res = await apiClient.reconcileDeskFromExcel(token);
      await onDataChanged();
      const pendingHearing = Math.max(0, res.summary.combinedTotal - res.summary.combinedAttended);
      setReconcileMsg({
        type: 'ok',
        text: `Reconciled Hearing Totals from Excel: ${res.summary.combinedTotal.toLocaleString('en-IN')} Total Hearing · ${res.summary.combinedAttended.toLocaleString('en-IN')} Attended · ${pendingHearing.toLocaleString('en-IN')} Pending Hearing. Current Scanning, Uploading & Forwarding reports kept intact.`,
      });
    } catch (err) {
      setReconcileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reconcile hearing totals from Excel.',
      });
    } finally {
      setReconciling(false);
    }
  };

  const combinedTotal = desk.suboorBaselineTotal + desk.sakshamBaselineTotal;
  const combinedAttended = desk.suboorBaselineAttended + desk.sakshamBaselineAttended;

  const suboorHasExcel = excelSummary.suboor.totalRecords > 0;
  const sakshamHasExcel = excelSummary.saksham.totalRecords > 0;
  const suboorPendingHearing = Math.max(0, desk.suboorBaselineTotal - desk.suboorBaselineAttended);
  const sakshamPendingHearing = Math.max(0, desk.sakshamBaselineTotal - desk.sakshamBaselineAttended);
  const combinedPendingHearing = Math.max(0, combinedTotal - combinedAttended);

  const suboorAttendRate = (
    (desk.suboorBaselineAttended / Math.max(1, desk.suboorBaselineTotal)) *
    100
  ).toFixed(2);
  const sakshamAttendRate = (
    (desk.sakshamBaselineAttended / Math.max(1, desk.sakshamBaselineTotal)) *
    100
  ).toFixed(2);
  const combinedAttendRate = ((combinedAttended / Math.max(1, combinedTotal)) * 100).toFixed(2);

  const combinedScanned = desk.suboorScanning + desk.sakshamScanning;
  const combinedUploaded = desk.suboorUploading + desk.sakshamUploading;
  const combinedPendingScanning = Math.max(0, combinedAttended - combinedScanned);
  const combinedPendingUploading = Math.max(0, combinedAttended - combinedUploaded);
  const combinedForwardedDm = desk.suboorForwardedDm + desk.sakshamForwardedDm;
  const dmCompletionPct = ((combinedForwardedDm / Math.max(1, combinedAttended)) * 100).toFixed(1);
  const combinedGranted = desk.suboorCitizenshipGranted + desk.sakshamCitizenshipGranted;
  const grantedCompletionPct = ((combinedGranted / Math.max(1, combinedAttended)) * 100).toFixed(1);

  const openLots = dispatchLots.filter((l) => l.status === 'dispatched' || l.status === 'in_transit');
  const openLotFiles = openLots.reduce((sum, l) => sum + l.fileCount, 0);
  const acknowledgedLots = dispatchLots.filter((l) => l.status === 'acknowledged').length;

  const totalDeoTarget = deoSchedules.reduce((s, d) => s + d.assignedFiles, 0);
  const totalDeoCompleted = deoSchedules.reduce((s, d) => s + d.completedFiles, 0);
  const deoScanDone = deoSchedules.reduce((s, d) => s + (d.scannedFiles ?? 0), 0);
  const deoScanTarget = deoSchedules.reduce((s, d) => s + (d.assignedScanning ?? 0), 0);
  const deoUploadDone = deoSchedules.reduce((s, d) => s + (d.uploadedFiles ?? 0), 0);
  const deoUploadTarget = deoSchedules.reduce((s, d) => s + (d.assignedUploading ?? 0), 0);
  const deoFwdDone = deoSchedules.reduce((s, d) => s + (d.forwardedFiles ?? 0), 0);
  const deoFwdTarget = deoSchedules.reduce((s, d) => s + (d.assignedForwarding ?? 0), 0);

  const pipelineChartData = useMemo(() => {
    return PIPELINE_STAGES.map((stage) => ({
      stage: stage.shortLabel,
      fullStage: stage.label,
      colorHex: stage.colorHex,
      'Mohd Suboor Khan, IAS': desk[stage.suboorField],
      'Saksham Bhatia, IAS': desk[stage.sakshamField],
      Combined: desk[stage.suboorField] + desk[stage.sakshamField],
    }));
  }, [desk]);

  const attendancePieData = useMemo(() => {
    return [
      { name: 'Suboor Khan Attended', value: desk.suboorBaselineAttended },
      { name: 'Saksham Bhatia Attended', value: desk.sakshamBaselineAttended },
      { name: 'Pending Hearing', value: combinedPendingHearing },
    ];
  }, [
    desk.suboorBaselineAttended,
    desk.sakshamBaselineAttended,
    combinedPendingHearing,
  ]);

  const shiftChartData = useMemo(() => {
    const byDate = new Map<
      string,
      { date: string; Morning: number; Day: number; Evening: number; Night: number }
    >();
    shiftLogs.forEach((log) => {
      const entry = byDate.get(log.logDate) ?? {
        date: log.logDate,
        Morning: 0,
        Day: 0,
        Evening: 0,
        Night: 0,
      };
      entry[log.shift] += log.filesProcessed;
      byDate.set(log.logDate, entry);
    });
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-7);
  }, [shiftLogs]);

  const queueAnalysis = useMemo(() => {
    const totals = PIPELINE_STAGES.map((s) => desk[s.suboorField] + desk[s.sakshamField]);
    return PIPELINE_STAGES.map((stage, idx) => {
      const upstream = idx === 0 ? combinedAttended : totals[idx - 1];
      const current = totals[idx];
      const pending = Math.max(0, upstream - current);
      const rate = ((current / Math.max(1, combinedAttended)) * 100).toFixed(1);
      return {
        key: stage.key as StageExportKey,
        order: stage.order,
        label: stage.label,
        ownerUnit: stage.ownerUnit,
        colorHex: stage.colorHex,
        completed: current,
        pendingFromPrev: pending,
        pctOfAttended: rate,
      };
    });
  }, [desk, combinedAttended]);

  const latestHandover = handovers[0] ?? null;
  const suboorLatestImport = excelImports.find((imp) => imp.iasOfficer === 'suboor');
  const sakshamLatestImport = excelImports.find((imp) => imp.iasOfficer === 'saksham');

  const liveDmSummary = useMemo(
    () => getDmForwardingSummaryFromCache('all'),
    [caseChunksVersion, excelSummary, desk]
  );
  const deskDmStatus = useMemo(() => deriveDmForwardingStatusFromDesk(desk), [desk]);
  const reminderPendingDmCount =
    liveDmSummary.totalArchived > 0
      ? liveDmSummary.pendingForwardToDm
      : deskDmStatus.pendingForwardToDm;
  const reminderPendingSpDcp = excelSummary.hasRecords
    ? excelSummary.combinedSibSummary.pendingSpDcpCount
    : 0;

  return (
    <div className="space-y-6">
      {/* Blinking Reminder Banner for Pending & Hold Cases */}
      <PendingHoldReminderBanner
        pendingDmCount={reminderPendingDmCount}
        pendingDmOld={liveDmSummary.totalArchived > 0 ? liveDmSummary.pendingForwardOld : 0}
        pendingDmNewBoth={liveDmSummary.totalArchived > 0 ? liveDmSummary.pendingForwardNewBoth : 0}
        pendingSpDcpCount={reminderPendingSpDcp}
        onHoldCount={liveDmSummary.onHoldCount}
        onHoldEligiblePendingDm={liveDmSummary.onHoldEligiblePendingDm}
        scopeLabel="Both IAS Officers"
        showOpenPipelineButton={!isDeo}
        onOpenPipeline={() => onNavigate('pipeline')}
        onViewPending={
          liveDmSummary.totalArchived > 0 && onOpenRegistryFilter
            ? () => onOpenRegistryFilter('pending_forward_dm', 'all')
            : undefined
        }
        onViewHeld={
          liveDmSummary.onHoldCount > 0 && onOpenRegistryFilter
            ? () => onOpenRegistryFilter('on_hold', 'all')
            : undefined
        }
        exportingKey={exportingStage}
        onDownloadPendingExcel={
          liveDmSummary.totalArchived > 0
            ? () => void handleStageExport('pending_forward_dm')
            : undefined
        }
        onDownloadHeldExcel={
          liveDmSummary.onHoldCount > 0
            ? () => void handleStageExport('on_hold')
            : undefined
        }
      />

      {/* Excel Hearing Reconciliation Alert Banner */}
      {anyOutOfSync && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-1">
              <p className="font-semibold text-sm text-amber-900">
                Hearing Totals Out of Sync with Stored Excel Records
              </p>
              <p>
                Stored Excel Registry has{' '}
                <strong className="font-mono">
                  {excelSummary.combinedTotal.toLocaleString('en-IN')}
                </strong>{' '}
                Total Hearings (
                <strong className="font-mono">
                  {excelSummary.combinedAttended.toLocaleString('en-IN')}
                </strong>{' '}
                Attended ·{' '}
                <strong className="font-mono">
                  {Math.max(0, excelSummary.combinedTotal - excelSummary.combinedAttended).toLocaleString('en-IN')}
                </strong>{' '}
                Pending Hearing). Syncs hearing counts only — keeps current Scanning, Uploading &amp;
                Forwarding reports untouched.
              </p>
            </div>
          </div>
          {canFullEdit && (
            <button
              type="button"
              disabled={reconciling}
              onClick={() => void handleReconcileExcel()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              {reconciling ? 'Reconciling...' : 'Reconcile Hearing Totals from Excel'}
            </button>
          )}
        </div>
      )}

      {reconcileMsg && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            reconcileMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{reconcileMsg.text}</span>
          <button
            type="button"
            onClick={() => setReconcileMsg(null)}
            className="text-xs underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Row 1: 4-Column Multicolor Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-blue-700">
            Combined IAS Hearing Summary{excelSummary.hasRecords ? ' (Excel)' : ''}
          </p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {combinedAttended.toLocaleString('en-IN')}
            <span className="text-sm font-normal text-slate-500">
              {' '}
              / {combinedTotal.toLocaleString('en-IN')}
            </span>
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Attended {combinedAttendRate}% · Pending Hearing{' '}
            <strong className="font-mono text-amber-700">
              {combinedPendingHearing.toLocaleString('en-IN')}
            </strong>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-emerald-700">
            Forwarded to DM &amp; Granted (6–7)
          </p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {combinedForwardedDm.toLocaleString('en-IN')}
            <span className="text-sm font-semibold text-amber-700">
              {' '}
              · {combinedGranted.toLocaleString('en-IN')} Granted
            </span>
          </p>
          {(() => {
            const dmStat = deriveDmForwardingStatusFromDesk(desk);
            return (
              <p className="mt-2 text-xs text-slate-500">
                Not Granted{' '}
                <strong className="font-mono text-emerald-700">
                  {dmStat.forwardedDmNotGranted.toLocaleString('en-IN')}
                </strong>{' '}
                · Pending to Fwd DM{' '}
                <strong className="font-mono text-indigo-700">
                  {dmStat.pendingForwardToDm.toLocaleString('en-IN')}
                </strong>
              </p>
            );
          })()}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-violet-700">DEO Shift Schedule & Targets</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {totalDeoCompleted.toLocaleString('en-IN')}
            <span className="text-sm font-normal text-slate-500">
              {' '}
              / {totalDeoTarget.toLocaleString('en-IN')}
            </span>
          </p>
          <p className="mt-2 text-[11px] font-mono tabular-nums text-slate-600">
            Scan {deoScanDone}/{deoScanTarget} · Up {deoUploadDone}/{deoUploadTarget} · Fwd{' '}
            {deoFwdDone}/{deoFwdTarget}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-amber-700">Dispatch Lots & Active Shift</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{desk.activeShift} Shift</p>
          <p className="mt-2 text-xs text-slate-500 truncate">
            {openLots.length} open lots ({openLotFiles.toLocaleString('en-IN')} files) ·{' '}
            {acknowledgedLots} ack
          </p>
        </div>
      </div>

      {/* Quick Action Bar for DEO or Executive Report Shortcut */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          Report Date (Locked):{' '}
          <strong className="text-slate-900">{formatReportDateDisplay(desk.reportDate)}</strong> ·
          Last saved by <strong className="text-slate-900">{desk.lastUpdatedBy}</strong> (
          {desk.lastUpdatedUnit})
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isDeo && (
            <button
              type="button"
              onClick={() => onNavigate('pipeline')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5" />
              Open 7-Stage Pipeline
            </button>
          )}
          {canFullEdit && excelSummary.hasRecords && (
            <button
              type="button"
              disabled={reconciling}
              onClick={() => void handleReconcileExcel()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              {reconciling ? 'Syncing Hearings...' : 'Reconcile Hearing Totals from Excel'}
            </button>
          )}
          {isDeo ? (
            <button
              type="button"
              onClick={() => onNavigate('deo-schedule')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 whitespace-nowrap"
            >
              <ScanLine className="w-3.5 h-3.5" />
              DEO Shift Schedule & Entry
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('deo-schedule')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              DEO Shift Schedule & Entry
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('sitrep')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Multicolor SITREP & PDF
          </button>
        </div>
      </div>

      {/* Direct 7-Stage Pipeline Quick Access Strip on First Page */}
      <section
        aria-label="7-Stage Pipeline Quick Access"
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              7-Stage Pipeline — Quick Access
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live combined totals across all 7 stages (Attended baseline:{' '}
              {combinedAttended.toLocaleString('en-IN')})
            </p>
          </div>
          {!isDeo && (
            <button
              type="button"
              onClick={() => onNavigate('pipeline')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap"
            >
              Full 7-Stage Pipeline Board
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5">
          {queueAnalysis.map((st) => {
            const Tag = !isDeo ? 'button' : 'div';
            return (
              <Tag
                key={st.key}
                {...(!isDeo
                  ? {
                      type: 'button' as const,
                      onClick: () => onNavigate('pipeline'),
                    }
                  : {})}
                className={`text-left rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1 transition-colors ${
                  !isDeo ? 'hover:bg-white hover:border-blue-300 hover:shadow-sm cursor-pointer' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="font-mono font-semibold" style={{ color: st.colorHex }}>
                    0{st.order}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {st.pctOfAttended}%
                  </span>
                </div>
                <div className="text-xs font-medium text-slate-700 truncate" title={st.label}>
                  {PIPELINE_STAGES.find((p) => p.order === st.order)?.shortLabel ?? st.label}
                </div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {st.completed.toLocaleString('en-IN')}
                </div>
                <div className="text-[11px] text-amber-700 font-mono tabular-nums">
                  Pend: {st.pendingFromPrev.toLocaleString('en-IN')}
                </div>
              </Tag>
            );
          })}
        </div>
      </section>

      {/* Row 2: Multicolor Charts Grid — 7-Stage Pipeline + IAS Attendance Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                7-Stage File Movement Pipeline Comparison
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Officer-wise progress from Scanning through Citizenship Granted
              </p>
            </div>
            {!isDeo && (
              <button
                type="button"
                onClick={() => onNavigate('pipeline')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
              >
                Open Pipeline
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pipelineChartData} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="Mohd Suboor Khan, IAS"
                  fill="#2563EB"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="Saksham Bhatia, IAS"
                  fill="#0D9488"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              IAS Hearing Attendance Split
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {combinedAttended.toLocaleString('en-IN')} Attended ·{' '}
              {combinedPendingHearing.toLocaleString('en-IN')} Pending Hearing across{' '}
              {combinedTotal.toLocaleString('en-IN')} Total Hearings
            </p>
          </div>
          <div className="h-60 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={attendancePieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={2}
                >
                  {attendancePieData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={ATTENDANCE_PIE_COLORS[idx % ATTENDANCE_PIE_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: unknown) => Number(value).toLocaleString('en-IN')}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Multicolor Combined Stage Totals Chart + 24x7 Shift Throughput */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Combined Volume by Pipeline Stage
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Color-coded funnel across all 7 workflow stages
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pipelineChartData} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="Combined" radius={[4, 4, 0, 0]} maxBarSize={38}>
                  {pipelineChartData.map((entry) => (
                    <Cell key={entry.stage} fill={entry.colorHex} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">24×7 Shift Throughput</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Files processed by Morning (Blue), Evening (Amber), and Night (Violet) shifts
              </p>
            </div>
            {canFullEdit && (
              <button
                type="button"
                onClick={() => onNavigate('shifts')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
              >
                Log Movement
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {shiftChartData.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 border border-dashed border-slate-200 rounded-lg">
              <p className="text-sm font-medium text-slate-700">No shift movements recorded yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Once DEOs or Admin log Morning, Evening, or Night shift figures, live stacked bars
                will appear here.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={shiftChartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar dataKey="Morning" stackId="s" fill="#2563EB" maxBarSize={32} />
                  <Bar dataKey="Day" stackId="s" fill="#059669" maxBarSize={32} />
                  <Bar dataKey="Evening" stackId="s" fill="#D97706" maxBarSize={32} />
                  <Bar dataKey="Night" stackId="s" fill="#7C3AED" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Row 4: Completed IAS Baselines Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Completed IAS Hearing Baselines & Excel Sync Status
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Official Ranaghat-I BDO hearing denominators for all downstream 7-stage movement
              tracking
            </p>
          </div>
          {!isDeo && (
            <button
              type="button"
              onClick={() => onNavigate('excel')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {canFullEdit ? 'Import / Map IAS Excel Files' : 'Open Excel Registry'}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 font-medium">
                <th className="text-left py-3 px-6">Hearing Officer</th>
                <th className="text-right py-3 px-3">Total Hearing</th>
                <th className="text-right py-3 px-3">Attended</th>
                <th className="text-right py-3 px-3">Pending Hearing</th>
                <th className="text-right py-3 px-3">Attendance %</th>
                <th className="text-right py-3 px-3">Scanned (Pend.)</th>
                <th className="text-right py-3 px-3">Uploaded / SIB (Pend.)</th>
                <th className="text-right py-3 px-3">Forwarded DM</th>
                <th className="text-right py-3 px-3">Granted</th>
                <th className="text-left py-3 px-6">Excel Hearing Reconciliation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              <tr className="hover:bg-slate-50/70">
                <td className="py-3.5 px-6 font-medium text-blue-800">Mohd Suboor Khan, IAS</td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                  {desk.suboorBaselineTotal.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                  {desk.suboorBaselineAttended.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                  {suboorPendingHearing.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                  {suboorAttendRate}%
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-blue-700">
                  {desk.suboorScanning.toLocaleString('en-IN')}{' '}
                  <span className="text-[11px] text-slate-500">
                    ({Math.max(0, desk.suboorBaselineAttended - desk.suboorScanning).toLocaleString('en-IN')})
                  </span>
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-700">
                  {desk.suboorUploading.toLocaleString('en-IN')} /{' '}
                  {desk.suboorForwardedSib.toLocaleString('en-IN')}{' '}
                  <span className="text-[11px] text-slate-500">
                    ({Math.max(0, desk.suboorBaselineAttended - desk.suboorUploading).toLocaleString('en-IN')})
                  </span>
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                  {desk.suboorForwardedDm.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                  {desk.suboorCitizenshipGranted.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-6 text-xs text-slate-600">
                  {suboorHasExcel ? (
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-semibold">
                        {suboorOutOfSync ? (
                          <span className="text-amber-700">
                            Out of Sync ({excelSummary.suboor.totalRecords.toLocaleString('en-IN')}{' '}
                            Excel rows)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Reconciled ({excelSummary.suboor.totalRecords.toLocaleString('en-IN')}{' '}
                            rows)
                          </span>
                        )}
                      </div>
                      {suboorLatestImport && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                          {suboorLatestImport.fileName}
                        </div>
                      )}
                    </div>
                  ) : suboorLatestImport ? (
                    <span>
                      {suboorLatestImport.fileName} ·{' '}
                      {suboorLatestImport.totalRows.toLocaleString('en-IN')} rows
                    </span>
                  ) : (
                    <span className="text-slate-400">Awaiting Excel upload</span>
                  )}
                </td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3.5 px-6 font-medium text-teal-800">Saksham Bhatia, IAS</td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                  {desk.sakshamBaselineTotal.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                  {desk.sakshamBaselineAttended.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                  {sakshamPendingHearing.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                  {sakshamAttendRate}%
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-blue-700">
                  {desk.sakshamScanning.toLocaleString('en-IN')}{' '}
                  <span className="text-[11px] text-slate-500">
                    ({Math.max(0, desk.sakshamBaselineAttended - desk.sakshamScanning).toLocaleString('en-IN')})
                  </span>
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-700">
                  {desk.sakshamUploading.toLocaleString('en-IN')} /{' '}
                  {desk.sakshamForwardedSib.toLocaleString('en-IN')}{' '}
                  <span className="text-[11px] text-slate-500">
                    ({Math.max(0, desk.sakshamBaselineAttended - desk.sakshamUploading).toLocaleString('en-IN')})
                  </span>
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                  {desk.sakshamForwardedDm.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                  {desk.sakshamCitizenshipGranted.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-6 text-xs text-slate-600">
                  {sakshamHasExcel ? (
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-semibold">
                        {sakshamOutOfSync ? (
                          <span className="text-amber-700">
                            Out of Sync ({excelSummary.saksham.totalRecords.toLocaleString('en-IN')}{' '}
                            Excel rows)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Reconciled ({excelSummary.saksham.totalRecords.toLocaleString('en-IN')}{' '}
                            rows)
                          </span>
                        )}
                      </div>
                      {sakshamLatestImport && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                          {sakshamLatestImport.fileName}
                        </div>
                      )}
                    </div>
                  ) : sakshamLatestImport ? (
                    <span>
                      {sakshamLatestImport.fileName} ·{' '}
                      {sakshamLatestImport.totalRows.toLocaleString('en-IN')} rows
                    </span>
                  ) : (
                    <span className="text-slate-400">Awaiting Excel upload</span>
                  )}
                </td>
              </tr>
              <tr className="bg-slate-50/80 font-semibold">
                <td className="py-3.5 px-6 text-slate-900">Combined Desk Total</td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                  {combinedTotal.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                  {combinedAttended.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-800">
                  {combinedPendingHearing.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                  {combinedAttendRate}%
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-blue-800">
                  {combinedScanned.toLocaleString('en-IN')}{' '}
                  <span className="text-[11px] font-normal text-slate-500">
                    ({combinedPendingScanning.toLocaleString('en-IN')})
                  </span>
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-800">
                  {combinedUploaded.toLocaleString('en-IN')} /{' '}
                  {(desk.suboorForwardedSib + desk.sakshamForwardedSib).toLocaleString('en-IN')}{' '}
                  <span className="text-[11px] font-normal text-slate-500">
                    ({combinedPendingUploading.toLocaleString('en-IN')})
                  </span>
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-emerald-800">
                  {combinedForwardedDm.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-800">
                  {combinedGranted.toLocaleString('en-IN')}
                </td>
                <td className="py-3.5 px-6 text-xs font-normal text-slate-500">
                  {excelSummary.hasRecords
                    ? `${excelSummary.combinedTotal.toLocaleString('en-IN')} stored Excel rows · ${excelImports.length} import${excelImports.length === 1 ? '' : 's'}`
                    : `${excelImports.length} import session${excelImports.length === 1 ? '' : 's'} logged`}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 4B: GP / Municipality-Wise Hearing Reconciliation Breakdown (from Stored Excel Records) */}
      {excelSummary.hasRecords && excelSummary.combinedGpBreakdown.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                GP / Municipality-Wise Hearing Reconciliation (from Excel)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live Total Hearing, Attended &amp; Pending Hearing breakdown across{' '}
                {excelSummary.combinedGpBreakdown.length} GP / Ward units from{' '}
                {excelSummary.combinedTotal.toLocaleString('en-IN')} stored Excel records
              </p>
            </div>
            {!isDeo && (
              <button
                type="button"
                onClick={() => onNavigate('excel')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
              >
                Open Case Registry
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 font-medium">
                  <th className="text-left py-2.5 px-6">GP / Municipality / Ward</th>
                  <th className="text-right py-2.5 px-4">Total Hearing</th>
                  <th className="text-right py-2.5 px-4">Attended</th>
                  <th className="text-right py-2.5 px-4">Pending Hearing</th>
                  <th className="text-right py-2.5 px-6">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {excelSummary.combinedGpBreakdown.slice(0, 15).map((gp) => {
                  const gpPendingHearing = Math.max(0, gp.total - gp.attended);
                  const attendPct = ((gp.attended / Math.max(1, gp.total)) * 100).toFixed(1);
                  return (
                    <tr key={gp.gp} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-6 font-medium text-slate-900">{gp.gp}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {gp.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {gp.attended.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                        {gpPendingHearing.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-6 text-right font-mono tabular-nums font-semibold text-slate-800">
                        {attendPct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Row 5: Stage Backlog Table & Latest Shift Handover Briefing */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Stage-by-Stage Pending Queue &amp; Bottlenecks
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Calculated gap from preceding stage against the{' '}
                {combinedAttended.toLocaleString('en-IN')} attended baseline
              </p>
            </div>
            {(() => {
              const dmSum = getDmForwardingSummaryFromCache('all');
              if (dmSum.totalArchived === 0) return null;
              return (
                <button
                  type="button"
                  disabled={exportingStage !== null}
                  onClick={() => void handleStageExport('pending_forward_dm')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingStage === 'pending_forward_dm'
                    ? 'Exporting...'
                    : `Pending to Fwd DM (${dmSum.pendingForwardToDm.toLocaleString('en-IN')})`}
                </button>
              );
            })()}
          </div>
          {stageExportMsg && (
            <div
              className={`mx-6 mt-3 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                stageExportMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <span>{stageExportMsg.text}</span>
              <button
                type="button"
                onClick={() => setStageExportMsg(null)}
                className="text-[11px] font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 font-medium">
                  <th className="text-left py-2.5 px-6">Stage</th>
                  <th className="text-left py-2.5 px-3">Responsible Unit</th>
                  <th className="text-right py-2.5 px-3">Completed</th>
                  <th className="text-right py-2.5 px-3">Pending Queue</th>
                  <th className="text-right py-2.5 px-3">% Attended</th>
                  <th className="text-center py-2.5 px-4">Excel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {queueAnalysis.map((row) => {
                  const subRows =
                    row.order === 4
                      ? [
                          {
                            code: '04A.',
                            exportKey: 'sib_report_received' as StageExportKey,
                            label: 'SIB Report (Old ≤ Sep 2026 & New)',
                            unit: 'SIB Office',
                            completed: desk.suboorSibReport + desk.sakshamSibReport,
                          },
                          {
                            code: '04B.',
                            exportKey: 'sp_dcp_report_received' as StageExportKey,
                            label: 'SP/DCP Report (Required for > Sep 2026)',
                            unit: 'SP / DCP Office',
                            completed: desk.suboorSpDcpReport + desk.sakshamSpDcpReport,
                          },
                        ]
                      : [];
                  return (
                    <React.Fragment key={row.order}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 px-6 font-medium text-slate-900">
                          <span className="font-mono mr-1.5" style={{ color: row.colorHex }}>
                            0{row.order}.
                          </span>
                          {row.label}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600">{row.ownerUnit}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {row.completed.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">
                          {row.pendingFromPrev.toLocaleString('en-IN')}
                        </td>
                        <td
                          className="py-3 px-3 text-right font-mono tabular-nums font-semibold"
                          style={{ color: row.colorHex }}
                        >
                          {row.pctOfAttended}%
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            disabled={exportingStage !== null}
                            onClick={() => void handleStageExport(row.key)}
                            title={`Download Excel for ${row.label}`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            <Download className="w-3 h-3" />
                            {exportingStage === row.key ? '...' : '.xlsx'}
                          </button>
                        </td>
                      </tr>
                      {subRows.map((sub) => (
                        <tr key={sub.code} className="bg-teal-50/40 hover:bg-teal-50/70">
                          <td className="py-2 pl-10 pr-6 text-xs font-medium text-teal-950">
                            <span className="font-mono mr-1.5 text-teal-700">{sub.code}</span>
                            {sub.label}
                          </td>
                          <td className="py-2 px-3 text-xs text-teal-700">{sub.unit}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-xs font-medium text-slate-900">
                            {sub.completed.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-xs text-slate-400">
                            —
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-xs font-semibold text-teal-700">
                            {((sub.completed / Math.max(1, combinedAttended)) * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 px-4 text-center">
                            <button
                              type="button"
                              disabled={exportingStage !== null}
                              onClick={() => void handleStageExport(sub.exportKey)}
                              title={`Download Excel for ${sub.label}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-teal-800 bg-white border border-teal-300 rounded hover:bg-teal-100 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              <Download className="w-3 h-3" />
                              {exportingStage === sub.exportKey ? '...' : '.xlsx'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {excelSummary.hasRecords && (
            <div className="px-6 py-3 border-t border-slate-200 bg-teal-50/50 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
              <span>
                Excel Stage 4 Classification: Old Cases (&le; Sep 2026){' '}
                <strong className="font-mono text-emerald-800">
                  {excelSummary.combinedSibSummary.oldCasesSep2026Count.toLocaleString('en-IN')}
                </strong>
              </span>
              <span>
                Both SIB + SP/DCP Complete{' '}
                <strong className="font-mono text-blue-800">
                  {excelSummary.combinedSibSummary.otherCasesBothCompleteCount.toLocaleString('en-IN')}
                </strong>
              </span>
              <span>
                Pending SP/DCP{' '}
                <strong className="font-mono text-amber-800">
                  {excelSummary.combinedSibSummary.pendingSpDcpCount.toLocaleString('en-IN')}
                </strong>
              </span>
              <span>
                Ready for Screening{' '}
                <strong className="font-mono text-violet-800">
                  {excelSummary.combinedSibSummary.readyForNextStageCount.toLocaleString('en-IN')}
                </strong>
              </span>
              {(() => {
                const dmStat = deriveDmForwardingStatusFromDesk(desk);
                return (
                  <>
                    <span>
                      Already Fwd DM (Not Granted){' '}
                      <strong className="font-mono text-emerald-800">
                        {dmStat.forwardedDmNotGranted.toLocaleString('en-IN')}
                      </strong>
                    </span>
                    <span>
                      Pending to Fwd DM{' '}
                      <strong className="font-mono text-indigo-800">
                        {dmStat.pendingForwardToDm.toLocaleString('en-IN')}
                      </strong>
                    </span>
                  </>
                );
              })()}
            </div>
          )}
        </div>

        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Latest Shift Handover Briefing
              </h2>
              {!isDeo && (
                <button
                  type="button"
                  onClick={() => onNavigate('shifts')}
                  className="text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
                >
                  All Handovers
                </button>
              )}
            </div>

            {latestHandover ? (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono text-slate-800">{latestHandover.handoverDate}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-slate-800">
                    {latestHandover.outgoingShift} → {latestHandover.incomingShift}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{latestHandover.unit}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      latestHandover.status === 'acknowledged'
                        ? 'font-semibold text-emerald-700'
                        : 'font-semibold text-amber-700'
                    }
                  >
                    {latestHandover.status === 'acknowledged'
                      ? 'Acknowledged'
                      : 'Pending Acknowledgement'}
                  </span>
                </div>

                <div className="space-y-3 text-sm">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Shift Summary</p>
                    <p className="mt-1 text-slate-800 leading-relaxed">
                      {latestHandover.summaryNotes}
                    </p>
                  </div>
                  {latestHandover.bottlenecks && (
                    <div>
                      <p className="text-xs font-medium text-slate-500">Bottlenecks Flagged</p>
                      <p className="mt-1 text-slate-700">{latestHandover.bottlenecks}</p>
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-medium text-slate-500">Next Shift Action Items</p>
                    <p className="mt-1 text-slate-800">{latestHandover.nextShiftActions}</p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Pending Priority Files:{' '}
                    <strong className="font-mono text-slate-900">
                      {latestHandover.pendingPriorityCount.toLocaleString('en-IN')}
                    </strong>
                  </span>
                  <span>Handed over by {latestHandover.outgoingByName}</span>
                </div>
              </div>
            ) : (
              <div className="mt-6 py-8 text-center border border-dashed border-slate-200 rounded-lg px-4">
                <ClipboardCheck className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No shift handover briefing yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Submit a Morning, Day, Evening, or Night handover to coordinate pending priority files
                  and open dispatch memos.
                </p>
                {canFullEdit && (
                  <button
                    type="button"
                    onClick={() => onNavigate('shifts')}
                    className="mt-4 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors"
                  >
                    Create Handover Briefing
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <PackageCheck className="w-4 h-4 text-slate-500" />
              <span>{openLots.length} open dispatch lots awaiting acknowledgement</span>
            </div>
            {!isDeo && (
              <button
                type="button"
                onClick={() => onNavigate('dispatch')}
                className="text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
              >
                Open Lot Register
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
