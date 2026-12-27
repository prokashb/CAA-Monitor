import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  PauseCircle,
  Pencil,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  APPLICANT_CATEGORIES,
  DESK_ID,
  IAS_BASELINES,
  PIPELINE_STAGES,
  deriveCaseVerificationStatus,
  formatApplicantCategoryLabel,
  formatExactTimestamp,
  formatStageLabel,
  normalizeApplicantCategory,
  type ApplicantCategory,
  type DerivedCaseVerificationStatus,
  type DeskState,
  type ExcelImportRecord,
  type ExcelMergeMode,
  type ExcelReconciliationSummary,
  type ExcelUploadCategoryChoice,
  type IasOfficerKey,
  type MappedCaseRecord,
  type PipelineStageKey,
  type SibReportCaseCategory,
  type StakeholderUnit,
} from '../types/caa';
import {
  checkOfficerOutOfSync,
  getAttendedNotUploadedForwardedFromCache,
  getDmForwardingSummaryFromCache,
} from '../lib/firestoreStore';
import {
  STAGE_EXPORT_META,
  applyColumnMapping,
  autoGuessMapping,
  downloadOfficialTemplate,
  exportAllStagesWorkbookExcel,
  exportCaseRegistryExcel,
  exportStageRecordsExcel,
  parseExcelFile,
  type ColumnMapping,
  type ExcelUploadWorkflowMode,
  type ParsedWorkbook,
  type StageExportKey,
} from '../lib/excelMapper';
import { apiClient } from '../lib/apiClient';

interface ExcelMappingStudioProps {
  token: string;
  desk: DeskState;
  activeUnit: StakeholderUnit;
  canEdit: boolean;
  canQuickUpdate?: boolean;
  isDeo?: boolean;
  isAdmin: boolean;
  excelImports: ExcelImportRecord[];
  archivedRecordTotal: number;
  excelSummary: ExcelReconciliationSummary;
  caseChunksVersion?: number;
  initialRegistryFilter?: {
    stage: 'all' | 'on_hold' | 'pending_forward_dm';
    officer?: 'all' | IasOfficerKey;
    seq: number;
  } | null;
  onDataChanged: () => Promise<void>;
}

const MAPPING_FIELDS: { key: keyof ColumnMapping; label: string; hint: string }[] = [
  { key: 'appId', label: 'Application / File ID', hint: 'ARN, File No, Sl No' },
  {
    key: 'name',
    label: 'Applicant Name',
    hint: 'Letters & spaces before 1st "," kept as Name; rest inserted into Address',
  },
  {
    key: 'address',
    label: 'Address of the Applicant',
    hint: 'Optional separate column (auto-filled after 1st "," in Applicant Name)',
  },
  { key: 'mobileNo', label: 'Mobile Number', hint: 'Phone / Mobile / Contact No' },
  { key: 'gp', label: 'GP / Municipality / Ward', hint: 'Gram Panchayat or Ward' },
  { key: 'hearingDate', label: 'Hearing Date', hint: 'Date of IAS Hearing' },
  { key: 'attendance', label: 'Attendance Status', hint: 'Present / Attended / Absent' },
  { key: 'category', label: 'Applicant Category (Optional)', hint: 'Overrides Step 1 category if mapped' },
  { key: 'stage', label: 'Pipeline Stage / Status', hint: 'Scanning to DM Nadia' },
  {
    key: 'sibReport',
    label: '04A. SIB Report Status',
    hint: 'Yes / Received / Done / Date or SIB column',
  },
  {
    key: 'sibReceivedDate',
    label: 'SIB Report Receive Date',
    hint: 'Cutoff ≤ Sep 2026 = Old Case (SIB only forwards to Screening)',
  },
  {
    key: 'spDcpReport',
    label: '04B. SP/DCP Report Status',
    hint: 'Yes / Received / Done / Police / SP / DCP column',
  },
  {
    key: 'spDcpReceivedDate',
    label: 'SP/DCP Report Receive Date',
    hint: 'Required alongside SIB for New Cases (> Sep 2026)',
  },
  { key: 'memoNo', label: 'Dispatch Memo No', hint: 'Optional memo reference' },
  { key: 'remarks', label: 'Remarks / Notes', hint: 'Optional comments' },
];

function getDerivedStatusBadgeClass(status: DerivedCaseVerificationStatus): string {
  switch (status.code) {
    case 'ready_next_stage_old':
    case 'ready_next_stage_both':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'pending_sp_dcp':
    case 'pending_sib':
      return 'bg-amber-50 text-amber-800 border-amber-300';
    case 'citizenship_granted':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 'forwarded_dm':
    case 'screening':
      return 'bg-violet-50 text-violet-800 border-violet-200';
    case 'forwarded_sib':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'uploading':
      return 'bg-cyan-50 text-cyan-800 border-cyan-200';
    case 'scanning':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}

function getCategoryToneClass(cat: ApplicantCategory | 'none' | undefined): string {
  switch (cat) {
    case 'normal':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'rescheduled_normal':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'deficiency_before_verification':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'deficiency_after_verification':
      return 'bg-violet-50 text-violet-800 border-violet-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}

function formatApplicantAddress(rec: Pick<MappedCaseRecord, 'address' | 'gp'>): string {
  const addr = (rec.address ?? '').trim();
  const gp = (rec.gp ?? '').trim();
  const hasGp = gp.length > 0 && gp.toLowerCase() !== 'unspecified';
  if (addr && hasGp) {
    return addr.toLowerCase().includes(gp.toLowerCase()) ? addr : `${addr} (${gp})`;
  }
  return addr || (hasGp ? gp : '');
}

export function ExcelMappingStudio({
  token,
  desk,
  activeUnit,
  canEdit,
  canQuickUpdate,
  isDeo = false,
  isAdmin,
  excelImports,
  archivedRecordTotal,
  excelSummary,
  caseChunksVersion = 0,
  initialRegistryFilter = null,
  onDataChanged,
}: ExcelMappingStudioProps) {
  const allowQuickUpdate = canQuickUpdate ?? (canEdit || isDeo);
  const [studioTab, setStudioTab] = useState<'import' | 'registry' | 'pending_upload'>(
    initialRegistryFilter ? 'registry' : isDeo || !canEdit ? 'registry' : 'import'
  );
  const [selectedOfficer, setSelectedOfficer] = useState<IasOfficerKey>('suboor');
  const [selectedCategory, setSelectedCategory] = useState<ExcelUploadCategoryChoice>('normal');
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping>({
    appId: '',
    name: '',
    address: '',
    mobileNo: '',
    gp: '',
    hearingDate: '',
    attendance: '',
    category: '',
    stage: '',
    sibReport: '',
    spDcpReport: '',
    sibReceivedDate: '',
    spDcpReceivedDate: '',
    memoNo: '',
    remarks: '',
  });
  const [stageOverrides, setStageOverrides] = useState<
    Record<string, PipelineStageKey | 'unassigned'>
  >({});
  const [workflowMode, setWorkflowMode] = useState<ExcelUploadWorkflowMode>('standard');
  const [matchBothOfficers, setMatchBothOfficers] = useState(false);
  const [syncToPipeline, setSyncToPipeline] = useState(true);
  const [syncStagesFromExcel, setSyncStagesFromExcel] = useState(false);
  const [archiveRecords, setArchiveRecords] = useState(true);
  const [mergeMode, setMergeMode] = useState<ExcelMergeMode>('merge_append');
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const applyWorkflowPreset = (mode: ExcelUploadWorkflowMode) => {
    setWorkflowMode(mode);
    setFeedback(null);
    if (mode !== 'standard') {
      setSelectedCategory('none');
      setMergeMode('update_existing_only');
      setSyncToPipeline(true);
      setSyncStagesFromExcel(true);
      setArchiveRecords(true);
      setMatchBothOfficers(true);
    } else {
      setMatchBothOfficers(false);
    }
  };

  // Remove Excel Data & Reinsert Fresh state
  const [showClearPanel, setShowClearPanel] = useState(false);
  const [clearScope, setClearScope] = useState<'suboor' | 'saksham' | 'all'>('suboor');
  const [clearResetPipeline, setClearResetPipeline] = useState(false);
  const [clearHistory, setClearHistory] = useState(false);
  const [clearingExcel, setClearingExcel] = useState(false);

  // Delete Last Merged Excel state
  const [showDeleteLastPanel, setShowDeleteLastPanel] = useState(false);
  const [deletingLastExcel, setDeletingLastExcel] = useState(false);
  const [deleteLastResetLegacyPipeline, setDeleteLastResetLegacyPipeline] = useState(false);
  const latestExcelImport = excelImports[0] ?? null;

  const suboorOutOfSync = checkOfficerOutOfSync(desk, excelSummary.suboor);
  const sakshamOutOfSync = checkOfficerOutOfSync(desk, excelSummary.saksham);
  const anyOutOfSync = suboorOutOfSync || sakshamOutOfSync;
  const selectedOfficerStoredCount =
    selectedOfficer === 'suboor'
      ? excelSummary.suboor.totalRecords
      : excelSummary.saksham.totalRecords;

  const handleReconcileFromExcel = async () => {
    setReconciling(true);
    setFeedback(null);
    try {
      const res = await apiClient.reconcileDeskFromExcel(token);
      await onDataChanged();
      const pendingHearing = Math.max(0, res.summary.combinedTotal - res.summary.combinedAttended);
      setFeedback({
        type: 'ok',
        msg: `Reconciled Hearing Totals from Excel: ${res.summary.combinedTotal.toLocaleString('en-IN')} Total Hearing · ${res.summary.combinedAttended.toLocaleString('en-IN')} Attended · ${pendingHearing.toLocaleString('en-IN')} Pending Hearing. Current Scanning, Uploading & Forwarding reports kept untouched.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to reconcile hearing totals from Excel records.',
      });
    } finally {
      setReconciling(false);
    }
  };

  // Case Registry Search state (server-side query)
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryExporting, setRegistryExporting] = useState(false);
  const [registryMatchedCount, setRegistryMatchedCount] = useState(0);
  const [registryRecords, setRegistryRecords] = useState<
    (MappedCaseRecord & { iasOfficer: IasOfficerKey })[]
  >([]);
  const [regSearch, setRegSearch] = useState('');
  const [regOfficer, setRegOfficer] = useState<'all' | IasOfficerKey>('all');
  const [regAttendance, setRegAttendance] = useState<'all' | 'Attended' | 'Absent' | 'Unknown'>(
    'all'
  );
  const [regCategory, setRegCategory] = useState<'all' | ExcelUploadCategoryChoice>('all');
  const [regStage, setRegStage] = useState<
    | 'all'
    | PipelineStageKey
    | 'unassigned'
    | 'pending_upload_forward'
    | 'uploaded_and_forwarded'
    | 'sib_report_received'
    | 'sp_dcp_report_received'
    | 'sib_old_sep2026'
    | 'sib_both_complete'
    | 'sib_cleared_next_stage'
    | 'sib_ready_next_stage'
    | 'sib_pending_sp_dcp'
    | 'sib_pending_sib'
    | 'forwarded_dm_all'
    | 'pending_forward_dm'
    | 'not_yet_forwarded_dm'
    | 'on_hold'
  >(initialRegistryFilter?.stage ?? 'all');
  const [quickBusyKey, setQuickBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!initialRegistryFilter) return;
    setStudioTab('registry');
    setRegStage(initialRegistryFilter.stage);
    if (initialRegistryFilter.officer) {
      setRegOfficer(initialRegistryFilter.officer);
    }
  }, [initialRegistryFilter?.seq]);
  const [stageExportingKey, setStageExportingKey] = useState<string | null>(null);
  const [showBulkDmBar, setShowBulkDmBar] = useState(false);
  const [bulkDmMemo, setBulkDmMemo] = useState('');
  const [bulkDmBusy, setBulkDmBusy] = useState(false);
  const [holdTarget, setHoldTarget] = useState<
    (MappedCaseRecord & { iasOfficer: IasOfficerKey }) | null
  >(null);
  const [holdReasonInput, setHoldReasonInput] = useState('');
  const [holdInstructionInput, setHoldInstructionInput] = useState('');
  const [holdSubmitting, setHoldSubmitting] = useState(false);
  const [holdModalError, setHoldModalError] = useState<string | null>(null);

  // Attended · Not Uploaded & Forwarded identification filters
  const [pendingSearch, setPendingSearch] = useState('');
  const [pendingOfficer, setPendingOfficer] = useState<'all' | IasOfficerKey>('all');
  const [pendingStage, setPendingStage] = useState<'all' | 'unassigned' | 'scanning' | 'uploading'>(
    'all'
  );
  const [pendingGp, setPendingGp] = useState<string>('all');
  const [pendingExporting, setPendingExporting] = useState(false);

  // Admin Case Record Editor State (appId and hearingDate permanently locked)
  const [editingRecord, setEditingRecord] = useState<
    (MappedCaseRecord & { iasOfficer: IasOfficerKey }) | null
  >(null);
  const [editRecName, setEditRecName] = useState('');
  const [editRecAddress, setEditRecAddress] = useState('');
  const [editRecMobileNo, setEditRecMobileNo] = useState('');
  const [editRecGp, setEditRecGp] = useState('');
  const [editRecAttendance, setEditRecAttendance] = useState<'Attended' | 'Absent' | 'Unknown'>(
    'Attended'
  );
  const [editRecCategory, setEditRecCategory] = useState<ApplicantCategory>('normal');
  const [editRecStage, setEditRecStage] = useState<PipelineStageKey | 'unassigned'>('unassigned');
  const [editRecSibReport, setEditRecSibReport] = useState(false);
  const [editRecSpDcpReport, setEditRecSpDcpReport] = useState(false);
  const [editRecSibReceivedDate, setEditRecSibReceivedDate] = useState('');
  const [editRecSpDcpReceivedDate, setEditRecSpDcpReceivedDate] = useState('');
  const [editRecSibReportCategory, setEditRecSibReportCategory] =
    useState<SibReportCaseCategory>('both_required');
  const [editRecRemarks, setEditRecRemarks] = useState('');
  const [savingRecord, setSavingRecord] = useState(false);

  const openRecordEditor = (rec: MappedCaseRecord & { iasOfficer: IasOfficerKey }) => {
    setEditingRecord(rec);
    setEditRecName(rec.name || '');
    setEditRecAddress(rec.address || '');
    setEditRecMobileNo(rec.mobileNo || '');
    setEditRecGp(rec.gp || '');
    setEditRecAttendance(rec.attendance);
    setEditRecCategory(normalizeApplicantCategory(rec.category, rec.attendance));
    setEditRecStage(rec.stage);
    setEditRecSibReport(Boolean(rec.sibReport));
    setEditRecSpDcpReport(Boolean(rec.spDcpReport));
    setEditRecSibReceivedDate(rec.sibReceivedDate || '');
    setEditRecSpDcpReceivedDate(rec.spDcpReceivedDate || '');
    setEditRecSibReportCategory(
      rec.sibReportCategory ??
        (deriveCaseVerificationStatus(rec).isOldCase ? 'old_sep_2026' : 'both_required')
    );
    setEditRecRemarks(rec.remarks || '');
    setFeedback(null);
  };

  const activeSheet = workbook?.sheets[sheetIdx] ?? null;

  const mappedResult = useMemo(() => {
    if (!activeSheet) return null;
    return applyColumnMapping(activeSheet.rows, mapping, stageOverrides, selectedCategory, {
      workflowMode,
    });
  }, [activeSheet, mapping, stageOverrides, selectedCategory, workflowMode]);

  const dbCheck = useMemo(() => {
    if (!mappedResult) return null;
    return apiClient.inspectExcelAgainstDatabase(mappedResult.records);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mappedResult, caseChunksVersion, archivedRecordTotal]);

  const pendingUploadData = useMemo(() => {
    return getAttendedNotUploadedForwardedFromCache({
      q: pendingSearch,
      officer: pendingOfficer,
      stage: pendingStage,
      gp: pendingGp,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSearch, pendingOfficer, pendingStage, pendingGp, caseChunksVersion, archivedRecordTotal]);

  const dmForwardRegSummary = useMemo(() => {
    return getDmForwardingSummaryFromCache(regOfficer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regOfficer, caseChunksVersion, archivedRecordTotal]);

  const baseline = IAS_BASELINES[selectedOfficer];

  const handleFileUpload = async (file: File) => {
    setParsing(true);
    setFeedback(null);
    setStageOverrides({});
    try {
      const parsed = await parseExcelFile(file);
      if (parsed.sheets.length === 0) {
        setFeedback({ type: 'err', msg: 'The selected workbook contains no readable sheets.' });
        return;
      }
      setWorkbook(parsed);
      setSheetIdx(0);
      setMapping(autoGuessMapping(parsed.sheets[0].headers));
      const lower = file.name.toLowerCase();
      if (lower.includes('saksham') || lower.includes('bhatia')) {
        setSelectedOfficer('saksham');
      } else if (lower.includes('suboor') || lower.includes('khan')) {
        setSelectedOfficer('suboor');
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to parse Excel file.',
      });
    } finally {
      setParsing(false);
    }
  };

  const loadRegistry = async () => {
    setRegistryLoading(true);
    try {
      const res = await apiClient.searchCaseRecords(token, {
        q: regSearch.trim(),
        officer: regOfficer,
        stage: regStage,
        attendance: regAttendance,
        category: regCategory,
      });
      setRegistryRecords(res.records);
      setRegistryMatchedCount(res.matchedCount);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to search case registry.',
      });
    } finally {
      setRegistryLoading(false);
    }
  };

  const handleQuickCaseUpdate = async (
    rec: MappedCaseRecord & { iasOfficer: IasOfficerKey },
    patch: {
      attendance?: 'Attended' | 'Absent';
      category?: ApplicantCategory;
      stage?: 'scanning' | 'uploading' | 'forwarded_sib' | 'forwarded_dm';
    }
  ) => {
    if (!allowQuickUpdate) return;
    if (patch.stage === 'forwarded_dm' && (!canEdit || rec.isOnHold)) return;
    const prevCategory = normalizeApplicantCategory(rec.category, rec.attendance);
    if (patch.attendance && !patch.category && rec.attendance === patch.attendance) return;
    if (patch.category && !patch.attendance && prevCategory === patch.category) return;
    if (patch.stage && rec.stage === patch.stage) return;

    const rowKey = `${rec.iasOfficer}::${rec.appId}`;
    setQuickBusyKey(rowKey);
    setFeedback(null);
    try {
      const res = await apiClient.updateCaseRecord(token, {
        iasOfficer: rec.iasOfficer,
        appId: rec.appId,
        ...patch,
      });
      const updatedCat = normalizeApplicantCategory(res.record.category, res.record.attendance);
      setRegistryRecords((prev) =>
        prev.map((item) =>
          item.iasOfficer === rec.iasOfficer && item.appId === rec.appId ? res.record : item
        )
      );
      if (
        editingRecord &&
        editingRecord.iasOfficer === rec.iasOfficer &&
        editingRecord.appId === rec.appId
      ) {
        setEditingRecord(res.record);
        setEditRecAttendance(res.record.attendance);
        setEditRecCategory(updatedCat);
        setEditRecStage(res.record.stage);
      }
      await onDataChanged();
      // If active category, attendance, or stage filter no longer matches the moved row, reload registry smoothly
      if (
        (regCategory !== 'all' && updatedCat !== regCategory) ||
        (regAttendance !== 'all' && res.record.attendance !== regAttendance) ||
        (regStage !== 'all' && res.record.stage !== regStage)
      ) {
        await loadRegistry();
      }
      let changeDesc = 'Updated';
      if (patch.attendance && updatedCat !== prevCategory) {
        changeDesc = `Attendance → ${res.record.attendance} · Auto-moved from ${formatApplicantCategoryLabel(prevCategory)} → ${formatApplicantCategoryLabel(updatedCat)}`;
      } else if (patch.category) {
        changeDesc = `Category → ${formatApplicantCategoryLabel(updatedCat)} (${res.record.attendance})`;
      } else if (patch.attendance) {
        changeDesc = `Attendance → ${res.record.attendance}`;
      } else if (patch.stage) {
        changeDesc = `Stage → ${formatStageLabel(patch.stage)}`;
      }
      setFeedback({
        type: 'ok',
        msg: `Saved ${rec.appId}: ${changeDesc} · Daily Increment & Reports updated live.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update case record.',
      });
    } finally {
      setQuickBusyKey(null);
    }
  };

  const handleDownloadRegistryXlsx = async () => {
    setRegistryExporting(true);
    setFeedback(null);
    try {
      const res = await apiClient.searchCaseRecords(token, {
        q: regSearch.trim(),
        officer: regOfficer,
        stage: regStage,
        attendance: regAttendance,
        category: regCategory,
        exportAll: true,
      });
      if (res.records.length === 0) {
        setFeedback({ type: 'err', msg: 'No matching case records available to export.' });
        return;
      }
      const filename =
        regStage in STAGE_EXPORT_META
          ? exportStageRecordsExcel(regStage as StageExportKey, res.records, regOfficer)
          : exportCaseRegistryExcel(res.records);
      setFeedback({
        type: 'ok',
        msg: `Exported ${res.records.length.toLocaleString('en-IN')} case records to ${filename}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to export case registry to Excel.',
      });
    } finally {
      setRegistryExporting(false);
    }
  };

  const handleDownloadSingleStageXlsx = async (stageKey: StageExportKey) => {
    setStageExportingKey(stageKey);
    setFeedback(null);
    try {
      const res = await apiClient.searchCaseRecords(token, {
        q: '',
        officer: regOfficer,
        stage: stageKey,
        exportAll: true,
      });
      if (res.records.length === 0) {
        setFeedback({
          type: 'err',
          msg: `No case records found for ${STAGE_EXPORT_META[stageKey].displayLabel}.`,
        });
        return;
      }
      const filename = exportStageRecordsExcel(stageKey, res.records, regOfficer);
      setFeedback({
        type: 'ok',
        msg: `Exported ${res.records.length.toLocaleString('en-IN')} records for ${STAGE_EXPORT_META[stageKey].displayLabel} to ${filename}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to export stage Excel file.',
      });
    } finally {
      setStageExportingKey(null);
    }
  };

  const handleDownloadAllStagesWorkbook = async () => {
    setStageExportingKey('all_stages');
    setFeedback(null);
    try {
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
            officer: regOfficer,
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
      if (!sections.some((s) => s.records.length > 0)) {
        setFeedback({
          type: 'err',
          msg: 'No archived case records available to export.',
        });
        return;
      }
      const filename = exportAllStagesWorkbookExcel(sections, regOfficer);
      setFeedback({
        type: 'ok',
        msg: `Exported all 7 stages + 04A/04B reports into multi-sheet workbook ${filename}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to export all-stages workbook.',
      });
    } finally {
      setStageExportingKey(null);
    }
  };

  const handleBulkMarkDmFromRegistry = async () => {
    setBulkDmBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.markPendingCasesForwardedToDm(token, {
        officer: regOfficer,
        memoNo: bulkDmMemo.trim() || undefined,
        activeUnit,
      });
      setShowBulkDmBar(false);
      setBulkDmMemo('');
      await loadRegistry();
      await onDataChanged();
      if (res.updatedCount === 0) {
        setFeedback({ type: 'err', msg: 'No eligible pending cases found to mark Forwarded to DM.' });
      } else {
        setFeedback({
          type: 'ok',
          msg: `Marked ${res.updatedCount.toLocaleString('en-IN')} pending case${res.updatedCount === 1 ? '' : 's'} as Forwarded to DM (Suboor: ${res.suboorUpdated.toLocaleString('en-IN')}, Saksham: ${res.sakshamUpdated.toLocaleString('en-IN')}).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to mark pending cases as Forwarded to DM.',
      });
    } finally {
      setBulkDmBusy(false);
    }
  };

  const openHoldPanel = (rec: MappedCaseRecord & { iasOfficer: IasOfficerKey }) => {
    setHoldTarget(rec);
    setHoldReasonInput(rec.holdReason || '');
    setHoldInstructionInput(rec.holdInstruction || '');
    setHoldModalError(null);
    setFeedback(null);
  };

  const handleConfirmHoldToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holdTarget) return;
    const nextHold = !holdTarget.isOnHold;
    if (nextHold) {
      if (holdReasonInput.trim().length < 3) {
        setHoldModalError('Enter a valid hold reason (at least 3 characters).');
        return;
      }
      if (holdInstructionInput.trim().length < 3) {
        setHoldModalError('Enter hold instructions (at least 3 characters).');
        return;
      }
    }
    setHoldSubmitting(true);
    setHoldModalError(null);
    setFeedback(null);
    try {
      const res = await apiClient.setCaseRecordHold(token, {
        iasOfficer: holdTarget.iasOfficer,
        appId: holdTarget.appId,
        isOnHold: nextHold,
        reason: nextHold ? holdReasonInput.trim() : undefined,
        instruction: nextHold ? holdInstructionInput.trim() : undefined,
      });
      setRegistryRecords((prev) =>
        prev.map((item) =>
          item.iasOfficer === res.record.iasOfficer && item.appId === res.record.appId
            ? res.record
            : item
        )
      );
      if (
        editingRecord &&
        editingRecord.iasOfficer === res.record.iasOfficer &&
        editingRecord.appId === res.record.appId
      ) {
        setEditingRecord(res.record);
      }
      const targetId = holdTarget.appId;
      setHoldTarget(null);
      setHoldReasonInput('');
      setHoldInstructionInput('');
      setHoldModalError(null);
      await onDataChanged();
      await loadRegistry();
      setFeedback({
        type: 'ok',
        msg: nextHold
          ? `Applicant ${targetId} placed ON HOLD. Blocked from forwarding to DM and excluded from pending downloads.`
          : `Applicant ${targetId} UNHELD and returned to normal pipeline eligibility.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update applicant hold status.';
      setHoldModalError(msg);
      setFeedback({ type: 'err', msg });
    } finally {
      setHoldSubmitting(false);
    }
  };

  const handleDownloadPendingUploadXlsx = async () => {
    setPendingExporting(true);
    setFeedback(null);
    try {
      const res = await apiClient.getAttendedNotUploadedForwarded(token, {
        q: pendingSearch,
        officer: pendingOfficer,
        stage: pendingStage,
        gp: pendingGp,
        exportAll: true,
      });
      if (res.records.length === 0) {
        setFeedback({
          type: 'err',
          msg: 'No Attended applications pending upload/forwarding found for the current filters.',
        });
        return;
      }
      const filename = exportCaseRegistryExcel(res.records, {
        filePrefix: 'Attended_Not_Uploaded_Forwarded',
        sheetName: 'Attended_Pending_Upload',
      });
      setFeedback({
        type: 'ok',
        msg: `Exported ${res.records.length.toLocaleString('en-IN')} Attended applicants (Not Uploaded & Forwarded) to ${filename}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg:
          err instanceof Error
            ? err.message
            : 'Unable to export pending Attended applicants to Excel.',
      });
    } finally {
      setPendingExporting(false);
    }
  };

  const effectiveTab: 'import' | 'registry' | 'pending_upload' =
    isDeo && studioTab === 'import' ? 'registry' : studioTab;

  useEffect(() => {
    if (effectiveTab !== 'registry') return;
    const handle = window.setTimeout(() => {
      void loadRegistry();
    }, 180);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, regSearch, regOfficer, regAttendance, regCategory, regStage, archivedRecordTotal, caseChunksVersion]);

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        {isDeo ? (
          <div className="flex flex-wrap items-center justify-between gap-4 w-full">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Searchable Case Registry ({archivedRecordTotal.toLocaleString('en-IN')})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Search cases, update Attendance / Stage, or review Attended applicants whose
                applications are not yet Uploaded &amp; Forwarded.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setStudioTab('registry')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  effectiveTab === 'registry'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Case Registry ({archivedRecordTotal.toLocaleString('en-IN')})
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('pending_upload')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  effectiveTab === 'pending_upload'
                    ? 'bg-amber-700 text-white shadow-sm'
                    : 'text-amber-900 hover:bg-amber-100/70'
                }`}
              >
                Attended · Not Uploaded &amp; Forwarded (
                {pendingUploadData.pendingTotalCount.toLocaleString('en-IN')})
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setStudioTab('import')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  studioTab === 'import'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {canEdit ? 'Excel Upload & Status Sync' : 'Excel Import Audit History'}
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('registry')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  studioTab === 'registry'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Case Registry ({archivedRecordTotal.toLocaleString('en-IN')})
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('pending_upload')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  studioTab === 'pending_upload'
                    ? 'bg-amber-700 text-white shadow-sm'
                    : 'text-amber-900 hover:bg-amber-100/70'
                }`}
              >
                Attended · Not Uploaded &amp; Forwarded (
                {pendingUploadData.pendingTotalCount.toLocaleString('en-IN')})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => downloadOfficialTemplate('suboor')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Template: Mohd Suboor Khan, IAS
              </button>
              <button
                type="button"
                onClick={() => downloadOfficialTemplate('saksham')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Template: Saksham Bhatia, IAS
              </button>
              {canEdit && excelSummary.hasRecords && (
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={() => void handleReconcileFromExcel()}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-60 ${
                    anyOutOfSync
                      ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                      : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
                  {reconciling
                    ? 'Reconciling Hearings...'
                    : anyOutOfSync
                    ? 'Reconcile Hearing Totals from Excel'
                    : 'Re-Sync Hearing Totals from Excel'}
                </button>
              )}
              {canEdit && latestExcelImport && (
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteLastPanel((v) => !v);
                    setShowClearPanel(false);
                    setDeleteLastResetLegacyPipeline(false);
                    setFeedback(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    showDeleteLastPanel
                      ? 'bg-amber-700 text-white border-amber-700'
                      : 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Delete Last Merged Excel
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setClearScope(selectedOfficer);
                    setShowClearPanel((v) => !v);
                    setShowDeleteLastPanel(false);
                    setFeedback(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    showClearPanel
                      ? 'bg-red-700 text-white border-red-700'
                      : 'text-red-700 bg-red-50 border-red-200 hover:bg-red-100'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Excel &amp; Reinsert
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Inline Delete Last Merged Excel Confirmation Panel */}
      {canEdit && showDeleteLastPanel && latestExcelImport && (
        <div className="bg-amber-50/70 border-2 border-amber-300 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-amber-950">
                Delete Last Merged Excel &amp; Restore Prior State
              </h3>
              <p className="text-xs text-amber-900/90 mt-0.5">
                Removes only the most recent Excel import from Audit History, deletes records newly
                added by it (and restores overwritten records when an exact rollback snapshot is
                present), then automatically recalculates Hearing Totals, Category Breakdown, and
                Calling Queue.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDeleteLastPanel(false)}
              className="p-1 text-amber-800 hover:text-amber-950"
              aria-label="Close delete last merged Excel panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white border border-amber-200 rounded-lg p-3.5 text-xs">
            <div>
              <span className="text-slate-500 block">Workbook &amp; Sheet</span>
              <span className="font-semibold text-slate-900 break-all">
                {latestExcelImport.fileName}
              </span>
              <span className="block text-[11px] text-slate-500">
                Sheet: {latestExcelImport.sheetName}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">IAS Officer &amp; Category</span>
              <span className="font-semibold text-slate-900 block">
                {IAS_BASELINES[latestExcelImport.iasOfficer].fullName}
              </span>
              <span
                className={`inline-block mt-1 px-2 py-0.5 text-[11px] font-semibold rounded border ${getCategoryToneClass(
                  latestExcelImport.applicantCategory
                )}`}
              >
                {latestExcelImport.applicantCategory
                  ? formatApplicantCategoryLabel(latestExcelImport.applicantCategory)
                  : 'No Category'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Merge Outcome</span>
              <span className="font-mono font-semibold text-slate-900">
                {latestExcelImport.totalRows.toLocaleString('en-IN')} rows (
                {latestExcelImport.attendedCount.toLocaleString('en-IN')} att.)
              </span>
              <span className="block text-[11px] text-slate-600 font-mono">
                Upd {(latestExcelImport.updatedRecordCount ?? 0).toLocaleString('en-IN')} · Add{' '}
                {(latestExcelImport.addedRecordCount ?? 0).toLocaleString('en-IN')} · Kept{' '}
                {(latestExcelImport.preservedRecordCount ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Committed By</span>
              <span className="font-semibold text-slate-900 block">
                {latestExcelImport.importedByName}
              </span>
              <span className="block text-[11px] text-slate-500">
                {formatExactTimestamp(latestExcelImport.createdAtIso)}
              </span>
            </div>
          </div>

          {latestExcelImport.syncAppliedToPipeline && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteLastResetLegacyPipeline}
                onChange={(e) => setDeleteLastResetLegacyPipeline(e.target.checked)}
                className="rounded border-amber-300"
              />
              <span>
                If this was a legacy import without a stored pre-merge snapshot, also reset{' '}
                {IAS_BASELINES[latestExcelImport.iasOfficer].shortName} 7-stage pipeline counts to 0
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-amber-200">
            <button
              type="button"
              onClick={() => setShowDeleteLastPanel(false)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingLastExcel}
              onClick={async () => {
                setDeletingLastExcel(true);
                setFeedback(null);
                try {
                  const res = await apiClient.deleteLastMergedExcel(token, {
                    importId: latestExcelImport.id,
                    resetPipelineCountsIfLegacy: deleteLastResetLegacyPipeline,
                  });
                  setShowDeleteLastPanel(false);
                  await onDataChanged();
                  const officerName = IAS_BASELINES[res.deletedImport.iasOfficer].fullName;
                  setFeedback({
                    type: 'ok',
                    msg: `Deleted last merged Excel "${res.deletedImport.fileName}" (${officerName}): Removed ${res.removedRecords.toLocaleString('en-IN')} added/merged rows${
                      res.revertedUpdatedRecords > 0
                        ? ` · Reverted ${res.revertedUpdatedRecords.toLocaleString('en-IN')} updated rows`
                        : ''
                    } · Stored remaining: ${res.restoredTotalOfficerRecords.toLocaleString('en-IN')}${
                      res.usedExactRollback ? ' (Exact rollback snapshot restored)' : ''
                    }.`,
                  });
                } catch (err) {
                  setFeedback({
                    type: 'err',
                    msg:
                      err instanceof Error
                        ? err.message
                        : 'Unable to delete the last merged Excel.',
                  });
                } finally {
                  setDeletingLastExcel(false);
                }
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {deletingLastExcel ? 'Deleting Last Merged Excel...' : 'Confirm Delete Last Merged Excel'}
            </button>
          </div>
        </div>
      )}

      {/* Inline Remove Excel Data & Reinsert Fresh Confirmation Panel */}
      {canEdit && showClearPanel && (
        <div className="bg-red-50/60 border-2 border-red-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-red-900">
                Remove Stored Excel Data &amp; Reinsert New Excel
              </h3>
              <p className="text-xs text-red-800/90 mt-0.5">
                Clear previously uploaded Excel case records for one IAS officer or both officers,
                then immediately upload a fresh Excel file. DEO schedules, attendance, dispatch
                lots, and shift logs are never affected.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowClearPanel(false)}
              className="p-1 text-red-700 hover:text-red-900"
              aria-label="Close remove Excel panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {(
              [
                { id: 'suboor', label: 'Mohd Suboor Khan, IAS Only' },
                { id: 'saksham', label: 'Saksham Bhatia, IAS Only' },
                { id: 'all', label: 'All Excel Data (Both IAS Officers)' },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className={`flex items-center gap-2 p-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                  clearScope === opt.id
                    ? 'bg-white border-red-500 text-red-900'
                    : 'bg-white/70 border-red-200 text-slate-700 hover:bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="clearExcelScope"
                  value={opt.id}
                  checked={clearScope === opt.id}
                  onChange={() => setClearScope(opt.id)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-800">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={clearResetPipeline}
                onChange={(e) => setClearResetPipeline(e.target.checked)}
                className="rounded border-red-300"
              />
              <span>
                Also reset live 7-stage pipeline counts to 0 for removed officer(s)
              </span>
            </label>

            {isAdmin && (
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearHistory}
                  onChange={(e) => setClearHistory(e.target.checked)}
                  className="rounded border-red-300"
                />
                <span>Also clear matching Excel import audit logs</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-red-200">
            <button
              type="button"
              onClick={() => setShowClearPanel(false)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={clearingExcel}
              onClick={async () => {
                setClearingExcel(true);
                setFeedback(null);
                try {
                  const res = await apiClient.clearExcelData(token, {
                    scope: clearScope,
                    resetPipelineCounts: clearResetPipeline,
                    clearImportHistory: clearHistory,
                  });
                  setWorkbook(null);
                  setStageOverrides({});
                  if (clearScope === 'suboor' || clearScope === 'saksham') {
                    setSelectedOfficer(clearScope);
                  }
                  setMergeMode('merge_append');
                  setStudioTab('import');
                  setShowClearPanel(false);
                  await onDataChanged();
                  const scopeLabel =
                    clearScope === 'all'
                      ? 'both IAS officers'
                      : IAS_BASELINES[clearScope].fullName;
                  setFeedback({
                    type: 'ok',
                    msg: `Removed ${res.removedRecords.toLocaleString('en-IN')} Excel case records for ${scopeLabel}${
                      clearResetPipeline ? ' and reset their live pipeline counts' : ''
                    }. You can now upload and map the new Excel file below.`,
                  });
                } catch (err) {
                  setFeedback({
                    type: 'err',
                    msg: err instanceof Error ? err.message : 'Unable to remove Excel data.',
                  });
                } finally {
                  setClearingExcel(false);
                }
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {clearingExcel ? 'Removing Excel Data...' : 'Confirm Remove & Reinsert New Excel'}
            </button>
          </div>
        </div>
      )}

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

      {effectiveTab === 'import' ? (
        <div className="space-y-6">
          {/* Step 1: Select IAS Officer & Upload Excel File (Admin / BDMO only) */}
          {canEdit && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    1. Select IAS Hearing Dataset & Upload Excel Workbook
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Upload .xlsx, .xls, or .csv files for Mohd Suboor Khan, IAS or Saksham Bhatia,
                    IAS to map columns and reconcile against completed baselines.
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSelectedOfficer('suboor')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      selectedOfficer === 'suboor'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mohd Suboor Khan, IAS (
                    {(excelSummary.suboor.totalRecords || desk.suboorBaselineTotal).toLocaleString('en-IN')}{' '}
                    /{' '}
                    {(excelSummary.suboor.totalRecords > 0
                      ? excelSummary.suboor.attended
                      : desk.suboorBaselineAttended
                    ).toLocaleString('en-IN')}
                    )
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOfficer('saksham')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      selectedOfficer === 'saksham'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Saksham Bhatia, IAS (
                    {(excelSummary.saksham.totalRecords || desk.sakshamBaselineTotal).toLocaleString('en-IN')}{' '}
                    /{' '}
                    {(excelSummary.saksham.totalRecords > 0
                      ? excelSummary.saksham.attended
                      : desk.sakshamBaselineAttended
                    ).toLocaleString('en-IN')}
                    )
                  </button>
                </div>
              </div>

              {/* Upload Workflow Mode */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Excel Upload Purpose &amp; Auto-Checks
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Duplicate File Numbers are automatically checked and removed on every upload.
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('standard')}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      workflowMode === 'standard'
                        ? 'bg-[#1E3A8A]/5 border-[#1E3A8A] ring-1 ring-[#1E3A8A]'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900">
                      Standard Hearing / Master Excel
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      Reads attendance, category, and pipeline stage from columns. Updates only
                      non-empty mapped columns when File No matches existing DB records.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('uploaded_files_done')}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      workflowMode === 'uploaded_files_done'
                        ? 'bg-emerald-50 border-emerald-600 ring-1 ring-emerald-600'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-950">
                        Uploaded &amp; Forwarded Beneficiary XLS (Mark Attended, Scanned, Uploaded &amp; Forwarded)
                      </span>
                      {workflowMode === 'uploaded_files_done' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-emerald-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-emerald-900/80 mt-0.5">
                      For your .xls/.xlsx of all uploaded &amp; forwarded beneficiaries: removes
                      duplicates, checks File Numbers across both IAS officers, marks matched
                      beneficiaries as <strong>Attended</strong>, <strong>Scanned</strong>,{' '}
                      <strong>Uploaded</strong> &amp; <strong>Forwarded to SIB</strong>, and updates
                      your existing database.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('forwarded_dm_cases')}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      workflowMode === 'forwarded_dm_cases'
                        ? 'bg-teal-50 border-teal-600 ring-1 ring-teal-600'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-teal-950">
                        Forwarded to DM, Nadia Cases Excel (Stage 6 + Mixed Granted Detection)
                      </span>
                      {workflowMode === 'forwarded_dm_cases' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-teal-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-teal-900/80 mt-0.5">
                      For Excel sheets of <strong>Forwarded to DM, Nadia</strong> cases (or mixed DM +
                      Granted sheets): deduplicates File Numbers, checks both IAS officers, marks{' '}
                      <strong>Attended</strong> and upgrades DB status to at least Stage 6{' '}
                      <strong>Forwarded to DM, Nadia</strong> (or Stage 7 if Granted is detected).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('citizenship_granted_cases')}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      workflowMode === 'citizenship_granted_cases'
                        ? 'bg-amber-50 border-amber-600 ring-1 ring-amber-600'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-950">
                        Citizenship Granted Cases Excel (Stage 7 · Final Disposal)
                      </span>
                      {workflowMode === 'citizenship_granted_cases' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-amber-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-amber-900/80 mt-0.5">
                      For Excel sheets of <strong>Citizenship Granted</strong> cases: removes duplicate
                      File Numbers, matches across both IAS officers, marks <strong>Attended</strong>{' '}
                      and upgrades status to Stage 7 <strong>Citizenship Granted</strong> across all 7
                      pipeline stages.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('sib_sp_dcp_check')}
                    className={`p-3 text-left rounded-lg border transition-colors md:col-span-2 ${
                      workflowMode === 'sib_sp_dcp_check'
                        ? 'bg-violet-50 border-violet-700 ring-1 ring-violet-700'
                        : 'bg-violet-50/40 border-violet-200 hover:bg-violet-50/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-violet-950">
                        Recommended Stage 4&rarr;5 Strategy: Check SIB &amp; SP/DCP Reports + Receive Dates
                      </span>
                      {workflowMode === 'sib_sp_dcp_check' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-violet-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-violet-900/85 mt-0.5">
                      Checks Excel &amp; existing DB for <strong>04A. SIB Report</strong>,{' '}
                      <strong>04B. SP/DCP Report</strong>, and <strong>Report Receive Dates</strong>
                      : <strong>Old Cases (&le; Sep 2026)</strong> advance to Stage 5{' '}
                      <strong>Screening</strong> with SIB Report alone;{' '}
                      <strong>New Cases</strong> advance to Screening{' '}
                      <strong>only if BOTH reports are received</strong> (incomplete cases stay held
                      at Stage 4).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('sib_report_old_sep2026')}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      workflowMode === 'sib_report_old_sep2026'
                        ? 'bg-cyan-50 border-cyan-600 ring-1 ring-cyan-600'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-cyan-950">
                        04A. SIB Report Only — Old Cases (&le; Sep 2026 &rarr; Screening)
                      </span>
                      {workflowMode === 'sib_report_old_sep2026' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-cyan-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-cyan-900/80 mt-0.5">
                      Batch of Old Cases received <strong>on or before September 2026</strong>:
                      marks <strong>04A. SIB Report Received</strong> and forwards directly to Stage 5{' '}
                      <strong>Screening (Next Stage)</strong> without requiring SP/DCP.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('sib_report_new')}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      workflowMode === 'sib_report_new'
                        ? 'bg-teal-50 border-teal-700 ring-1 ring-teal-700'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-teal-950">
                        04A. SIB Report Batch — Auto-Date Cutoff (Post-Sep 2026 Waits SP/DCP)
                      </span>
                      {workflowMode === 'sib_report_new' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-teal-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-teal-900/80 mt-0.5">
                      Marks <strong>04A. SIB Report Received</strong>. Rows with SIB Receive Date &le;
                      2026-09-30 advance to Screening; new cases wait at Stage 4 until{' '}
                      <strong>04B. SP/DCP Report</strong> is also received.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWorkflowPreset('sp_dcp_report_cases')}
                    className={`p-3 text-left rounded-lg border transition-colors md:col-span-2 ${
                      workflowMode === 'sp_dcp_report_cases'
                        ? 'bg-indigo-50 border-indigo-600 ring-1 ring-indigo-600'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-indigo-950">
                        04B. SP/DCP Report Batch (Promotes to Screening Once SIB Exists in DB/Excel)
                      </span>
                      {workflowMode === 'sp_dcp_report_cases' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-indigo-700 text-white rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-indigo-900/80 mt-0.5">
                      For SP/DCP Police verification Excel files: marks{' '}
                      <strong>04B. SP/DCP Report Received</strong> and Receive Date. If 04A. SIB
                      Report is already in DB (or in the sheet), case automatically forwards to Stage
                      5 <strong>Screening</strong>.
                    </div>
                  </button>
                </div>
              </div>

              {/* Applicant Category Selection for Uploaded Workbook */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Applicant Category for this Excel Upload (Optional)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Choose a category or select Without Category to keep existing row categories
                    untouched on updates / leave new rows uncategorized.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('none')}
                    className={`px-3 py-2 text-left rounded-lg border text-xs font-semibold transition-colors ${
                      selectedCategory === 'none'
                        ? 'bg-slate-800 text-white border-slate-800 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    Without Category
                  </button>
                  {APPLICANT_CATEGORIES.map((cat) => {
                    const active = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`px-3 py-2 text-left rounded-lg border text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#1E3A8A] text-white border-[#1E3A8A] shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block border-2 border-dashed border-slate-300 rounded-xl p-8 text-center hover:border-[#1E3A8A] hover:bg-slate-50/70 transition-colors cursor-pointer">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileUpload(file);
                    e.target.value = '';
                  }}
                />
                <Upload className="w-7 h-7 text-[#1E3A8A] mx-auto mb-2.5" />
                <p className="text-sm font-semibold text-slate-900">
                  {parsing
                    ? 'Reading workbook sheets and headers...'
                    : workbook
                    ? `Loaded: ${workbook.fileName} (${activeSheet?.rows.length.toLocaleString('en-IN') ?? 0} rows) — Click to replace`
                    : `Upload Excel file for ${baseline.fullName}`}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Supports .xlsx, .xls, and .csv · Parsed locally before verified server commit
                </p>
              </label>

              {workbook && workbook.sheets.length > 1 && (
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <span className="text-xs font-medium text-slate-700">Active Worksheet:</span>
                  {workbook.sheets.map((sh, idx) => (
                    <button
                      key={sh.name}
                      type="button"
                      onClick={() => {
                        setSheetIdx(idx);
                        setMapping(autoGuessMapping(sh.headers));
                        setStageOverrides({});
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        sheetIdx === idx
                          ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {sh.name} ({sh.rows.length.toLocaleString('en-IN')})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Step 2 & 3: Interactive Column Mapping & Reconciliation Preview */}
          {canEdit && activeSheet && mappedResult && (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      2. Map Excel Columns to Monitoring Schema
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Detected {activeSheet.headers.length} columns in sheet &ldquo;{activeSheet.name}&rdquo;.
                      Adjust any auto-matched column below. Only non-empty mapped columns will update
                      matched database records.
                    </p>
                  </div>

                  {!mapping.appId && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>Application / File ID column is not mapped.</strong> Please select
                        your File Number / Application ID column below so duplicates can be removed
                        and matched accurately against the database.
                      </span>
                    </div>
                  )}

                  {mappedResult.stats.duplicateCount > 0 && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-blue-200 bg-blue-50 text-xs text-blue-950 space-y-1">
                      <div className="font-semibold">
                        Duplicate Check: Removed{' '}
                        {mappedResult.stats.duplicateCount.toLocaleString('en-IN')} duplicate row
                        {mappedResult.stats.duplicateCount === 1 ? '' : 's'} by File / Application ID (
                        {mappedResult.stats.rawRowCount.toLocaleString('en-IN')} raw rows &rarr;{' '}
                        {mappedResult.stats.totalRows.toLocaleString('en-IN')} unique files).
                      </div>
                      {mappedResult.stats.duplicateAppIds.length > 0 && (
                        <div className="text-[11px] font-mono text-blue-900/80 break-all">
                          Sample duplicate IDs merged: {mappedResult.stats.duplicateAppIds.join(', ')}
                          {mappedResult.stats.duplicateCount > mappedResult.stats.duplicateAppIds.length
                            ? ' ...'
                            : ''}
                        </div>
                      )}
                    </div>
                  )}

                  {workflowMode === 'uploaded_files_done' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-950">
                      <strong>Uploaded Files Batch Rule Applied:</strong> Every unique file row is
                      marked <strong>Attended</strong> and upgraded to{' '}
                      <strong>Forwarded to SIB</strong> (marking Scanning, Uploading &amp; Forwarded
                      to SIB done while keeping any higher stage &amp; existing categories intact).
                    </div>
                  )}

                  {workflowMode === 'forwarded_dm_cases' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-teal-200 bg-teal-50 text-xs text-teal-950">
                      <strong>Forwarded to DM Batch Rule Applied:</strong> Every unique file row is
                      marked <strong>Attended</strong> and upgraded to at least Stage 6{' '}
                      <strong>Forwarded to DM, Nadia</strong> (or Stage 7{' '}
                      <strong>Citizenship Granted</strong> if already granted or detected in your
                      Status column, while preserving existing categories).
                    </div>
                  )}

                  {workflowMode === 'citizenship_granted_cases' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950">
                      <strong>Citizenship Granted Batch Rule Applied:</strong> Every unique file
                      row is marked <strong>Attended</strong> and upgraded to Stage 7{' '}
                      <strong>Citizenship Granted</strong> (cumulatively completed across all 7
                      pipeline stages while preserving existing categories).
                    </div>
                  )}

                  {workflowMode === 'sib_sp_dcp_check' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-violet-300 bg-violet-50 text-xs text-violet-950">
                      <strong>Stage 4&rarr;5 Verification Gate Active:</strong> Each row checks{' '}
                      <strong>04A. SIB Report</strong>, <strong>04B. SP/DCP Report</strong>, and{' '}
                      <strong>Report Receive Dates</strong> across Excel &amp; DB.{' '}
                      <strong>Old Cases (&le; Sep 2026)</strong> with SIB Report advance to{' '}
                      <strong>Screening</strong>; <strong>New Cases</strong> advance to Screening{' '}
                      <strong>only when BOTH reports are received</strong>.
                    </div>
                  )}

                  {workflowMode === 'sib_report_old_sep2026' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-cyan-300 bg-cyan-50 text-xs text-cyan-950">
                      <strong>SIB Report (Old Cases &le; Sep 2026) Rule Applied:</strong> Every
                      unique file row is marked <strong>Attended</strong>,{' '}
                      <strong>04A. SIB Report Received</strong>, classified as an{' '}
                      <strong>Old Case (&le; Sep 2026)</strong>, and forwarded to Stage 5{' '}
                      <strong>Screening (Next Stage)</strong> without requiring SP/DCP Report.
                    </div>
                  )}

                  {workflowMode === 'sib_report_new' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-teal-300 bg-teal-50 text-xs text-teal-950">
                      <strong>SIB Report (Auto-Date Cutoff) Rule Applied:</strong> Marks{' '}
                      <strong>Attended</strong> &amp; <strong>04A. SIB Report Received</strong>.
                      Cases with SIB Receive Date &le; 2026-09-30 advance to Screening; new cases stay
                      held at Stage 4 until <strong>04B. SP/DCP Report</strong> is also received.
                    </div>
                  )}

                  {workflowMode === 'sp_dcp_report_cases' && (
                    <div className="px-3.5 py-2.5 rounded-lg border border-indigo-300 bg-indigo-50 text-xs text-indigo-950">
                      <strong>SP/DCP Report Batch Rule Applied:</strong> Marks{' '}
                      <strong>Attended</strong> &amp; <strong>04B. SP/DCP Report Received</strong>.
                      Once paired with 04A. SIB Report (in Excel or DB), status automatically
                      advances to Stage 5 <strong>Screening (Next Stage)</strong>.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {MAPPING_FIELDS.map((field) => (
                      <div key={field.key}>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {field.label}
                        </label>
                        <select
                          value={mapping[field.key]}
                          onChange={(e) =>
                            setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">— Not Mapped —</option>
                          {activeSheet.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                        <span className="text-[11px] text-slate-400">{field.hint}</span>
                      </div>
                    ))}
                  </div>

                  {mappedResult.stats.uniqueStageRawValues.length > 0 && (
                    <div className="border-t border-slate-200 pt-4 space-y-3">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-800">
                          Stage Value Normalization ({mappedResult.stats.uniqueStageRawValues.length} distinct values found)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Override how Excel status strings map into the 7 official pipeline stages.
                        </p>
                      </div>
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {mappedResult.stats.uniqueStageRawValues.map((rawVal) => {
                          const currentTarget =
                            stageOverrides[rawVal] ??
                            mappedResult.records.find(
                              (r, idx) =>
                                String(activeSheet.rows[idx]?.[mapping.stage] ?? '').trim() ===
                                rawVal
                            )?.stage ??
                            'unassigned';
                          return (
                            <div
                              key={rawVal}
                              className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <span className="font-mono text-slate-700 truncate">{rawVal}</span>
                              <select
                                value={currentTarget}
                                onChange={(e) =>
                                  setStageOverrides((prev) => ({
                                    ...prev,
                                    [rawVal]: e.target.value as PipelineStageKey | 'unassigned',
                                  }))
                                }
                                className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white shrink-0"
                              >
                                <option value="unassigned">Unassigned</option>
                                {PIPELINE_STAGES.map((st) => (
                                  <option key={st.key} value={st.key}>
                                    {st.order}. {st.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        3. Excel File Check &amp; Database Reconciliation
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {matchBothOfficers && mergeMode !== 'replace_officer'
                          ? 'Checking File Numbers against both Mohd Suboor Khan, IAS & Saksham Bhatia, IAS'
                          : `Comparing uploaded Excel dataset against ${baseline.fullName}`}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
                      <div>
                        <span className="text-slate-500 block">Unique File Nos (Deduped)</span>
                        <span className="text-lg font-mono font-bold tabular-nums text-slate-900">
                          {mappedResult.stats.totalRows.toLocaleString('en-IN')}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          Raw: {mappedResult.stats.rawRowCount.toLocaleString('en-IN')} · Dups Removed:{' '}
                          {mappedResult.stats.duplicateCount.toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Mapped Attended</span>
                        <span className="text-lg font-mono font-bold tabular-nums text-emerald-700">
                          {mappedResult.stats.attendedCount.toLocaleString('en-IN')}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          Baseline: {baseline.attended.toLocaleString('en-IN')} · Absent:{' '}
                          {mappedResult.stats.absentCount.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>

                    {dbCheck && (
                      <div className="border border-indigo-200 bg-indigo-50/50 rounded-lg p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-indigo-950">
                            Live Database File Number Check
                          </span>
                          <span className="font-mono text-[11px] text-indigo-900">
                            {dbCheck.matchedAnyCount.toLocaleString('en-IN')} /{' '}
                            {dbCheck.totalUniqueInExcel.toLocaleString('en-IN')} matched in DB
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="bg-white border border-indigo-100 rounded-md py-1.5 px-2">
                            <span className="block text-[10px] text-slate-500">M. Suboor Khan</span>
                            <span className="font-mono font-bold text-slate-900">
                              {dbCheck.suboorMatchedCount.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="bg-white border border-indigo-100 rounded-md py-1.5 px-2">
                            <span className="block text-[10px] text-slate-500">Saksham Bhatia</span>
                            <span className="font-mono font-bold text-slate-900">
                              {dbCheck.sakshamMatchedCount.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="bg-white border border-indigo-100 rounded-md py-1.5 px-2">
                            <span className="block text-[10px] text-slate-500">Not in DB</span>
                            <span className="font-mono font-bold text-amber-700">
                              {dbCheck.unmatchedCount.toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>

                        {dbCheck.attendedInDbTotal > 0 && (
                          <div className="bg-amber-50 border border-amber-200 rounded-md p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-amber-950">
                                Attended in DB, Missing from This XLS (Not Uploaded &amp; Forwarded):{' '}
                                <span className="font-mono text-rose-700">
                                  {dbCheck.attendedNotInExcelCount.toLocaleString('en-IN')}
                                </span>{' '}
                                / {dbCheck.attendedInDbTotal.toLocaleString('en-IN')} Attended
                              </span>
                            </div>
                            {dbCheck.attendedNotInExcelCount > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const filename = exportCaseRegistryExcel(
                                      dbCheck.attendedNotInExcelRecords,
                                      {
                                        filePrefix: 'Attended_Not_In_Uploaded_XLS',
                                        sheetName: 'Attended_Not_Uploaded',
                                      }
                                    );
                                    setFeedback({
                                      type: 'ok',
                                      msg: `Exported ${dbCheck.attendedNotInExcelRecords.length.toLocaleString('en-IN')} Attended applicants missing from this XLS to ${filename}`,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-amber-700 rounded hover:bg-amber-800"
                                >
                                  <Download className="w-3 h-3" />
                                  Download Missing Attended (.XLSX)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setStudioTab('pending_upload')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-amber-950 bg-white border border-amber-300 rounded hover:bg-amber-100"
                                >
                                  Identify Pending in Database
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {(dbCheck.combinedGateReadyOldCount > 0 ||
                          dbCheck.combinedGateReadyBothCount > 0 ||
                          dbCheck.combinedGatePendingSpDcpCount > 0 ||
                          dbCheck.combinedGatePendingSibCount > 0) && (
                          <div className="bg-violet-50/80 border border-violet-200 rounded-md p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-violet-950">
                                Combined DB + Excel Verification Gate Check (Stage 4 &rarr; Screening)
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                              <div className="bg-white border border-emerald-200 rounded px-2 py-1 flex items-center justify-between">
                                <span className="text-emerald-900">Old (&le; Sep 26) &rarr; Screening</span>
                                <strong className="font-mono text-emerald-700">
                                  {dbCheck.combinedGateReadyOldCount.toLocaleString('en-IN')}
                                </strong>
                              </div>
                              <div className="bg-white border border-emerald-200 rounded px-2 py-1 flex items-center justify-between">
                                <span className="text-emerald-900">New (Both Reports) &rarr; Screening</span>
                                <strong className="font-mono text-emerald-700">
                                  {dbCheck.combinedGateReadyBothCount.toLocaleString('en-IN')}
                                </strong>
                              </div>
                              <div className="bg-white border border-amber-200 rounded px-2 py-1 flex items-center justify-between">
                                <span className="text-amber-900">Held: Pending SP/DCP</span>
                                <strong className="font-mono text-amber-700">
                                  {dbCheck.combinedGatePendingSpDcpCount.toLocaleString('en-IN')}
                                </strong>
                              </div>
                              <div className="bg-white border border-amber-200 rounded px-2 py-1 flex items-center justify-between">
                                <span className="text-amber-900">Held: Pending SIB</span>
                                <strong className="font-mono text-amber-700">
                                  {dbCheck.combinedGatePendingSibCount.toLocaleString('en-IN')}
                                </strong>
                              </div>
                            </div>
                            {dbCheck.combinedBlockedRecords.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const filename = exportCaseRegistryExcel(
                                    dbCheck.combinedBlockedRecords,
                                    {
                                      filePrefix: 'Held_At_Stage4_Missing_Report',
                                      sheetName: 'Pending_Verification',
                                    }
                                  );
                                  setFeedback({
                                    type: 'ok',
                                    msg: `Exported ${dbCheck.combinedBlockedRecords.length.toLocaleString('en-IN')} New Cases held at Stage 4 (awaiting SP/DCP or SIB report) to ${filename}`,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-violet-700 rounded hover:bg-violet-800"
                              >
                                <Download className="w-3 h-3" />
                                Download Held Cases Missing Report (
                                {dbCheck.combinedBlockedRecords.length.toLocaleString('en-IN')})
                              </button>
                            )}
                          </div>
                        )}

                        {dbCheck.unmatchedCount > 0 && dbCheck.unmatchedSampleIds.length > 0 && (
                          <div className="text-[11px] text-slate-600 break-all">
                            Unmatched File No sample:{' '}
                            <span className="font-mono">
                              {dbCheck.unmatchedSampleIds.slice(0, 6).join(', ')}
                            </span>
                            {dbCheck.unmatchedCount > 6 ? ' ...' : ''}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Workflow Preset Quick Switcher for XLS Stage Automation */}
                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/80 space-y-2 text-xs">
                      <div className="font-semibold text-slate-900">
                        Automatic Status Upgrade Rule for This Excel Upload
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(
                          [
                            {
                              id: 'standard' as const,
                              label: 'Read Stage From Columns',
                              sub: 'Enforces gate if SIB/SP cols mapped',
                            },
                            {
                              id: 'uploaded_files_done' as const,
                              label: 'Attended + Scanned/Uploaded/Fwd SIB',
                              sub: 'Minimum Stage 3 (Forwarded to SIB)',
                            },
                            {
                              id: 'sib_sp_dcp_check' as const,
                              label: 'Auto-Check Both SIB + SP/DCP & Dates',
                              sub: 'Old<=Sep26 or Both -> Screening',
                            },
                            {
                              id: 'sib_report_old_sep2026' as const,
                              label: '04A. SIB Report (Old ≤ Sep 2026)',
                              sub: 'Old Case -> Forward to Screening',
                            },
                            {
                              id: 'sib_report_new' as const,
                              label: '04A. SIB Report (Auto-Date Cutoff)',
                              sub: 'Requires SP/DCP if > Sep 2026',
                            },
                            {
                              id: 'sp_dcp_report_cases' as const,
                              label: '04B. SP/DCP Report Received',
                              sub: 'Pairs with DB SIB -> Screening',
                            },
                            {
                              id: 'forwarded_dm_cases' as const,
                              label: 'Attended + Forwarded to DM, Nadia',
                              sub: 'Minimum Stage 6 (preserves Granted)',
                            },
                            {
                              id: 'citizenship_granted_cases' as const,
                              label: 'Attended + Citizenship Granted',
                              sub: 'Stage 7 (Final Disposal Complete)',
                            },
                          ]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => applyWorkflowPreset(opt.id)}
                            className={`px-2.5 py-2 text-left rounded-md border transition-colors ${
                              workflowMode === opt.id
                                ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="font-semibold text-[11px] leading-tight">
                              {opt.label}
                            </div>
                            <div
                              className={`text-[10px] mt-0.5 ${
                                workflowMode === opt.id ? 'text-blue-100' : 'text-slate-500'
                              }`}
                            >
                              {opt.sub}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-800">
                        Applicant Category Breakdown (Auto-Normalized)
                      </p>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                        {APPLICANT_CATEGORIES.map((cat) => (
                          <div key={cat.id} className="px-3 py-1.5 flex items-center justify-between">
                            <span className="text-slate-700">{cat.label}</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {mappedResult.stats.categoryCounts[cat.id].toLocaleString('en-IN')}
                            </span>
                          </div>
                        ))}
                        {mappedResult.stats.uncategorizedCount > 0 && (
                          <div className="px-3 py-1.5 flex items-center justify-between bg-slate-50/70">
                            <span className="text-slate-600">Without Category (Uncategorized)</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-800">
                              {mappedResult.stats.uncategorizedCount.toLocaleString('en-IN')}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-800">
                        Detected 7-Stage &amp; Stage 4 SIB / SP-DCP Breakdown
                      </p>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                        {PIPELINE_STAGES.map((st) => (
                          <React.Fragment key={st.key}>
                            <div className="px-3 py-2 flex items-center justify-between">
                              <span className="text-slate-700">
                                {st.order}. {st.label}
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-slate-900">
                                {mappedResult.stats.stageCounts[st.key].toLocaleString('en-IN')}
                              </span>
                            </div>
                            {st.key === 'sib_investigated' && (
                              <div className="px-4 py-2 bg-teal-50/60 space-y-1 text-[11px]">
                                <div className="flex items-center justify-between text-teal-900">
                                  <span>04A. SIB Report Detected</span>
                                  <span className="font-mono font-semibold">
                                    {mappedResult.stats.sibStats.sibReportCount.toLocaleString(
                                      'en-IN'
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-cyan-900">
                                  <span>04B. SP/DCP Report Detected</span>
                                  <span className="font-mono font-semibold">
                                    {mappedResult.stats.sibStats.spDcpReportCount.toLocaleString(
                                      'en-IN'
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-emerald-800">
                                  <span>Old Cases (&le; Sep 2026) · Next Stage</span>
                                  <span className="font-mono font-semibold">
                                    {mappedResult.stats.sibStats.oldCasesSep2026Count.toLocaleString(
                                      'en-IN'
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-amber-800">
                                  <span>Pending SP/DCP / Pending SIB</span>
                                  <span className="font-mono font-semibold">
                                    {mappedResult.stats.sibStats.pendingSpDcpCount.toLocaleString(
                                      'en-IN'
                                    )}{' '}
                                    /{' '}
                                    {mappedResult.stats.sibStats.pendingSibCount.toLocaleString(
                                      'en-IN'
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-violet-800">
                                  <span>Ready for Screening (SIB Old or Both)</span>
                                  <span className="font-mono font-semibold">
                                    {mappedResult.stats.sibStats.readyForNextStageCount.toLocaleString(
                                      'en-IN'
                                    )}
                                  </span>
                                </div>
                              </div>
                            )}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-slate-200">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          Excel Import Mode
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Choose whether to merge into existing records or completely replace old
                          Excel rows for {baseline.fullName} with this workbook.
                        </p>
                      </div>

                      <div className="space-y-2">
                        <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="excelMergeMode"
                            value="update_existing_only"
                            checked={mergeMode === 'update_existing_only'}
                            onChange={() => setMergeMode('update_existing_only')}
                            className="mt-0.5"
                          />
                          <span>
                            <strong className="text-slate-900">
                              Update Status in Existing Database Only (Strict Match)
                            </strong>
                            <span className="block text-[11px] text-slate-500 mt-0.5">
                              Updates matching File/Application IDs in your existing database.
                              Unmatched rows are skipped; zero old records removed.
                            </span>
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="excelMergeMode"
                            value="merge_append"
                            checked={mergeMode === 'merge_append'}
                            onChange={() => setMergeMode('merge_append')}
                            className="mt-0.5"
                          />
                          <span>
                            <strong className="text-slate-900">
                              Update Existing &amp; Append New Records
                            </strong>
                            <span className="block text-[11px] text-slate-500 mt-0.5">
                              Updates matched Application IDs in place and appends new Application
                              IDs while preserving every previously stored record.
                            </span>
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-red-200 bg-red-50/50 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="excelMergeMode"
                            value="replace_officer"
                            checked={mergeMode === 'replace_officer'}
                            onChange={() => setMergeMode('replace_officer')}
                            className="mt-0.5"
                          />
                          <span>
                            <strong className="text-red-900">
                              Remove Old Excel &amp; Replace Fresh ({baseline.fullName})
                            </strong>
                            <span className="block text-[11px] text-red-800/80 mt-0.5">
                              Deletes all previously stored Excel rows for {baseline.fullName} and
                              inserts this workbook fresh, syncing counts across all reports.
                            </span>
                          </span>
                        </label>
                      </div>

                      {mergeMode !== 'replace_officer' && dbCheck && (
                        <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-indigo-200 bg-indigo-50/60 text-xs text-indigo-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={matchBothOfficers}
                            onChange={(e) => setMatchBothOfficers(e.target.checked)}
                            className="mt-0.5 rounded border-indigo-300"
                          />
                          <span>
                            <strong>
                              Auto-Match &amp; Update Relevant Columns Across Both IAS Officers
                            </strong>
                            <span className="block text-[11px] text-indigo-900/80 mt-0.5">
                              Automatically routes matched File Numbers to Mohd Suboor Khan, IAS (
                              {dbCheck.suboorMatchedCount.toLocaleString('en-IN')}) and Saksham
                              Bhatia, IAS ({dbCheck.sakshamMatchedCount.toLocaleString('en-IN')}).
                              {mergeMode === 'merge_append' && dbCheck.unmatchedCount > 0
                                ? ` ${dbCheck.unmatchedCount.toLocaleString('en-IN')} unmatched rows will be added to ${baseline.shortName}.`
                                : ''}
                            </span>
                          </span>
                        </label>
                      )}

                      {mergeMode === 'update_existing_only' &&
                        !matchBothOfficers &&
                        selectedOfficerStoredCount === 0 && (
                        <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                          No Excel rows are stored yet for <strong>{baseline.fullName}</strong>.
                          Choose <strong>Update Existing &amp; Append New Records</strong> or{' '}
                          <strong>Remove Old Excel &amp; Replace Fresh</strong> so your rows are
                          imported and reconciled into Overview &amp; Situation Report.
                        </div>
                      )}

                      {mergeMode === 'update_existing_only' &&
                        !matchBothOfficers &&
                        dbCheck &&
                        (selectedOfficer === 'suboor'
                          ? dbCheck.suboorMatchedCount === 0 && dbCheck.sakshamMatchedCount > 0
                          : dbCheck.sakshamMatchedCount === 0 && dbCheck.suboorMatchedCount > 0) && (
                          <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              0 File Numbers matched {baseline.fullName}, but{' '}
                              <strong>
                                {(selectedOfficer === 'suboor'
                                  ? dbCheck.sakshamMatchedCount
                                  : dbCheck.suboorMatchedCount
                                ).toLocaleString('en-IN')}
                              </strong>{' '}
                              matched{' '}
                              {
                                IAS_BASELINES[selectedOfficer === 'suboor' ? 'saksham' : 'suboor']
                                  .fullName
                              }
                              .
                            </span>
                            <button
                              type="button"
                              onClick={() => setMatchBothOfficers(true)}
                              className="px-2 py-1 text-[11px] font-semibold bg-amber-700 text-white rounded hover:bg-amber-800"
                            >
                              Enable Both-Officer Match
                            </button>
                          </div>
                        )}

                      <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={syncToPipeline}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setSyncToPipeline(next);
                            if (!next) setSyncStagesFromExcel(false);
                          }}
                          className="mt-0.5 rounded border-slate-300"
                        />
                        <span>
                          <strong>
                            Reconcile Total Hearing, Attended &amp; Pending Hearing from Excel
                          </strong>{' '}
                          for {baseline.fullName} (keeps current Scanning, Uploading &amp;
                          Forwarding untouched)
                        </span>
                      </label>

                      {syncToPipeline && (
                        <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pl-5">
                          <input
                            type="checkbox"
                            checked={syncStagesFromExcel}
                            onChange={(e) => setSyncStagesFromExcel(e.target.checked)}
                            className="mt-0.5 rounded border-slate-300"
                          />
                          <span>
                            Also overwrite live 7-Stage Pipeline counts (Scanning through Citizenship
                            Granted) from Excel stage column
                          </span>
                        </label>
                      )}

                      <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={archiveRecords}
                          onChange={(e) => setArchiveRecords(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300"
                        />
                        <span>
                          <strong>
                            {mergeMode === 'replace_officer'
                              ? 'Replace Case Registry with mapped rows'
                              : 'Merge mapped rows into Case Registry'}
                          </strong>{' '}
                          ({mappedResult.records.length.toLocaleString('en-IN')} candidate rows)
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      disabled={committing || mappedResult.records.length === 0}
                      onClick={async () => {
                        if (
                          !mapping.appId &&
                          (workflowMode !== 'standard' || mergeMode === 'update_existing_only')
                        ) {
                          setFeedback({
                            type: 'err',
                            msg: 'Please map the "Application / File ID" column before checking and updating database records.',
                          });
                          return;
                        }

                        setCommitting(true);
                        setFeedback(null);
                        try {
                          const mappingSummary = MAPPING_FIELDS.filter((f) => mapping[f.key])
                            .map((f) => `${f.label}←${mapping[f.key]}`)
                            .join('; ');
                          const gpSummary = mappedResult.stats.gpBreakdown
                            .slice(0, 15)
                            .map((g) => `${g.gp}: ${g.count} (${g.attended} att.)`)
                            .join(' | ');
                          const isUploadedDone = workflowMode === 'uploaded_files_done';
                          const minTargetStage:
                            | 'forwarded_sib'
                            | 'sib_investigated'
                            | 'screening'
                            | 'forwarded_dm'
                            | 'citizenship_granted'
                            | undefined =
                            workflowMode === 'citizenship_granted_cases'
                              ? 'citizenship_granted'
                              : workflowMode === 'forwarded_dm_cases'
                              ? 'forwarded_dm'
                              : workflowMode === 'sib_report_old_sep2026'
                              ? 'screening'
                              : workflowMode === 'sib_report_new' ||
                                workflowMode === 'sp_dcp_report_cases'
                              ? 'sib_investigated'
                              : workflowMode === 'sib_sp_dcp_check' ||
                                workflowMode === 'uploaded_files_done'
                              ? 'forwarded_sib'
                              : undefined;
                          const workflowTag =
                            workflowMode === 'citizenship_granted_cases'
                              ? ' [Citizenship Granted Sync: Attended + Citizenship Granted]'
                              : workflowMode === 'forwarded_dm_cases'
                              ? ' [Forwarded to DM Sync: Attended + Forwarded to DM]'
                              : workflowMode === 'sib_sp_dcp_check'
                              ? ' [SIB & SP/DCP Gate Check: Auto-Screening for Old ≤ Sep 2026 or Both Reports]'
                              : workflowMode === 'sib_report_old_sep2026'
                              ? ' [SIB Report Sync: Old Cases ≤ Sep 2026 (Forwarded to Screening)]'
                              : workflowMode === 'sib_report_new'
                              ? ' [SIB Report Sync: Stage 4A (Requires SP/DCP if > Sep 2026)]'
                              : workflowMode === 'sp_dcp_report_cases'
                              ? ' [SP/DCP Report Sync: Stage 4B Verification]'
                              : isUploadedDone
                              ? ' [Uploaded Files Sync: Attended + Scanning/Uploading/Forwarded SIB]'
                              : '';
                          const selectedCatLabel =
                            selectedCategory === 'none'
                              ? 'Without Category'
                              : formatApplicantCategoryLabel(selectedCategory);
                          const workflowLabel =
                            workflowMode === 'citizenship_granted_cases'
                              ? 'Synced Citizenship Granted Cases (Attended + Stage 7 Citizenship Granted)'
                              : workflowMode === 'forwarded_dm_cases'
                              ? 'Synced Forwarded to DM Cases (Attended + Stage 6 Forwarded to DM, Nadia)'
                              : workflowMode === 'sib_sp_dcp_check'
                              ? 'Verified SIB & SP/DCP Reports + Auto-Forwarded Eligible Cases to Screening'
                              : workflowMode === 'sib_report_old_sep2026'
                              ? 'Synced SIB Report Old Cases (≤ Sep 2026 · Forwarded to Screening)'
                              : workflowMode === 'sib_report_new'
                              ? 'Synced SIB Report Cases (04A. SIB Report Received)'
                              : workflowMode === 'sp_dcp_report_cases'
                              ? 'Synced SP/DCP Report Cases (04B. SP/DCP Report Received)'
                              : isUploadedDone
                              ? 'Synced Uploaded Files (Attended + Scanning, Uploading & Forwarded to SIB)'
                              : `Merged Excel (${selectedCatLabel})`;
                          const dupNote =
                            mappedResult.stats.duplicateCount > 0
                              ? ` · Removed ${mappedResult.stats.duplicateCount.toLocaleString('en-IN')} duplicate rows`
                              : '';

                          const summarizePartition = (recs: MappedCaseRecord[]) => {
                            const sCounts: Record<PipelineStageKey, number> = {
                              scanning: 0,
                              uploading: 0,
                              forwarded_sib: 0,
                              sib_investigated: 0,
                              screening: 0,
                              forwarded_dm: 0,
                              citizenship_granted: 0,
                            };
                            let att = 0;
                            let abs = 0;
                            for (const r of recs) {
                              if (r.attendance === 'Attended') att += 1;
                              else if (r.attendance === 'Absent') abs += 1;
                              if (r.stage !== 'unassigned') sCounts[r.stage] += 1;
                            }
                            return { total: recs.length, att, abs, sCounts };
                          };

                          if (matchBothOfficers && mergeMode !== 'replace_officer' && dbCheck) {
                            const suboorSet = new Set(
                              dbCheck.suboorMatchedIds.map((id) => id.toLowerCase())
                            );
                            const sakshamSet = new Set(
                              dbCheck.sakshamMatchedIds.map((id) => id.toLowerCase())
                            );
                            const suboorRecs: MappedCaseRecord[] = [];
                            const sakshamRecs: MappedCaseRecord[] = [];

                            for (const r of mappedResult.records) {
                              const k = r.appId.trim().toLowerCase();
                              const inSuboor = suboorSet.has(k);
                              const inSaksham = sakshamSet.has(k);
                              if (inSuboor) suboorRecs.push(r);
                              if (inSaksham) sakshamRecs.push(r);
                              if (!inSuboor && !inSaksham && mergeMode === 'merge_append') {
                                if (selectedOfficer === 'saksham') sakshamRecs.push(r);
                                else suboorRecs.push(r);
                              }
                            }

                            if (suboorRecs.length === 0 && sakshamRecs.length === 0) {
                              setFeedback({
                                type: 'err',
                                msg: 'No matching File Numbers found in either IAS officer database. Verify your "Application / File ID" column mapping or switch Import Mode to "Update Existing & Append New Records".',
                              });
                              return;
                            }

                            const parts: string[] = [];
                            for (const target of [
                              { officer: 'suboor' as const, recs: suboorRecs },
                              { officer: 'saksham' as const, recs: sakshamRecs },
                            ]) {
                              if (target.recs.length === 0) continue;
                              const meta = summarizePartition(target.recs);
                              const res = await apiClient.commitExcelImport(token, {
                                iasOfficer: target.officer,
                                applicantCategory: selectedCategory,
                                fileName: workbook!.fileName,
                                sheetName: activeSheet.name,
                                totalRows: meta.total,
                                attendedCount: meta.att,
                                absentCount: meta.abs,
                                stageCounts: meta.sCounts,
                                mappingSummary: `${mappingSummary}${workflowTag}`,
                                gpBreakdownSummary: gpSummary,
                                syncAppliedToPipeline: syncToPipeline,
                                syncStagesFromExcel: syncToPipeline && syncStagesFromExcel,
                                markUploadedFilesDone: isUploadedDone,
                                ...(minTargetStage ? { minTargetStage } : {}),
                                workflowMode,
                                onlyUpdateRelevantColumns: true,
                                archiveRecords,
                                mergeMode,
                                activeUnit,
                                records: archiveRecords ? target.recs : [],
                              });
                              parts.push(
                                `${IAS_BASELINES[target.officer].shortName}: Updated ${res.summary.updatedCount.toLocaleString('en-IN')}${
                                  res.summary.addedCount > 0
                                    ? `, Added ${res.summary.addedCount.toLocaleString('en-IN')}`
                                    : ''
                                } (Total ${res.summary.totalOfficerRecords.toLocaleString('en-IN')})`
                              );
                            }

                            await onDataChanged();
                            setFeedback({
                              type: 'ok',
                              msg: `${workflowLabel} across database (${parts.join(' · ')})${dupNote}${
                                dbCheck.unmatchedCount > 0 && mergeMode === 'update_existing_only'
                                  ? ` · Skipped ${dbCheck.unmatchedCount.toLocaleString('en-IN')} unmatched IDs`
                                  : ''
                              }.`,
                            });
                          } else {
                            const res = await apiClient.commitExcelImport(token, {
                              iasOfficer: selectedOfficer,
                              applicantCategory: selectedCategory,
                              fileName: workbook!.fileName,
                              sheetName: activeSheet.name,
                              totalRows: mappedResult.stats.totalRows,
                              attendedCount: mappedResult.stats.attendedCount,
                              absentCount: mappedResult.stats.absentCount,
                              stageCounts: mappedResult.stats.stageCounts,
                              mappingSummary: `${mappingSummary}${workflowTag}`,
                              gpBreakdownSummary: gpSummary,
                              syncAppliedToPipeline: syncToPipeline,
                              syncStagesFromExcel: syncToPipeline && syncStagesFromExcel,
                              markUploadedFilesDone: isUploadedDone,
                              ...(minTargetStage ? { minTargetStage } : {}),
                              workflowMode,
                              onlyUpdateRelevantColumns: true,
                              archiveRecords,
                              mergeMode,
                              activeUnit,
                              records: archiveRecords ? mappedResult.records : [],
                            });
                            await onDataChanged();
                            setFeedback({
                              type: 'ok',
                              msg:
                                mergeMode === 'replace_officer'
                                  ? `Replaced Excel data for ${baseline.fullName} (${selectedCatLabel}): Removed previous Excel records and inserted ${res.summary.totalOfficerRecords.toLocaleString('en-IN')} unique records${dupNote}. Daily Increment & all reports updated live.`
                                  : `${workflowLabel} for ${baseline.fullName}: Updated ${res.summary.updatedCount.toLocaleString('en-IN')} existing · Added ${res.summary.addedCount.toLocaleString('en-IN')} new · Preserved ${res.summary.preservedCount.toLocaleString('en-IN')} prior records (Total stored: ${res.summary.totalOfficerRecords.toLocaleString('en-IN')})${dupNote}.`,
                            });
                          }
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            msg: err instanceof Error ? err.message : 'Excel commit failed.',
                          });
                        } finally {
                          setCommitting(false);
                        }
                      }}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      <Database className="w-4 h-4" />
                      {committing
                        ? mergeMode === 'replace_officer'
                          ? 'Replacing Excel Dataset...'
                          : workflowMode === 'citizenship_granted_cases'
                          ? 'Syncing Citizenship Granted Cases...'
                          : workflowMode === 'forwarded_dm_cases'
                          ? 'Syncing Forwarded to DM Cases...'
                          : workflowMode === 'sib_sp_dcp_check'
                          ? 'Checking SIB & SP/DCP Reports & Updating Stages...'
                          : workflowMode === 'sib_report_old_sep2026'
                          ? 'Syncing Old SIB Cases (≤ Sep 2026)...'
                          : workflowMode === 'sib_report_new'
                          ? 'Syncing SIB Report Cases...'
                          : workflowMode === 'sp_dcp_report_cases'
                          ? 'Syncing SP/DCP Report Cases...'
                          : workflowMode === 'uploaded_files_done'
                          ? 'Syncing Uploaded Files to Database...'
                          : 'Merging Dataset...'
                        : mergeMode === 'replace_officer'
                        ? 'Remove Old & Insert Fresh Excel'
                        : workflowMode === 'citizenship_granted_cases'
                        ? 'Check DB & Mark Attended + Citizenship Granted'
                        : workflowMode === 'forwarded_dm_cases'
                        ? 'Check DB & Mark Attended + Forwarded to DM'
                        : workflowMode === 'sib_sp_dcp_check'
                        ? 'Verify SIB & SP/DCP Reports & Forward Eligible to Screening'
                        : workflowMode === 'sib_report_old_sep2026'
                        ? 'Check DB & Forward Old SIB Cases (≤ Sep 2026) to Screening'
                        : workflowMode === 'sib_report_new'
                        ? 'Check DB & Mark 04A. SIB Report Received'
                        : workflowMode === 'sp_dcp_report_cases'
                        ? 'Check DB & Mark 04B. SP/DCP Report Received'
                        : workflowMode === 'uploaded_files_done'
                        ? 'Check DB & Mark Attended + Scanned/Uploaded/Forwarded SIB'
                        : mergeMode === 'update_existing_only'
                        ? 'Update Relevant Columns for Existing File Nos'
                        : 'Merge & Update Mapped Dataset'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Mapped Preview Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Mapped Data Preview (Showing first 12 of{' '}
                    {mappedResult.records.length.toLocaleString('en-IN')} rows)
                  </h3>
                  <span className="text-xs text-slate-500">
                    GP / Wards detected: {mappedResult.stats.gpBreakdown.length}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                        <th className="text-left py-2.5 px-4">Application ID</th>
                        <th className="text-left py-2.5 px-4">Applicant Name</th>
                        <th className="text-left py-2.5 px-4">Address of the Applicant</th>
                        <th className="text-left py-2.5 px-4">Mobile No</th>
                        <th className="text-left py-2.5 px-4">Category</th>
                        <th className="text-left py-2.5 px-4">Attendance</th>
                        <th className="text-left py-2.5 px-4">Mapped Stage</th>
                        <th className="text-left py-2.5 px-4">Derived Case Status</th>
                        <th className="text-left py-2.5 px-4">Hearing Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {mappedResult.records.slice(0, 12).map((rec, i) => {
                        const addrText = formatApplicantAddress(rec);
                        const hasCat = Boolean(rec.category) || rec.attendance === 'Absent';
                        const effCat = hasCat
                          ? normalizeApplicantCategory(rec.category, rec.attendance)
                          : undefined;
                        const derived = deriveCaseVerificationStatus(rec);
                        return (
                        <tr key={`${rec.appId}_${i}`} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4 font-mono text-slate-900">{rec.appId}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                            {rec.name || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-[11px] text-slate-600 max-w-xs leading-snug">
                            {addrText || '—'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                            {rec.mobileNo || '—'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${getCategoryToneClass(effCat)}`}
                            >
                              {effCat ? formatApplicantCategoryLabel(effCat) : 'No Category'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-medium">
                            <span
                              className={
                                rec.attendance === 'Attended'
                                  ? 'text-emerald-700'
                                  : rec.attendance === 'Absent'
                                  ? 'text-slate-500'
                                  : 'text-amber-700'
                              }
                            >
                              {rec.attendance}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-slate-800">
                            {formatStageLabel(rec.stage)}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="space-y-1">
                              <span
                                className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${getDerivedStatusBadgeClass(derived)}`}
                              >
                                {derived.shortLabel}
                              </span>
                              {(derived.hasSibReport ||
                                derived.hasSpDcpReport ||
                                derived.isOldCase ||
                                rec.sibReceivedDate ||
                                rec.spDcpReceivedDate) && (
                                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                  {derived.hasSibReport && (
                                    <span className="px-1.5 py-0.2 rounded bg-teal-100 text-teal-900 font-semibold">
                                      SIB
                                    </span>
                                  )}
                                  {derived.hasSpDcpReport && (
                                    <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-900 font-semibold">
                                      SP/DCP
                                    </span>
                                  )}
                                  {derived.isOldCase && (
                                    <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-900 font-semibold">
                                      &le; Sep 26
                                    </span>
                                  )}
                                  {rec.sibReceivedDate && (
                                    <span className="font-mono text-slate-500">
                                      SIB:{rec.sibReceivedDate}
                                    </span>
                                  )}
                                  {rec.spDcpReceivedDate && (
                                    <span className="font-mono text-indigo-600">
                                      SP:{rec.spDcpReceivedDate}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600">
                            {rec.hearingDate || '—'}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* Historical Excel Import Audit Log */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Excel Integration Audit History
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                All Excel datasets mapped and committed to desk {DESK_ID}
              </p>
            </div>
            {excelImports.length === 0 ? (
              <div className="py-10 px-6 text-center text-xs text-slate-500">
                <FileSpreadsheet className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                No Excel datasets have been committed yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                      <th className="text-left py-3 px-5">Workbook & Sheet</th>
                      <th className="text-left py-3 px-4">IAS Officer</th>
                      <th className="text-left py-3 px-4">Category</th>
                      <th className="text-right py-3 px-4">Total Rows</th>
                      <th className="text-right py-3 px-4">Attended</th>
                      <th className="text-left py-3 px-4">Merge Outcome</th>
                      <th className="text-left py-3 px-4">Pipeline Sync</th>
                      <th className="text-left py-3 px-5">Imported By</th>
                      {canEdit && <th className="text-right py-3 px-5">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {excelImports.map((imp, idx) => {
                      const impCat = imp.applicantCategory;
                      return (
                      <tr key={imp.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">{imp.fileName}</div>
                          <div className="text-slate-500">Sheet: {imp.sheetName}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-800">
                          {IAS_BASELINES[imp.iasOfficer].fullName}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${getCategoryToneClass(impCat)}`}
                          >
                            {impCat ? formatApplicantCategoryLabel(impCat) : 'No Category'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                          {imp.totalRows.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {imp.attendedCount.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          {imp.mergeMode ? (
                            <div>
                              <div>
                                Upd {(imp.updatedRecordCount ?? 0).toLocaleString('en-IN')} · Add{' '}
                                {(imp.addedRecordCount ?? 0).toLocaleString('en-IN')}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Kept {(imp.preservedRecordCount ?? 0).toLocaleString('en-IN')} ·{' '}
                                {imp.mergeMode === 'update_existing_only'
                                  ? 'Existing Only'
                                  : imp.mergeMode === 'replace_officer'
                                  ? 'Replace Fresh'
                                  : 'Merge + Append'}
                              </div>
                            </div>
                          ) : (
                            <span>
                              {imp.archivedRecordCount.toLocaleString('en-IN')} archived
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {imp.syncAppliedToPipeline ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Merged Live
                            </span>
                          ) : (
                            <span className="text-slate-500">Audit Only</span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-slate-600">
                          <div>{imp.importedByName}</div>
                          {imp.createdAtIso && (
                            <div className="text-[11px] text-slate-400">
                              {formatExactTimestamp(imp.createdAtIso)}
                            </div>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-3 px-5 text-right whitespace-nowrap">
                            {idx === 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowDeleteLastPanel(true);
                                  setShowClearPanel(false);
                                  setDeleteLastResetLegacyPipeline(false);
                                  setFeedback(null);
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Delete Last
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Prior Merge</span>
                            )}
                          </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : effectiveTab === 'registry' ? (
        /* Searchable Case Registry Tab */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={regSearch}
                onChange={(e) => setRegSearch(e.target.value)}
                placeholder="Search Application ID, applicant name, address, mobile no, or GP / Ward..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={regOfficer}
                onChange={(e) => setRegOfficer(e.target.value as 'all' | IasOfficerKey)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Both IAS Officers</option>
                <option value="suboor">Mohd Suboor Khan, IAS</option>
                <option value="saksham">Saksham Bhatia, IAS</option>
              </select>

              <select
                value={regCategory}
                onChange={(e) => setRegCategory(e.target.value as 'all' | ExcelUploadCategoryChoice)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Categories</option>
                <option value="none">No Category</option>
                {APPLICANT_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>

              <select
                value={regAttendance}
                onChange={(e) =>
                  setRegAttendance(e.target.value as 'all' | 'Attended' | 'Absent' | 'Unknown')
                }
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Attendance</option>
                <option value="Attended">Attended</option>
                <option value="Absent">Absent</option>
                <option value="Unknown">Unknown</option>
              </select>

              <select
                value={regStage}
                onChange={(e) =>
                  setRegStage(e.target.value as typeof regStage)
                }
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Stages &amp; Reports</option>
                <option value="pending_upload_forward">
                  Not Uploaded &amp; Forwarded (Pending)
                </option>
                <option value="uploaded_and_forwarded">
                  Uploaded &amp; Forwarded to SIB+
                </option>
                <option value="sib_report_received">04A. SIB Report Received</option>
                <option value="sp_dcp_report_received">04B. SP/DCP Report Received</option>
                <option value="sib_old_sep2026">Old Cases (&le; Sep 2026)</option>
                <option value="sib_both_complete">New Cases (Both SIB + SP/DCP)</option>
                <option value="sib_cleared_next_stage">Cleared for Next Stage</option>
                <option value="sib_ready_next_stage">Ready for Next Stage (Screening)</option>
                <option value="sib_pending_sp_dcp">Pending SP/DCP Report</option>
                <option value="sib_pending_sib">Pending SIB Report</option>
                <option value="pending_forward_dm">
                  Pending to Forward to DM (Excl. Fwd &amp; Granted)
                </option>
                <option value="forwarded_dm_all">
                  All Already Forwarded to DM (incl. Granted)
                </option>
                <option value="not_yet_forwarded_dm">
                  All Remaining Not Forwarded to DM
                </option>
                <option value="on_hold">
                  On Hold Applicants (Blocked from DM · {dmForwardRegSummary.onHoldCount.toLocaleString('en-IN')})
                </option>
                {PIPELINE_STAGES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.order}. {st.label}
                  </option>
                ))}
                <option value="unassigned">Unassigned</option>
              </select>

              <button
                type="button"
                disabled={registryLoading}
                onClick={() => void loadRegistry()}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                {registryLoading ? 'Loading...' : 'Refresh'}
              </button>

              <button
                type="button"
                disabled={registryExporting || registryMatchedCount === 0}
                onClick={() => void handleDownloadRegistryXlsx()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {registryExporting ? 'Exporting...' : 'Download XLSX'}
              </button>
            </div>
          </div>

          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600 mr-1">
              Download Excel by Stage ({regOfficer === 'all' ? 'Combined' : regOfficer === 'suboor' ? 'Suboor' : 'Saksham'}):
            </span>
            {(
              [
                { key: 'scanning' as StageExportKey, label: '01. Scanning' },
                { key: 'uploading' as StageExportKey, label: '02. Uploading' },
                { key: 'forwarded_sib' as StageExportKey, label: '03. Fwd SIB' },
                { key: 'sib_investigated' as StageExportKey, label: '04. SIB/SP-DCP' },
                { key: 'sib_report_received' as StageExportKey, label: '04A. SIB Report' },
                { key: 'sp_dcp_report_received' as StageExportKey, label: '04B. SP/DCP' },
                { key: 'screening' as StageExportKey, label: '05. Screening' },
                { key: 'pending_forward_dm' as StageExportKey, label: 'Pending Fwd DM', highlight: true },
                {
                  key: 'on_hold' as StageExportKey,
                  label: `On Hold (${dmForwardRegSummary.onHoldCount.toLocaleString('en-IN')})`,
                  warn: true,
                },
                { key: 'forwarded_dm' as StageExportKey, label: '06. Fwd DM (Not Granted)' },
                { key: 'forwarded_dm_all' as StageExportKey, label: 'All Fwd DM (incl. Granted)' },
                { key: 'citizenship_granted' as StageExportKey, label: '07. Granted' },
              ] as { key: StageExportKey; label: string; highlight?: boolean; warn?: boolean }[]
            ).map((btn) => (
              <button
                key={btn.key}
                type="button"
                disabled={stageExportingKey !== null}
                onClick={() => void handleDownloadSingleStageXlsx(btn.key)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap disabled:opacity-50 ${
                  btn.highlight
                    ? 'font-semibold text-white bg-indigo-700 border border-indigo-700 hover:bg-indigo-800'
                    : btn.warn
                    ? 'font-semibold text-rose-800 bg-rose-50 border border-rose-300 hover:bg-rose-100'
                    : 'font-medium text-emerald-800 bg-white border border-emerald-200 hover:bg-emerald-50'
                }`}
              >
                <Download className="w-3 h-3" />
                {stageExportingKey === btn.key ? '...' : btn.label}
              </button>
            ))}
            <button
              type="button"
              disabled={stageExportingKey !== null}
              onClick={() => void handleDownloadAllStagesWorkbook()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-50 ml-auto"
            >
              <FileSpreadsheet className="w-3 h-3" />
              {stageExportingKey === 'all_stages' ? 'Preparing...' : 'All Stages (.xlsx)'}
            </button>
            {canEdit && dmForwardRegSummary.pendingForwardToDm > 0 && (
              <button
                type="button"
                disabled={bulkDmBusy}
                onClick={() => setShowBulkDmBar((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Send className="w-3 h-3" />
                Mark Pending &rarr; DM ({dmForwardRegSummary.pendingForwardToDm.toLocaleString('en-IN')})
              </button>
            )}
          </div>

          {canEdit && showBulkDmBar && dmForwardRegSummary.pendingForwardToDm > 0 && (
            <div className="px-4 py-3 border-b border-emerald-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="text-emerald-950">
                <strong>
                  Mark {dmForwardRegSummary.pendingForwardToDm.toLocaleString('en-IN')} pending case
                  {dmForwardRegSummary.pendingForwardToDm === 1 ? '' : 's'} as Forwarded to DM
                </strong>{' '}
                (excludes {dmForwardRegSummary.forwardedDmNotGranted.toLocaleString('en-IN')} already
                forwarded &amp; {dmForwardRegSummary.citizenshipGranted.toLocaleString('en-IN')}{' '}
                granted).
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={60}
                  value={bulkDmMemo}
                  onChange={(e) => setBulkDmMemo(e.target.value)}
                  placeholder="Optional Memo No"
                  className="px-2.5 py-1 text-xs bg-white border border-emerald-300 rounded"
                />
                <button
                  type="button"
                  disabled={bulkDmBusy}
                  onClick={() => void handleBulkMarkDmFromRegistry()}
                  className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Check className="w-3 h-3" />
                  {bulkDmBusy ? 'Updating...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBulkDmBar(false)}
                  className="px-2 py-1 text-xs text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {isAdmin && editingRecord && (
            <div className="p-5 bg-blue-50/40 border-b-2 border-[#1E3A8A] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Admin Modify Case Record — {editingRecord.appId} (
                    {IAS_BASELINES[editingRecord.iasOfficer].shortName})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Application ID and Hearing Date (
                    <span className="font-mono">{editingRecord.hearingDate || 'N/A'}</span>) are
                    locked to protect historical integrity.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canEdit && editingRecord.stage !== 'citizenship_granted' && (
                    <button
                      type="button"
                      onClick={() => openHoldPanel(editingRecord)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border ${
                        editingRecord.isOnHold
                          ? 'text-emerald-800 bg-emerald-50 border-emerald-300 hover:bg-emerald-100'
                          : 'text-rose-800 bg-rose-50 border-rose-300 hover:bg-rose-100'
                      }`}
                    >
                      {editingRecord.isOnHold ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          Unhold Applicant
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          Hold Applicant
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingRecord(null)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
              {editingRecord.isOnHold && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-950 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>ON HOLD (Blocked from DM):</strong> {editingRecord.holdReason || '—'}
                    {editingRecord.holdInstruction ? ` · Instruction: ${editingRecord.holdInstruction}` : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => openHoldPanel(editingRecord)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800"
                  >
                    <PlayCircle className="w-3 h-3" />
                    Unhold Now
                  </button>
                </div>
              )}
              <form
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingRecord(true);
                  setFeedback(null);
                  try {
                    await apiClient.updateCaseRecord(token, {
                      iasOfficer: editingRecord.iasOfficer,
                      appId: editingRecord.appId,
                      name: editRecName.trim(),
                      address: editRecAddress.trim(),
                      mobileNo: editRecMobileNo.trim(),
                      gp: editRecGp.trim(),
                      attendance: editRecAttendance,
                      category: editRecCategory,
                      stage: editRecStage,
                      sibReport: editRecSibReport,
                      spDcpReport: editRecSpDcpReport,
                      sibReceivedDate: editRecSibReceivedDate.trim(),
                      spDcpReceivedDate: editRecSpDcpReceivedDate.trim(),
                      sibReportCategory: editRecSibReportCategory,
                      remarks: editRecRemarks.trim(),
                    });
                    const savedId = editingRecord.appId;
                    setEditingRecord(null);
                    await loadRegistry();
                    await onDataChanged();
                    setFeedback({
                      type: 'ok',
                      msg: `Modified archived case record "${savedId}" (original hearing date preserved).`,
                    });
                  } catch (err) {
                    setFeedback({
                      type: 'err',
                      msg: err instanceof Error ? err.message : 'Unable to modify case record.',
                    });
                  } finally {
                    setSavingRecord(false);
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Applicant Name
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={editRecName}
                    onChange={(e) => setEditRecName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    value={editRecMobileNo}
                    onChange={(e) => setEditRecMobileNo(e.target.value)}
                    placeholder="10-digit mobile no"
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Applicant Category
                  </label>
                  <select
                    value={editRecCategory}
                    onChange={(e) => setEditRecCategory(e.target.value as ApplicantCategory)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {APPLICANT_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Attendance
                  </label>
                  <select
                    value={editRecAttendance}
                    onChange={(e) => {
                      const nextAtt = e.target.value as 'Attended' | 'Absent' | 'Unknown';
                      setEditRecAttendance(nextAtt);
                      setEditRecCategory((prevCat) => normalizeApplicantCategory(prevCat, nextAtt));
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Attended">Attended</option>
                    <option value="Absent">Absent</option>
                    <option value="Unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Stage</label>
                  <select
                    value={editRecStage}
                    onChange={(e) =>
                      setEditRecStage(e.target.value as PipelineStageKey | 'unassigned')
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="unassigned">Unassigned</option>
                    {PIPELINE_STAGES.map((st) => {
                      const blockedByHold =
                        Boolean(editingRecord.isOnHold) &&
                        (st.key === 'forwarded_dm' || st.key === 'citizenship_granted') &&
                        editingRecord.stage !== st.key;
                      return (
                        <option key={st.key} value={st.key} disabled={blockedByHold}>
                          {st.order}. {st.label}
                          {blockedByHold ? ' (Locked — On Hold)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <button
                    type="submit"
                    disabled={savingRecord}
                    className="w-full py-1.5 px-3 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172E6E] inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingRecord ? 'Saving...' : 'Save Record'}
                  </button>
                </div>
                <div className="sm:col-span-2 lg:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Address of the Applicant
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={editRecAddress}
                    onChange={(e) => setEditRecAddress(e.target.value)}
                    placeholder="Village / Ward / P.O. / Full Address"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div className="sm:col-span-1 lg:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    GP / Ward
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={editRecGp}
                    onChange={(e) => setEditRecGp(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div className="sm:col-span-1 lg:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Remarks
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={editRecRemarks}
                    onChange={(e) => setEditRecRemarks(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-blue-200/80">
                  <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editRecSibReport}
                      onChange={(e) => setEditRecSibReport(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="font-medium">04A. SIB Report Received</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editRecSpDcpReport}
                      onChange={(e) => setEditRecSpDcpReport(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="font-medium">04B. SP/DCP Report Received</span>
                  </label>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      SIB Case Category
                    </label>
                    <select
                      value={editRecSibReportCategory}
                      onChange={(e) =>
                        setEditRecSibReportCategory(e.target.value as SibReportCaseCategory)
                      }
                      className="w-full px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="both_required">New Case (SIB + SP/DCP Req.)</option>
                      <option value="old_sep_2026">Old Case (&le; Sep 2026 · SIB Only)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      SIB Received Date
                    </label>
                    <input
                      type="text"
                      maxLength={30}
                      value={editRecSibReceivedDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditRecSibReceivedDate(val);
                        if (val.trim()) setEditRecSibReport(true);
                      }}
                      placeholder="YYYY-MM-DD"
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      SP/DCP Received Date
                    </label>
                    <input
                      type="text"
                      maxLength={30}
                      value={editRecSpDcpReceivedDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditRecSpDcpReceivedDate(val);
                        if (val.trim()) setEditRecSpDcpReport(true);
                      }}
                      placeholder="YYYY-MM-DD"
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                </div>
              </form>
            </div>
          )}

          {registryLoading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Searching archived IAS case records...
            </div>
          ) : registryRecords.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-medium text-slate-700">No matching case records found</p>
              <p className="text-xs text-slate-500 mt-1">
                {archivedRecordTotal === 0
                  ? 'Upload an IAS Excel file in the Upload & Column Mapper tab with "Merge mapped rows into Case Registry" enabled.'
                  : 'Try adjusting your search keywords or filters.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="px-5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Showing {registryRecords.length} of {registryMatchedCount.toLocaleString('en-IN')}{' '}
                  matching records ({archivedRecordTotal.toLocaleString('en-IN')} archived rows total)
                </span>
                {allowQuickUpdate && (
                  <span className="text-[11px] text-slate-600">
                    Marking a Rescheduled Normal Applicant as Attended moves them into Normal Applicant (Present)
                  </span>
                )}
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="text-left py-2.5 px-4">Application ID</th>
                    <th className="text-left py-2.5 px-4">Applicant Name</th>
                    <th className="text-left py-2.5 px-4">Address of the Applicant</th>
                    <th className="text-left py-2.5 px-4">Mobile No</th>
                    <th className="text-left py-2.5 px-4">IAS Officer</th>
                    <th className="text-left py-2.5 px-4">Category</th>
                    <th className="text-left py-2.5 px-4">Attendance</th>
                    <th className="text-left py-2.5 px-4">Pipeline Stage</th>
                    <th className="text-left py-2.5 px-4">Derived Case Status</th>
                    {(canEdit || isAdmin) && <th className="text-right py-2.5 px-4">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {registryRecords.map((rec, idx) => {
                    const rowKey = `${rec.iasOfficer}::${rec.appId}`;
                    const isRowBusy = quickBusyKey === rowKey;
                    const addrText = formatApplicantAddress(rec);
                    const hasCat = Boolean(rec.category) || rec.attendance === 'Absent';
                    const effCat = hasCat
                      ? normalizeApplicantCategory(rec.category, rec.attendance)
                      : undefined;
                    const derived = deriveCaseVerificationStatus(rec);
                    const isHigherStage =
                      rec.stage === 'sib_investigated' ||
                      rec.stage === 'screening' ||
                      rec.stage === 'forwarded_dm' ||
                      rec.stage === 'citizenship_granted';

                    return (
                      <tr
                        key={`${rec.appId}_${idx}`}
                        className={
                          rec.isOnHold
                            ? 'bg-rose-50/50 hover:bg-rose-50/80'
                            : editingRecord?.appId === rec.appId &&
                              editingRecord?.iasOfficer === rec.iasOfficer
                            ? 'bg-blue-50/60'
                            : 'hover:bg-slate-50/60'
                        }
                      >
                        <td className="py-2.5 px-4 font-mono text-slate-900 whitespace-nowrap align-top">
                          <div>{rec.appId}</div>
                          {rec.isOnHold && (
                            <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold text-rose-900 bg-rose-100 border border-rose-300 rounded">
                              <PauseCircle className="w-2.5 h-2.5" />
                              ON HOLD
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap align-top">
                          {rec.name || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-slate-600 max-w-xs leading-snug align-top">
                          {addrText || <span className="text-slate-400">—</span>}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap align-top">
                          {rec.mobileNo || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap align-top">
                          {IAS_BASELINES[rec.iasOfficer].fullName}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          {allowQuickUpdate ? (
                            <select
                              aria-label={`Category for ${rec.appId}`}
                              disabled={isRowBusy}
                              value={effCat ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (!val) return;
                                void handleQuickCaseUpdate(rec, {
                                  category: val as ApplicantCategory,
                                });
                              }}
                              className={`px-2 py-1 text-[11px] font-semibold rounded border cursor-pointer disabled:opacity-50 ${getCategoryToneClass(effCat)}`}
                            >
                              {!effCat && (
                                <option value="" className="bg-white text-slate-700">
                                  No Category
                                </option>
                              )}
                              {APPLICANT_CATEGORIES.map((cat) => (
                                <option key={cat.id} value={cat.id} className="bg-white text-slate-900">
                                  {cat.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${getCategoryToneClass(effCat)}`}
                            >
                              {effCat ? formatApplicantCategoryLabel(effCat) : 'No Category'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          {allowQuickUpdate ? (
                            <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 gap-0.5">
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() =>
                                  void handleQuickCaseUpdate(rec, { attendance: 'Attended' })
                                }
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors disabled:opacity-50 ${
                                  rec.attendance === 'Attended'
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-white hover:text-emerald-700'
                                }`}
                              >
                                Attended
                              </button>
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() =>
                                  void handleQuickCaseUpdate(rec, { attendance: 'Absent' })
                                }
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors disabled:opacity-50 ${
                                  rec.attendance === 'Absent'
                                    ? 'bg-rose-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-white hover:text-rose-700'
                                }`}
                              >
                                Absent
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`font-medium ${
                                rec.attendance === 'Attended'
                                  ? 'text-emerald-700'
                                  : rec.attendance === 'Absent'
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {rec.attendance}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          {allowQuickUpdate && !isHigherStage ? (
                            <select
                              aria-label={`Stage for ${rec.appId}`}
                              disabled={isRowBusy}
                              value={rec.stage}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === 'scanning' || val === 'uploading' || val === 'forwarded_sib') {
                                  void handleQuickCaseUpdate(rec, { stage: val });
                                }
                              }}
                              className={`px-2 py-1 text-[11px] font-semibold rounded border cursor-pointer disabled:opacity-50 ${
                                rec.stage === 'forwarded_sib'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : rec.stage === 'uploading'
                                  ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                                  : rec.stage === 'scanning'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {rec.stage === 'unassigned' && (
                                <option value="unassigned" disabled>
                                  Not Assigned
                                </option>
                              )}
                              <option value="scanning">1. Scanning</option>
                              <option value="uploading">2. Uploading</option>
                              <option value="forwarded_sib">
                                3. Scanned, Uploaded &amp; Forwarded to SIB
                              </option>
                            </select>
                          ) : (
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${
                                rec.stage === 'citizenship_granted'
                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                  : rec.stage === 'forwarded_sib' || isHigherStage
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : rec.stage === 'uploading'
                                  ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                                  : rec.stage === 'scanning'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {formatStageLabel(rec.stage)}
                            </span>
                          )}
                          {canEdit &&
                            !rec.isOnHold &&
                            rec.stage !== 'forwarded_dm' &&
                            rec.stage !== 'citizenship_granted' &&
                            (rec.stage === 'screening' || derived.isReadyForNextStage) && (
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() =>
                                  void handleQuickCaseUpdate(rec, { stage: 'forwarded_dm' })
                                }
                                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-white bg-indigo-700 rounded hover:bg-indigo-800 transition-colors disabled:opacity-50"
                              >
                                <Send className="w-2.5 h-2.5" />
                                Mark &rarr; Fwd DM
                              </button>
                            )}
                          {rec.isOnHold && (
                            <div className="mt-1 text-[10px] font-semibold text-rose-800">
                              Blocked from DM Forward
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 align-top">
                          <div className="space-y-1">
                            {rec.isOnHold ? (
                              <div className="space-y-1 max-w-[230px]">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded border bg-rose-100 text-rose-900 border-rose-300">
                                  <PauseCircle className="w-3 h-3" />
                                  ON HOLD — Blocked
                                </span>
                                {rec.holdReason && (
                                  <p className="text-[10px] text-rose-950 leading-snug">
                                    <strong>Reason:</strong> {rec.holdReason}
                                  </p>
                                )}
                                {rec.holdInstruction && (
                                  <p className="text-[10px] text-slate-700 leading-snug">
                                    <strong>Instruction:</strong> {rec.holdInstruction}
                                  </p>
                                )}
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => openHoldPanel(rec)}
                                    className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded hover:bg-emerald-100"
                                  >
                                    <PlayCircle className="w-2.5 h-2.5" />
                                    Unhold
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span
                                className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap ${getDerivedStatusBadgeClass(derived)}`}
                              >
                                {derived.shortLabel}
                              </span>
                            )}
                            {(derived.hasSibReport ||
                              derived.hasSpDcpReport ||
                              derived.isOldCase ||
                              rec.sibReceivedDate ||
                              rec.spDcpReceivedDate) && (
                              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                {derived.hasSibReport && (
                                  <span className="px-1.5 py-0.2 rounded bg-teal-100 text-teal-900 font-semibold">
                                    SIB
                                  </span>
                                )}
                                {derived.hasSpDcpReport && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-900 font-semibold">
                                    SP/DCP
                                  </span>
                                )}
                                {derived.isOldCase && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-900 font-semibold">
                                    &le; Sep 26
                                  </span>
                                )}
                                {rec.sibReceivedDate && (
                                  <span className="font-mono text-slate-500">
                                    SIB:{rec.sibReceivedDate}
                                  </span>
                                )}
                                {rec.spDcpReceivedDate && (
                                  <span className="font-mono text-indigo-600">
                                    SP:{rec.spDcpReceivedDate}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        {(canEdit || isAdmin) && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap align-top">
                            <div className="inline-flex flex-col items-end gap-1">
                              {canEdit && rec.stage !== 'citizenship_granted' && (
                                <button
                                  type="button"
                                  onClick={() => openHoldPanel(rec)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border transition-colors ${
                                    rec.isOnHold
                                      ? 'text-emerald-800 bg-emerald-50 border-emerald-300 hover:bg-emerald-100'
                                      : 'text-rose-800 bg-rose-50 border-rose-300 hover:bg-rose-100'
                                  }`}
                                >
                                  {rec.isOnHold ? (
                                    <>
                                      <PlayCircle className="w-3 h-3" />
                                      Unhold
                                    </>
                                  ) : (
                                    <>
                                      <PauseCircle className="w-3 h-3" />
                                      Hold
                                    </>
                                  )}
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => openRecordEditor(rec)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Modify
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Attended · Not Uploaded & Forwarded Identification Tab */
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500 block">
                Total Attended in Database
              </span>
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1 block">
                {pendingUploadData.totalAttendedInDb.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4">
              <span className="text-xs font-medium text-emerald-800 block">
                Uploaded &amp; Forwarded (Done)
              </span>
              <span className="text-2xl font-mono font-bold tabular-nums text-emerald-900 mt-1 block">
                {pendingUploadData.uploadedForwardedCount.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="bg-amber-50/80 border-2 border-amber-300 rounded-xl p-4">
              <span className="text-xs font-semibold text-amber-900 block">
                Attended · Not Uploaded &amp; Forwarded
              </span>
              <span className="text-2xl font-mono font-bold tabular-nums text-rose-700 mt-1 block">
                {pendingUploadData.pendingTotalCount.toLocaleString('en-IN')}
              </span>
              <span className="text-[11px] text-amber-900/80 block mt-0.5">
                Suboor: {pendingUploadData.suboorPendingCount.toLocaleString('en-IN')} · Saksham:{' '}
                {pendingUploadData.sakshamPendingCount.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs space-y-1">
              <span className="font-semibold text-slate-700 block">
                Pending Stage Breakdown
              </span>
              <div className="flex justify-between">
                <span className="text-slate-600">Not Assigned:</span>
                <span className="font-mono font-semibold text-slate-900">
                  {pendingUploadData.stageBreakdown.unassigned.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Scanning Only:</span>
                <span className="font-mono font-semibold text-blue-700">
                  {pendingUploadData.stageBreakdown.scanning.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Uploading Only:</span>
                <span className="font-mono font-semibold text-cyan-700">
                  {pendingUploadData.stageBreakdown.uploading.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pendingSearch}
                  onChange={(e) => setPendingSearch(e.target.value)}
                  placeholder="Search Application ID, Name, Address, Mobile, or GP..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={pendingOfficer}
                  onChange={(e) => setPendingOfficer(e.target.value as 'all' | IasOfficerKey)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">Both IAS Officers</option>
                  <option value="suboor">Mohd Suboor Khan, IAS</option>
                  <option value="saksham">Saksham Bhatia, IAS</option>
                </select>

                <select
                  value={pendingStage}
                  onChange={(e) =>
                    setPendingStage(
                      e.target.value as 'all' | 'unassigned' | 'scanning' | 'uploading'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">All Pending Stages</option>
                  <option value="unassigned">Not Assigned (Not Scanned)</option>
                  <option value="scanning">Scanning Only (Not Uploaded)</option>
                  <option value="uploading">Uploading Only (Not Forwarded)</option>
                </select>

                <select
                  value={pendingGp}
                  onChange={(e) => setPendingGp(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white max-w-[180px]"
                >
                  <option value="all">All GP / Wards</option>
                  {pendingUploadData.availableGps.map((gp) => (
                    <option key={gp} value={gp}>
                      {gp}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={pendingExporting || pendingUploadData.matchedCount === 0}
                  onClick={() => void handleDownloadPendingUploadXlsx()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {pendingExporting ? 'Exporting...' : 'Download Pending (.XLSX)'}
                </button>
              </div>
            </div>

            {pendingUploadData.records.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <p className="text-sm font-medium text-slate-700">
                  {pendingUploadData.totalAttendedInDb === 0
                    ? 'No Attended case records found in database yet'
                    : pendingUploadData.pendingTotalCount === 0
                    ? 'All Attended applicants have been Uploaded & Forwarded!'
                    : 'No pending Attended records match the selected filters'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {pendingUploadData.totalAttendedInDb === 0
                    ? 'Upload your IAS Master Excel first, then upload your Uploaded & Forwarded Beneficiary XLS to identify remaining Attended applications.'
                    : 'Try adjusting your search keywords or filters.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <div className="px-5 py-2 bg-amber-50/70 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                  <span>
                    Showing {pendingUploadData.records.length} of{' '}
                    <strong>{pendingUploadData.matchedCount.toLocaleString('en-IN')}</strong>{' '}
                    Attended applicants whose application is NOT yet Uploaded &amp; Forwarded
                    {(pendingUploadData.onHoldExcludedCount ?? 0) > 0 && (
                      <span className="ml-2 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900 bg-rose-100 border border-rose-300 rounded">
                        {(pendingUploadData.onHoldExcludedCount ?? 0).toLocaleString('en-IN')} on-hold excluded
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] text-amber-900">
                    Click &ldquo;Download Pending (.XLSX)&rdquo; to export all{' '}
                    {pendingUploadData.matchedCount.toLocaleString('en-IN')} rows.
                  </span>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                      <th className="text-left py-2.5 px-4">Application ID</th>
                      <th className="text-left py-2.5 px-4">Applicant Name</th>
                      <th className="text-left py-2.5 px-4">Address &amp; GP</th>
                      <th className="text-left py-2.5 px-4">Mobile No</th>
                      <th className="text-left py-2.5 px-4">IAS Officer</th>
                      <th className="text-left py-2.5 px-4">Category</th>
                      <th className="text-left py-2.5 px-4">Current Stage</th>
                      {allowQuickUpdate && (
                        <th className="text-right py-2.5 px-4">Quick Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pendingUploadData.records.map((rec, idx) => {
                      const rowKey = `${rec.iasOfficer}::${rec.appId}`;
                      const isRowBusy = quickBusyKey === rowKey;
                      const addrText = formatApplicantAddress(rec);
                      const hasCat = Boolean(rec.category);
                      const effCat = hasCat
                        ? normalizeApplicantCategory(rec.category, rec.attendance)
                        : undefined;
                      return (
                        <tr key={`${rowKey}_${idx}`} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4 font-mono text-slate-900 whitespace-nowrap align-top">
                            {rec.appId}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap align-top">
                            {rec.name || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-[11px] text-slate-600 max-w-xs leading-snug align-top">
                            {addrText || <span className="text-slate-400">—</span>}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap align-top">
                            {rec.mobileNo || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap align-top">
                            {IAS_BASELINES[rec.iasOfficer].shortName}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap align-top">
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${getCategoryToneClass(effCat)}`}
                            >
                              {effCat ? formatApplicantCategoryLabel(effCat) : 'No Category'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap align-top">
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${
                                rec.stage === 'uploading'
                                  ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                                  : rec.stage === 'scanning'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {formatStageLabel(rec.stage)}
                            </span>
                          </td>
                          {allowQuickUpdate && (
                            <td className="py-2.5 px-4 text-right whitespace-nowrap align-top">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => openHoldPanel(rec)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-800 bg-rose-50 border border-rose-300 rounded hover:bg-rose-100"
                                  >
                                    <PauseCircle className="w-3 h-3" />
                                    Hold
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() =>
                                    void handleQuickCaseUpdate(rec, {
                                      attendance: 'Attended',
                                      stage: 'forwarded_sib',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 disabled:opacity-50"
                                >
                                  <Check className="w-3 h-3" />
                                  {isRowBusy ? 'Saving...' : 'Mark Uploaded & Forwarded'}
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Centered Hold / Unhold Modal — always visible regardless of scroll position or active tab */}
      {canEdit && holdTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => {
            if (!holdSubmitting) setHoldTarget(null);
          }}
        >
          <div
            className="w-full max-w-lg bg-white rounded-xl border-2 border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${
                holdTarget.isOnHold
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div>
                <h3
                  className={`text-sm font-bold flex items-center gap-1.5 ${
                    holdTarget.isOnHold ? 'text-emerald-950' : 'text-rose-950'
                  }`}
                >
                  {holdTarget.isOnHold ? (
                    <>
                      <PlayCircle className="w-4 h-4 text-emerald-700" />
                      Unhold Applicant — {holdTarget.appId}
                    </>
                  ) : (
                    <>
                      <PauseCircle className="w-4 h-4 text-rose-700" />
                      Hold Applicant — {holdTarget.appId}
                    </>
                  )}
                </h3>
                <p className="text-xs text-slate-700 mt-0.5">
                  {holdTarget.name || 'Unnamed'} · {IAS_BASELINES[holdTarget.iasOfficer].shortName}
                </p>
              </div>
              <button
                type="button"
                disabled={holdSubmitting}
                onClick={() => setHoldTarget(null)}
                className="p-1 text-slate-600 hover:text-slate-900 rounded-md hover:bg-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleConfirmHoldToggle(e)} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                {holdTarget.isOnHold
                  ? 'Unholding will release the DM-forwarding block and restore this applicant to normal pipeline eligibility and pending download lists.'
                  : 'While ON HOLD, this applicant cannot be forwarded to DM under any circumstances (manual edit, bulk forward, or Excel upload) and will be excluded from all pending download lists.'}
              </p>

              {holdModalError && (
                <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                  {holdModalError}
                </div>
              )}

              {holdTarget.isOnHold ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3.5 text-xs space-y-1.5">
                  <p>
                    <strong className="text-rose-900">Hold Reason:</strong>{' '}
                    <span className="text-slate-900">{holdTarget.holdReason || '—'}</span>
                  </p>
                  <p>
                    <strong className="text-rose-900">Instruction:</strong>{' '}
                    <span className="text-slate-900">{holdTarget.holdInstruction || '—'}</span>
                  </p>
                  {holdTarget.heldByName && (
                    <p className="text-[11px] text-slate-500 pt-1 border-t border-rose-200/70">
                      Held by {holdTarget.heldByName}
                      {holdTarget.heldAtIso ? ` on ${formatExactTimestamp(holdTarget.heldAtIso)}` : ''}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Hold Reason <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      autoFocus
                      required
                      minLength={3}
                      maxLength={160}
                      value={holdReasonInput}
                      onChange={(e) => {
                        setHoldReasonInput(e.target.value);
                        if (holdModalError) setHoldModalError(null);
                      }}
                      placeholder="e.g., Document mismatch / Pending clarification"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">
                      Instruction (Required to Unhold) <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      required
                      minLength={3}
                      maxLength={240}
                      value={holdInstructionInput}
                      onChange={(e) => {
                        setHoldInstructionInput(e.target.value);
                        if (holdModalError) setHoldModalError(null);
                      }}
                      placeholder="e.g., Do not forward to DM until fresh verification memo is received"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-400 resize-none"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={holdSubmitting}
                  onClick={() => setHoldTarget(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={holdSubmitting}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-60 ${
                    holdTarget.isOnHold
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-rose-700 hover:bg-rose-800'
                  }`}
                >
                  {holdTarget.isOnHold ? (
                    <>
                      <PlayCircle className="w-3.5 h-3.5" />
                      {holdSubmitting ? 'Unholding...' : 'Confirm Unhold Applicant'}
                    </>
                  ) : (
                    <>
                      <PauseCircle className="w-3.5 h-3.5" />
                      {holdSubmitting ? 'Saving Hold...' : 'Confirm Place ON HOLD'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
