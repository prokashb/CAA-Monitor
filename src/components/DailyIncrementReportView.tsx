import React, { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  FileDown,
  FileSpreadsheet,
  Pencil,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {
  APPLICANT_CATEGORIES,
  DESK_ID,
  DISTRICT_NAME,
  IAS_BASELINES,
  OFFICE_NAME,
  PORTAL_TITLE,
  deriveDmForwardingStatusFromDesk,
  formatDmyDate,
  formatExactTimestamp,
  getTodayIsoDate,
  type DeskState,
  type ExcelReconciliationSummary,
  type MorningSnapshot,
} from '../types/caa';
import { apiClient } from '../lib/apiClient';
import {
  buildDailyIncrementCycles,
  computeDailyLedgerTotals,
  exportDailyIncrementExcel,
  exportDailyIncrementPdf,
  formatSignedIncrement,
  resolveDailyIncrementCategorySummary,
  type OfficerIncrementSummary,
} from '../lib/dailyIncrementReport';

interface DailyIncrementReportViewProps {
  token: string;
  desk: DeskState;
  morningSnapshots: MorningSnapshot[];
  excelSummary?: ExcelReconciliationSummary;
  canEdit: boolean;
  isAdmin: boolean;
  officerName: string;
  publicMode?: boolean;
  onDataChanged: () => Promise<void>;
}

function sourceLabel(source: MorningSnapshot['source']): string {
  if (source === 'auto_baseline') return 'Baseline (09-12-2026)';
  if (source === 'auto_morning') return 'Auto 6:00 AM Capture';
  return 'Manual Capture';
}

function OfficerFocusCard({
  officerName,
  accentColor,
  barColor,
  summary,
}: {
  officerName: string;
  accentColor: string;
  barColor: string;
  summary: OfficerIncrementSummary;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      {/* Officer Header + Hearing Baseline Strip */}
      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <h3 className={`text-base font-bold ${accentColor}`}>{officerName}</h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span>
            Total Hearing:{' '}
            <strong className="font-mono text-slate-900 tabular-nums">
              {summary.scheduledTotal.toLocaleString('en-IN')}
            </strong>
          </span>
          <span>
            Attended:{' '}
            <strong className="font-mono text-emerald-700 tabular-nums">
              {summary.recordedAttendance.toLocaleString('en-IN')}
            </strong>
          </span>
          <span>
            Pending Hearing:{' '}
            <strong className="font-mono text-slate-800 tabular-nums">
              {summary.pendingHearing.toLocaleString('en-IN')}
            </strong>
          </span>
        </div>
      </div>

      {/* 4 Primary Morning Increment & Pendency Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Scanning Inc.
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {formatSignedIncrement(summary.scanning.increment)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {summary.scanning.opening.toLocaleString('en-IN')} →{' '}
            <span className="font-semibold text-slate-800">
              {summary.scanning.closing.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Uploading Inc.
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-cyan-700">
            {formatSignedIncrement(summary.uploading.increment)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {summary.uploading.opening.toLocaleString('en-IN')} →{' '}
            <span className="font-semibold text-slate-800">
              {summary.uploading.closing.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-amber-700 font-mono tabular-nums">
            SIB Fwd: {formatSignedIncrement(summary.forwardedSib.increment)}
          </div>
        </div>

        <div className="p-4 bg-amber-50/35">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Pending Scanning
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {summary.pendingScanning.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            vs {summary.recordedAttendance.toLocaleString('en-IN')} attended
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
            {summary.scanCompletionPct.toFixed(1)}% scanned
          </div>
        </div>

        <div className="p-4 bg-rose-50/35">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
            Pending Uploading
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-rose-700">
            {summary.pendingUploading.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            vs {summary.recordedAttendance.toLocaleString('en-IN')} attended
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
            {summary.uploadCompletionPct.toFixed(1)}% uploaded
          </div>
        </div>
      </div>

      {/* Post-Upload Stages: SIB, Forwarded to DM & Citizenship Granted */}
      <div className="grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 bg-slate-50/70">
        <div className="px-4 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Forwarded to SIB
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm font-bold font-mono tabular-nums text-amber-700">
              {formatSignedIncrement(summary.forwardedSib.increment)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              ({summary.forwardedSib.opening.toLocaleString('en-IN')} →{' '}
              <strong className="text-slate-800">
                {summary.forwardedSib.closing.toLocaleString('en-IN')}
              </strong>
              )
            </span>
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-800">
            Forwarded to DM
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm font-bold font-mono tabular-nums text-indigo-700">
              {formatSignedIncrement(summary.forwardedDm.increment)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              ({summary.forwardedDm.opening.toLocaleString('en-IN')} →{' '}
              <strong className="text-slate-800">
                {summary.forwardedDm.closing.toLocaleString('en-IN')}
              </strong>
              )
            </span>
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
            Citizenship Granted
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm font-bold font-mono tabular-nums text-emerald-700">
              {formatSignedIncrement(summary.citizenshipGranted.increment)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              ({summary.citizenshipGranted.opening.toLocaleString('en-IN')} →{' '}
              <strong className="text-slate-800">
                {summary.citizenshipGranted.closing.toLocaleString('en-IN')}
              </strong>
              )
            </span>
          </div>
        </div>
      </div>

      {/* Upload Completion Progress Bar vs Recorded Attendance */}
      <div className="px-5 py-3 border-t border-slate-200 bg-white space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-600">
            Scanning:{' '}
            <strong className="font-mono text-blue-700 tabular-nums">
              {summary.scanCompletionPct.toFixed(1)}%
            </strong>{' '}
            · Uploading vs Recorded Attendance:
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {summary.uploading.closing.toLocaleString('en-IN')} /{' '}
            {summary.recordedAttendance.toLocaleString('en-IN')} ({summary.uploadCompletionPct.toFixed(1)}
            %)
          </span>
        </div>
        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className={`h-full ${barColor} rounded-full transition-all duration-300`}
            style={{ width: `${Math.min(100, Math.max(0, summary.uploadCompletionPct))}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export function DailyIncrementReportView({
  token,
  desk,
  morningSnapshots,
  excelSummary,
  canEdit,
  isAdmin,
  officerName,
  publicMode = false,
  onDataChanged,
}: DailyIncrementReportViewProps) {
  const [selectedCycleId, setSelectedCycleId] = useState<string>('');
  const [showCheckpoints, setShowCheckpoints] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Capture Snapshot Drawer State (Admin / Editor)
  const [showCaptureForm, setShowCaptureForm] = useState(false);
  const [capDate, setCapDate] = useState(() => getTodayIsoDate());
  const [capUseLive, setCapUseLive] = useState(true);
  const [capOverwrite, setCapOverwrite] = useState(false);
  const [capSubScan, setCapSubScan] = useState(desk.suboorScanning);
  const [capSubUp, setCapSubUp] = useState(desk.suboorUploading);
  const [capSubSib, setCapSubSib] = useState(desk.suboorForwardedSib);
  const [capSubDm, setCapSubDm] = useState(desk.suboorForwardedDm);
  const [capSubGranted, setCapSubGranted] = useState(desk.suboorCitizenshipGranted);
  const [capSakScan, setCapSakScan] = useState(desk.sakshamScanning);
  const [capSakUp, setCapSakUp] = useState(desk.sakshamUploading);
  const [capSakSib, setCapSakSib] = useState(desk.sakshamForwardedSib);
  const [capSakDm, setCapSakDm] = useState(desk.sakshamForwardedDm);
  const [capSakGranted, setCapSakGranted] = useState(desk.sakshamCitizenshipGranted);
  const [capRemarks, setCapRemarks] = useState('');
  const [capSaving, setCapSaving] = useState(false);

  // Admin Edit Snapshot State
  const [editingSnap, setEditingSnap] = useState<MorningSnapshot | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editSubScan, setEditSubScan] = useState(0);
  const [editSubUp, setEditSubUp] = useState(0);
  const [editSubSib, setEditSubSib] = useState(0);
  const [editSubDm, setEditSubDm] = useState(0);
  const [editSubGranted, setEditSubGranted] = useState(0);
  const [editSakScan, setEditSakScan] = useState(0);
  const [editSakUp, setEditSakUp] = useState(0);
  const [editSakSib, setEditSakSib] = useState(0);
  const [editSakDm, setEditSakDm] = useState(0);
  const [editSakGranted, setEditSakGranted] = useState(0);
  const [editRemarks, setEditRemarks] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { sortedSnapshots, cycles, activeCycle } = useMemo(
    () => buildDailyIncrementCycles(morningSnapshots, desk),
    [morningSnapshots, desk]
  );

  const ledgerTotals = useMemo(() => computeDailyLedgerTotals(cycles), [cycles]);
  const categoryReport = useMemo(
    () => resolveDailyIncrementCategorySummary(desk, excelSummary),
    [desk, excelSummary]
  );

  const focusCycle =
    (selectedCycleId ? cycles.find((c) => c.id === selectedCycleId) : null) ?? activeCycle;

  const openCaptureModal = () => {
    setCapDate(getTodayIsoDate());
    setCapUseLive(true);
    setCapOverwrite(false);
    setCapSubScan(desk.suboorScanning);
    setCapSubUp(desk.suboorUploading);
    setCapSubSib(desk.suboorForwardedSib);
    setCapSubDm(desk.suboorForwardedDm);
    setCapSubGranted(desk.suboorCitizenshipGranted);
    setCapSakScan(desk.sakshamScanning);
    setCapSakUp(desk.sakshamUploading);
    setCapSakSib(desk.sakshamForwardedSib);
    setCapSakDm(desk.sakshamForwardedDm);
    setCapSakGranted(desk.sakshamCitizenshipGranted);
    setCapRemarks('');
    setEditingSnap(null);
    setShowCaptureForm(true);
    setFeedback(null);
  };

  const openEditModal = (snap: MorningSnapshot) => {
    setEditingSnap(snap);
    setEditDate(snap.snapshotDate);
    setEditSubScan(snap.suboorScanning);
    setEditSubUp(snap.suboorUploading);
    setEditSubSib(snap.suboorForwardedSib);
    setEditSubDm(snap.suboorForwardedDm);
    setEditSubGranted(snap.suboorCitizenshipGranted);
    setEditSakScan(snap.sakshamScanning);
    setEditSakUp(snap.sakshamUploading);
    setEditSakSib(snap.sakshamForwardedSib);
    setEditSakDm(snap.sakshamForwardedDm);
    setEditSakGranted(snap.sakshamCitizenshipGranted);
    setEditRemarks(snap.remarks || '');
    setShowCaptureForm(false);
    setShowCheckpoints(true);
    setFeedback(null);
  };

  const handleCaptureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCapSaving(true);
    setFeedback(null);
    try {
      await apiClient.captureMorningSnapshot(token, {
        snapshotDate: capDate,
        useLiveDesk: capUseLive,
        overwrite: isAdmin ? capOverwrite : false,
        ...(capUseLive
          ? {}
          : {
              suboorScanning: capSubScan,
              suboorUploading: capSubUp,
              suboorForwardedSib: capSubSib,
              suboorForwardedDm: capSubDm,
              suboorCitizenshipGranted: capSubGranted,
              sakshamScanning: capSakScan,
              sakshamUploading: capSakUp,
              sakshamForwardedSib: capSakSib,
              sakshamForwardedDm: capSakDm,
              sakshamCitizenshipGranted: capSakGranted,
            }),
        remarks: capRemarks.trim(),
      });
      await onDataChanged();
      setShowCaptureForm(false);
      setFeedback({
        type: 'ok',
        msg: `Saved Morning Shift Starting snapshot for ${formatDmyDate(capDate)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to capture morning snapshot.',
      });
    } finally {
      setCapSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSnap) return;
    setEditSaving(true);
    setFeedback(null);
    try {
      await apiClient.updateMorningSnapshot(token, editingSnap.id, {
        snapshotDate: editDate,
        suboorScanning: editSubScan,
        suboorUploading: editSubUp,
        suboorForwardedSib: editSubSib,
        suboorForwardedDm: editSubDm,
        suboorCitizenshipGranted: editSubGranted,
        sakshamScanning: editSakScan,
        sakshamUploading: editSakUp,
        sakshamForwardedSib: editSakSib,
        sakshamForwardedDm: editSakDm,
        sakshamCitizenshipGranted: editSakGranted,
        remarks: editRemarks.trim(),
      });
      await onDataChanged();
      setEditingSnap(null);
      setFeedback({
        type: 'ok',
        msg: `Updated Morning Shift Starting snapshot for ${formatDmyDate(editDate)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update morning snapshot.',
      });
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteSnapshot = async (snap: MorningSnapshot) => {
    setDeletingId(snap.id);
    setFeedback(null);
    try {
      await apiClient.deleteMorningSnapshot(token, snap.id);
      await onDataChanged();
      if (editingSnap?.id === snap.id) setEditingSnap(null);
      setFeedback({
        type: 'ok',
        msg: `Removed morning snapshot for ${formatDmyDate(snap.snapshotDate)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to delete morning snapshot.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar (Hidden in Print) */}
      <div className="no-print bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-600" htmlFor="morning-cycle-select">
            Morning Cycle:
          </label>
          <select
            id="morning-cycle-select"
            value={focusCycle.id}
            onChange={(e) => setSelectedCycleId(e.target.value)}
            className="px-3 py-1.5 text-xs font-mono font-medium text-slate-900 border border-slate-300 rounded-lg bg-white"
          >
            {[...cycles].reverse().map((c) => (
              <option key={c.id} value={c.id}>
                {formatDmyDate(c.fromDate)} Morning → {formatDmyDate(c.toDate)} Morning
                {c.isLiveCurrent ? ' (Current Day · Live)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={openCaptureModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5 text-[#1E3A8A]" />
              Capture Morning Start
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Page
          </button>

          <button
            type="button"
            onClick={() => {
              const file = exportDailyIncrementExcel({ morningSnapshots, desk, excelSummary });
              setFeedback({ type: 'ok', msg: `Exported Excel report: ${file}` });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Download XLSX
          </button>

          <button
            type="button"
            onClick={() => {
              const file = exportDailyIncrementPdf({
                morningSnapshots,
                desk,
                excelSummary,
                selectedCycleId: focusCycle.id,
                generatedBy: officerName,
              });
              setFeedback({ type: 'ok', msg: `Generated Single-Page PDF: ${file}` });
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Download Single-Page PDF
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`no-print px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.msg}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Collapsible Capture Morning Shift Snapshot Form (Admin / Editor) */}
      {canEdit && showCaptureForm && (
        <div className="no-print bg-white border border-slate-300 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Capture Morning Shift Starting Snapshot
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Record a day&apos;s 6:00 AM starting counts for Scanning, Uploading, SIB Forwarding,
                Forwarded to DM, and Citizenship Granted. New days are also auto-captured at 6:00 AM
                IST.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCaptureForm(false)}
              className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>

          <form onSubmit={handleCaptureSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Morning Session Date
                </label>
                <input
                  type="date"
                  required
                  value={capDate}
                  onChange={(e) => setCapDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div className="md:col-span-2 flex flex-wrap items-center gap-5 pb-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={capUseLive}
                    onChange={(e) => setCapUseLive(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>
                    Use live counts (Scan{' '}
                    <strong className="font-mono">
                      {(desk.suboorScanning + desk.sakshamScanning).toLocaleString('en-IN')}
                    </strong>{' '}
                    · Upload{' '}
                    <strong className="font-mono">
                      {(desk.suboorUploading + desk.sakshamUploading).toLocaleString('en-IN')}
                    </strong>{' '}
                    · SIB{' '}
                    <strong className="font-mono">
                      {(desk.suboorForwardedSib + desk.sakshamForwardedSib).toLocaleString('en-IN')}
                    </strong>{' '}
                    · DM{' '}
                    <strong className="font-mono">
                      {(desk.suboorForwardedDm + desk.sakshamForwardedDm).toLocaleString('en-IN')}
                    </strong>{' '}
                    · Granted{' '}
                    <strong className="font-mono">
                      {(
                        desk.suboorCitizenshipGranted + desk.sakshamCitizenshipGranted
                      ).toLocaleString('en-IN')}
                    </strong>
                    )
                  </span>
                </label>

                {isAdmin && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={capOverwrite}
                      onChange={(e) => setCapOverwrite(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Overwrite if date exists (Admin)</span>
                  </label>
                )}
              </div>
            </div>

            {!capUseLive && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-[11px] font-medium text-blue-800 mb-1">
                    Suboor · Scanning
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSubScan}
                    onChange={(e) =>
                      setCapSubScan(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-blue-800 mb-1">
                    Suboor · Uploading
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSubUp}
                    onChange={(e) =>
                      setCapSubUp(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-blue-800 mb-1">
                    Suboor · Fwd to SIB
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSubSib}
                    onChange={(e) =>
                      setCapSubSib(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-blue-800 mb-1">
                    Suboor · Fwd to DM
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSubDm}
                    onChange={(e) =>
                      setCapSubDm(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-blue-800 mb-1">
                    Suboor · Granted
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSubGranted}
                    onChange={(e) =>
                      setCapSubGranted(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-teal-800 mb-1">
                    Saksham · Scanning
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSakScan}
                    onChange={(e) =>
                      setCapSakScan(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-teal-800 mb-1">
                    Saksham · Uploading
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSakUp}
                    onChange={(e) =>
                      setCapSakUp(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-teal-800 mb-1">
                    Saksham · Fwd to SIB
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSakSib}
                    onChange={(e) =>
                      setCapSakSib(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-teal-800 mb-1">
                    Saksham · Fwd to DM
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSakDm}
                    onChange={(e) =>
                      setCapSakDm(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-teal-800 mb-1">
                    Saksham · Granted
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    value={capSakGranted}
                    onChange={(e) =>
                      setCapSakGranted(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Remarks (Optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={capRemarks}
                  onChange={(e) => setCapRemarks(e.target.value)}
                  placeholder="e.g., 6:00 AM Morning Shift starting count verified"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={capSaving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                {capSaving ? 'Saving...' : 'Save Morning Snapshot'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          SINGLE-PAGE EXECUTIVE REPORT SHEET
         ===================================================================== */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Institutional Single-Page Report Header */}
        <div className="bg-[#1E3A8A] text-white px-6 py-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-blue-200 font-semibold">
              {PORTAL_TITLE} · {OFFICE_NAME}, {DISTRICT_NAME}
            </div>
            <h2 className="text-lg font-bold tracking-tight mt-0.5">
              Daily Morning-to-Morning Increment Report
            </h2>
            <p className="text-xs text-blue-100 mt-1">
              Cycle:{' '}
              <span className="font-mono font-semibold text-white">
                {formatDmyDate(focusCycle.fromDate)} Morning (6:00 AM) →{' '}
                {formatDmyDate(focusCycle.toDate)} Morning
              </span>
              {focusCycle.isLiveCurrent ? ' · Current Day (Live)' : ' · Completed 24-Hr Cycle'}
            </p>
          </div>
          <div className="text-xs text-blue-100 sm:text-right space-y-0.5">
            <div>
              Total Hearing:{' '}
              <strong className="font-mono text-white tabular-nums">
                {focusCycle.combined.scheduledTotal.toLocaleString('en-IN')}
              </strong>{' '}
              · Attended:{' '}
              <strong className="font-mono text-emerald-300 tabular-nums">
                {focusCycle.combined.recordedAttendance.toLocaleString('en-IN')}
              </strong>{' '}
              · Pending Hearing:{' '}
              <strong className="font-mono text-blue-100 tabular-nums">
                {focusCycle.combined.pendingHearing.toLocaleString('en-IN')}
              </strong>
            </div>
            <div>
              Pending Scanning:{' '}
              <strong className="font-mono text-amber-300 tabular-nums">
                {focusCycle.combined.pendingScanning.toLocaleString('en-IN')}
              </strong>{' '}
              · Pending Uploading:{' '}
              <strong className="font-mono text-rose-300 tabular-nums">
                {focusCycle.combined.pendingUploading.toLocaleString('en-IN')}
              </strong>
            </div>
            <div>
              Forwarded to DM:{' '}
              <strong className="font-mono text-indigo-200 tabular-nums">
                {focusCycle.combined.forwardedDm.closing.toLocaleString('en-IN')} (
                {formatSignedIncrement(focusCycle.combined.forwardedDm.increment)})
              </strong>{' '}
              · Citizenship Granted:{' '}
              <strong className="font-mono text-emerald-300 tabular-nums">
                {focusCycle.combined.citizenshipGranted.closing.toLocaleString('en-IN')} (
                {formatSignedIncrement(focusCycle.combined.citizenshipGranted.increment)})
              </strong>
            </div>
            <div className="text-[11px] text-blue-200 font-mono">Desk ID: {DESK_ID}</div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Primary Focus: Both IAS Officers Side-by-Side */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <OfficerFocusCard
              officerName={IAS_BASELINES.suboor.fullName}
              accentColor="text-blue-800"
              barColor="bg-blue-600"
              summary={focusCycle.suboor}
            />
            <OfficerFocusCard
              officerName={IAS_BASELINES.saksham.fullName}
              accentColor="text-teal-800"
              barColor="bg-teal-600"
              summary={focusCycle.saksham}
            />
          </div>

          {(() => {
            const dmStat = deriveDmForwardingStatusFromDesk(desk);
            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-indigo-50/70 border border-indigo-200 rounded-xl p-4">
                <div>
                  <span className="text-slate-600 block">Citizenship Granted (Already Fwd DM)</span>
                  <strong className="text-base font-mono tabular-nums text-amber-800">
                    {dmStat.citizenshipGranted.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600 block">Fwd to DM · Not Granted</span>
                  <strong className="text-base font-mono tabular-nums text-emerald-800">
                    {dmStat.forwardedDmNotGranted.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600 block">Total Already Forwarded to DM</span>
                  <strong className="text-base font-mono tabular-nums text-slate-900">
                    {dmStat.alreadyForwardedAll.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-indigo-900 font-semibold block">
                    Pending to Fwd DM (Excl. Fwd &amp; Granted)
                  </span>
                  <strong className="text-base font-mono tabular-nums text-indigo-800">
                    {dmStat.pendingForwardToDm.toLocaleString('en-IN')}
                  </strong>
                  <span className="ml-1.5 text-[11px] text-indigo-700 font-mono">
                    (S:{dmStat.suboorPendingDm.toLocaleString('en-IN')} · K:{dmStat.sakshamPendingDm.toLocaleString('en-IN')})
                  </span>
                </div>
              </div>
            );
          })()}

          {/* Unified Executive Comparison Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  1. Current Day Hearing Baseline, Morning Increment & Pending Scanning / Uploading
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Direct comparison for Mohd Suboor Khan, IAS and Saksham Bhatia, IAS (
                  {formatDmyDate(focusCycle.fromDate)} Morning Start →{' '}
                  {focusCycle.isLiveCurrent ? 'Live Now' : `${formatDmyDate(focusCycle.toDate)} Morning`}
                  )
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-500 font-medium">
                    <th className="text-left py-2.5 px-4">IAS Hearing Officer</th>
                    <th className="text-right py-2.5 px-2">Total Hearing</th>
                    <th className="text-right py-2.5 px-2">Recorded Attend.</th>
                    <th className="text-right py-2.5 px-2">Pending Hearing</th>
                    <th className="text-right py-2.5 px-2">Scanning (AM → Now)</th>
                    <th className="text-right py-2.5 px-2">Scan Inc.</th>
                    <th className="text-right py-2.5 px-2 text-amber-800">Pending Scan</th>
                    <th className="text-right py-2.5 px-2">Uploading (AM → Now)</th>
                    <th className="text-right py-2.5 px-2">Upload Inc.</th>
                    <th className="text-right py-2.5 px-2">SIB Inc.</th>
                    <th className="text-right py-2.5 px-2 text-indigo-800">Fwd DM (AM → Now)</th>
                    <th className="text-right py-2.5 px-2 text-indigo-800">DM Inc.</th>
                    <th className="text-right py-2.5 px-2 text-emerald-800">Granted (AM → Now)</th>
                    <th className="text-right py-2.5 px-2 text-emerald-800">Granted Inc.</th>
                    <th className="text-right py-2.5 px-2 text-rose-700">Pending Upload</th>
                    <th className="text-right py-2.5 px-3">Upload %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {[
                    {
                      label: IAS_BASELINES.suboor.fullName,
                      labelClass: 'font-semibold text-blue-800',
                      rowClass: 'hover:bg-slate-50/60',
                      s: focusCycle.suboor,
                    },
                    {
                      label: IAS_BASELINES.saksham.fullName,
                      labelClass: 'font-semibold text-teal-800',
                      rowClass: 'hover:bg-slate-50/60',
                      s: focusCycle.saksham,
                    },
                    {
                      label: 'Combined Desk Total',
                      labelClass: 'font-bold text-slate-900',
                      rowClass: 'bg-slate-50/90 font-semibold',
                      s: focusCycle.combined,
                    },
                  ].map((item) => (
                    <tr key={item.label} className={item.rowClass}>
                      <td className={`py-3.5 px-4 whitespace-nowrap ${item.labelClass}`}>
                        {item.label}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {item.s.scheduledTotal.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {item.s.recordedAttendance.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-600 whitespace-nowrap">
                        {item.s.pendingHearing.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {item.s.scanning.opening.toLocaleString('en-IN')} →{' '}
                        {item.s.scanning.closing.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-blue-700 whitespace-nowrap">
                        {formatSignedIncrement(item.s.scanning.increment)}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-amber-700 whitespace-nowrap">
                        {item.s.pendingScanning.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {item.s.uploading.opening.toLocaleString('en-IN')} →{' '}
                        {item.s.uploading.closing.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-cyan-700 whitespace-nowrap">
                        {formatSignedIncrement(item.s.uploading.increment)}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-amber-700 whitespace-nowrap">
                        {formatSignedIncrement(item.s.forwardedSib.increment)}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {item.s.forwardedDm.opening.toLocaleString('en-IN')} →{' '}
                        {item.s.forwardedDm.closing.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-indigo-700 whitespace-nowrap">
                        {formatSignedIncrement(item.s.forwardedDm.increment)}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {item.s.citizenshipGranted.opening.toLocaleString('en-IN')} →{' '}
                        {item.s.citizenshipGranted.closing.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                        {formatSignedIncrement(item.s.citizenshipGranted.increment)}
                      </td>
                      <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-rose-700 whitespace-nowrap">
                        {item.s.pendingUploading.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                        {item.s.uploadCompletionPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Compact Morning-to-Morning Daily History Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  2. Day-by-Day Morning-to-Morning Increment Ledger
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily increments (Scanning, Uploading, Forwarded to DM &amp; Citizenship Granted)
                  and remaining Pending counts from 09-12-2026 Morning Shift baseline onwards
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {cycles.length} {cycles.length === 1 ? 'day cycle' : 'day cycles'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700 font-semibold">
                    <th
                      rowSpan={2}
                      className="text-left py-2.5 px-4 border-r border-slate-200 align-middle"
                    >
                      Morning-to-Morning Period
                    </th>
                    <th
                      colSpan={6}
                      className="text-center py-2 px-2.5 text-blue-800 border-r border-slate-200 bg-blue-50/60"
                    >
                      {IAS_BASELINES.suboor.fullName}
                    </th>
                    <th
                      colSpan={6}
                      className="text-center py-2 px-2.5 text-teal-800 border-r border-slate-200 bg-teal-50/60"
                    >
                      {IAS_BASELINES.saksham.fullName}
                    </th>
                    <th
                      colSpan={6}
                      className="text-center py-2 px-2.5 text-slate-900 bg-slate-100"
                    >
                      Combined Desk Total
                    </th>
                  </tr>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-600 font-medium">
                    <th className="text-right py-2 px-2 text-blue-800">Scan Inc.</th>
                    <th className="text-right py-2 px-2 text-cyan-800">Upload Inc.</th>
                    <th className="text-right py-2 px-2 text-indigo-800">DM Inc.</th>
                    <th className="text-right py-2 px-2 text-emerald-800">Granted Inc.</th>
                    <th className="text-right py-2 px-2 text-amber-800">Pend. Scan</th>
                    <th className="text-right py-2 px-2 text-rose-700 border-r border-slate-200">
                      Pend. Upload
                    </th>
                    <th className="text-right py-2 px-2 text-blue-800">Scan Inc.</th>
                    <th className="text-right py-2 px-2 text-cyan-800">Upload Inc.</th>
                    <th className="text-right py-2 px-2 text-indigo-800">DM Inc.</th>
                    <th className="text-right py-2 px-2 text-emerald-800">Granted Inc.</th>
                    <th className="text-right py-2 px-2 text-amber-800">Pend. Scan</th>
                    <th className="text-right py-2 px-2 text-rose-700 border-r border-slate-200">
                      Pend. Upload
                    </th>
                    <th className="text-right py-2 px-2 text-blue-900">Scan Inc.</th>
                    <th className="text-right py-2 px-2 text-cyan-900">Upload Inc.</th>
                    <th className="text-right py-2 px-2 text-indigo-900">DM Inc.</th>
                    <th className="text-right py-2 px-2 text-emerald-900">Granted Inc.</th>
                    <th className="text-right py-2 px-2 text-amber-900">Pend. Scan</th>
                    <th className="text-right py-2 px-3 text-rose-800">Pend. Upload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cycles.map((c) => {
                    const isFocused = c.id === focusCycle.id;
                    return (
                      <tr
                        key={c.id}
                        onClick={() => setSelectedCycleId(c.id)}
                        className={`cursor-pointer transition-colors ${
                          isFocused
                            ? 'bg-blue-50/50 hover:bg-blue-50/80'
                            : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-medium text-slate-900 border-r border-slate-200 whitespace-nowrap">
                          <span className="font-mono">{formatDmyDate(c.fromDate)}</span> Morning →{' '}
                          <span className="font-mono">{formatDmyDate(c.toDate)}</span> Morning
                          {c.isLiveCurrent && (
                            <span className="ml-2 text-[11px] font-semibold text-blue-700">
                              · Current Day (Live)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-blue-700 whitespace-nowrap">
                          {formatSignedIncrement(c.suboor.scanning.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-cyan-700 whitespace-nowrap">
                          {formatSignedIncrement(c.suboor.uploading.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-indigo-700 whitespace-nowrap">
                          {formatSignedIncrement(c.suboor.forwardedDm.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatSignedIncrement(c.suboor.citizenshipGranted.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                          {c.suboor.pendingScanning.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-700 border-r border-slate-200 whitespace-nowrap">
                          {c.suboor.pendingUploading.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-blue-700 whitespace-nowrap">
                          {formatSignedIncrement(c.saksham.scanning.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-cyan-700 whitespace-nowrap">
                          {formatSignedIncrement(c.saksham.uploading.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-indigo-700 whitespace-nowrap">
                          {formatSignedIncrement(c.saksham.forwardedDm.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatSignedIncrement(c.saksham.citizenshipGranted.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                          {c.saksham.pendingScanning.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-700 border-r border-slate-200 whitespace-nowrap">
                          {c.saksham.pendingUploading.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-blue-800 whitespace-nowrap">
                          {formatSignedIncrement(c.combined.scanning.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-cyan-800 whitespace-nowrap">
                          {formatSignedIncrement(c.combined.uploading.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-indigo-800 whitespace-nowrap">
                          {formatSignedIncrement(c.combined.forwardedDm.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-emerald-800 whitespace-nowrap">
                          {formatSignedIncrement(c.combined.citizenshipGranted.increment)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-amber-800 whitespace-nowrap">
                          {c.combined.pendingScanning.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-rose-800 whitespace-nowrap">
                          {c.combined.pendingUploading.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-100/90 font-bold">
                    <td className="py-3 px-4 text-slate-900 border-r border-slate-200 whitespace-nowrap">
                      <span>Total</span>
                      <span className="ml-1.5 text-[11px] font-normal text-slate-600">
                        (Cumulative Increment · Current Pending)
                      </span>
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-blue-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.suboor.scanningIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-cyan-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.suboor.uploadingIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-indigo-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.suboor.forwardedDmIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.suboor.citizenshipGrantedIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-amber-800 whitespace-nowrap">
                      {ledgerTotals.suboor.pendingScanning.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-rose-800 border-r border-slate-200 whitespace-nowrap">
                      {ledgerTotals.suboor.pendingUploading.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-blue-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.saksham.scanningIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-cyan-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.saksham.uploadingIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-indigo-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.saksham.forwardedDmIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.saksham.citizenshipGrantedIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-amber-800 whitespace-nowrap">
                      {ledgerTotals.saksham.pendingScanning.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-rose-800 border-r border-slate-200 whitespace-nowrap">
                      {ledgerTotals.saksham.pendingUploading.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-blue-900 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.combined.scanningIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-cyan-900 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.combined.uploadingIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-indigo-900 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.combined.forwardedDmIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                      {formatSignedIncrement(ledgerTotals.combined.citizenshipGrantedIncrement)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-amber-900 whitespace-nowrap">
                      {ledgerTotals.combined.pendingScanning.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                      {ledgerTotals.combined.pendingUploading.toLocaleString('en-IN')}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* 3. Applicant Category Breakdown (Uploaded Categorical Excel Data) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  3. Applicant Category Breakdown (Normal, Rescheduled Normal, Deficiency Before &amp;
                  After Verification)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Absent Normal Applicants are treated as Rescheduled Normal Applicants; once
                  Present, they are moved into Normal Applicant (Present).
                </p>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {categoryReport.source === 'excel_live'
                  ? 'Live from Excel Case Registry'
                  : categoryReport.source === 'desk_synced'
                  ? 'Synced from Uploaded Excel'
                  : 'Derived from Hearing Baseline'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                    <th
                      rowSpan={2}
                      className="text-left py-2.5 px-4 border-r border-slate-200 align-middle"
                    >
                      IAS Hearing Officer
                    </th>
                    <th
                      colSpan={2}
                      className="text-center py-2 px-2 bg-emerald-50/80 text-emerald-900 border-r border-slate-200"
                    >
                      Normal Applicant
                    </th>
                    <th
                      colSpan={2}
                      className="text-center py-2 px-2 bg-amber-50/80 text-amber-900 border-r border-slate-200"
                    >
                      Rescheduled Normal
                    </th>
                    <th
                      colSpan={3}
                      className="text-center py-2 px-2 bg-rose-50/80 text-rose-900 border-r border-slate-200"
                    >
                      Deficiency Before Verification
                    </th>
                    <th
                      colSpan={3}
                      className="text-center py-2 px-2 bg-violet-50/80 text-violet-900 border-r border-slate-200"
                    >
                      Deficiency After Verification
                    </th>
                    <th
                      colSpan={3}
                      className="text-center py-2 px-2 bg-blue-50/90 text-[#1E3A8A]"
                    >
                      All Categories Total
                    </th>
                  </tr>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-slate-500 font-medium text-[11px]">
                    <th className="text-right py-1.5 px-2.5">Total</th>
                    <th className="text-right py-1.5 px-2.5 border-r border-slate-200 text-emerald-700">
                      Present
                    </th>
                    <th className="text-right py-1.5 px-2.5">Total</th>
                    <th className="text-right py-1.5 px-2.5 border-r border-slate-200 text-amber-800">
                      Absent / Pend.
                    </th>
                    <th className="text-right py-1.5 px-2.5">Total</th>
                    <th className="text-right py-1.5 px-2.5 text-emerald-700">Present</th>
                    <th className="text-right py-1.5 px-2.5 border-r border-slate-200 text-rose-700">
                      Pending
                    </th>
                    <th className="text-right py-1.5 px-2.5">Total</th>
                    <th className="text-right py-1.5 px-2.5 text-emerald-700">Present</th>
                    <th className="text-right py-1.5 px-2.5 border-r border-slate-200 text-violet-700">
                      Pending
                    </th>
                    <th className="text-right py-1.5 px-2.5 text-slate-900 font-semibold">
                      Total
                    </th>
                    <th className="text-right py-1.5 px-2.5 text-emerald-700 font-semibold">
                      Present
                    </th>
                    <th className="text-right py-1.5 px-3 text-rose-700 font-semibold">Absent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {[
                    {
                      label: IAS_BASELINES.suboor.fullName,
                      labelClass: 'font-semibold text-blue-800',
                      rowClass: 'hover:bg-slate-50/60',
                      data: categoryReport.suboor,
                    },
                    {
                      label: IAS_BASELINES.saksham.fullName,
                      labelClass: 'font-semibold text-teal-800',
                      rowClass: 'hover:bg-slate-50/60',
                      data: categoryReport.saksham,
                    },
                    {
                      label: 'Combined Desk Total',
                      labelClass: 'font-bold text-slate-900',
                      rowClass: 'bg-slate-100/80 font-semibold',
                      data: categoryReport.combined,
                    },
                  ].map((item) => {
                    const n = item.data.normal;
                    const rn = item.data.rescheduled_normal;
                    const dbv = item.data.deficiency_before_verification;
                    const dav = item.data.deficiency_after_verification;
                    const rowTotal = APPLICANT_CATEGORIES.reduce(
                      (acc, c) => acc + item.data[c.id].total,
                      0
                    );
                    const rowPresent = APPLICANT_CATEGORIES.reduce(
                      (acc, c) => acc + item.data[c.id].attended,
                      0
                    );
                    const rowAbsent = Math.max(0, rowTotal - rowPresent);
                    return (
                      <tr key={item.label} className={item.rowClass}>
                        <td
                          className={`py-3 px-4 border-r border-slate-200 whitespace-nowrap ${item.labelClass}`}
                        >
                          {item.label}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800">
                          {n.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 border-r border-slate-200">
                          {n.attended.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800">
                          {rn.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-amber-800 border-r border-slate-200">
                          {rn.pending.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800">
                          {dbv.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-emerald-700">
                          {dbv.attended.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-rose-700 border-r border-slate-200">
                          {dbv.pending.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800">
                          {dav.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-emerald-700">
                          {dav.attended.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-violet-700 border-r border-slate-200">
                          {dav.pending.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold text-[#1E3A8A] bg-blue-50/30">
                          {rowTotal.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold text-emerald-700 bg-blue-50/30">
                          {rowPresent.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-rose-700 bg-blue-50/30">
                          {rowAbsent.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-1">
            <span>
              Pending Hearing = Total Hearing − Attended · Pending Scanning = Attended − Scanned ·
              Pending Uploading = Attended − Uploaded.
            </span>
            <span>Prepared by: {officerName}</span>
          </div>
        </div>
      </div>

      {/* Collapsible Morning Shift Starting Checkpoints Ledger (Hidden in Print & Public Mode) */}
      {!publicMode && (
      <div className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCheckpoints((prev) => !prev)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors"
        >
          <div>
            <span className="text-sm font-semibold text-slate-900">
              Morning Shift Starting Checkpoints ({sortedSnapshots.length})
            </span>
            <span className="block text-xs text-slate-500 mt-0.5">
              View or edit stored 6:00 AM Morning Shift baseline counts (Baseline anchored at
              09-12-2026)
            </span>
          </div>
          {showCheckpoints ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {showCheckpoints && (
          <div className="border-t border-slate-200">
            {isAdmin && editingSnap && (
              <div className="p-5 bg-blue-50/40 border-b-2 border-[#1E3A8A] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Admin Edit Morning Snapshot — {formatDmyDate(editingSnap.snapshotDate)}
                    </h4>
                    <p className="text-xs text-slate-500">
                      Modify morning starting figures for Scanning, Uploading, SIB Forwarding,
                      Forwarded to DM, or Citizenship Granted.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingSnap(null)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-white"
                  >
                    Cancel
                  </button>
                </div>
                <form onSubmit={handleEditSubmit} className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Morning Date
                      </label>
                      <input
                        type="date"
                        required
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-blue-800 mb-1">
                        Suboor Scan
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSubScan}
                        onChange={(e) =>
                          setEditSubScan(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-blue-800 mb-1">
                        Suboor Upload
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSubUp}
                        onChange={(e) =>
                          setEditSubUp(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-blue-800 mb-1">
                        Suboor SIB
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSubSib}
                        onChange={(e) =>
                          setEditSubSib(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-blue-800 mb-1">
                        Suboor Fwd DM
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSubDm}
                        onChange={(e) =>
                          setEditSubDm(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-blue-800 mb-1">
                        Suboor Granted
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSubGranted}
                        onChange={(e) =>
                          setEditSubGranted(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-teal-800 mb-1">
                        Saksham Scan
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSakScan}
                        onChange={(e) =>
                          setEditSakScan(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-teal-800 mb-1">
                        Saksham Upload
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSakUp}
                        onChange={(e) =>
                          setEditSakUp(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-teal-800 mb-1">
                        Saksham SIB
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSakSib}
                        onChange={(e) =>
                          setEditSakSib(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-teal-800 mb-1">
                        Saksham Fwd DM
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSakDm}
                        onChange={(e) =>
                          setEditSakDm(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-teal-800 mb-1">
                        Saksham Granted
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={200000}
                        value={editSakGranted}
                        onChange={(e) =>
                          setEditSakGranted(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-[220px]">
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Remarks
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        value={editRemarks}
                        onChange={(e) => setEditRemarks(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={editSaving}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172E6E] inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {editSaving ? 'Saving...' : 'Update Snapshot'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="text-left py-2.5 px-5">Morning Date</th>
                    <th className="text-left py-2.5 px-3">Capture Type & Time</th>
                    <th className="text-right py-2.5 px-3">Suboor (Scan / Up / SIB / DM / Gr)</th>
                    <th className="text-right py-2.5 px-3">Saksham (Scan / Up / SIB / DM / Gr)</th>
                    <th className="text-right py-2.5 px-3">Combined (Scan / Up / SIB / DM / Gr)</th>
                    <th className="text-left py-2.5 px-4">Recorded By</th>
                    {isAdmin && <th className="text-right py-2.5 px-5">Admin</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedSnapshots.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {formatDmyDate(s.snapshotDate)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{sourceLabel(s.source)}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatExactTimestamp(s.capturedAtIso)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-800 whitespace-nowrap">
                        {s.suboorScanning.toLocaleString('en-IN')} /{' '}
                        {s.suboorUploading.toLocaleString('en-IN')} /{' '}
                        {s.suboorForwardedSib.toLocaleString('en-IN')} /{' '}
                        {s.suboorForwardedDm.toLocaleString('en-IN')} /{' '}
                        {s.suboorCitizenshipGranted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-teal-800 whitespace-nowrap">
                        {s.sakshamScanning.toLocaleString('en-IN')} /{' '}
                        {s.sakshamUploading.toLocaleString('en-IN')} /{' '}
                        {s.sakshamForwardedSib.toLocaleString('en-IN')} /{' '}
                        {s.sakshamForwardedDm.toLocaleString('en-IN')} /{' '}
                        {s.sakshamCitizenshipGranted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {(s.suboorScanning + s.sakshamScanning).toLocaleString('en-IN')} /{' '}
                        {(s.suboorUploading + s.sakshamUploading).toLocaleString('en-IN')} /{' '}
                        {(s.suboorForwardedSib + s.sakshamForwardedSib).toLocaleString('en-IN')} /{' '}
                        {(s.suboorForwardedDm + s.sakshamForwardedDm).toLocaleString('en-IN')} /{' '}
                        {(s.suboorCitizenshipGranted + s.sakshamCitizenshipGranted).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <div className="font-medium text-slate-800">{s.capturedBy}</div>
                        {s.remarks && <div className="text-[11px] text-slate-500">{s.remarks}</div>}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(s)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            {sortedSnapshots.length > 1 && (
                              <button
                                type="button"
                                disabled={deletingId === s.id}
                                onClick={() => void handleDeleteSnapshot(s)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100 disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
