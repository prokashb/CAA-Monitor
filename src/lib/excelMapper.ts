import * as XLSX from 'xlsx';
import {
  DESK_ID,
  DISTRICT_NAME,
  IAS_BASELINES,
  OFFICE_NAME,
  PIPELINE_STAGES,
  PORTAL_TITLE,
  createEmptySibVerificationSummary,
  deriveCaseVerificationStatus,
  deriveDmForwardingStatusFromDesk,
  evaluateStageWithVerificationGate,
  formatApplicantCategoryLabel,
  formatOfficerName,
  formatReportDateDisplay,
  formatSavedTimestamp,
  formatStageLabel,
  getFilenameDateTimeStamp,
  isOnOrBeforeSep2026,
  normalizeApplicantCategory,
  parseFlexibleDateToIso,
  splitApplicantNameAndAddress,
  type ApplicantCategory,
  type DeoSchedule,
  type DeskState,
  type DispatchLot,
  type ExcelReconciliationSummary,
  type ExcelUploadCategoryChoice,
  type IasOfficerKey,
  type MappedCaseRecord,
  type PipelineStageKey,
  type ShiftHandover,
  type ShiftLog,
  type SibReportCaseCategory,
  type SibVerificationSummary,
} from '../types/caa';

export interface ParsedWorkbookSheet {
  name: string;
  headers: string[];
  rows: Record<string, unknown>[];
}

export interface ParsedWorkbook {
  fileName: string;
  sheets: ParsedWorkbookSheet[];
}

export interface ColumnMapping {
  appId: string;
  name: string;
  address: string;
  mobileNo: string;
  gp: string;
  hearingDate: string;
  attendance: string;
  category: string;
  stage: string;
  sibReport: string;
  spDcpReport: string;
  sibReceivedDate: string;
  spDcpReceivedDate: string;
  memoNo: string;
  remarks: string;
}

export type ExcelUploadWorkflowMode =
  | 'standard'
  | 'uploaded_files_done'
  | 'sib_sp_dcp_check'
  | 'sib_report_old_sep2026'
  | 'sib_report_new'
  | 'sp_dcp_report_cases'
  | 'forwarded_dm_cases'
  | 'citizenship_granted_cases';

export interface ExcelMappingStats {
  rawRowCount: number;
  totalRows: number;
  duplicateCount: number;
  duplicateAppIds: string[];
  attendedCount: number;
  absentCount: number;
  unknownAttendanceCount: number;
  categoryCounts: Record<ApplicantCategory, number>;
  uncategorizedCount: number;
  stageCounts: Record<PipelineStageKey, number>;
  unassignedStageCount: number;
  promotedToScreeningCount: number;
  blockedFromNextStageCount: number;
  sibStats: SibVerificationSummary;
  gpBreakdown: { gp: string; count: number; attended: number }[];
  uniqueStageRawValues: string[];
}

export async function parseExcelFile(file: File): Promise<ParsedWorkbook> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  const sheets: ParsedWorkbookSheet[] = workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    if (matrix.length === 0) {
      return { name: sheetName, headers: [], rows: [] };
    }

    // Find the first non-empty header row (handles title rows in govt spreadsheets)
    let headerIdx = 0;
    let bestScore = 0;
    for (let i = 0; i < Math.min(matrix.length, 8); i++) {
      const row = matrix[i] ?? [];
      const nonEmpty = row.filter((cell) => String(cell ?? '').trim().length > 0).length;
      if (nonEmpty > bestScore) {
        bestScore = nonEmpty;
        headerIdx = i;
      }
    }

    const rawHeaders = (matrix[headerIdx] ?? []).map((cell, idx) => {
      const cleaned = String(cell ?? '').trim();
      return cleaned || `Column_${idx + 1}`;
    });

    // Deduplicate identical header names
    const seen = new Map<string, number>();
    const headers = rawHeaders.map((h) => {
      const count = seen.get(h) ?? 0;
      seen.set(h, count + 1);
      return count === 0 ? h : `${h} (${count + 1})`;
    });

    const rows: Record<string, unknown>[] = [];
    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const rowArr = matrix[r] ?? [];
      const hasData = rowArr.some((cell) => String(cell ?? '').trim().length > 0);
      if (!hasData) continue;
      const obj: Record<string, unknown> = {};
      headers.forEach((header, idx) => {
        const val = rowArr[idx];
        if (val instanceof Date) {
          const yyyy = val.getFullYear();
          const mm = String(val.getMonth() + 1).padStart(2, '0');
          const dd = String(val.getDate()).padStart(2, '0');
          obj[header] = `${yyyy}-${mm}-${dd}`;
        } else {
          obj[header] = val ?? '';
        }
      });
      rows.push(obj);
    }

    return { name: sheetName, headers, rows };
  });

  return { fileName: file.name, sheets };
}

function matchHeader(headers: string[], patterns: RegExp[]): string {
  for (const pat of patterns) {
    const found = headers.find((h) => pat.test(h.toLowerCase()));
    if (found) return found;
  }
  return '';
}

export function autoGuessMapping(headers: string[]): ColumnMapping {
  return {
    appId: matchHeader(headers, [
      /app.*(no|id|num)/,
      /arn/,
      /file.*(no|id|num)/,
      /ack.*(no|id|num)/,
      /reg.*(no|id|num)/,
      /case.*(no|id)/,
      /ref.*(no|id)/,
      /sl\.?\s*no/,
      /^id$/,
    ]),
    name: matchHeader(headers, [
      /applicant'?s?.*name/,
      /name.*applicant/,
      /candidate.*name/,
      /name.*address/,
      /^name$/,
      /full.*name/,
      /person/,
    ]),
    address: matchHeader(headers, [
      /address/,
      /resid/,
      /vill.*po/,
      /locality/,
      /postal/,
      /location/,
    ]),
    mobileNo: matchHeader(headers, [
      /mobile/,
      /mob\.?\s*no/,
      /phone/,
      /contact.*(no|num|mob|ph)/,
      /\bcontact\b/,
      /cell/,
      /whatsapp/,
      /ph\.?\s*no/,
      /tel/,
    ]),
    gp: matchHeader(headers, [
      /gram\s*panchayat/,
      /\bgp\b/,
      /municipality/,
      /ward/,
      /mouza/,
      /village/,
      /block/,
    ]),
    hearingDate: matchHeader(headers, [/hearing.*date/, /date.*hearing/, /\bdate\b/, /\bdt\b/]),
    attendance: matchHeader(headers, [/attend/, /present/, /appear/, /hearing.*status/]),
    category: matchHeader(headers, [
      /applicant.*cat/,
      /category/,
      /applicant.*type/,
      /case.*type/,
      /deficiency/,
    ]),
    stage: matchHeader(headers, [
      /pipeline/,
      /current.*stage/,
      /\bstage\b/,
      /movement/,
      /sib.*status/,
      /file.*status/,
      /\bstatus\b/,
    ]),
    sibReport: matchHeader(headers, [
      /sib.*report/,
      /report.*sib/,
      /sib.*(recv|receiv|verif|status|done)/,
      /^sib$/,
    ]),
    spDcpReport: matchHeader(headers, [
      /^(?!.*(date|dt\b)).*(sp\s*\/?\s*dcp|dcp.*report|sp.*report|police.*report)/,
      /sp\s*\/?\s*dcp/,
      /dcp.*report/,
      /sp.*report/,
      /police.*report/,
      /sp\s*dcp/,
    ]),
    sibReceivedDate: matchHeader(headers, [
      /^(?!.*(sp|dcp|police)).*sib.*(date|dt|receiv|recv|rcvd)/,
      /^(?!.*(sp|dcp|police)).*invest.*(date|dt)/,
      /^(?!.*(sp|dcp|police)).*report.*(receiv|recv|rcvd).*(date|dt)/,
      /^(?!.*(sp|dcp|police)).*report.*(date|dt)/,
      /^(?!.*(sp|dcp|police)).*(receiv|recv|rcvd).*(date|dt)/,
      /cutoff/,
    ]),
    spDcpReceivedDate: matchHeader(headers, [
      /(sp\s*\/?\s*dcp|dcp|police|\bsp\b).*(date|dt|receiv|recv|rcvd)/,
      /(date|dt|receiv|recv|rcvd).*(sp\s*\/?\s*dcp|dcp|police|\bsp\b)/,
    ]),
    memoNo: matchHeader(headers, [/memo/, /dispatch/, /lot/, /letter.*no/]),
    remarks: matchHeader(headers, [/remark/, /comment/, /note/, /observation/]),
  };
}

export function parseRawApplicantCategory(
  raw: unknown,
  fallback: ApplicantCategory = 'normal'
): ApplicantCategory {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return fallback;
  if (
    v === 'deficiency_after_verification' ||
    (v.includes('deficien') && (v.includes('after') || v.includes('post')))
  ) {
    return 'deficiency_after_verification';
  }
  if (
    v === 'deficiency_before_verification' ||
    (v.includes('deficien') && (v.includes('before') || v.includes('pre'))) ||
    v.includes('deficien')
  ) {
    return 'deficiency_before_verification';
  }
  if (v === 'rescheduled_normal' || v.includes('resched')) {
    return 'rescheduled_normal';
  }
  if (v === 'normal' || v.includes('normal')) {
    return 'normal';
  }
  return fallback;
}

export function normalizeAttendance(raw: unknown): 'Attended' | 'Absent' | 'Unknown' {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return 'Unknown';
  if (
    v === 'p' ||
    v === 'y' ||
    v === 'yes' ||
    v === '1' ||
    v.includes('present') ||
    v.includes('attended') ||
    v.includes('appeared') ||
    v.includes('heard') ||
    v.includes('completed')
  ) {
    return 'Attended';
  }
  if (
    v === 'a' ||
    v === 'n' ||
    v === 'no' ||
    v === '0' ||
    v.includes('absent') ||
    v.includes('not attended') ||
    v.includes('unattended') ||
    v.includes('not present') ||
    v.includes('did not appear')
  ) {
    return 'Absent';
  }
  return 'Unknown';
}

export function normalizeStage(
  raw: unknown,
  overrides?: Record<string, PipelineStageKey | 'unassigned'>
): PipelineStageKey | 'unassigned' {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 'unassigned';
  if (overrides && overrides[trimmed]) {
    return overrides[trimmed];
  }
  const v = trimmed.toLowerCase();
  if (
    v.includes('citizenship') ||
    v.includes('granted') ||
    v.includes('cert') ||
    v === 'grant'
  ) {
    return 'citizenship_granted';
  }
  if (v.includes('dm') || v.includes('magistrate') || v.includes('nadia') || v.includes('disposed')) {
    return 'forwarded_dm';
  }
  if (v.includes('screen')) {
    return 'screening';
  }
  if (
    (v.includes('sib') && (v.includes('invest') || v.includes('report') || v.includes('receiv') || v.includes('verif') || v.includes('done') || v.includes('return'))) ||
    v.includes('investigated')
  ) {
    return 'sib_investigated';
  }
  if (v.includes('sib') || v.includes('forward')) {
    return 'forwarded_sib';
  }
  if (v.includes('upload') || v.includes('portal') || v.includes('digit')) {
    return 'uploading';
  }
  if (v.includes('scan')) {
    return 'scanning';
  }
  return 'unassigned';
}

const EXCEL_STAGE_ORDER: PipelineStageKey[] = [
  'scanning',
  'uploading',
  'forwarded_sib',
  'sib_investigated',
  'screening',
  'forwarded_dm',
  'citizenship_granted',
];

function stageRank(stage: PipelineStageKey | 'unassigned'): number {
  return stage === 'unassigned' ? -1 : EXCEL_STAGE_ORDER.indexOf(stage);
}

function parseReportFlagCell(raw: unknown): boolean | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (!s || s === '-' || s === 'na' || s === 'n/a' || s === 'nil') return undefined;
  if (
    s === 'no' ||
    s === 'n' ||
    s === 'false' ||
    s === '0' ||
    s.includes('pending') ||
    s.includes('not rec') ||
    s.includes('await') ||
    s.includes('due')
  ) {
    return false;
  }
  if (
    s === 'yes' ||
    s === 'y' ||
    s === 'true' ||
    s === '1' ||
    s === '✓' ||
    s === 'ok' ||
    s.includes('receiv') ||
    s.includes('recvd') ||
    s.includes('done') ||
    s.includes('submit') ||
    s.includes('verif') ||
    s.includes('complet') ||
    s.includes('avail') ||
    s.includes('report')
  ) {
    return true;
  }
  // If cell contains a valid date, treat report as received
  if (parseFlexibleDateToIso(raw)) {
    return true;
  }
  return undefined;
}

export function applyColumnMapping(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
  stageOverrides?: Record<string, PipelineStageKey | 'unassigned'>,
  defaultCategory: ExcelUploadCategoryChoice = 'normal',
  options?: {
    workflowMode?: ExcelUploadWorkflowMode;
  }
): { records: MappedCaseRecord[]; stats: ExcelMappingStats } {
  const workflowMode: ExcelUploadWorkflowMode = options?.workflowMode ?? 'standard';
  const stageCounts: Record<PipelineStageKey, number> = {
    scanning: 0,
    uploading: 0,
    forwarded_sib: 0,
    sib_investigated: 0,
    screening: 0,
    forwarded_dm: 0,
    citizenship_granted: 0,
  };
  const categoryCounts: Record<ApplicantCategory, number> = {
    normal: 0,
    rescheduled_normal: 0,
    deficiency_before_verification: 0,
    deficiency_after_verification: 0,
  };
  let attendedCount = 0;
  let absentCount = 0;
  let unknownAttendanceCount = 0;
  let uncategorizedCount = 0;
  let unassignedStageCount = 0;
  let duplicateCount = 0;
  let promotedToScreeningCount = 0;
  let blockedFromNextStageCount = 0;
  const gpMap = new Map<string, { count: number; attended: number }>();
  const rawStagesSet = new Set<string>();
  const dedupMap = new Map<string, MappedCaseRecord>();
  const duplicateIdsSet = new Set<string>();
  const hasMappedVerificationCols = Boolean(
    mapping.sibReport ||
      mapping.spDcpReport ||
      mapping.sibReceivedDate ||
      mapping.spDcpReceivedDate
  );
  const isVerificationWorkflowMode =
    workflowMode === 'sib_sp_dcp_check' ||
    workflowMode === 'sib_report_old_sep2026' ||
    workflowMode === 'sib_report_new' ||
    workflowMode === 'sp_dcp_report_cases';
  const minWorkflowStage: PipelineStageKey | null =
    workflowMode === 'citizenship_granted_cases'
      ? 'citizenship_granted'
      : workflowMode === 'forwarded_dm_cases'
      ? 'forwarded_dm'
      : workflowMode === 'sib_report_old_sep2026'
      ? 'screening'
      : workflowMode === 'sib_report_new' || workflowMode === 'sp_dcp_report_cases'
      ? 'sib_investigated'
      : workflowMode === 'sib_sp_dcp_check'
      ? 'forwarded_sib'
      : workflowMode === 'uploaded_files_done'
      ? 'forwarded_sib'
      : null;
  const minWorkflowRank = minWorkflowStage ? stageRank(minWorkflowStage) : -1;

  rows.forEach((row, idx) => {
    const appIdRaw = mapping.appId ? String(row[mapping.appId] ?? '').trim() : `ROW-${idx + 1}`;
    const finalAppId = appIdRaw.slice(0, 60) || `ROW-${idx + 1}`;
    const nameRaw = mapping.name ? String(row[mapping.name] ?? '').trim() : '';
    const addressRaw = mapping.address ? String(row[mapping.address] ?? '').trim() : '';
    const splitNameAddr = splitApplicantNameAndAddress(nameRaw, addressRaw);
    const mobileRawVal = mapping.mobileNo ? row[mapping.mobileNo] : '';
    const mobileNoRaw =
      typeof mobileRawVal === 'number' && Number.isFinite(mobileRawVal)
        ? String(Math.trunc(mobileRawVal))
        : String(mobileRawVal ?? '').trim();
    const gpRaw = mapping.gp ? String(row[mapping.gp] ?? '').trim() : '';
    const cleanGpRaw =
      gpRaw && gpRaw.toLowerCase() !== 'unspecified' ? gpRaw.slice(0, 60) : '';
    const hearingDateRaw = mapping.hearingDate ? String(row[mapping.hearingDate] ?? '').trim() : '';
    const attendance: 'Attended' | 'Absent' | 'Unknown' =
      minWorkflowStage !== null
        ? 'Attended'
        : mapping.attendance
        ? normalizeAttendance(row[mapping.attendance])
        : 'Unknown';

    const rawCatVal = mapping.category ? String(row[mapping.category] ?? '').trim() : '';
    let category: ApplicantCategory | undefined;
    if (rawCatVal) {
      const parsedCellCat = parseRawApplicantCategory(
        rawCatVal,
        defaultCategory === 'none' ? 'normal' : defaultCategory
      );
      category = normalizeApplicantCategory(parsedCellCat, attendance);
    } else if (defaultCategory !== 'none') {
      category = normalizeApplicantCategory(defaultCategory, attendance);
    } else if (attendance === 'Absent') {
      category = 'rescheduled_normal';
    } else {
      category = undefined;
    }

    const rawStageStr = mapping.stage ? String(row[mapping.stage] ?? '').trim() : '';
    if (rawStageStr) rawStagesSet.add(rawStageStr);
    let parsedStage = mapping.stage ? normalizeStage(rawStageStr, stageOverrides) : 'unassigned';

    // Verification sub-category extraction (SIB Report, SP/DCP Report & Report Receive Dates)
    const rawSibCell = mapping.sibReport ? row[mapping.sibReport] : undefined;
    const rawSpDcpCell = mapping.spDcpReport ? row[mapping.spDcpReport] : undefined;
    const rawSibDateVal = mapping.sibReceivedDate ? row[mapping.sibReceivedDate] : undefined;
    const rawSpDcpDateVal = mapping.spDcpReceivedDate ? row[mapping.spDcpReceivedDate] : undefined;

    const parsedSibDateIso = parseFlexibleDateToIso(rawSibDateVal);
    let sibReceivedDate =
      parsedSibDateIso ||
      (rawSibDateVal !== undefined && rawSibDateVal !== null
        ? String(rawSibDateVal).trim().slice(0, 30)
        : '');

    const parsedSpDcpDateIso = parseFlexibleDateToIso(rawSpDcpDateVal);
    const spDcpReceivedDate =
      parsedSpDcpDateIso ||
      (rawSpDcpDateVal !== undefined && rawSpDcpDateVal !== null
        ? String(rawSpDcpDateVal).trim().slice(0, 30)
        : '');

    let sibReport = parseReportFlagCell(rawSibCell);
    let spDcpReport = parseReportFlagCell(rawSpDcpCell);

    // Valid Report Receive Date automatically indicates report received unless explicitly negative
    if (parsedSibDateIso && sibReport === undefined) {
      sibReport = true;
    }
    if (parsedSpDcpDateIso && spDcpReport === undefined) {
      spDcpReport = true;
    }

    // Also inspect stage string when no explicit report columns are mapped
    const lowerStage = rawStageStr.toLowerCase();
    if (
      lowerStage.includes('both') &&
      (lowerStage.includes('sib') || lowerStage.includes('sp') || lowerStage.includes('report'))
    ) {
      sibReport = sibReport ?? true;
      spDcpReport = spDcpReport ?? true;
    }
    if (
      lowerStage.includes('sp/dcp') ||
      lowerStage.includes('sp dcp') ||
      lowerStage.includes('dcp report') ||
      lowerStage.includes('sp report')
    ) {
      spDcpReport = spDcpReport ?? true;
      if (parsedStage === 'unassigned') parsedStage = 'sib_investigated';
    }
    if (lowerStage.includes('sib report') || lowerStage.includes('sib investigat')) {
      sibReport = sibReport ?? true;
    }

    if (workflowMode === 'sib_report_old_sep2026') {
      sibReport = true;
      if (!sibReceivedDate) sibReceivedDate = '2026-09-30';
    } else if (workflowMode === 'sib_report_new') {
      sibReport = sibReport ?? true;
    } else if (workflowMode === 'sp_dcp_report_cases') {
      spDcpReport = spDcpReport ?? true;
    }

    // If stage column specifies an explicit report, promote unassigned -> sib_investigated
    if (parsedStage === 'unassigned' && (sibReport === true || spDcpReport === true)) {
      parsedStage = 'sib_investigated';
    }

    const baseWorkflowStage: PipelineStageKey | 'unassigned' =
      minWorkflowStage !== null
        ? stageRank(parsedStage) > minWorkflowRank
          ? parsedStage
          : minWorkflowStage
        : parsedStage;

    const effectiveSibDateIso = parseFlexibleDateToIso(sibReceivedDate);
    let sibReportCategory: SibReportCaseCategory | undefined;
    if (effectiveSibDateIso) {
      sibReportCategory =
        effectiveSibDateIso <= '2026-09-30' ? 'old_sep_2026' : 'both_required';
    } else if (workflowMode === 'sib_report_old_sep2026') {
      sibReportCategory = 'old_sep_2026';
    } else if (
      isVerificationWorkflowMode ||
      hasMappedVerificationCols ||
      sibReport !== undefined ||
      spDcpReport !== undefined
    ) {
      sibReportCategory = 'both_required';
    }

    const isOldCaseRow = sibReportCategory === 'old_sep_2026';
    const hasRowVerificationSignals =
      isVerificationWorkflowMode ||
      hasMappedVerificationCols ||
      sibReport !== undefined ||
      spDcpReport !== undefined ||
      Boolean(sibReceivedDate) ||
      Boolean(spDcpReceivedDate);

    const gateEval = hasRowVerificationSignals
      ? evaluateStageWithVerificationGate({
          baseStage: baseWorkflowStage,
          isOldCase: isOldCaseRow,
          hasSibReport: sibReport === true,
          hasSpDcpReport: spDcpReport === true,
          enforceGate: true,
          allowAutoAdvanceToScreening: true,
        })
      : { stage: baseWorkflowStage, blockedFromScreening: false, promotedToScreening: false };

    const stage = gateEval.stage;
    if (gateEval.promotedToScreening) promotedToScreeningCount += 1;
    if (gateEval.blockedFromScreening) blockedFromNextStageCount += 1;

    const memoNoRaw = mapping.memoNo ? String(row[mapping.memoNo] ?? '').trim() : '';
    const remarksRaw = mapping.remarks ? String(row[mapping.remarks] ?? '').trim() : '';

    const candidate: MappedCaseRecord = {
      appId: finalAppId,
      name: splitNameAddr.name.slice(0, 80),
      address: splitNameAddr.address.slice(0, 180),
      mobileNo: mobileNoRaw.slice(0, 30),
      gp: cleanGpRaw,
      hearingDate: hearingDateRaw.slice(0, 24),
      attendance,
      ...(category ? { category } : {}),
      stage,
      ...(sibReport !== undefined ? { sibReport } : {}),
      ...(spDcpReport !== undefined ? { spDcpReport } : {}),
      ...(sibReceivedDate ? { sibReceivedDate: sibReceivedDate.slice(0, 30) } : {}),
      ...(spDcpReceivedDate ? { spDcpReceivedDate: spDcpReceivedDate.slice(0, 30) } : {}),
      ...(sibReportCategory ? { sibReportCategory } : {}),
      memoNo: memoNoRaw.slice(0, 60),
      remarks: remarksRaw.slice(0, 120),
    };

    const dedupKey = finalAppId.trim().toLowerCase();
    const existing = dedupMap.get(dedupKey);
    if (!existing) {
      dedupMap.set(dedupKey, candidate);
    } else {
      duplicateCount += 1;
      duplicateIdsSet.add(existing.appId);
      const mergedAttendance: 'Attended' | 'Absent' | 'Unknown' =
        existing.attendance === 'Attended' || candidate.attendance === 'Attended'
          ? 'Attended'
          : existing.attendance === 'Absent' || candidate.attendance === 'Absent'
          ? 'Absent'
          : 'Unknown';
      const bestRawStage =
        stageRank(candidate.stage) > stageRank(existing.stage) ? candidate.stage : existing.stage;
      const baseCat = existing.category ?? candidate.category;
      const mergedCat: ApplicantCategory | undefined = baseCat
        ? normalizeApplicantCategory(baseCat, mergedAttendance)
        : mergedAttendance === 'Absent'
        ? 'rescheduled_normal'
        : undefined;
      const mergedSibReport =
        existing.sibReport === true || candidate.sibReport === true
          ? true
          : existing.sibReport ?? candidate.sibReport;
      const mergedSpDcpReport =
        existing.spDcpReport === true || candidate.spDcpReport === true
          ? true
          : existing.spDcpReport ?? candidate.spDcpReport;
      const mergedSibDate = existing.sibReceivedDate || candidate.sibReceivedDate;
      const mergedSpDcpDate = existing.spDcpReceivedDate || candidate.spDcpReceivedDate;
      const mergedSibDateIso = parseFlexibleDateToIso(mergedSibDate);
      const mergedSibCategory: SibReportCaseCategory | undefined = mergedSibDateIso
        ? mergedSibDateIso <= '2026-09-30'
          ? 'old_sep_2026'
          : 'both_required'
        : existing.sibReportCategory === 'old_sep_2026' ||
          candidate.sibReportCategory === 'old_sep_2026'
        ? 'old_sep_2026'
        : existing.sibReportCategory ?? candidate.sibReportCategory;
      const mergedGate = hasRowVerificationSignals
        ? evaluateStageWithVerificationGate({
            baseStage: bestRawStage,
            isOldCase: mergedSibCategory === 'old_sep_2026',
            hasSibReport: mergedSibReport === true,
            hasSpDcpReport: mergedSpDcpReport === true,
            enforceGate: true,
            allowAutoAdvanceToScreening: true,
          })
        : { stage: bestRawStage, blockedFromScreening: false, promotedToScreening: false };

      dedupMap.set(dedupKey, {
        appId: existing.appId,
        name: existing.name || candidate.name,
        address: existing.address || candidate.address,
        mobileNo: existing.mobileNo || candidate.mobileNo,
        gp: existing.gp || candidate.gp,
        hearingDate: existing.hearingDate || candidate.hearingDate,
        attendance: mergedAttendance,
        ...(mergedCat ? { category: mergedCat } : {}),
        stage: mergedGate.stage,
        ...(mergedSibReport !== undefined ? { sibReport: mergedSibReport } : {}),
        ...(mergedSpDcpReport !== undefined ? { spDcpReport: mergedSpDcpReport } : {}),
        ...(mergedSibDate ? { sibReceivedDate: mergedSibDate } : {}),
        ...(mergedSpDcpDate ? { spDcpReceivedDate: mergedSpDcpDate } : {}),
        ...(mergedSibCategory ? { sibReportCategory: mergedSibCategory } : {}),
        memoNo: existing.memoNo || candidate.memoNo,
        remarks: existing.remarks || candidate.remarks,
      });
    }
  });

  const sibStats = createEmptySibVerificationSummary();
  const records = Array.from(dedupMap.values());
  for (const rec of records) {
    if (rec.attendance === 'Attended') attendedCount++;
    else if (rec.attendance === 'Absent') absentCount++;
    else unknownAttendanceCount++;

    if (rec.category) {
      categoryCounts[rec.category]++;
    } else {
      uncategorizedCount++;
    }

    if (rec.stage === 'unassigned') {
      unassignedStageCount++;
    } else {
      stageCounts[rec.stage]++;
    }

    const derived = deriveCaseVerificationStatus(rec);
    if (derived.hasSibReport) sibStats.sibReportCount++;
    if (derived.hasSpDcpReport) sibStats.spDcpReportCount++;
    if (derived.isOldCase && derived.hasSibReport) sibStats.oldCasesSep2026Count++;
    else if (!derived.isOldCase && derived.hasSibReport && derived.hasSpDcpReport) {
      sibStats.otherCasesBothCompleteCount++;
    }
    if (derived.code === 'pending_sp_dcp') sibStats.pendingSpDcpCount++;
    if (derived.code === 'pending_sib') sibStats.pendingSibCount++;
    if (
      (derived.isOldCase && derived.hasSibReport) ||
      (!derived.isOldCase && derived.hasSibReport && derived.hasSpDcpReport) ||
      derived.isReadyForNextStage ||
      derived.isAdvancedStage
    ) {
      sibStats.readyForNextStageCount++;
    }
    if (derived.isAdvancedStage) sibStats.alreadyAdvancedCount++;

    const gpKey = rec.gp || 'Unspecified';
    const existingGp = gpMap.get(gpKey) ?? { count: 0, attended: 0 };
    existingGp.count++;
    if (rec.attendance === 'Attended') existingGp.attended++;
    gpMap.set(gpKey, existingGp);
  }

  const gpBreakdown = Array.from(gpMap.entries())
    .map(([gp, val]) => ({ gp, count: val.count, attended: val.attended }))
    .sort((a, b) => b.count - a.count);

  return {
    records,
    stats: {
      rawRowCount: rows.length,
      totalRows: records.length,
      duplicateCount,
      duplicateAppIds: Array.from(duplicateIdsSet).slice(0, 20),
      attendedCount,
      absentCount,
      unknownAttendanceCount,
      categoryCounts,
      uncategorizedCount,
      stageCounts,
      unassignedStageCount,
      promotedToScreeningCount,
      blockedFromNextStageCount,
      sibStats,
      gpBreakdown,
      uniqueStageRawValues: Array.from(rawStagesSet).slice(0, 40),
    },
  };
}

export function downloadOfficialTemplate(officer: IasOfficerKey) {
  const officerMeta = IAS_BASELINES[officer];
  const sampleRows = [
    {
      'Sl No': 1,
      'Application No': officer === 'suboor' ? 'CAA/RGT1/MSK/0001' : 'CAA/RGT1/SB/0001',
      'Applicant Name': 'Sample Applicant Record',
      Address: 'Vill. Habibpur, P.O. Habibpur, P.S. Ranaghat, Nadia',
      'Mobile Number': '9830012345',
      'GP / Municipality': 'Habibpur GP',
      'Hearing Date': '2026-08-18',
      'Applicant Category': 'Normal Applicant',
      'Attendance Status': 'Attended',
      'Current Stage': 'SIB & SP/DCP Verification',
      '04A. SIB Report': 'Yes',
      'SIB Report Receive Date': '2026-09-15',
      '04B. SP/DCP Report': 'Pending',
      'SP/DCP Report Receive Date': '',
      'Dispatch Memo No': 'Memo No. 101/BDO/RGT-I/CAA',
      Remarks: `Old case (SIB <= Sep 2026): SIB alone forwards to Screening. Template for ${officerMeta.fullName}`,
    },
    {
      'Sl No': 2,
      'Application No': officer === 'suboor' ? 'CAA/RGT1/MSK/0002' : 'CAA/RGT1/SB/0002',
      'Applicant Name': 'Second Sample Record',
      Address: 'Vill. Payradanga, P.O. Payradanga, P.S. Ranaghat, Nadia',
      'Mobile Number': '9830067890',
      'GP / Municipality': 'Payradanga GP',
      'Hearing Date': '2026-10-19',
      'Applicant Category': 'Normal Applicant',
      'Attendance Status': 'Attended',
      'Current Stage': 'SIB & SP/DCP Verification',
      '04A. SIB Report': 'Yes',
      'SIB Report Receive Date': '2026-10-22',
      '04B. SP/DCP Report': 'Yes',
      'SP/DCP Report Receive Date': '2026-11-05',
      'Dispatch Memo No': 'Memo No. 104/BDO/RGT-I/CAA',
      Remarks: 'New case (> Sep 2026): both SIB and SP/DCP required to forward to Screening',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, officer === 'suboor' ? 'Mohd_Suboor_Khan_IAS' : 'Saksham_Bhatia_IAS');
  XLSX.writeFile(wb, `CAA_Desk_Template_${officer === 'suboor' ? 'Mohd_Suboor_Khan_IAS' : 'Saksham_Bhatia_IAS'}.xlsx`);
}

const CASE_REGISTRY_COL_WIDTHS = [
  { wch: 7 },
  { wch: 22 },
  { wch: 24 },
  { wch: 34 },
  { wch: 16 },
  { wch: 24 },
  { wch: 28 },
  { wch: 20 },
  { wch: 14 },
  { wch: 13 },
  { wch: 24 },
  { wch: 13 },
  { wch: 16 },
  { wch: 24 },
  { wch: 16 },
  { wch: 28 },
  { wch: 42 },
  { wch: 42 },
  { wch: 16 },
  { wch: 32 },
  { wch: 36 },
  { wch: 30 },
];

export type StageExportKey =
  | PipelineStageKey
  | 'sib_report_received'
  | 'sp_dcp_report_received'
  | 'sib_old_sep2026'
  | 'sib_both_complete'
  | 'sib_cleared_next_stage'
  | 'sib_pending_sp_dcp'
  | 'sib_pending_sib'
  | 'forwarded_dm_all'
  | 'pending_forward_dm'
  | 'not_yet_forwarded_dm'
  | 'on_hold'
  | 'unassigned';

export const STAGE_EXPORT_META: Record<
  StageExportKey,
  { filePrefix: string; sheetName: string; displayLabel: string }
> = {
  scanning: {
    filePrefix: 'CAA_Stage01_Scanning',
    sheetName: '01_Scanning',
    displayLabel: 'Stage 01 · Scanning',
  },
  uploading: {
    filePrefix: 'CAA_Stage02_Uploading',
    sheetName: '02_Uploading',
    displayLabel: 'Stage 02 · Uploading',
  },
  forwarded_sib: {
    filePrefix: 'CAA_Stage03_Forwarded_SIB',
    sheetName: '03_Forwarded_SIB',
    displayLabel: 'Stage 03 · Forwarded to SIB',
  },
  sib_investigated: {
    filePrefix: 'CAA_Stage04_SIB_SP_DCP',
    sheetName: '04_SIB_SP_DCP',
    displayLabel: 'Stage 04 · SIB & SP/DCP Verification',
  },
  sib_report_received: {
    filePrefix: 'CAA_Stage04A_SIB_Report',
    sheetName: '04A_SIB_Report',
    displayLabel: 'Stage 04A · SIB Report Received',
  },
  sp_dcp_report_received: {
    filePrefix: 'CAA_Stage04B_SP_DCP_Report',
    sheetName: '04B_SP_DCP_Report',
    displayLabel: 'Stage 04B · SP/DCP Report Received',
  },
  sib_old_sep2026: {
    filePrefix: 'CAA_Stage04_Old_Cases_Sep2026',
    sheetName: '04_Old_Sep2026',
    displayLabel: 'Stage 04 · Old Cases (≤ Sep 2026)',
  },
  sib_both_complete: {
    filePrefix: 'CAA_Stage04_New_Both_Reports',
    sheetName: '04_New_Both_Reports',
    displayLabel: 'Stage 04 · New Cases (Both Reports)',
  },
  sib_cleared_next_stage: {
    filePrefix: 'CAA_Stage04_Cleared_Next_Stage',
    sheetName: '04_Cleared_Screening',
    displayLabel: 'Stage 04 · Cleared for Next Stage',
  },
  sib_pending_sp_dcp: {
    filePrefix: 'CAA_Stage04_Held_Missing_SP_DCP',
    sheetName: '04_Pending_SP_DCP',
    displayLabel: 'Stage 04 · Held (Missing SP/DCP)',
  },
  sib_pending_sib: {
    filePrefix: 'CAA_Stage04_Held_Missing_SIB',
    sheetName: '04_Pending_SIB',
    displayLabel: 'Stage 04 · Held (Missing SIB)',
  },
  screening: {
    filePrefix: 'CAA_Stage05_Screening',
    sheetName: '05_Screening',
    displayLabel: 'Stage 05 · Screening (Next Stage)',
  },
  forwarded_dm: {
    filePrefix: 'CAA_Stage06_Forwarded_DM_Not_Granted',
    sheetName: '06_Fwd_DM_Not_Granted',
    displayLabel: 'Stage 06 · Forwarded to DM (Not Granted)',
  },
  forwarded_dm_all: {
    filePrefix: 'CAA_All_Already_Forwarded_to_DM',
    sheetName: '06_All_Fwd_DM',
    displayLabel: 'All Already Forwarded to DM (incl. Granted)',
  },
  pending_forward_dm: {
    filePrefix: 'CAA_Pending_Forward_to_DM',
    sheetName: 'Pending_Fwd_DM',
    displayLabel: 'Pending to Forward to DM (Excl. Fwd & Granted)',
  },
  not_yet_forwarded_dm: {
    filePrefix: 'CAA_All_Not_Yet_Forwarded_DM',
    sheetName: 'Not_Yet_Fwd_DM',
    displayLabel: 'All Remaining Not Forwarded to DM',
  },
  on_hold: {
    filePrefix: 'CAA_On_Hold_Applicants',
    sheetName: 'On_Hold',
    displayLabel: 'On Hold Applicants (Blocked from DM)',
  },
  citizenship_granted: {
    filePrefix: 'CAA_Stage07_Citizenship_Granted',
    sheetName: '07_Granted',
    displayLabel: 'Stage 07 · Citizenship Granted (Already Fwd to DM)',
  },
  unassigned: {
    filePrefix: 'CAA_Unassigned_Stage',
    sheetName: 'Unassigned',
    displayLabel: 'Unassigned Stage',
  },
};

function buildCaseRegistryRows(records: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[]) {
  return records.map((rec, idx) => {
    const split = splitApplicantNameAndAddress(rec.name, rec.address);
    const derived = deriveCaseVerificationStatus(rec);
    return {
      'Sl No': idx + 1,
      'Application ID': rec.appId,
      'Applicant Name': split.name || '',
      'Address of the Applicant': split.address || (rec.gp && rec.gp !== 'Unspecified' ? rec.gp : ''),
      'Mobile Number': rec.mobileNo || '',
      'IAS Officer': IAS_BASELINES[rec.iasOfficer].fullName,
      'Applicant Category':
        rec.category || rec.attendance === 'Absent'
          ? formatApplicantCategoryLabel(
              normalizeApplicantCategory(rec.category, rec.attendance)
            )
          : 'No Category',
      'GP / Ward': rec.gp || 'Unspecified',
      'Hearing Date': rec.hearingDate || '',
      Attendance: rec.attendance,
      Stage: formatStageLabel(rec.stage),
      'SIB Report': derived.hasSibReport ? 'Received' : 'Pending',
      'SIB Received Date': rec.sibReceivedDate || '',
      'SP/DCP Report': derived.hasSpDcpReport ? 'Received' : derived.isOldCase ? 'Not Required (Old ≤ Sep 2026)' : 'Pending',
      'SP/DCP Received Date': rec.spDcpReceivedDate || '',
      'SIB Case Type': derived.isOldCase ? 'Old Case (≤ Sep 2026)' : 'New Case (Both Reports Required)',
      'Derived Case Status': derived.label,
      'DM Forwarding Status': rec.isOnHold
        ? 'ON HOLD — Blocked from Forwarding to DM'
        : rec.stage === 'citizenship_granted'
        ? 'Already Forwarded to DM (Citizenship Granted)'
        : rec.stage === 'forwarded_dm'
        ? 'Already Forwarded to DM (Not Granted)'
        : rec.stage === 'screening' || derived.isReadyForNextStage
        ? 'Pending to Forward to DM (Eligible · Excl. Fwd/Granted)'
        : 'Not Yet Eligible (Earlier Stage / Pending Reports)',
      'Hold Status': rec.isOnHold ? 'ON HOLD' : 'Active',
      'Hold Reason': rec.isOnHold ? rec.holdReason || '' : '',
      'Hold Instruction': rec.isOnHold ? rec.holdInstruction || '' : '',
      Remarks: rec.remarks || '',
    };
  });
}

function getOfficerFilenameSuffix(officerFilter?: string): string {
  if (officerFilter === 'suboor') return '_Suboor';
  if (officerFilter === 'saksham') return '_Saksham';
  return '_Combined';
}

export function exportCaseRegistryExcel(
  records: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[],
  options?: { filePrefix?: string; sheetName?: string }
): string {
  const rows = buildCaseRegistryRows(records);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0 ? rows : [{ Info: 'No matching case records found' }]
  );
  ws['!cols'] = CASE_REGISTRY_COL_WIDTHS;
  const sheetName = (options?.sheetName || 'Case_Registry').slice(0, 31);
  const filePrefix = options?.filePrefix || 'CAA Case Registry';
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const filename = `${filePrefix}-${getFilenameDateTimeStamp()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function exportStageRecordsExcel(
  stageKey: StageExportKey,
  records: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[],
  officerFilter?: string
): string {
  const meta = STAGE_EXPORT_META[stageKey];
  const officerTag = getOfficerFilenameSuffix(officerFilter);
  // Defense-in-depth: never include ON HOLD applicants in pending DM / remaining lists
  const filteredRecords =
    stageKey === 'pending_forward_dm' || stageKey === 'not_yet_forwarded_dm'
      ? records.filter((r) => !r.isOnHold)
      : stageKey === 'on_hold'
      ? records.filter((r) => r.isOnHold === true)
      : records;
  return exportCaseRegistryExcel(filteredRecords, {
    filePrefix: `${meta.filePrefix}${officerTag}`,
    sheetName: meta.sheetName,
  });
}

export function exportAllStagesWorkbookExcel(
  sections: {
    stageKey: StageExportKey;
    label: string;
    records: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[];
  }[],
  officerFilter?: string
): string {
  const wb = XLSX.utils.book_new();
  const summaryRows = sections.map((sec, idx) => ({
    'Sl No': idx + 1,
    'Stage / Category': sec.label,
    'Sheet Tab': STAGE_EXPORT_META[sec.stageKey].sheetName,
    'Total Records': sec.records.length,
    'Suboor Khan, IAS': sec.records.filter((r) => r.iasOfficer === 'suboor').length,
    'Saksham Bhatia, IAS': sec.records.filter((r) => r.iasOfficer === 'saksham').length,
  }));
  const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
  summaryWs['!cols'] = [{ wch: 7 }, { wch: 36 }, { wch: 22 }, { wch: 14 }, { wch: 18 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Stage_Summary');

  sections.forEach((sec) => {
    const meta = STAGE_EXPORT_META[sec.stageKey];
    const rows = buildCaseRegistryRows(sec.records);
    const ws = XLSX.utils.json_to_sheet(
      rows.length > 0 ? rows : [{ Info: `No records currently in ${sec.label}` }]
    );
    ws['!cols'] = CASE_REGISTRY_COL_WIDTHS;
    XLSX.utils.book_append_sheet(wb, ws, meta.sheetName.slice(0, 31));
  });

  const officerTag = getOfficerFilenameSuffix(officerFilter);
  const filename = `CAA_All_Stages_Export${officerTag}-${getFilenameDateTimeStamp()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function exportSituationReportExcel(
  desk: DeskState,
  lots: DispatchLot[],
  shiftLogs: ShiftLog[],
  handovers: ShiftHandover[],
  deoSchedules: DeoSchedule[],
  generatedBy: string,
  excelSummary?: ExcelReconciliationSummary
) {
  const wb = XLSX.utils.book_new();
  const reportDateLabel = formatReportDateDisplay(desk.reportDate);
  const lastSavedStr = formatSavedTimestamp(desk.updatedAtIso, desk.reportDate);

  const suboorPendingHearing = Math.max(0, desk.suboorBaselineTotal - desk.suboorBaselineAttended);
  const sakshamPendingHearing = Math.max(0, desk.sakshamBaselineTotal - desk.sakshamBaselineAttended);
  const combinedTotal = desk.suboorBaselineTotal + desk.sakshamBaselineTotal;
  const combinedAttended = desk.suboorBaselineAttended + desk.sakshamBaselineAttended;
  const combinedPendingHearing = Math.max(0, combinedTotal - combinedAttended);

  // Sheet 1: Executive Summary & IAS Hearing Totals (Reconciled from Excel)
  const summaryRows = [
    { Metric: 'Portal', Value: `${PORTAL_TITLE} — ${OFFICE_NAME}, ${DISTRICT_NAME}` },
    { Metric: 'Desk ID', Value: DESK_ID },
    { Metric: 'Report Date (Locked)', Value: reportDateLabel },
    { Metric: 'Last Saved Update', Value: lastSavedStr },
    { Metric: 'Prepared By', Value: generatedBy },
    { Metric: 'Active 24x7 Shift', Value: desk.activeShift },
    { Metric: '', Value: '' },
    { Metric: 'Mohd Suboor Khan, IAS — Total Hearing', Value: desk.suboorBaselineTotal },
    { Metric: 'Mohd Suboor Khan, IAS — Attended', Value: desk.suboorBaselineAttended },
    { Metric: 'Mohd Suboor Khan, IAS — Pending Hearing', Value: suboorPendingHearing },
    { Metric: 'Mohd Suboor Khan, IAS — Attendance %', Value: `${((desk.suboorBaselineAttended / Math.max(1, desk.suboorBaselineTotal)) * 100).toFixed(2)}%` },
    { Metric: 'Mohd Suboor Khan, IAS — Pending Scanning', Value: Math.max(0, desk.suboorBaselineAttended - desk.suboorScanning) },
    { Metric: 'Mohd Suboor Khan, IAS — Pending Uploading', Value: Math.max(0, desk.suboorBaselineAttended - desk.suboorUploading) },
    { Metric: 'Saksham Bhatia, IAS — Total Hearing', Value: desk.sakshamBaselineTotal },
    { Metric: 'Saksham Bhatia, IAS — Attended', Value: desk.sakshamBaselineAttended },
    { Metric: 'Saksham Bhatia, IAS — Pending Hearing', Value: sakshamPendingHearing },
    { Metric: 'Saksham Bhatia, IAS — Attendance %', Value: `${((desk.sakshamBaselineAttended / Math.max(1, desk.sakshamBaselineTotal)) * 100).toFixed(2)}%` },
    { Metric: 'Saksham Bhatia, IAS — Pending Scanning', Value: Math.max(0, desk.sakshamBaselineAttended - desk.sakshamScanning) },
    { Metric: 'Saksham Bhatia, IAS — Pending Uploading', Value: Math.max(0, desk.sakshamBaselineAttended - desk.sakshamUploading) },
    { Metric: 'Combined Total Hearing', Value: combinedTotal },
    { Metric: 'Combined Attended', Value: combinedAttended },
    { Metric: 'Combined Pending Hearing', Value: combinedPendingHearing },
    {
      Metric: 'Stored Excel Case Registry Total',
      Value: excelSummary ? excelSummary.combinedTotal : 0,
    },
    { Metric: '', Value: '' },
    { Metric: 'DM Forwarding — Citizenship Granted (Already Fwd DM)', Value: deriveDmForwardingStatusFromDesk(desk).citizenshipGranted },
    { Metric: 'DM Forwarding — Forwarded to DM (Not Granted)', Value: deriveDmForwardingStatusFromDesk(desk).forwardedDmNotGranted },
    { Metric: 'DM Forwarding — Total Already Forwarded to DM', Value: deriveDmForwardingStatusFromDesk(desk).alreadyForwardedAll },
    { Metric: 'DM Forwarding — Pending to Forward to DM (Excl. Fwd & Granted)', Value: deriveDmForwardingStatusFromDesk(desk).pendingForwardToDm },
    { Metric: 'Suboor Khan, IAS — Pending to Forward to DM', Value: deriveDmForwardingStatusFromDesk(desk).suboorPendingDm },
    { Metric: 'Saksham Bhatia, IAS — Pending to Forward to DM', Value: deriveDmForwardingStatusFromDesk(desk).sakshamPendingDm },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'SITREP_Summary');

  // Sheet 2: 7-Stage Pipeline Matrix (incl. Stage 4A SIB Report & Stage 4B SP/DCP Report)
  const totalAttended = Math.max(1, desk.suboorBaselineAttended + desk.sakshamBaselineAttended);
  const pipelineRows: Record<string, string | number>[] = [];
  PIPELINE_STAGES.forEach((stage) => {
    const suboorVal = desk[stage.suboorField];
    const sakshamVal = desk[stage.sakshamField];
    const combined = suboorVal + sakshamVal;
    pipelineRows.push({
      'Stage #': stage.order,
      'Pipeline Stage': stage.label,
      'Primary Stakeholder Unit': stage.ownerUnit,
      'Mohd Suboor Khan, IAS': suboorVal,
      'Suboor % of Attended': `${((suboorVal / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1)}%`,
      'Saksham Bhatia, IAS': sakshamVal,
      'Saksham % of Attended': `${((sakshamVal / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1)}%`,
      'Combined Files': combined,
      'Combined % of Attended': `${((combined / totalAttended) * 100).toFixed(1)}%`,
    });
    if (stage.key === 'sib_investigated') {
      const subSib = excelSummary?.hasRecords
        ? excelSummary.suboor.sibSummary.sibReportCount
        : desk.suboorSibReport;
      const sakSib = excelSummary?.hasRecords
        ? excelSummary.saksham.sibSummary.sibReportCount
        : desk.sakshamSibReport;
      const combSib = subSib + sakSib;
      pipelineRows.push({
        'Stage #': '4A',
        'Pipeline Stage': 'SIB Report (Excel Derived / Old ≤ Sep 2026 + New)',
        'Primary Stakeholder Unit': 'SIB Office',
        'Mohd Suboor Khan, IAS': subSib,
        'Suboor % of Attended': `${((subSib / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1)}%`,
        'Saksham Bhatia, IAS': sakSib,
        'Saksham % of Attended': `${((sakSib / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1)}%`,
        'Combined Files': combSib,
        'Combined % of Attended': `${((combSib / totalAttended) * 100).toFixed(1)}%`,
      });
      const subSp = excelSummary?.hasRecords
        ? excelSummary.suboor.sibSummary.spDcpReportCount
        : desk.suboorSpDcpReport;
      const sakSp = excelSummary?.hasRecords
        ? excelSummary.saksham.sibSummary.spDcpReportCount
        : desk.sakshamSpDcpReport;
      const combSp = subSp + sakSp;
      pipelineRows.push({
        'Stage #': '4B',
        'Pipeline Stage': 'SP/DCP Report (Required for Post-Sep 2026 Cases)',
        'Primary Stakeholder Unit': 'SIB Office',
        'Mohd Suboor Khan, IAS': subSp,
        'Suboor % of Attended': `${((subSp / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1)}%`,
        'Saksham Bhatia, IAS': sakSp,
        'Saksham % of Attended': `${((sakSp / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1)}%`,
        'Combined Files': combSp,
        'Combined % of Attended': `${((combSp / totalAttended) * 100).toFixed(1)}%`,
      });
    }
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pipelineRows), 'Pipeline_7_Stages');

  // Sheet 3: Tracked Dispatch Lots
  const lotRows = lots.map((lot) => ({
    'Memo Number': lot.memoNumber,
    'Dispatch Date': lot.dispatchDate,
    'IAS Officer': formatOfficerName(lot.iasOfficer),
    'From Stage': formatStageLabel(lot.fromStage),
    'To Stage': formatStageLabel(lot.toStage),
    'File Count': lot.fileCount,
    'Sending Unit': lot.sendingUnit,
    'Receiving Unit': lot.receivingUnit,
    'Messenger': lot.messengerName,
    'Status': lot.status.replace('_', ' ').toUpperCase(),
    'Dispatched By': lot.createdByName,
    'Acknowledged By': lot.acknowledgedByName || 'Pending',
    'Acknowledged At': lot.acknowledgedAtStr || '-',
    'Remarks': lot.remarks,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(lotRows.length ? lotRows : [{ Info: 'No dispatch lots recorded yet' }]),
    'Dispatch_Lots'
  );

  // Sheet 4: 24x7 Shift Movement Logs
  const shiftRows = shiftLogs.map((log) => ({
    Date: log.logDate,
    Shift: log.shift,
    'IAS Officer': formatOfficerName(log.iasOfficer),
    Stage: formatStageLabel(log.stage),
    'Files Processed': log.filesProcessed,
    'Auto Forwarded SIB': log.autoForwardedSib ? 'YES' : 'NO',
    'DEO / Operator': log.deoName || log.createdByName,
    'Stakeholder Unit': log.unit,
    'Memo Ref': log.memoRef || '-',
    Remarks: log.remarks,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(shiftRows.length ? shiftRows : [{ Info: 'No shift logs recorded yet' }]),
    'Shift_Movement_Logs'
  );

  // Sheet 5: Shift Handovers
  const handoverRows = handovers.map((h) => ({
    Date: h.handoverDate,
    'Outgoing Shift': h.outgoingShift,
    'Incoming Shift': h.incomingShift,
    Unit: h.unit,
    'Pending Priority Files': h.pendingPriorityCount,
    'Pending Memos': h.pendingMemoRefs,
    Summary: h.summaryNotes,
    Bottlenecks: h.bottlenecks,
    'Next Shift Actions': h.nextShiftActions,
    Status: h.status.toUpperCase(),
    'Handed Over By': h.outgoingByName,
    'Acknowledged By': h.incomingByName || 'Pending',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(handoverRows.length ? handoverRows : [{ Info: 'No handovers recorded yet' }]),
    'Shift_Handovers'
  );

  // Sheet 6: DEO Shift Schedule & File Targets
  const deoRows = deoSchedules.map((s) => ({
    Date: s.scheduleDate,
    Shift: s.shift,
    'DEO Name': s.deoName,
    'Assigned Duties': s.duties.join(' + '),
    'IAS Lot Scope': formatOfficerName(s.iasOfficer),
    'Scanned Done': s.scannedFiles ?? 0,
    'Scanned Target': s.assignedScanning ?? 0,
    'Uploaded Done': s.uploadedFiles ?? 0,
    'Uploaded Target': s.assignedUploading ?? 0,
    'Forwarded Done': s.forwardedFiles ?? 0,
    'Forwarded Target': s.assignedForwarding ?? 0,
    'Total Completed': s.completedFiles,
    'Total Target': s.assignedFiles,
    Status: s.status.replace('_', ' ').toUpperCase(),
    Workstation: s.workstation || '-',
    Remarks: s.remarks || '-',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(deoRows.length ? deoRows : [{ Info: 'No DEO schedules assigned yet' }]),
    'DEO_Shift_Schedule'
  );

  // Sheet 7: DEO-Wise Scanning & Uploading Output Summary
  const deoPerfMap = new Map<
    string,
    {
      Date: string;
      Shift: string;
      'DEO / Operator': string;
      'IAS Officer': string;
      'Scanned Files': number;
      'Uploaded Files': number;
      'Auto Forwarded to SIB': number;
    }
  >();
  shiftLogs
    .filter((l) => l.stage === 'scanning' || l.stage === 'uploading')
    .forEach((l) => {
      const name = (l.deoName || l.createdByName || 'DEO').trim();
      const key = `${l.logDate}|${l.shift}|${name.toLowerCase()}|${l.iasOfficer}`;
      const row = deoPerfMap.get(key) ?? {
        Date: l.logDate,
        Shift: l.shift,
        'DEO / Operator': name,
        'IAS Officer': formatOfficerName(l.iasOfficer),
        'Scanned Files': 0,
        'Uploaded Files': 0,
        'Auto Forwarded to SIB': 0,
      };
      if (l.stage === 'scanning') row['Scanned Files'] += l.filesProcessed;
      if (l.stage === 'uploading') {
        row['Uploaded Files'] += l.filesProcessed;
        if (l.autoForwardedSib !== false) row['Auto Forwarded to SIB'] += l.filesProcessed;
      }
      deoPerfMap.set(key, row);
    });
  const deoPerfRows = Array.from(deoPerfMap.values());
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      deoPerfRows.length ? deoPerfRows : [{ Info: 'No DEO Scanning/Uploading entries logged yet' }]
    ),
    'DEO_Scan_Upload_Report'
  );

  // Sheet 8: GP / Municipality-Wise Hearing Reconciliation (when Excel case records exist)
  if (excelSummary && excelSummary.combinedGpBreakdown.length > 0) {
    const gpRows = excelSummary.combinedGpBreakdown.map((g, idx) => ({
      'Sl No': idx + 1,
      'GP / Municipality / Ward': g.gp,
      'Total Hearing': g.total,
      Attended: g.attended,
      'Pending Hearing': Math.max(0, g.total - g.attended),
      'Attendance %': `${((g.attended / Math.max(1, g.total)) * 100).toFixed(1)}%`,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gpRows), 'Excel_GP_Reconciliation');
  }

  const dateTag = desk.reportDate || 'saved';
  XLSX.writeFile(wb, `CAA_Hearing_Monitoring_SITREP_${dateTag}.xlsx`);
}

export function buildSitrepPlainText(
  desk: DeskState,
  lots: DispatchLot[],
  shiftLogs: ShiftLog[],
  handovers: ShiftHandover[],
  deoSchedules: DeoSchedule[] = [],
  excelSummary?: ExcelReconciliationSummary
): string {
  const reportDateLabel = formatReportDateDisplay(desk.reportDate);
  const lastSavedLabel = formatSavedTimestamp(desk.updatedAtIso, desk.reportDate);
  const totalBaseline = desk.suboorBaselineTotal + desk.sakshamBaselineTotal;
  const totalAttended = desk.suboorBaselineAttended + desk.sakshamBaselineAttended;
  const openLots = lots.filter((l) => l.status === 'dispatched' || l.status === 'in_transit');
  const latestHandover = handovers[0];

  const stageLines = PIPELINE_STAGES.map((st) => {
    const s = desk[st.suboorField];
    const k = desk[st.sakshamField];
    const tot = s + k;
    const pct = ((tot / Math.max(1, totalAttended)) * 100).toFixed(1);
    return `${st.order}. ${st.label}: ${tot.toLocaleString('en-IN')} (${pct}% of attended) | Suboor: ${s.toLocaleString('en-IN')}, Saksham: ${k.toLocaleString('en-IN')}`;
  }).join('\n');

  const reportDay = desk.reportDate;
  const reportDayLogs = shiftLogs.filter((l) => l.logDate === reportDay);
  const morningSum = reportDayLogs.filter((l) => l.shift === 'Morning').reduce((a, b) => a + b.filesProcessed, 0);
  const daySum = reportDayLogs.filter((l) => l.shift === 'Day').reduce((a, b) => a + b.filesProcessed, 0);
  const eveningSum = reportDayLogs.filter((l) => l.shift === 'Evening').reduce((a, b) => a + b.filesProcessed, 0);
  const nightSum = reportDayLogs.filter((l) => l.shift === 'Night').reduce((a, b) => a + b.filesProcessed, 0);
  const deoLoggedScan = shiftLogs
    .filter((l) => l.stage === 'scanning')
    .reduce((a, b) => a + b.filesProcessed, 0);
  const deoLoggedUpload = shiftLogs
    .filter((l) => l.stage === 'uploading')
    .reduce((a, b) => a + b.filesProcessed, 0);
  const totalDeoAssigned = deoSchedules.reduce((s, d) => s + d.assignedFiles, 0);
  const totalDeoCompleted = deoSchedules.reduce((s, d) => s + d.completedFiles, 0);

  const suboorPendingHearing = Math.max(0, desk.suboorBaselineTotal - desk.suboorBaselineAttended);
  const sakshamPendingHearing = Math.max(0, desk.sakshamBaselineTotal - desk.sakshamBaselineAttended);
  const totalPendingHearing = Math.max(0, totalBaseline - totalAttended);

  const excelLine = excelSummary?.hasRecords
    ? `- Reconciled Excel Registry: ${excelSummary.combinedTotal.toLocaleString('en-IN')} Total Hearings (${excelSummary.combinedAttended.toLocaleString('en-IN')} Attended · ${Math.max(0, excelSummary.combinedTotal - excelSummary.combinedAttended).toLocaleString('en-IN')} Pending Hearing)`
    : `- Excel Case Registry: No Excel workbook archived yet`;

  return [
    `${PORTAL_TITLE.toUpperCase()} — OFFICIAL SITUATION REPORT (SITREP)`,
    `${OFFICE_NAME}, ${DISTRICT_NAME} | Desk ID: ${DESK_ID}`,
    `Report Date (Locked): ${reportDateLabel} | Last Saved: ${lastSavedLabel} | Active Shift: ${desk.activeShift}`,
    `------------------------------------------------------------`,
    `1. IAS HEARING SUMMARY (RECONCILED FROM EXCEL)`,
    `- Mohd Suboor Khan, IAS: Total Hearing ${desk.suboorBaselineTotal.toLocaleString('en-IN')} | Attended ${desk.suboorBaselineAttended.toLocaleString('en-IN')} | Pending Hearing ${suboorPendingHearing.toLocaleString('en-IN')} (${((desk.suboorBaselineAttended / Math.max(1, desk.suboorBaselineTotal)) * 100).toFixed(2)}%)`,
    `- Saksham Bhatia, IAS: Total Hearing ${desk.sakshamBaselineTotal.toLocaleString('en-IN')} | Attended ${desk.sakshamBaselineAttended.toLocaleString('en-IN')} | Pending Hearing ${sakshamPendingHearing.toLocaleString('en-IN')} (${((desk.sakshamBaselineAttended / Math.max(1, desk.sakshamBaselineTotal)) * 100).toFixed(2)}%)`,
    `- Combined Desk Total: Total Hearing ${totalBaseline.toLocaleString('en-IN')} | Attended ${totalAttended.toLocaleString('en-IN')} | Pending Hearing ${totalPendingHearing.toLocaleString('en-IN')} (${((totalAttended / Math.max(1, totalBaseline)) * 100).toFixed(2)}%)`,
    excelLine,
    ``,
    `2. 7-STAGE FILE MOVEMENT PIPELINE`,
    stageLines,
    ``,
    (() => {
      const dmStat = deriveDmForwardingStatusFromDesk(desk);
      return `DM Forwarding Status (Excl. Already Forwarded & Granted): Citizenship Granted (Already Fwd DM) ${dmStat.citizenshipGranted.toLocaleString('en-IN')} | Fwd to DM (Not Granted) ${dmStat.forwardedDmNotGranted.toLocaleString('en-IN')} | Total Already Fwd DM ${dmStat.alreadyForwardedAll.toLocaleString('en-IN')} | Pending to Forward to DM ${dmStat.pendingForwardToDm.toLocaleString('en-IN')} (Suboor: ${dmStat.suboorPendingDm.toLocaleString('en-IN')}, Saksham: ${dmStat.sakshamPendingDm.toLocaleString('en-IN')})`;
    })(),
    ``,
    `3. DEO SCHEDULE, SCANNING/UPLOADING & SHIFT ACTIVITY`,
    `- DEO Shift Roster: ${deoSchedules.length} duties scheduled | Completed ${totalDeoCompleted.toLocaleString('en-IN')} / ${totalDeoAssigned.toLocaleString('en-IN')} assigned files`,
    `- DEO Logged Entries: Scanned ${deoLoggedScan.toLocaleString('en-IN')} | Uploaded ${deoLoggedUpload.toLocaleString('en-IN')} (Auto-Forwarded to SIB)`,
    `- Tracked Lots: ${lots.length} total | ${openLots.length} open/in-transit | ${lots.filter((l) => l.status === 'acknowledged').length} acknowledged`,
    `- Report Date 24x7 Shift Throughput (${reportDay}): Morning ${morningSum.toLocaleString('en-IN')} | Day ${daySum.toLocaleString('en-IN')} | Evening ${eveningSum.toLocaleString('en-IN')} | Night ${nightSum.toLocaleString('en-IN')}`,
    latestHandover
      ? `- Latest Handover (${latestHandover.outgoingShift} -> ${latestHandover.incomingShift}, ${latestHandover.status.toUpperCase()}): ${latestHandover.summaryNotes.slice(0, 220)}`
      : `- Latest Handover: None logged yet`,
    `------------------------------------------------------------`,
  ].join('\n');
}
