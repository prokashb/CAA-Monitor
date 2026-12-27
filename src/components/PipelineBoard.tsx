import React, { useState } from 'react';
import { Check, Download, FileSpreadsheet, Pencil, Printer, Save, Send, X } from 'lucide-react';
import {
  IAS_BASELINES,
  PIPELINE_STAGES,
  deriveDmForwardingStatusFromDesk,
  type DeskPipelineFields,
  type DeskState,
  type ExcelReconciliationSummary,
  type IasOfficerKey,
  type PipelineStageKey,
  type StakeholderUnit,
} from '../types/caa';
import { apiClient } from '../lib/apiClient';
import { getDmForwardingSummaryFromCache } from '../lib/firestoreStore';
import {
  STAGE_EXPORT_META,
  exportAllStagesWorkbookExcel,
  exportStageRecordsExcel,
  type StageExportKey,
} from '../lib/excelMapper';
import { exportPipelineBoardPdf } from '../lib/pipelineBoardPdf';
import { PendingHoldReminderBanner } from './PendingHoldReminderBanner';

interface PipelineBoardProps {
  token: string;
  desk: DeskState;
  activeUnit: StakeholderUnit;
  canEdit: boolean;
  isAdmin: boolean;
  excelSummary?: ExcelReconciliationSummary;
  caseChunksVersion?: number;
  onOpenRegistryFilter?: (
    stage: 'on_hold' | 'pending_forward_dm',
    officer?: 'all' | IasOfficerKey
  ) => void;
  onDataChanged: () => Promise<void>;
}

export function PipelineBoard({
  token,
  desk,
  activeUnit,
  canEdit,
  isAdmin,
  excelSummary,
  caseChunksVersion = 0,
  onOpenRegistryFilter,
  onDataChanged,
}: PipelineBoardProps) {
  const [officerFilter, setOfficerFilter] = useState<'combined' | IasOfficerKey>('combined');
  const [editingSnapshot, setEditingSnapshot] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [snapshotDraft, setSnapshotDraft] = useState<DeskPipelineFields>({
    suboorScanning: desk.suboorScanning,
    suboorUploading: desk.suboorUploading,
    suboorForwardedSib: desk.suboorForwardedSib,
    suboorSibInvestigated: desk.suboorSibInvestigated,
    suboorSibReport: desk.suboorSibReport,
    suboorSpDcpReport: desk.suboorSpDcpReport,
    suboorScreening: desk.suboorScreening,
    suboorForwardedDm: desk.suboorForwardedDm,
    suboorCitizenshipGranted: desk.suboorCitizenshipGranted,
    sakshamScanning: desk.sakshamScanning,
    sakshamUploading: desk.sakshamUploading,
    sakshamForwardedSib: desk.sakshamForwardedSib,
    sakshamSibInvestigated: desk.sakshamSibInvestigated,
    sakshamSibReport: desk.sakshamSibReport,
    sakshamSpDcpReport: desk.sakshamSpDcpReport,
    sakshamScreening: desk.sakshamScreening,
    sakshamForwardedDm: desk.sakshamForwardedDm,
    sakshamCitizenshipGranted: desk.sakshamCitizenshipGranted,
  });
  const [baselineDraft, setBaselineDraft] = useState({
    suboorBaselineTotal: desk.suboorBaselineTotal,
    suboorBaselineAttended: desk.suboorBaselineAttended,
    sakshamBaselineTotal: desk.sakshamBaselineTotal,
    sakshamBaselineAttended: desk.sakshamBaselineAttended,
  });

  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [showBulkDmConfirm, setShowBulkDmConfirm] = useState(false);
  const [bulkDmMemo, setBulkDmMemo] = useState('');
  const [bulkDmRemarks, setBulkDmRemarks] = useState('');
  const [bulkDmSubmitting, setBulkDmSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const activeOfficerLabel =
    officerFilter === 'suboor'
      ? 'Mohd Suboor Khan, IAS'
      : officerFilter === 'saksham'
      ? 'Saksham Bhatia, IAS'
      : 'Both IAS Officers';

  const handleDownloadStageExcel = async (stageKey: StageExportKey) => {
    setExportingKey(stageKey);
    setFeedback(null);
    try {
      const apiOfficer = officerFilter === 'combined' ? 'all' : officerFilter;
      const res = await apiClient.searchCaseRecords(token, {
        q: '',
        officer: apiOfficer,
        stage: stageKey,
        exportAll: true,
      });
      if (res.records.length === 0) {
        setFeedback({
          type: 'err',
          msg: `No archived Excel case records found under ${STAGE_EXPORT_META[stageKey].displayLabel} (${activeOfficerLabel}).`,
        });
        return;
      }
      const filename = exportStageRecordsExcel(stageKey, res.records, officerFilter);
      setFeedback({
        type: 'ok',
        msg: `Downloaded ${res.records.length.toLocaleString('en-IN')} records for ${STAGE_EXPORT_META[stageKey].displayLabel} to ${filename}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to export stage Excel file.',
      });
    } finally {
      setExportingKey(null);
    }
  };

  const handleDownloadAllStagesExcel = async () => {
    setExportingKey('all_stages');
    setFeedback(null);
    try {
      const apiOfficer = officerFilter === 'combined' ? 'all' : officerFilter;
      const keys: StageExportKey[] = [
        'scanning',
        'uploading',
        'forwarded_sib',
        'sib_investigated',
        'sib_report_received',
        'sp_dcp_report_received',
        'screening',
        'pending_forward_dm',
        'on_hold',
        'forwarded_dm',
        'forwarded_dm_all',
        'citizenship_granted',
      ];
      const sections = await Promise.all(
        keys.map(async (stageKey) => {
          const res = await apiClient.searchCaseRecords(token, {
            q: '',
            officer: apiOfficer,
            stage: stageKey,
            exportAll: true,
          });
          return {
            stageKey,
            label: STAGE_EXPORT_META[stageKey].displayLabel,
            records: res.records,
          };
        })
      );
      const hasAny = sections.some((s) => s.records.length > 0);
      if (!hasAny) {
        setFeedback({
          type: 'err',
          msg: `No archived Excel case records available to export for ${activeOfficerLabel}.`,
        });
        return;
      }
      const filename = exportAllStagesWorkbookExcel(sections, officerFilter);
      setFeedback({
        type: 'ok',
        msg: `Downloaded multi-sheet workbook with all 7 stages + 04A/04B reports (${activeOfficerLabel}) to ${filename}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to export all-stages Excel workbook.',
      });
    } finally {
      setExportingKey(null);
    }
  };

  const handleBulkMarkForwardedToDm = async () => {
    setBulkDmSubmitting(true);
    setFeedback(null);
    try {
      const apiOfficer = officerFilter === 'combined' ? 'all' : officerFilter;
      const res = await apiClient.markPendingCasesForwardedToDm(token, {
        officer: apiOfficer,
        memoNo: bulkDmMemo.trim() || undefined,
        remarks: bulkDmRemarks.trim() || undefined,
        activeUnit,
      });
      await onDataChanged();
      setShowBulkDmConfirm(false);
      setBulkDmMemo('');
      setBulkDmRemarks('');
      if (res.updatedCount === 0) {
        setFeedback({
          type: 'err',
          msg: `No eligible pending cases found to forward to DM (${activeOfficerLabel}).`,
        });
      } else {
        setFeedback({
          type: 'ok',
          msg: `Marked ${res.updatedCount.toLocaleString('en-IN')} pending case${res.updatedCount === 1 ? '' : 's'} as Forwarded to DM (Suboor: ${res.suboorUpdated.toLocaleString('en-IN')}, Saksham: ${res.sakshamUpdated.toLocaleString('en-IN')}). Pipeline totals and reports updated.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to mark pending cases as Forwarded to DM.',
      });
    } finally {
      setBulkDmSubmitting(false);
    }
  };

  const openEditSnapshot = () => {
    setSnapshotDraft({
      suboorScanning: desk.suboorScanning,
      suboorUploading: desk.suboorUploading,
      suboorForwardedSib: desk.suboorForwardedSib,
      suboorSibInvestigated: desk.suboorSibInvestigated,
      suboorSibReport: desk.suboorSibReport,
      suboorSpDcpReport: desk.suboorSpDcpReport,
      suboorScreening: desk.suboorScreening,
      suboorForwardedDm: desk.suboorForwardedDm,
      suboorCitizenshipGranted: desk.suboorCitizenshipGranted,
      sakshamScanning: desk.sakshamScanning,
      sakshamUploading: desk.sakshamUploading,
      sakshamForwardedSib: desk.sakshamForwardedSib,
      sakshamSibInvestigated: desk.sakshamSibInvestigated,
      sakshamSibReport: desk.sakshamSibReport,
      sakshamSpDcpReport: desk.sakshamSpDcpReport,
      sakshamScreening: desk.sakshamScreening,
      sakshamForwardedDm: desk.sakshamForwardedDm,
      sakshamCitizenshipGranted: desk.sakshamCitizenshipGranted,
    });
    setBaselineDraft({
      suboorBaselineTotal: desk.suboorBaselineTotal,
      suboorBaselineAttended: desk.suboorBaselineAttended,
      sakshamBaselineTotal: desk.sakshamBaselineTotal,
      sakshamBaselineAttended: desk.sakshamBaselineAttended,
    });
    setEditingSnapshot(true);
    setFeedback(null);
  };

  const denominator =
    officerFilter === 'suboor'
      ? desk.suboorBaselineAttended
      : officerFilter === 'saksham'
      ? desk.sakshamBaselineAttended
      : desk.suboorBaselineAttended + desk.sakshamBaselineAttended;

  const getStageValue = (stageKey: PipelineStageKey) => {
    const meta = PIPELINE_STAGES.find((s) => s.key === stageKey)!;
    if (officerFilter === 'suboor') return desk[meta.suboorField];
    if (officerFilter === 'saksham') return desk[meta.sakshamField];
    return desk[meta.suboorField] + desk[meta.sakshamField];
  };

  const apiOfficerScope: 'all' | IasOfficerKey =
    officerFilter === 'combined' ? 'all' : officerFilter;
  const dmSummary = getDmForwardingSummaryFromCache(apiOfficerScope);
  // Reference caseChunksVersion so React re-renders cleanly on live chunk updates
  void caseChunksVersion;
  const fallbackDmStatus = deriveDmForwardingStatusFromDesk(desk);
  const reminderPendingDmCount =
    dmSummary.totalArchived > 0
      ? dmSummary.pendingForwardToDm
      : officerFilter === 'combined'
      ? fallbackDmStatus.pendingForwardToDm
      : 0;
  const reminderSibSum =
    excelSummary && excelSummary.hasRecords
      ? officerFilter === 'suboor'
        ? excelSummary.suboor.sibSummary
        : officerFilter === 'saksham'
        ? excelSummary.saksham.sibSummary
        : excelSummary.combinedSibSummary
      : null;

  const handlePrintPipelinePdf = (targetOfficer: 'combined' | IasOfficerKey) => {
    setFeedback(null);
    try {
      const targetLabel =
        targetOfficer === 'suboor'
          ? 'Mohd Suboor Khan, IAS'
          : targetOfficer === 'saksham'
          ? 'Saksham Bhatia, IAS'
          : 'Combined (Both IAS Officers)';
      const targetDmSummary = getDmForwardingSummaryFromCache(
        targetOfficer === 'combined' ? 'all' : targetOfficer
      );
      const filename = exportPipelineBoardPdf({
        desk,
        officerFilter: targetOfficer,
        activeUnit,
        excelSummary,
        dmSummary: targetDmSummary,
      });
      setFeedback({
        type: 'ok',
        msg: `Saved print-ready 7-Stage Pipeline PDF (${targetLabel}) as ${filename}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to generate 7-Stage Pipeline PDF.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              {
                id: 'combined',
                label: `Combined (${(
                  desk.suboorBaselineAttended + desk.sakshamBaselineAttended
                ).toLocaleString('en-IN')} Attended)`,
              },
              {
                id: 'suboor',
                label: `Mohd Suboor Khan, IAS (${desk.suboorBaselineAttended.toLocaleString('en-IN')})`,
              },
              {
                id: 'saksham',
                label: `Saksham Bhatia, IAS (${desk.sakshamBaselineAttended.toLocaleString('en-IN')})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setOfficerFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                officerFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
            <button
              type="button"
              disabled={exportingKey !== null}
              onClick={() => handlePrintPipelinePdf('combined')}
              title="Print / Save Combined 7-Stage Pipeline PDF (Both IAS Officers)"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                officerFilter === 'combined'
                  ? 'bg-[#1E3A8A] text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              Combined PDF
            </button>
            <button
              type="button"
              disabled={exportingKey !== null}
              onClick={() => handlePrintPipelinePdf('suboor')}
              title="Print / Save Mohd Suboor Khan, IAS only PDF"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                officerFilter === 'suboor'
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-blue-800 hover:bg-white'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              Suboor PDF
            </button>
            <button
              type="button"
              disabled={exportingKey !== null}
              onClick={() => handlePrintPipelinePdf('saksham')}
              title="Print / Save Saksham Bhatia, IAS only PDF"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                officerFilter === 'saksham'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-800 hover:bg-white'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              Saksham PDF
            </button>
          </div>

          <button
            type="button"
            disabled={exportingKey !== null}
            onClick={() => void handleDownloadAllStagesExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exportingKey === 'all_stages' ? 'Preparing Workbook...' : 'Download All Stages (.xlsx)'}
          </button>

          {canEdit ? (
            <div className="flex items-center gap-3">
              {!editingSnapshot ? (
                <button
                  type="button"
                  onClick={openEditSnapshot}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {isAdmin ? 'Modify Pipeline & Baselines' : 'Reconcile Stage Counts'}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingSnapshot(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingSnapshot}
                    onClick={async () => {
                      setSavingSnapshot(true);
                      setFeedback(null);
                      try {
                        await apiClient.reconcilePipeline(token, {
                          unit: activeUnit,
                          activeShift: desk.activeShift,
                          counts: snapshotDraft,
                          ...(isAdmin ? { baselines: baselineDraft } : {}),
                        });
                        await onDataChanged();
                        setEditingSnapshot(false);
                        setFeedback({
                          type: 'ok',
                          msg: isAdmin
                            ? 'Pipeline stage counts and IAS hearing baselines saved permanently.'
                            : 'Live pipeline stage counts reconciled and saved.',
                        });
                      } catch (err) {
                        setFeedback({
                          type: 'err',
                          msg: err instanceof Error ? err.message : 'Failed to save counts.',
                        });
                      } finally {
                        setSavingSnapshot(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingSnapshot ? 'Saving...' : 'Save All Changes'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-500">Read-only monitoring view</span>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.msg}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Blinking Reminder Banner for Pending & Hold Cases */}
      <PendingHoldReminderBanner
        pendingDmCount={reminderPendingDmCount}
        pendingDmOld={dmSummary.totalArchived > 0 ? dmSummary.pendingForwardOld : 0}
        pendingDmNewBoth={dmSummary.totalArchived > 0 ? dmSummary.pendingForwardNewBoth : 0}
        pendingSpDcpCount={reminderSibSum?.pendingSpDcpCount ?? 0}
        onHoldCount={dmSummary.onHoldCount}
        onHoldEligiblePendingDm={dmSummary.onHoldEligiblePendingDm}
        scopeLabel={activeOfficerLabel}
        onViewPending={
          dmSummary.totalArchived > 0 && onOpenRegistryFilter
            ? () => onOpenRegistryFilter('pending_forward_dm', apiOfficerScope)
            : undefined
        }
        onViewHeld={
          dmSummary.onHoldCount > 0 && onOpenRegistryFilter
            ? () => onOpenRegistryFilter('on_hold', apiOfficerScope)
            : undefined
        }
        exportingKey={exportingKey}
        onDownloadPendingExcel={
          dmSummary.totalArchived > 0
            ? () => void handleDownloadStageExcel('pending_forward_dm')
            : undefined
        }
        onDownloadHeldExcel={
          dmSummary.onHoldCount > 0
            ? () => void handleDownloadStageExcel('on_hold')
            : undefined
        }
      />

      {/* Multicolor 7-Stage Progression Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {PIPELINE_STAGES.map((stage, idx) => {
          const val = getStageValue(stage.key);
          const prevVal = idx === 0 ? denominator : getStageValue(PIPELINE_STAGES[idx - 1].key);
          const backlog = Math.max(0, prevVal - val);
          const pct = Math.min(100, (val / Math.max(1, denominator)) * 100);
          return (
            <div
              key={stage.key}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-mono font-semibold" style={{ color: stage.colorHex }}>
                    Stage 0{stage.order}
                  </span>
                  <span>{stage.ownerUnit}</span>
                </div>
                <h3 className="text-base font-semibold text-slate-900">{stage.label}</h3>
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {val.toLocaleString('en-IN')}
                  </span>
                  <span
                    className="text-xs font-mono tabular-nums font-semibold"
                    style={{ color: stage.colorHex }}
                  >
                    {pct.toFixed(1)}% of attended
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: stage.colorHex }}
                  />
                </div>
                {stage.key === 'sib_investigated' && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] bg-teal-50/70 border border-teal-100 rounded-lg px-2.5 py-1.5">
                    <div>
                      <span className="text-slate-500">04A. SIB Report:</span>{' '}
                      <strong className="font-mono text-teal-800">
                        {(officerFilter === 'suboor'
                          ? desk.suboorSibReport
                          : officerFilter === 'saksham'
                          ? desk.sakshamSibReport
                          : desk.suboorSibReport + desk.sakshamSibReport
                        ).toLocaleString('en-IN')}
                      </strong>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500">04B. SP/DCP:</span>{' '}
                      <strong className="font-mono text-teal-800">
                        {(officerFilter === 'suboor'
                          ? desk.suboorSpDcpReport
                          : officerFilter === 'saksham'
                          ? desk.sakshamSpDcpReport
                          : desk.suboorSpDcpReport + desk.sakshamSpDcpReport
                        ).toLocaleString('en-IN')}
                      </strong>
                    </div>
                  </div>
                )}
                {stage.key === 'forwarded_dm' && dmSummary.totalArchived > 0 && (
                  <div className="flex items-center justify-between gap-1.5 pt-1 text-[11px] bg-emerald-50/70 border border-emerald-100 rounded-lg px-2.5 py-1.5">
                    <span className="text-emerald-800">
                      Not Granted:{' '}
                      <strong className="font-mono">
                        {dmSummary.forwardedDmNotGranted.toLocaleString('en-IN')}
                      </strong>
                    </span>
                    <span className="text-indigo-800">
                      Pending Fwd:{' '}
                      <strong className="font-mono">
                        {dmSummary.pendingForwardToDm.toLocaleString('en-IN')}
                      </strong>
                    </span>
                  </div>
                )}
                {stage.key === 'citizenship_granted' && dmSummary.totalArchived > 0 && (
                  <div className="text-[11px] bg-amber-50/70 border border-amber-100 rounded-lg px-2.5 py-1.5 text-amber-900">
                    Already included in Forwarded to DM ({dmSummary.alreadyForwardedAll.toLocaleString('en-IN')} total)
                  </div>
                )}
                <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                  <span>Pending from prior stage</span>
                  <span className="font-mono tabular-nums text-amber-700 font-medium">
                    {backlog.toLocaleString('en-IN')} files
                  </span>
                </div>
                <button
                  type="button"
                  disabled={exportingKey !== null}
                  onClick={() => void handleDownloadStageExcel(stage.key)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 mt-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingKey === stage.key ? 'Exporting...' : 'Download Stage Excel'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Stage 4 Excel-Derived SIB & SP/DCP Verification Status */}
      {(() => {
        const sibSum =
          excelSummary && excelSummary.hasRecords
            ? officerFilter === 'suboor'
              ? excelSummary.suboor.sibSummary
              : officerFilter === 'saksham'
              ? excelSummary.saksham.sibSummary
              : excelSummary.combinedSibSummary
            : null;
        if (!sibSum) return null;
        return (
          <div className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Stage 04 Verification Gate &rarr; Next Stage (Derived from Uploaded Excel)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Old cases (SIB received on or before Sep 2026) forward to Stage 5 Screening with
                  SIB Report alone. New cases forward to Screening only when BOTH SIB Report &amp;
                  SP/DCP Report are received.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              {(
                [
                  {
                    key: 'sib_report_received' as StageExportKey,
                    title: '04A. SIB Report',
                    count: sibSum.sibReportCount,
                    sub: 'Excel + DB mapped',
                    box: 'border-teal-200 bg-teal-50/50',
                    labelCls: 'text-teal-800',
                    valCls: 'text-slate-900',
                    subCls: 'text-slate-500',
                  },
                  {
                    key: 'sp_dcp_report_received' as StageExportKey,
                    title: '04B. SP/DCP Report',
                    count: sibSum.spDcpReportCount,
                    sub: 'Excel + DB mapped',
                    box: 'border-cyan-200 bg-cyan-50/50',
                    labelCls: 'text-cyan-800',
                    valCls: 'text-slate-900',
                    subCls: 'text-slate-500',
                  },
                  {
                    key: 'sib_old_sep2026' as StageExportKey,
                    title: 'Old Cases (≤ Sep 2026)',
                    count: sibSum.oldCasesSep2026Count,
                    sub: 'SIB only → Screening',
                    box: 'border-emerald-200 bg-emerald-50/60',
                    labelCls: 'text-emerald-800',
                    valCls: 'text-emerald-900',
                    subCls: 'text-emerald-700',
                  },
                  {
                    key: 'sib_both_complete' as StageExportKey,
                    title: 'New: Both Received',
                    count: sibSum.otherCasesBothCompleteCount,
                    sub: 'SIB + SP/DCP → Screening',
                    box: 'border-blue-200 bg-blue-50/60',
                    labelCls: 'text-blue-800',
                    valCls: 'text-blue-900',
                    subCls: 'text-blue-700',
                  },
                  {
                    key: 'sib_pending_sp_dcp' as StageExportKey,
                    title: 'Held: Missing SP/DCP',
                    count: sibSum.pendingSpDcpCount,
                    sub: `Blocked at Stage 4 (Pending SIB: ${sibSum.pendingSibCount.toLocaleString('en-IN')})`,
                    box: 'border-amber-200 bg-amber-50/70',
                    labelCls: 'text-amber-800',
                    valCls: 'text-amber-900',
                    subCls: 'text-amber-700',
                  },
                  {
                    key: 'sib_cleared_next_stage' as StageExportKey,
                    title: 'Next Stage Cleared',
                    count: sibSum.readyForNextStageCount,
                    sub: `In Screening/DM: ${sibSum.alreadyAdvancedCount.toLocaleString('en-IN')}`,
                    box: 'border-violet-200 bg-violet-50/60',
                    labelCls: 'text-violet-800',
                    valCls: 'text-violet-900',
                    subCls: 'text-violet-700',
                  },
                ]
              ).map((card) => (
                <div
                  key={card.key}
                  className={`rounded-lg border p-3 flex flex-col justify-between gap-2 ${card.box}`}
                >
                  <div>
                    <p className={`font-medium ${card.labelCls}`}>{card.title}</p>
                    <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${card.valCls}`}>
                      {card.count.toLocaleString('en-IN')}
                    </p>
                    <p className={`text-[11px] mt-0.5 ${card.subCls}`}>{card.sub}</p>
                  </div>
                  <button
                    type="button"
                    disabled={exportingKey !== null}
                    onClick={() => void handleDownloadStageExcel(card.key)}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-semibold text-emerald-900 bg-white/90 border border-slate-300 rounded hover:bg-emerald-50 hover:border-emerald-300 transition-colors disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" />
                    {exportingKey === card.key ? '...' : 'Excel'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* DM Forwarding Reconciliation & Pending Queue (Excludes Already Forwarded & Granted) */}
      {dmSummary.totalArchived > 0 && (
        <div className="bg-white border border-indigo-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                DM Forwarding Status &amp; Pending Queue (Excluding Already Forwarded &amp; Granted)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Citizenship Granted cases are already forwarded to DM. Pending to Forward to DM
                includes only cleared Screening/verification-ready cases not yet forwarded to DM or
                granted ({activeOfficerLabel}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && dmSummary.pendingForwardToDm > 0 && (
                <button
                  type="button"
                  disabled={bulkDmSubmitting || exportingKey !== null}
                  onClick={() => setShowBulkDmConfirm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  Mark Pending &rarr; Forwarded to DM ({dmSummary.pendingForwardToDm.toLocaleString('en-IN')})
                </button>
              )}
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadStageExcel('pending_forward_dm')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingKey === 'pending_forward_dm'
                  ? 'Exporting...'
                  : `Download Pending to DM (${dmSummary.pendingForwardToDm.toLocaleString('en-IN')})`}
              </button>
            </div>
          </div>

          {canEdit && showBulkDmConfirm && dmSummary.pendingForwardToDm > 0 && (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-xs text-emerald-950">
                  <p className="font-semibold">
                    Confirm: Mark {dmSummary.pendingForwardToDm.toLocaleString('en-IN')} pending case
                    {dmSummary.pendingForwardToDm === 1 ? '' : 's'} as Forwarded to DM (
                    {activeOfficerLabel})
                  </p>
                  <p className="text-emerald-800 mt-0.5">
                    Already Forwarded to DM ({dmSummary.forwardedDmNotGranted.toLocaleString('en-IN')})
                    and Citizenship Granted ({dmSummary.citizenshipGranted.toLocaleString('en-IN')})
                    cases will remain untouched.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkDmConfirm(false)}
                  className="text-emerald-800 hover:text-emerald-950"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-emerald-900 mb-1">
                    Dispatch Memo No (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={bulkDmMemo}
                    onChange={(e) => setBulkDmMemo(e.target.value)}
                    placeholder="e.g., DM/CAA/2026/104"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-emerald-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-emerald-900 mb-1">
                    Remarks (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={bulkDmRemarks}
                    onChange={(e) => setBulkDmRemarks(e.target.value)}
                    placeholder="e.g., Batch forwarded to DM, Nadia"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-emerald-300 rounded-md"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkDmSubmitting}
                    onClick={() => void handleBulkMarkForwardedToDm()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {bulkDmSubmitting ? 'Updating...' : 'Confirm Forward to DM'}
                  </button>
                  <button
                    type="button"
                    disabled={bulkDmSubmitting}
                    onClick={() => setShowBulkDmConfirm(false)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 flex flex-col justify-between gap-2">
              <div>
                <p className="font-medium text-amber-800">Citizenship Granted</p>
                <p className="text-xl font-bold font-mono tabular-nums text-amber-950 mt-1">
                  {dmSummary.citizenshipGranted.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-amber-700 mt-0.5">
                  Already forwarded to DM &amp; granted
                </p>
              </div>
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadStageExcel('citizenship_granted')}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 rounded hover:bg-amber-100 transition-colors disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                {exportingKey === 'citizenship_granted' ? '...' : 'Excel (.xlsx)'}
              </button>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5 flex flex-col justify-between gap-2">
              <div>
                <p className="font-medium text-emerald-800">Forwarded to DM · Not Granted</p>
                <p className="text-xl font-bold font-mono tabular-nums text-emerald-950 mt-1">
                  {dmSummary.forwardedDmNotGranted.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-emerald-700 mt-0.5">
                  Already forwarded · awaiting grant
                </p>
              </div>
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadStageExcel('forwarded_dm')}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 bg-white border border-emerald-300 rounded hover:bg-emerald-100 transition-colors disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                {exportingKey === 'forwarded_dm' ? '...' : 'Excel (.xlsx)'}
              </button>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50/80 p-3.5 flex flex-col justify-between gap-2">
              <div>
                <p className="font-medium text-slate-800">Total Already Forwarded to DM</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {dmSummary.alreadyForwardedAll.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Granted ({dmSummary.citizenshipGranted.toLocaleString('en-IN')}) + Not Granted (
                  {dmSummary.forwardedDmNotGranted.toLocaleString('en-IN')})
                </p>
              </div>
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadStageExcel('forwarded_dm_all')}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-100 transition-colors disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                {exportingKey === 'forwarded_dm_all' ? '...' : 'All Fwd DM (.xlsx)'}
              </button>
            </div>

            <div className="rounded-lg border-2 border-indigo-400 bg-indigo-50/70 p-3.5 flex flex-col justify-between gap-2">
              <div>
                <p className="font-semibold text-indigo-900">Pending to Forward to DM</p>
                <p className="text-xl font-bold font-mono tabular-nums text-indigo-950 mt-1">
                  {dmSummary.pendingForwardToDm.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-indigo-800 mt-0.5">
                  Old: {dmSummary.pendingForwardOld.toLocaleString('en-IN')} · New Both:{' '}
                  {dmSummary.pendingForwardNewBoth.toLocaleString('en-IN')}
                  {dmSummary.pendingForwardOtherScreening > 0
                    ? ` · Other Scr: ${dmSummary.pendingForwardOtherScreening.toLocaleString('en-IN')}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadStageExcel('pending_forward_dm')}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-indigo-700 rounded hover:bg-indigo-800 transition-colors disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                {exportingKey === 'pending_forward_dm' ? '...' : 'Pending Fwd DM (.xlsx)'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <span>
              Total Archived ({dmSummary.totalArchived.toLocaleString('en-IN')}) = Already Fwd DM (
              {dmSummary.alreadyForwardedAll.toLocaleString('en-IN')}) + Pending to Fwd DM (
              {dmSummary.pendingForwardToDm.toLocaleString('en-IN')})
              {dmSummary.onHoldCount > 0
                ? ` + On Hold (${dmSummary.onHoldCount.toLocaleString('en-IN')})`
                : ''}{' '}
              + Earlier Stages / Awaiting Reports (
              {dmSummary.earlierStagesNotReady.toLocaleString('en-IN')})
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {dmSummary.onHoldCount > 0 && (
                <button
                  type="button"
                  disabled={exportingKey !== null}
                  onClick={() => void handleDownloadStageExcel('on_hold')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100 whitespace-nowrap disabled:opacity-50"
                >
                  <Download className="w-3 h-3" />
                  On Hold / Blocked ({dmSummary.onHoldCount.toLocaleString('en-IN')})
                </button>
              )}
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadStageExcel('not_yet_forwarded_dm')}
                className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                Download All Not-Yet-Forwarded ({dmSummary.allNotYetForwarded.toLocaleString('en-IN')})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin-Only IAS Hearing Baseline Editor (Visible when editingSnapshot && isAdmin) */}
      {isAdmin && editingSnapshot && (
        <div className="bg-white border-2 border-[#1E3A8A] rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Admin Override · IAS Hearing Baseline Totals (Prokash Barman Only)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Modify scheduled hearing totals or attended figures if official baseline counts are
              revised. Saved permanently alongside the 7-stage counts below.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-blue-800 mb-1">
                Mohd Suboor Khan — Total Hearings
              </label>
              <input
                type="number"
                min={0}
                max={200000}
                value={baselineDraft.suboorBaselineTotal}
                onChange={(e) =>
                  setBaselineDraft((p) => ({
                    ...p,
                    suboorBaselineTotal: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-blue-800 mb-1">
                Mohd Suboor Khan — Attended
              </label>
              <input
                type="number"
                min={0}
                max={200000}
                value={baselineDraft.suboorBaselineAttended}
                onChange={(e) =>
                  setBaselineDraft((p) => ({
                    ...p,
                    suboorBaselineAttended: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-teal-800 mb-1">
                Saksham Bhatia — Total Hearings
              </label>
              <input
                type="number"
                min={0}
                max={200000}
                value={baselineDraft.sakshamBaselineTotal}
                onChange={(e) =>
                  setBaselineDraft((p) => ({
                    ...p,
                    sakshamBaselineTotal: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-teal-800 mb-1">
                Saksham Bhatia — Attended
              </label>
              <input
                type="number"
                min={0}
                max={200000}
                value={baselineDraft.sakshamBaselineAttended}
                onChange={(e) =>
                  setBaselineDraft((p) => ({
                    ...p,
                    sakshamBaselineAttended: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Officer-Wise 7-Stage Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Officer-Wise 7-Stage Pipeline Matrix
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {editingSnapshot
              ? 'Edit verified counts directly and click Save All Changes.'
              : 'Live figures synchronized across Ranaghat-I BDO Office, IAS Nodal, and DEO desks.'}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 font-medium">
                <th className="text-left py-3 px-6">Pipeline Stage</th>
                <th className="text-left py-3 px-4">Lead Unit</th>
                <th className="text-right py-3 px-4">{IAS_BASELINES.suboor.fullName}</th>
                <th className="text-right py-3 px-4">Suboor %</th>
                <th className="text-right py-3 px-4">{IAS_BASELINES.saksham.fullName}</th>
                <th className="text-right py-3 px-4">Saksham %</th>
                <th className="text-right py-3 px-4">Combined Total</th>
                <th className="text-center py-3 px-4">Excel</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {PIPELINE_STAGES.map((stage) => {
                const subVal = editingSnapshot
                  ? snapshotDraft[stage.suboorField]
                  : desk[stage.suboorField];
                const sakVal = editingSnapshot
                  ? snapshotDraft[stage.sakshamField]
                  : desk[stage.sakshamField];
                const comb = subVal + sakVal;
                const subCategories =
                  stage.key === 'sib_investigated'
                    ? [
                        {
                          key: 'sib_report',
                          exportKey: 'sib_report_received' as StageExportKey,
                          code: '04A.',
                          label: 'SIB Report (Old Cases ≤ Sep 2026 & New)',
                          unit: 'SIB Office',
                          subField: 'suboorSibReport' as keyof DeskPipelineFields,
                          sakField: 'sakshamSibReport' as keyof DeskPipelineFields,
                          excelSub: excelSummary?.suboor.sibSummary.sibReportCount ?? 0,
                          excelSak: excelSummary?.saksham.sibSummary.sibReportCount ?? 0,
                        },
                        {
                          key: 'sp_dcp_report',
                          exportKey: 'sp_dcp_report_received' as StageExportKey,
                          code: '04B.',
                          label: 'SP/DCP Report (Required for > Sep 2026 Cases)',
                          unit: 'SP / DCP Office',
                          subField: 'suboorSpDcpReport' as keyof DeskPipelineFields,
                          sakField: 'sakshamSpDcpReport' as keyof DeskPipelineFields,
                          excelSub: excelSummary?.suboor.sibSummary.spDcpReportCount ?? 0,
                          excelSak: excelSummary?.saksham.sibSummary.spDcpReportCount ?? 0,
                        },
                      ]
                    : [];
                return (
                  <React.Fragment key={stage.key}>
                    <tr className="hover:bg-slate-50/60">
                      <td className="py-3 px-6 font-medium text-slate-900">
                        <span className="font-mono mr-1.5" style={{ color: stage.colorHex }}>
                          0{stage.order}.
                        </span>
                        {stage.label}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{stage.ownerUnit}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {editingSnapshot ? (
                          <input
                            type="number"
                            min={0}
                            max={200000}
                            value={snapshotDraft[stage.suboorField]}
                            onChange={(e) =>
                              setSnapshotDraft((prev) => ({
                                ...prev,
                                [stage.suboorField]: Math.max(
                                  0,
                                  parseInt(e.target.value || '0', 10) || 0
                                ),
                              }))
                            }
                            className="w-24 px-2 py-1 text-right font-mono text-sm border border-slate-300 rounded-md"
                          />
                        ) : (
                          <span className="text-slate-900">{subVal.toLocaleString('en-IN')}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                        {((subVal / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {editingSnapshot ? (
                          <input
                            type="number"
                            min={0}
                            max={200000}
                            value={snapshotDraft[stage.sakshamField]}
                            onChange={(e) =>
                              setSnapshotDraft((prev) => ({
                                ...prev,
                                [stage.sakshamField]: Math.max(
                                  0,
                                  parseInt(e.target.value || '0', 10) || 0
                                ),
                              }))
                            }
                            className="w-24 px-2 py-1 text-right font-mono text-sm border border-slate-300 rounded-md"
                          />
                        ) : (
                          <span className="text-slate-900">{sakVal.toLocaleString('en-IN')}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                        {((sakVal / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#1E3A8A]">
                        {comb.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          disabled={exportingKey !== null}
                          onClick={() => void handleDownloadStageExcel(stage.key)}
                          title={`Download Excel for ${stage.label} (${activeOfficerLabel})`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap disabled:opacity-50"
                        >
                          <Download className="w-3 h-3" />
                          {exportingKey === stage.key ? '...' : '.xlsx'}
                        </button>
                      </td>
                    </tr>
                    {subCategories.map((sub) => {
                      const subCatVal = editingSnapshot
                        ? snapshotDraft[sub.subField]
                        : desk[sub.subField];
                      const sakCatVal = editingSnapshot
                        ? snapshotDraft[sub.sakField]
                        : desk[sub.sakField];
                      const combCat = subCatVal + sakCatVal;
                      const excelTot = sub.excelSub + sub.excelSak;
                      return (
                        <tr key={sub.key} className="bg-teal-50/40 hover:bg-teal-50/70">
                          <td className="py-2.5 pl-10 pr-6 text-xs font-medium text-teal-950">
                            <span className="font-mono mr-1.5 text-teal-700">{sub.code}</span>
                            {sub.label}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-teal-700">{sub.unit}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                            {editingSnapshot ? (
                              <input
                                type="number"
                                min={0}
                                max={200000}
                                value={snapshotDraft[sub.subField]}
                                onChange={(e) =>
                                  setSnapshotDraft((prev) => ({
                                    ...prev,
                                    [sub.subField]: Math.max(
                                      0,
                                      parseInt(e.target.value || '0', 10) || 0
                                    ),
                                  }))
                                }
                                className="w-24 px-2 py-1 text-right font-mono text-xs border border-teal-300 rounded-md bg-white"
                              />
                            ) : (
                              <span className="text-slate-800">
                                {subCatVal.toLocaleString('en-IN')}
                                {excelSummary?.hasRecords && sub.excelSub > 0 && (
                                  <span className="ml-1 text-[10px] text-teal-700">
                                    (XL {sub.excelSub.toLocaleString('en-IN')})
                                  </span>
                                )}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[11px] text-slate-500">
                            {((subCatVal / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                            {editingSnapshot ? (
                              <input
                                type="number"
                                min={0}
                                max={200000}
                                value={snapshotDraft[sub.sakField]}
                                onChange={(e) =>
                                  setSnapshotDraft((prev) => ({
                                    ...prev,
                                    [sub.sakField]: Math.max(
                                      0,
                                      parseInt(e.target.value || '0', 10) || 0
                                    ),
                                  }))
                                }
                                className="w-24 px-2 py-1 text-right font-mono text-xs border border-teal-300 rounded-md bg-white"
                              />
                            ) : (
                              <span className="text-slate-800">
                                {sakCatVal.toLocaleString('en-IN')}
                                {excelSummary?.hasRecords && sub.excelSak > 0 && (
                                  <span className="ml-1 text-[10px] text-teal-700">
                                    (XL {sub.excelSak.toLocaleString('en-IN')})
                                  </span>
                                )}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[11px] text-slate-500">
                            {((sakCatVal / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-teal-800">
                            {combCat.toLocaleString('en-IN')}
                            {excelSummary?.hasRecords && excelTot > 0 && (
                              <span className="ml-1 text-[10px] font-normal text-teal-700">
                                (XL {excelTot.toLocaleString('en-IN')})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <button
                              type="button"
                              disabled={exportingKey !== null}
                              onClick={() => void handleDownloadStageExcel(sub.exportKey)}
                              title={`Download Excel for ${sub.label} (${activeOfficerLabel})`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-teal-800 bg-white border border-teal-300 rounded hover:bg-teal-100 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              <Download className="w-3 h-3" />
                              {exportingKey === sub.exportKey ? '...' : '.xlsx'}
                            </button>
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
      </div>
    </div>
  );
}
