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
import { AlertTriangle, Check, CheckCircle2, Copy, Download, FileDown, RefreshCw } from 'lucide-react';
import {
  DESK_ID,
  DISTRICT_NAME,
  OFFICE_NAME,
  PIPELINE_STAGES,
  PORTAL_TITLE,
  deriveDmForwardingStatusFromDesk,
  formatOfficerName,
  formatReportDateDisplay,
  formatSavedTimestamp,
  formatStageLabel,
  type DeoSchedule,
  type DeskState,
  type DispatchLot,
  type ExcelReconciliationSummary,
  type ShiftHandover,
  type ShiftLog,
  type StakeholderUnit,
} from '../types/caa';
import { buildSitrepPlainText, exportSituationReportExcel } from '../lib/excelMapper';
import { exportSituationReportPdf } from '../lib/sitrepPdf';
import { apiClient } from '../lib/apiClient';
import { checkOfficerOutOfSync } from '../lib/firestoreStore';

interface SituationReportViewProps {
  token: string;
  desk: DeskState;
  lots: DispatchLot[];
  shiftLogs: ShiftLog[];
  handovers: ShiftHandover[];
  deoSchedules: DeoSchedule[];
  excelSummary: ExcelReconciliationSummary;
  officerName: string;
  activeUnit: StakeholderUnit;
  canEdit: boolean;
  onDataChanged: () => Promise<void>;
}

const PIE_COLORS = ['#2563EB', '#0D9488', '#F59E0B'];

export function SituationReportView({
  token,
  desk,
  lots,
  shiftLogs,
  handovers,
  deoSchedules,
  excelSummary,
  officerName,
  activeUnit,
  canEdit,
  onDataChanged,
}: SituationReportViewProps) {
  const [copied, setCopied] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const suboorOutOfSync = checkOfficerOutOfSync(desk, excelSummary.suboor);
  const sakshamOutOfSync = checkOfficerOutOfSync(desk, excelSummary.saksham);
  const anyOutOfSync = suboorOutOfSync || sakshamOutOfSync;

  const reportDateLabel = formatReportDateDisplay(desk.reportDate);
  const lastSavedLabel = formatSavedTimestamp(desk.updatedAtIso, desk.reportDate);

  const totalBaseline = desk.suboorBaselineTotal + desk.sakshamBaselineTotal;
  const totalAttended = desk.suboorBaselineAttended + desk.sakshamBaselineAttended;
  const suboorPendingHearing = Math.max(0, desk.suboorBaselineTotal - desk.suboorBaselineAttended);
  const sakshamPendingHearing = Math.max(0, desk.sakshamBaselineTotal - desk.sakshamBaselineAttended);
  const totalPendingHearing = Math.max(0, totalBaseline - totalAttended);

  const combinedDm = desk.suboorForwardedDm + desk.sakshamForwardedDm;
  const combinedGranted = desk.suboorCitizenshipGranted + desk.sakshamCitizenshipGranted;
  const openLots = lots.filter((l) => l.status === 'dispatched' || l.status === 'in_transit');
  const latestHandover = handovers[0] ?? null;
  const totalDeoTarget = deoSchedules.reduce((s, d) => s + d.assignedFiles, 0);
  const totalDeoDone = deoSchedules.reduce((s, d) => s + d.completedFiles, 0);
  const deoScanDone = deoSchedules.reduce((s, d) => s + (d.scannedFiles ?? 0), 0);
  const deoScanTarget = deoSchedules.reduce((s, d) => s + (d.assignedScanning ?? 0), 0);
  const deoUploadDone = deoSchedules.reduce((s, d) => s + (d.uploadedFiles ?? 0), 0);
  const deoUploadTarget = deoSchedules.reduce((s, d) => s + (d.assignedUploading ?? 0), 0);
  const deoFwdDone = deoSchedules.reduce((s, d) => s + (d.forwardedFiles ?? 0), 0);
  const deoFwdTarget = deoSchedules.reduce((s, d) => s + (d.assignedForwarding ?? 0), 0);

  const handleReconcileExcel = async () => {
    setReconciling(true);
    setExportNotice(null);
    try {
      const res = await apiClient.reconcileDeskFromExcel(token);
      await onDataChanged();
      const pendingHearing = Math.max(0, res.summary.combinedTotal - res.summary.combinedAttended);
      setExportNotice(
        `Hearing Totals reconciled from Excel: ${res.summary.combinedTotal.toLocaleString('en-IN')} Total Hearing · ${res.summary.combinedAttended.toLocaleString('en-IN')} Attended · ${pendingHearing.toLocaleString('en-IN')} Pending Hearing. Current Scanning, Uploading & Forwarding kept intact.`
      );
      window.setTimeout(() => setExportNotice(null), 5000);
    } catch (err) {
      setExportNotice(
        err instanceof Error ? err.message : 'Unable to reconcile hearing totals from Excel.'
      );
    } finally {
      setReconciling(false);
    }
  };

  const pipelineChartData = useMemo(
    () =>
      PIPELINE_STAGES.map((st) => ({
        stage: st.shortLabel,
        colorHex: st.colorHex,
        'Mohd Suboor Khan, IAS': desk[st.suboorField],
        'Saksham Bhatia, IAS': desk[st.sakshamField],
        Combined: desk[st.suboorField] + desk[st.sakshamField],
        pct: Number(
          (((desk[st.suboorField] + desk[st.sakshamField]) / Math.max(1, totalAttended)) * 100).toFixed(1)
        ),
      })),
    [desk, totalAttended]
  );

  const attendancePieData = useMemo(() => {
    return [
      { name: 'Mohd Suboor Khan, IAS (Attended)', value: desk.suboorBaselineAttended },
      { name: 'Saksham Bhatia, IAS (Attended)', value: desk.sakshamBaselineAttended },
      { name: 'Pending Hearing', value: totalPendingHearing },
    ];
  }, [
    desk.suboorBaselineAttended,
    desk.sakshamBaselineAttended,
    totalPendingHearing,
  ]);

  const shiftChartData = useMemo(() => {
    const byDate = new Map<
      string,
      { date: string; Morning: number; Day: number; Evening: number; Night: number }
    >();
    shiftLogs.forEach((l) => {
      const entry = byDate.get(l.logDate) ?? {
        date: l.logDate,
        Morning: 0,
        Day: 0,
        Evening: 0,
        Night: 0,
      };
      entry[l.shift] += l.filesProcessed;
      byDate.set(l.logDate, entry);
    });
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-7);
  }, [shiftLogs]);

  const deoPerformanceRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        logDate: string;
        shift: string;
        deoName: string;
        iasOfficer: ShiftLog['iasOfficer'];
        scanning: number;
        uploading: number;
        autoSib: number;
        entries: number;
      }
    >();
    shiftLogs
      .filter((l) => l.stage === 'scanning' || l.stage === 'uploading')
      .forEach((l) => {
        const name = (l.deoName || l.createdByName || 'DEO').trim();
        const key = `${l.logDate}|${l.shift}|${name.toLowerCase()}|${l.iasOfficer}`;
        const cur = map.get(key) ?? {
          key,
          logDate: l.logDate,
          shift: l.shift,
          deoName: name,
          iasOfficer: l.iasOfficer,
          scanning: 0,
          uploading: 0,
          autoSib: 0,
          entries: 0,
        };
        if (l.stage === 'scanning') cur.scanning += l.filesProcessed;
        if (l.stage === 'uploading') {
          cur.uploading += l.filesProcessed;
          if (l.autoForwardedSib !== false) cur.autoSib += l.filesProcessed;
        }
        cur.entries += 1;
        map.set(key, cur);
      });
    return Array.from(map.values()).sort((a, b) => b.logDate.localeCompare(a.logDate));
  }, [shiftLogs]);

  const handleExportPdf = () => {
    setPdfExporting(true);
    setExportNotice(null);
    try {
      exportSituationReportPdf({
        desk,
        lots,
        shiftLogs,
        handovers,
        deoSchedules,
        generatedBy: officerName,
        activeUnit,
        excelSummary,
      });
      setExportNotice('Official multicolor SITREP PDF downloaded successfully.');
      window.setTimeout(() => setExportNotice(null), 4000);
    } finally {
      setPdfExporting(false);
    }
  };

  const handleCopyText = async () => {
    const text = buildSitrepPlainText(
      desk,
      lots,
      shiftLogs,
      handovers,
      deoSchedules,
      excelSummary
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  return (
    <div className="space-y-6">
      {/* Excel Hearing Reconciliation Alert Banner */}
      {anyOutOfSync && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-1">
              <p className="font-semibold text-sm text-amber-900">
                Situation Report Hearing Totals Are Out of Sync with Stored Excel
              </p>
              <p>
                Stored Excel Registry holds{' '}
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
                Pending Hearing). Syncs hearing counts only — current Scanning, Uploading &amp;
                Forwarding reports remain intact.
              </p>
            </div>
          </div>
          {canEdit && (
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

      {/* Executive Export Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Multicolor Situation Report (SITREP) & Official Exports
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Download a multi-page vector PDF with all charts and tables, export an Excel report, or
            copy formatted executive summary text.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canEdit && excelSummary.hasRecords && (
            <button
              type="button"
              disabled={reconciling}
              onClick={() => void handleReconcileExcel()}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-60 ${
                anyOutOfSync
                  ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                  : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              {reconciling ? 'Syncing Hearings...' : 'Reconcile Hearing Totals from Excel'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied Text SITREP' : 'Copy Official Text'}
          </button>

          <button
            type="button"
            onClick={() =>
              exportSituationReportExcel(
                desk,
                lots,
                shiftLogs,
                handovers,
                deoSchedules,
                `${officerName} (${activeUnit})`,
                excelSummary
              )
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export Excel (.xlsx)
          </button>

          <button
            type="button"
            disabled={pdfExporting}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <FileDown className="w-4 h-4" />
            {pdfExporting ? 'Generating PDF...' : 'Export Official PDF'}
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="px-4 py-3 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-900 text-xs font-medium">
          {exportNotice}
        </div>
      )}

      {/* Executive Multicolor SITREP Document */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Official Navy Letterhead Banner */}
        <div className="bg-[#0F172A] text-white px-8 py-7 border-b-4 border-amber-500 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold tracking-wider uppercase text-slate-300">
              Government of West Bengal · Office of the Block Development Officer
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-white mt-1">
              {PORTAL_TITLE} — Situation Report (SITREP)
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              {OFFICE_NAME}, {DISTRICT_NAME}
            </p>
          </div>
          <div className="text-xs text-slate-300 space-y-1 sm:text-right">
            <div>
              Desk ID: <span className="font-mono font-semibold text-white">{DESK_ID}</span>
            </div>
            <div>
              Report Date (Locked):{' '}
              <span className="font-semibold text-amber-300">{reportDateLabel}</span>
            </div>
            <div>Last Saved Update: {lastSavedLabel}</div>
            <div>
              Prepared By: <span className="text-white font-medium">{officerName}</span> (
              {activeUnit}) · {desk.activeShift} Shift
            </div>
          </div>
        </div>

        <div className="p-6 lg:p-9 space-y-9">
          {/* Multicolor Executive KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-xl p-4 bg-blue-50/70 border border-blue-200/80">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-800">
                IAS Hearing Summary{excelSummary.hasRecords ? ' (Excel)' : ''}
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {totalAttended.toLocaleString('en-IN')}
                <span className="text-xs font-normal text-slate-500">
                  {' '}
                  / {totalBaseline.toLocaleString('en-IN')}
                </span>
              </p>
              <p className="text-xs text-blue-800 mt-1 font-medium">
                {((totalAttended / Math.max(1, totalBaseline)) * 100).toFixed(2)}% Attended ·
                Pending Hearing: {totalPendingHearing.toLocaleString('en-IN')}
              </p>
            </div>

            <div className="rounded-xl p-4 bg-emerald-50/70 border border-emerald-200/80">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                Forwarded to DM &amp; Granted
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-900">
                {combinedDm.toLocaleString('en-IN')}
                <span className="text-sm font-semibold text-amber-800">
                  {' '}
                  · {combinedGranted.toLocaleString('en-IN')} Granted
                </span>
              </p>
              <p className="text-xs text-emerald-800 mt-1 font-medium">
                {((combinedDm / Math.max(1, totalAttended)) * 100).toFixed(1)}% Fwd DM ·{' '}
                {((combinedGranted / Math.max(1, totalAttended)) * 100).toFixed(1)}% Granted
              </p>
            </div>

            <div className="rounded-xl p-4 bg-violet-50/70 border border-violet-200/80">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-800">
                DEO Shift Schedule Targets
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-violet-950">
                {totalDeoDone.toLocaleString('en-IN')}
                <span className="text-xs font-normal text-slate-500">
                  {' '}
                  / {totalDeoTarget.toLocaleString('en-IN')}
                </span>
              </p>
              <p className="text-[11px] text-violet-900 mt-1 font-mono tabular-nums">
                Scan {deoScanDone}/{deoScanTarget} · Up {deoUploadDone}/{deoUploadTarget} · Fwd{' '}
                {deoFwdDone}/{deoFwdTarget}
              </p>
            </div>

            <div className="rounded-xl p-4 bg-amber-50/70 border border-amber-200/80">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                Tracked Dispatch Lots
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-950">
                {lots.length.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-amber-800 mt-1 font-medium">
                {openLots.length} open / in-transit ·{' '}
                {lots.filter((l) => l.status === 'acknowledged').length} acknowledged
              </p>
            </div>
          </div>

          {/* Interactive Multicolor Visual Charts Grid (All 4 Charts) */}
          <section className="space-y-4">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              01. Executive Multicolor Analytics Charts
            </h2>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {/* Chart 1: Officer Comparison Grouped Bar */}
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/40">
                <h3 className="text-xs font-bold text-slate-800 mb-3">
                  Chart A · 7-Stage Pipeline by IAS Hearing Officer
                </h3>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pipelineChartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="stage" tick={{ fontSize: 10, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#475569' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="Mohd Suboor Khan, IAS" fill="#2563EB" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Saksham Bhatia, IAS" fill="#0D9488" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 2: IAS Hearing Attendance Donut */}
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/40">
                <h3 className="text-xs font-bold text-slate-800 mb-3">
                  Chart B · IAS Hearing Attendance Distribution ({totalBaseline.toLocaleString('en-IN')} Total)
                </h3>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={attendancePieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={82}
                        paddingAngle={2}
                      >
                        {attendancePieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: unknown) => Number(value).toLocaleString('en-IN')}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 3: Multicolor Combined Funnel by Stage */}
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/40">
                <h3 className="text-xs font-bold text-slate-800 mb-3">
                  Chart C · Combined Stage Volume (Color-Coded Workflow)
                </h3>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pipelineChartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="stage" tick={{ fontSize: 10, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#475569' }} />
                      <Tooltip />
                      <Bar dataKey="Combined" radius={[4, 4, 0, 0]} maxBarSize={38}>
                        {pipelineChartData.map((entry) => (
                          <Cell key={entry.stage} fill={entry.colorHex} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 4: 24x7 Shift Throughput Stacked Bars */}
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/40">
                <h3 className="text-xs font-bold text-slate-800 mb-3">
                  Chart D · 24×7 Morning / Day / Evening / Night Shift Throughput
                </h3>
                {shiftChartData.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-slate-500">
                    No 24×7 shift entries recorded yet.
                  </div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={shiftChartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#475569' }} />
                        <YAxis tick={{ fontSize: 10, fill: '#475569' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="Morning" stackId="s" fill="#2563EB" />
                        <Bar dataKey="Day" stackId="s" fill="#059669" />
                        <Bar dataKey="Evening" stackId="s" fill="#D97706" />
                        <Bar dataKey="Night" stackId="s" fill="#7C3AED" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Section 02: Completed IAS Hearing Summary — Reconciled from Excel */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <h2 className="text-sm font-bold text-slate-900">
                02. IAS Hearing Summary (Total Hearing, Attended &amp; Pending Hearing Reconciled from Excel)
              </h2>
              {excelSummary.hasRecords && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    anyOutOfSync ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {anyOutOfSync ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Excel Hearing Sync Pending ({excelSummary.combinedTotal.toLocaleString('en-IN')} rows)
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Hearings Reconciled with {excelSummary.combinedTotal.toLocaleString('en-IN')} Excel
                      Records
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border border-slate-200">
                <thead>
                  <tr className="bg-[#1E3A8A] text-white">
                    <th className="text-left py-2.5 px-3">IAS Hearing Officer</th>
                    <th className="text-right py-2.5 px-3">Total Hearing</th>
                    <th className="text-right py-2.5 px-3">Attended</th>
                    <th className="text-right py-2.5 px-3">Pending Hearing</th>
                    <th className="text-right py-2.5 px-3">Attendance %</th>
                    <th className="text-right py-2.5 px-3">Pending Scanning</th>
                    <th className="text-right py-2.5 px-3">Pending Uploading</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-blue-800">
                      Mohd Suboor Khan, IAS
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {desk.suboorBaselineTotal.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {desk.suboorBaselineAttended.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                      {suboorPendingHearing.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {((desk.suboorBaselineAttended / Math.max(1, desk.suboorBaselineTotal)) * 100).toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                      {Math.max(0, desk.suboorBaselineAttended - desk.suboorScanning).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-800">
                      {Math.max(0, desk.suboorBaselineAttended - desk.suboorUploading).toLocaleString('en-IN')}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-teal-800">
                      Saksham Bhatia, IAS
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {desk.sakshamBaselineTotal.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {desk.sakshamBaselineAttended.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                      {sakshamPendingHearing.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-teal-700">
                      {((desk.sakshamBaselineAttended / Math.max(1, desk.sakshamBaselineTotal)) * 100).toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                      {Math.max(0, desk.sakshamBaselineAttended - desk.sakshamScanning).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-800">
                      {Math.max(0, desk.sakshamBaselineAttended - desk.sakshamUploading).toLocaleString('en-IN')}
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-semibold">
                    <td className="py-2.5 px-3 text-slate-900">Combined Desk Total</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {totalBaseline.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {totalAttended.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-800">
                      {totalPendingHearing.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {((totalAttended / Math.max(1, totalBaseline)) * 100).toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-800">
                      {Math.max(0, totalAttended - (desk.suboorScanning + desk.sakshamScanning)).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-900">
                      {Math.max(0, totalAttended - (desk.suboorUploading + desk.sakshamUploading)).toLocaleString('en-IN')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 03: 7-Stage Pipeline Status Matrix */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              03. 7-Stage File Movement Pipeline Status
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border border-slate-200">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="text-left py-2.5 px-3">Pipeline Stage</th>
                    <th className="text-left py-2.5 px-3">Stakeholder Unit</th>
                    <th className="text-right py-2.5 px-3">Mohd Suboor Khan, IAS</th>
                    <th className="text-right py-2.5 px-3">Saksham Bhatia, IAS</th>
                    <th className="text-right py-2.5 px-3">Combined Files</th>
                    <th className="text-right py-2.5 px-3">Pending Queue</th>
                    <th className="text-right py-2.5 px-3">% of Attended</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {PIPELINE_STAGES.map((st, idx) => {
                    const s = desk[st.suboorField];
                    const k = desk[st.sakshamField];
                    const tot = s + k;
                    const prevStage = idx === 0 ? null : PIPELINE_STAGES[idx - 1];
                    const upstream = prevStage
                      ? desk[prevStage.suboorField] + desk[prevStage.sakshamField]
                      : totalAttended;
                    const pending = Math.max(0, upstream - tot);
                    const pct = (tot / Math.max(1, totalAttended)) * 100;
                    const subRows =
                      st.key === 'sib_investigated'
                        ? [
                            {
                              code: '4A.',
                              label: 'SIB Report (Old ≤ Sep 2026 & New)',
                              unit: 'SIB Office',
                              subVal: desk.suboorSibReport,
                              sakVal: desk.sakshamSibReport,
                            },
                            {
                              code: '4B.',
                              label: 'SP/DCP Report (Required for > Sep 2026)',
                              unit: 'SP / DCP Office',
                              subVal: desk.suboorSpDcpReport,
                              sakVal: desk.sakshamSpDcpReport,
                            },
                          ]
                        : [];
                    return (
                      <React.Fragment key={st.key}>
                        <tr>
                          <td className="py-2.5 px-3 font-semibold" style={{ color: st.colorHex }}>
                            {st.order}. {st.label}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{st.ownerUnit}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {s.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {k.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {tot.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                            {pending.toLocaleString('en-IN')}
                          </td>
                          <td
                            className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold"
                            style={{ color: st.colorHex }}
                          >
                            {pct.toFixed(1)}%
                          </td>
                        </tr>
                        {subRows.map((sub) => {
                          const subTot = sub.subVal + sub.sakVal;
                          const subPct = (subTot / Math.max(1, totalAttended)) * 100;
                          return (
                            <tr key={sub.code} className="bg-teal-50/40">
                              <td className="py-2 pl-6 pr-3 font-medium text-teal-900">
                                {sub.code} {sub.label}
                              </td>
                              <td className="py-2 px-3 text-teal-700">{sub.unit}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                                {sub.subVal.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                                {sub.sakVal.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-teal-800">
                                {subTot.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">
                                —
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-teal-700">
                                {subPct.toFixed(1)}%
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {excelSummary.hasRecords && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] bg-teal-50/60 border border-teal-200 rounded-lg p-3">
                <div>
                  <span className="text-slate-600">Excel Old Cases (&le; Sep 2026):</span>{' '}
                  <strong className="font-mono text-emerald-800">
                    {excelSummary.combinedSibSummary.oldCasesSep2026Count.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600">Both Reports Complete:</span>{' '}
                  <strong className="font-mono text-blue-800">
                    {excelSummary.combinedSibSummary.otherCasesBothCompleteCount.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600">Pending SP/DCP:</span>{' '}
                  <strong className="font-mono text-amber-800">
                    {excelSummary.combinedSibSummary.pendingSpDcpCount.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600">Pending SIB:</span>{' '}
                  <strong className="font-mono text-amber-800">
                    {excelSummary.combinedSibSummary.pendingSibCount.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600">Ready for Screening:</span>{' '}
                  <strong className="font-mono text-violet-800">
                    {excelSummary.combinedSibSummary.readyForNextStageCount.toLocaleString('en-IN')}
                  </strong>
                </div>
              </div>
            )}
            {(() => {
              const dmStat = deriveDmForwardingStatusFromDesk(desk);
              return (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-indigo-50/70 border border-indigo-200 rounded-lg p-3">
                  <div>
                    <span className="text-slate-600">Citizenship Granted (Fwd DM):</span>{' '}
                    <strong className="font-mono text-amber-800">
                      {dmStat.citizenshipGranted.toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Fwd to DM (Not Granted):</span>{' '}
                    <strong className="font-mono text-emerald-800">
                      {dmStat.forwardedDmNotGranted.toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Total Already Fwd DM:</span>{' '}
                    <strong className="font-mono text-slate-900">
                      {dmStat.alreadyForwardedAll.toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Pending to Fwd DM:</span>{' '}
                    <strong className="font-mono text-indigo-800">
                      {dmStat.pendingForwardToDm.toLocaleString('en-IN')}
                    </strong>
                    <span className="ml-1 text-[10px] text-indigo-700">
                      (Excl. Fwd &amp; Granted)
                    </span>
                  </div>
                </div>
              );
            })()}
          </section>

          {/* Section 03B: GP / Municipality-Wise Hearing Reconciliation from Excel */}
          {excelSummary.hasRecords && excelSummary.combinedGpBreakdown.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
                03B. GP / Municipality-Wise Hearing Reconciliation from Excel (
                {excelSummary.combinedTotal.toLocaleString('en-IN')} Stored Cases)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-200">
                  <thead>
                    <tr className="bg-blue-900 text-white">
                      <th className="text-left py-2 px-3">GP / Municipality / Ward</th>
                      <th className="text-right py-2 px-3">Total Hearing</th>
                      <th className="text-right py-2 px-3">Attended</th>
                      <th className="text-right py-2 px-3">Pending Hearing</th>
                      <th className="text-right py-2 px-3">Attendance %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {excelSummary.combinedGpBreakdown.slice(0, 15).map((g) => {
                      const gpPendingHearing = Math.max(0, g.total - g.attended);
                      return (
                        <tr key={g.gp}>
                          <td className="py-2 px-3 font-semibold text-slate-900">{g.gp}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {g.total.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {g.attended.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                            {gpPendingHearing.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                            {((g.attended / Math.max(1, g.total)) * 100).toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Section 04: DEO-Wise Scanning & Uploading Output Report */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              04. DEO-Wise Scanning & Uploading Output Report ({deoPerformanceRows.length} Active
              Logs)
            </h2>
            {deoPerformanceRows.length === 0 ? (
              <p className="text-xs text-slate-500">
                No individual DEO Scanning or Uploading entries logged yet. As soon as DEOs submit
                Scanning or Uploading figures, their operator-wise totals appear here automatically.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-200">
                  <thead>
                    <tr className="bg-cyan-900 text-white">
                      <th className="text-left py-2 px-3">Date & Shift</th>
                      <th className="text-left py-2 px-3">DEO / Operator</th>
                      <th className="text-left py-2 px-3">IAS Officer</th>
                      <th className="text-right py-2 px-3">Scanned Files</th>
                      <th className="text-right py-2 px-3">Uploaded Files</th>
                      <th className="text-right py-2 px-3">Auto-Fwd to SIB</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {deoPerformanceRows.map((row) => (
                      <tr key={row.key}>
                        <td className="py-2 px-3 font-mono">
                          {row.logDate} · {row.shift}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900">{row.deoName}</td>
                        <td className="py-2 px-3">{formatOfficerName(row.iasOfficer)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                          {row.scanning.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-cyan-800">
                          {row.uploading.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                          {row.autoSib.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section 05: DEO Shift Schedule Summary */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              05. DEO Shift Duty Schedule & Assigned File Targets ({deoSchedules.length} Duties)
            </h2>
            {deoSchedules.length === 0 ? (
              <p className="text-xs text-slate-500">No DEO shift duties scheduled yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-200">
                  <thead>
                    <tr className="bg-violet-900 text-white">
                      <th className="text-left py-2 px-3">Date & Shift</th>
                      <th className="text-left py-2 px-3">DEO Name</th>
                      <th className="text-left py-2 px-3">IAS Lot</th>
                      <th className="text-right py-2 px-3">Scanned (Done/Tgt)</th>
                      <th className="text-right py-2 px-3">Uploaded (Done/Tgt)</th>
                      <th className="text-right py-2 px-3">Forwarded (Done/Tgt)</th>
                      <th className="text-left py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {deoSchedules.slice(0, 12).map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 px-3 font-mono">
                          {s.scheduleDate} · {s.shift}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900">{s.deoName}</td>
                        <td className="py-2 px-3">{formatOfficerName(s.iasOfficer)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                          {(s.scannedFiles ?? 0).toLocaleString('en-IN')} /{' '}
                          {(s.assignedScanning ?? 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-cyan-800">
                          {(s.uploadedFiles ?? 0).toLocaleString('en-IN')} /{' '}
                          {(s.assignedUploading ?? 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                          {(s.forwardedFiles ?? 0).toLocaleString('en-IN')} /{' '}
                          {(s.assignedForwarding ?? 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 uppercase font-medium text-slate-700">
                          {s.status.replace('_', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section 06: Tracked Dispatch Lots */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              06. Tracked Dispatch Lots Summary ({lots.length} Total · {openLots.length} Open)
            </h2>
            {lots.length === 0 ? (
              <p className="text-xs text-slate-500">No dispatch lots have been issued yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-200">
                  <thead>
                    <tr className="bg-amber-800 text-white">
                      <th className="text-left py-2 px-3">Memo No</th>
                      <th className="text-left py-2 px-3">Date</th>
                      <th className="text-left py-2 px-3">Officer</th>
                      <th className="text-left py-2 px-3">Route</th>
                      <th className="text-right py-2 px-3">Files</th>
                      <th className="text-left py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {lots.slice(0, 12).map((lot) => (
                      <tr key={lot.id}>
                        <td className="py-2 px-3 font-mono font-semibold">{lot.memoNumber}</td>
                        <td className="py-2 px-3 font-mono">{lot.dispatchDate}</td>
                        <td className="py-2 px-3">{formatOfficerName(lot.iasOfficer)}</td>
                        <td className="py-2 px-3">
                          {lot.sendingUnit} → {lot.receivingUnit} ({formatStageLabel(lot.toStage)})
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                          {lot.fileCount.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 capitalize">{lot.status.replace('_', ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section 07: Latest Shift Handover Briefing */}
          <section className="space-y-2">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              07. Latest 24×7 Shift Handover Briefing
            </h2>
            {latestHandover ? (
              <div className="border border-emerald-200 bg-emerald-50/40 rounded-lg p-4 text-xs space-y-2">
                <div className="font-semibold text-slate-900">
                  {latestHandover.handoverDate} · {latestHandover.outgoingShift} →{' '}
                  {latestHandover.incomingShift} Shift · {latestHandover.unit} · Status:{' '}
                  {latestHandover.status.toUpperCase()}
                </div>
                <p className="text-slate-700">
                  <strong>Summary:</strong> {latestHandover.summaryNotes}
                </p>
                {latestHandover.bottlenecks && (
                  <p className="text-slate-700">
                    <strong>Bottlenecks:</strong> {latestHandover.bottlenecks}
                  </p>
                )}
                <p className="text-slate-700">
                  <strong>Next Shift Action Items:</strong> {latestHandover.nextShiftActions}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No shift handover briefing recorded yet.</p>
            )}
          </section>

          {/* Official Sign-Off Block */}
          <div className="pt-10 grid grid-cols-1 sm:grid-cols-3 gap-8 text-xs text-slate-700">
            <div className="border-t border-slate-400 pt-2">
              <p className="font-semibold text-slate-900">CAA Nodal In-Charge</p>
              <p>{OFFICE_NAME}</p>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <p className="font-semibold text-slate-900">Amit Ghosh, BDO</p>
              <p>Ranaghat-I Development Block, Nadia</p>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <p className="font-semibold text-slate-900">Submitted To</p>
              <p>District Magistrate, Nadia / IAS Nodal Cell</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
