export const DESK_ID = 'ranaghat1_bdo_caa';
export const OFFICE_NAME = 'Ranaghat-I BDO Office';
export const DISTRICT_NAME = 'District Nadia';
export const PORTAL_TITLE = 'CAA Hearing Monitoring System';

export type BuiltInAccountId =
  | 'suboor_ias'
  | 'saksham_ias'
  | 'amit_bdo'
  | 'prokash_admin'
  | 'subrata_bdmo'
  | 'deo';

export type LoginAccountId = BuiltInAccountId | (string & {});

export type ExcelMergeMode = 'merge_append' | 'update_existing_only' | 'replace_officer';

export type AccessLevel = 'admin' | 'full' | 'view' | 'deo';

export type StakeholderUnit =
  | 'BDO Desk'
  | 'IAS Nodal'
  | 'SIB Office'
  | 'Screening Cell'
  | 'DM Office Nadia';

export const STAKEHOLDER_UNITS: StakeholderUnit[] = [
  'BDO Desk',
  'IAS Nodal',
  'SIB Office',
  'Screening Cell',
  'DM Office Nadia',
];

export const UNIT_DESCRIPTIONS: Record<StakeholderUnit, string> = {
  'BDO Desk': 'Document intake, scanning, portal uploading, and inter-unit dispatch coordination',
  'IAS Nodal': 'Hearing baseline oversight, cross-officer progress monitoring, and SITREP review',
  'SIB Office': 'Field inquiry receipt, intelligence verification, and investigated file return',
  'Screening Cell': 'Post-SIB scrutiny, verification checklist clearance, and DM dossier preparation',
  'DM Office Nadia': 'District Magistrate final receipt, acknowledgement, and statutory disposal',
};

export interface LoginAccountMeta {
  id: LoginAccountId;
  slNo: number;
  label: string;
  displayName: string;
  roleTitle: string;
  accessLevel: AccessLevel;
  accessDescription: string;
  defaultUnit: StakeholderUnit;
  requiresPassword: boolean;
  isBuiltIn: boolean;
  isActive: boolean;
  contactPhone?: string;
  contactEmail?: string;
  notes?: string;
}

export const LOGIN_ACCOUNTS: LoginAccountMeta[] = [
  {
    id: 'suboor_ias',
    slNo: 1,
    label: '1. Mohd Suboor Khan, IAS',
    displayName: 'Mohd Suboor Khan, IAS',
    roleTitle: 'IAS Hearing Officer',
    accessLevel: 'view',
    accessDescription: 'Level 1 · View-only executive monitoring & report downloads (Direct Access)',
    defaultUnit: 'IAS Nodal',
    requiresPassword: false,
    isBuiltIn: true,
    isActive: true,
  },
  {
    id: 'saksham_ias',
    slNo: 2,
    label: '2. Saksham Bhatia, IAS',
    displayName: 'Saksham Bhatia, IAS',
    roleTitle: 'IAS Hearing Officer',
    accessLevel: 'view',
    accessDescription: 'Level 1 · View-only executive monitoring & report downloads (Direct Access)',
    defaultUnit: 'IAS Nodal',
    requiresPassword: false,
    isBuiltIn: true,
    isActive: true,
  },
  {
    id: 'amit_bdo',
    slNo: 3,
    label: '3. Amit Ghosh, BDO',
    displayName: 'Amit Ghosh, BDO',
    roleTitle: 'Block Development Officer',
    accessLevel: 'view',
    accessDescription: 'Level 1 · View-only executive monitoring & report downloads (Direct Access)',
    defaultUnit: 'BDO Desk',
    requiresPassword: false,
    isBuiltIn: true,
    isActive: true,
  },
  {
    id: 'prokash_admin',
    slNo: 4,
    label: '4. Prokash Barman, Admin',
    displayName: 'Prokash Barman, Admin',
    roleTitle: 'System Administrator',
    accessLevel: 'admin',
    accessDescription:
      'Sole Super Admin · All portal accessibility, full data modification & user access management (Password Protected)',
    defaultUnit: 'BDO Desk',
    requiresPassword: true,
    isBuiltIn: true,
    isActive: true,
  },
  {
    id: 'subrata_bdmo',
    slNo: 5,
    label: '5. Subrata, BDMO',
    displayName: 'Subrata, BDMO',
    roleTitle: 'Block Disaster Management Officer',
    accessLevel: 'view',
    accessDescription: 'Level 1 · View-only executive monitoring & report downloads (Direct Access)',
    defaultUnit: 'BDO Desk',
    requiresPassword: false,
    isBuiltIn: true,
    isActive: true,
  },
  {
    id: 'deo',
    slNo: 6,
    label: '6. DEO',
    displayName: 'Data Entry Operator (DEO)',
    roleTitle: 'Data Entry Operator',
    accessLevel: 'deo',
    accessDescription: 'Level 3 · Scanning & Uploading entry (auto-syncs Forwarded to SIB · Direct Access)',
    defaultUnit: 'BDO Desk',
    requiresPassword: false,
    isBuiltIn: true,
    isActive: true,
  },
];

export type ShiftName = 'Morning' | 'Day' | 'Evening' | 'Night';

export const SHIFTS: { id: ShiftName; label: string; window: string; shortWindow: string }[] = [
  {
    id: 'Morning',
    label: 'Morning Shift',
    window: '6:00 AM – 9:00 AM (Current Date)',
    shortWindow: '6–9 AM',
  },
  {
    id: 'Day',
    label: 'Day Shift',
    window: '9:00 AM – 6:00 PM (Current Date)',
    shortWindow: '9 AM–6 PM',
  },
  {
    id: 'Evening',
    label: 'Evening Shift',
    window: '7:00 PM – 11:00 PM (Current Date)',
    shortWindow: '7–11 PM',
  },
  {
    id: 'Night',
    label: 'Night Shift',
    window: '11:00 PM – 5:00 AM (Next Date)',
    shortWindow: '11 PM–5 AM (+1d)',
  },
];

export interface AuthSession {
  accountId: LoginAccountId;
  displayName: string;
  roleTitle: string;
  accessLevel: AccessLevel;
  unit: StakeholderUnit;
  deoName?: string;
  deoShift?: ShiftName;
}

export interface AccountPasswordStatus {
  id: LoginAccountId;
  slNo: number;
  label: string;
  displayName: string;
  roleTitle: string;
  accessLevel: AccessLevel;
  defaultUnit: StakeholderUnit;
  requiresPassword: boolean;
  isBuiltIn: boolean;
  isActive: boolean;
  passwordConfigured: boolean;
  envManaged: boolean;
  contactPhone: string;
  contactEmail: string;
  notes: string;
  updatedAtIso: string | null;
  updatedBy: string | null;
}

export type IasOfficerKey = 'suboor' | 'saksham';
export type LotOfficerKey = 'suboor' | 'saksham' | 'combined';

export interface IasOfficerBaseline {
  id: IasOfficerKey;
  fullName: string;
  shortName: string;
  totalHeardScheduled: number;
  attended: number;
  absent: number;
}

export const IAS_BASELINES: Record<IasOfficerKey, IasOfficerBaseline> = {
  suboor: {
    id: 'suboor',
    fullName: 'Mohd Suboor Khan, IAS',
    shortName: 'M. Suboor Khan, IAS',
    totalHeardScheduled: 4301,
    attended: 2726,
    absent: 4301 - 2726,
  },
  saksham: {
    id: 'saksham',
    fullName: 'Saksham Bhatia, IAS',
    shortName: 'S. Bhatia, IAS',
    totalHeardScheduled: 3331,
    attended: 2177,
    absent: 3331 - 2177,
  },
};

export const COMBINED_BASELINE = {
  total: IAS_BASELINES.suboor.totalHeardScheduled + IAS_BASELINES.saksham.totalHeardScheduled,
  attended: IAS_BASELINES.suboor.attended + IAS_BASELINES.saksham.attended,
  absent: IAS_BASELINES.suboor.absent + IAS_BASELINES.saksham.absent,
};

export type PipelineStageKey =
  | 'scanning'
  | 'uploading'
  | 'forwarded_sib'
  | 'sib_investigated'
  | 'screening'
  | 'forwarded_dm'
  | 'citizenship_granted';

export interface DeskPipelineFields {
  suboorScanning: number;
  suboorUploading: number;
  suboorForwardedSib: number;
  suboorSibInvestigated: number;
  suboorSibReport: number;
  suboorSpDcpReport: number;
  suboorScreening: number;
  suboorForwardedDm: number;
  suboorCitizenshipGranted: number;
  sakshamScanning: number;
  sakshamUploading: number;
  sakshamForwardedSib: number;
  sakshamSibInvestigated: number;
  sakshamSibReport: number;
  sakshamSpDcpReport: number;
  sakshamScreening: number;
  sakshamForwardedDm: number;
  sakshamCitizenshipGranted: number;
}

export interface PipelineStageMeta {
  key: PipelineStageKey;
  order: number;
  label: string;
  shortLabel: string;
  ownerUnit: StakeholderUnit;
  colorHex: string;
  suboorField: keyof DeskPipelineFields;
  sakshamField: keyof DeskPipelineFields;
}

export const PIPELINE_STAGES: PipelineStageMeta[] = [
  {
    key: 'scanning',
    order: 1,
    label: 'Scanning',
    shortLabel: 'Scanning',
    ownerUnit: 'BDO Desk',
    colorHex: '#2563EB',
    suboorField: 'suboorScanning',
    sakshamField: 'sakshamScanning',
  },
  {
    key: 'uploading',
    order: 2,
    label: 'Uploading',
    shortLabel: 'Uploading',
    ownerUnit: 'BDO Desk',
    colorHex: '#0891B2',
    suboorField: 'suboorUploading',
    sakshamField: 'sakshamUploading',
  },
  {
    key: 'forwarded_sib',
    order: 3,
    label: 'Forwarded to SIB',
    shortLabel: 'Fwd to SIB',
    ownerUnit: 'BDO Desk',
    colorHex: '#D97706',
    suboorField: 'suboorForwardedSib',
    sakshamField: 'sakshamForwardedSib',
  },
  {
    key: 'sib_investigated',
    order: 4,
    label: 'SIB & SP/DCP Verification',
    shortLabel: 'SIB / SP-DCP',
    ownerUnit: 'SIB Office',
    colorHex: '#0D9488',
    suboorField: 'suboorSibInvestigated',
    sakshamField: 'sakshamSibInvestigated',
  },
  {
    key: 'screening',
    order: 5,
    label: 'Screening (Next Stage)',
    shortLabel: 'Screening',
    ownerUnit: 'Screening Cell',
    colorHex: '#7C3AED',
    suboorField: 'suboorScreening',
    sakshamField: 'sakshamScreening',
  },
  {
    key: 'forwarded_dm',
    order: 6,
    label: 'Forwarded to DM, Nadia',
    shortLabel: 'Fwd to DM',
    ownerUnit: 'DM Office Nadia',
    colorHex: '#059669',
    suboorField: 'suboorForwardedDm',
    sakshamField: 'sakshamForwardedDm',
  },
  {
    key: 'citizenship_granted',
    order: 7,
    label: 'Citizenship Granted',
    shortLabel: 'Granted',
    ownerUnit: 'DM Office Nadia',
    colorHex: '#B45309',
    suboorField: 'suboorCitizenshipGranted',
    sakshamField: 'sakshamCitizenshipGranted',
  },
];

export const VALIDATION_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  memoPattern: /^[a-zA-Z0-9_\-/().\s]+$/,
  datePattern: /^\d{4}-\d{2}-\d{2}$/,
  maxId: 128,
  maxDeskId: 64,
  maxDisplayName: 120,
  maxDesignation: 120,
  maxMemoNumber: 80,
  maxMessenger: 100,
  maxRemarks: 500,
  maxSummaryNotes: 1200,
  maxBottlenecks: 800,
  maxPendingMemoRefs: 400,
  maxNextShiftActions: 1000,
  maxFileName: 200,
  maxSheetName: 120,
  maxMappingSummary: 800,
  maxGpBreakdownSummary: 1500,
  maxChunkRecords: 100,
  maxFileCount: 50000,
} as const;

export type ApplicantCategory =
  | 'normal'
  | 'rescheduled_normal'
  | 'deficiency_before_verification'
  | 'deficiency_after_verification';

export type ExcelUploadCategoryChoice = ApplicantCategory | 'none';

export interface ApplicantCategoryMeta {
  id: ApplicantCategory;
  label: string;
  shortLabel: string;
}

export const APPLICANT_CATEGORIES: ApplicantCategoryMeta[] = [
  { id: 'normal', label: 'Normal Applicant', shortLabel: 'Normal' },
  {
    id: 'rescheduled_normal',
    label: 'Rescheduled Normal Applicant',
    shortLabel: 'Rescheduled Normal',
  },
  {
    id: 'deficiency_before_verification',
    label: 'Deficiency Before Verification',
    shortLabel: 'Deficiency (Before Verif.)',
  },
  {
    id: 'deficiency_after_verification',
    label: 'Deficiency After Verification',
    shortLabel: 'Deficiency (After Verif.)',
  },
];

export const VALID_APPLICANT_CATEGORIES = new Set<ApplicantCategory>([
  'normal',
  'rescheduled_normal',
  'deficiency_before_verification',
  'deficiency_after_verification',
]);

export function formatApplicantCategoryLabel(category: ApplicantCategory | 'none' | string | undefined): string {
  if (category === 'none') return 'No Category';
  const found = APPLICANT_CATEGORIES.find((c) => c.id === category);
  return found ? found.label : 'Normal Applicant';
}

export function formatApplicantCategoryShortLabel(
  category: ApplicantCategory | 'none' | string | undefined
): string {
  if (category === 'none') return 'No Category';
  const found = APPLICANT_CATEGORIES.find((c) => c.id === category);
  return found ? found.shortLabel : 'Normal';
}

/**
 * Enforces official CAA category-attendance transition rules:
 * - Absent Normal Applicant -> automatically classified as Rescheduled Normal Applicant.
 * - Rescheduled Normal Applicant once Present (Attended) -> moved out of Rescheduled Normal
 *   and kept in Normal Applicant as Present (Attended).
 * - Deficiency Before Verification / Deficiency After Verification preserve their category.
 */
export function normalizeApplicantCategory(
  rawCategory: unknown,
  attendance: 'Attended' | 'Absent' | 'Unknown'
): ApplicantCategory {
  const base: ApplicantCategory =
    typeof rawCategory === 'string' &&
    VALID_APPLICANT_CATEGORIES.has(rawCategory as ApplicantCategory)
      ? (rawCategory as ApplicantCategory)
      : 'normal';

  if (
    base === 'deficiency_before_verification' ||
    base === 'deficiency_after_verification'
  ) {
    return base;
  }

  if (attendance === 'Absent') {
    return 'rescheduled_normal';
  }
  if (base === 'rescheduled_normal' && attendance === 'Attended') {
    return 'normal';
  }
  return base;
}

/**
 * Extracts Applicant Name and Address of the Applicant from uploaded Excel fields:
 * - All letters and spaces before the 1st "," in Applicant Name are kept in "Applicant Name".
 * - Everything after the 1st "," is inserted into "Address of the Applicant"
 *   (combined without duplication if a separate address column was also mapped).
 */
export function splitApplicantNameAndAddress(
  rawName: unknown,
  rawAddress?: unknown
): { name: string; address: string } {
  const nameStr = typeof rawName === 'string' ? rawName.trim() : String(rawName ?? '').trim();
  const explicitAddr =
    typeof rawAddress === 'string' ? rawAddress.trim() : String(rawAddress ?? '').trim();

  if (!nameStr) {
    return { name: '', address: explicitAddr };
  }

  const commaIdx = nameStr.indexOf(',');
  if (commaIdx === -1) {
    return { name: nameStr, address: explicitAddr };
  }

  const beforeComma = nameStr.slice(0, commaIdx);
  const lettersAndSpaces = beforeComma
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanName = lettersAndSpaces || beforeComma.trim();
  const restAfterComma = nameStr.slice(commaIdx + 1).trim();

  let combinedAddr = explicitAddr;
  if (restAfterComma) {
    if (!explicitAddr) {
      combinedAddr = restAfterComma;
    } else if (!explicitAddr.toLowerCase().includes(restAfterComma.toLowerCase())) {
      combinedAddr = `${restAfterComma}, ${explicitAddr}`;
    }
  }

  return { name: cleanName, address: combinedAddr };
}

export type CallingEligibleCategory =
  | 'rescheduled_normal'
  | 'deficiency_before_verification'
  | 'deficiency_after_verification';

export const CALLING_ELIGIBLE_CATEGORIES: {
  id: CallingEligibleCategory;
  label: string;
  shortLabel: string;
}[] = [
  {
    id: 'rescheduled_normal',
    label: 'Absentee Applicant (Rescheduled Normal)',
    shortLabel: 'Absentee',
  },
  {
    id: 'deficiency_before_verification',
    label: 'Deficiency Before Verification',
    shortLabel: 'Deficiency (Before)',
  },
  {
    id: 'deficiency_after_verification',
    label: 'Deficiency After Verification',
    shortLabel: 'Deficiency (After)',
  },
];

export const VALID_CALLING_CATEGORIES = new Set<CallingEligibleCategory>([
  'rescheduled_normal',
  'deficiency_before_verification',
  'deficiency_after_verification',
]);

export type CallingOutcome = 'attended' | 'not_received' | 'will_attend_next_day';

export const CALLING_OUTCOMES: {
  id: CallingOutcome;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'attended', label: 'Attended', shortLabel: 'Attended' },
  { id: 'not_received', label: 'Not Received', shortLabel: 'Not Received' },
  {
    id: 'will_attend_next_day',
    label: 'Will be attend on next day',
    shortLabel: 'Will Attend Next Day',
  },
];

export const VALID_CALLING_OUTCOMES = new Set<CallingOutcome>([
  'attended',
  'not_received',
  'will_attend_next_day',
]);

export function formatCallingCategoryLabel(cat: CallingEligibleCategory | string | undefined): string {
  const found = CALLING_ELIGIBLE_CATEGORIES.find((c) => c.id === cat);
  return found ? found.label : 'Absentee Applicant';
}

export function formatCallingCategoryShortLabel(
  cat: CallingEligibleCategory | string | undefined
): string {
  const found = CALLING_ELIGIBLE_CATEGORIES.find((c) => c.id === cat);
  return found ? found.shortLabel : 'Absentee';
}

export function formatCallingOutcomeLabel(outcome: CallingOutcome | string | undefined): string {
  const found = CALLING_OUTCOMES.find((o) => o.id === outcome);
  return found ? found.label : 'Pending Call';
}

export function sanitizePhoneForTel(raw: string | undefined): string {
  if (!raw) return '';
  // Split if multiple numbers are separated by comma, slash, or semicolon and take first dialable segment
  const firstSegment = raw.split(/[,/;|\n]+/)[0] ?? raw;
  const cleaned = firstSegment.replace(/[^\d+]/g, '');
  return cleaned.length >= 6 ? cleaned : '';
}

export interface CallingQueueItem {
  appId: string;
  iasOfficer: IasOfficerKey;
  name: string;
  mobileNo: string;
  category: CallingEligibleCategory;
  attendance: 'Attended' | 'Absent' | 'Unknown';
}

export interface CallingQueueChunkDoc {
  id: string;
  deskId: string;
  chunkIndex: number;
  recordCount: number;
  items: CallingQueueItem[];
  updatedAtIso: string;
}

export interface CallingLogRecord {
  id: string;
  deskId: string;
  appId: string;
  iasOfficer: IasOfficerKey;
  applicantName: string;
  mobileNo: string;
  category: CallingEligibleCategory;
  callOutcome: CallingOutcome;
  remarks: string;
  callerName: string;
  callDate: string; // YYYY-MM-DD
  calledAtIso: string;
  syncedToRegistry: boolean;
}

export interface CategoryCounts {
  total: number;
  attended: number;
  absent: number;
  pending: number;
}

export type OfficerCategoryBreakdown = Record<ApplicantCategory, CategoryCounts>;

export interface DeskCategorySummary {
  suboor: OfficerCategoryBreakdown;
  saksham: OfficerCategoryBreakdown;
}

export function createEmptyOfficerCategoryBreakdown(): OfficerCategoryBreakdown {
  return {
    normal: { total: 0, attended: 0, absent: 0, pending: 0 },
    rescheduled_normal: { total: 0, attended: 0, absent: 0, pending: 0 },
    deficiency_before_verification: { total: 0, attended: 0, absent: 0, pending: 0 },
    deficiency_after_verification: { total: 0, attended: 0, absent: 0, pending: 0 },
  };
}

export interface DeskState extends DeskPipelineFields {
  deskId: string;
  officeName: string;
  district: string;
  portalTitle: string;
  reportDate: string;
  activeShift: ShiftName;
  suboorBaselineTotal: number;
  suboorBaselineAttended: number;
  sakshamBaselineTotal: number;
  sakshamBaselineAttended: number;
  categorySummary?: DeskCategorySummary;
  lastUpdatedBy: string;
  lastUpdatedUnit: StakeholderUnit;
  updatedAtIso?: string;
}

export type DeoDutyType = 'Scanning' | 'Uploading' | 'Forwarding';
export const DEO_DUTY_TYPES: DeoDutyType[] = ['Scanning', 'Uploading', 'Forwarding'];
export type DeoScheduleStatus = 'scheduled' | 'on_duty' | 'completed';

export interface DeoSchedule {
  id: string;
  deskId: string;
  scheduleDate: string;
  deoName: string;
  shift: ShiftName;
  duties: DeoDutyType[];
  iasOfficer: LotOfficerKey;
  assignedFiles: number;
  completedFiles: number;
  assignedScanning: number;
  assignedUploading: number;
  assignedForwarding: number;
  scannedFiles: number;
  uploadedFiles: number;
  forwardedFiles: number;
  status: DeoScheduleStatus;
  workstation: string;
  remarks: string;
  createdByName: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export type DeoAttendanceStatus = 'Present' | 'Checked Out';

export interface DeoAttendanceRecord {
  id: string;
  deskId: string;
  attendanceDate: string;
  deoAccountId: string;
  deoName: string;
  shift: ShiftName;
  status: DeoAttendanceStatus;
  checkInAtIso: string;
  checkOutAtIso?: string;
  workstation: string;
  remarks: string;
  recordedByName: string;
}

export type DispatchLotStatus = 'dispatched' | 'in_transit' | 'acknowledged' | 'returned';

export interface DispatchLot {
  id: string;
  deskId: string;
  memoNumber: string;
  dispatchDate: string;
  iasOfficer: LotOfficerKey;
  fromStage: PipelineStageKey;
  toStage: PipelineStageKey;
  fileCount: number;
  sendingUnit: StakeholderUnit;
  receivingUnit: StakeholderUnit;
  messengerName: string;
  remarks: string;
  status: DispatchLotStatus;
  createdByName: string;
  acknowledgedByName: string;
  acknowledgedAtStr: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ShiftLog {
  id: string;
  deskId: string;
  logDate: string;
  shift: ShiftName;
  iasOfficer: IasOfficerKey;
  stage: PipelineStageKey;
  filesProcessed: number;
  unit: StakeholderUnit;
  memoRef: string;
  remarks: string;
  createdByName: string;
  deoName?: string;
  autoForwardedSib?: boolean;
  createdAtIso: string;
}

export type HandoverStatus = 'pending' | 'acknowledged';

export interface ShiftHandover {
  id: string;
  deskId: string;
  handoverDate: string;
  outgoingShift: ShiftName;
  incomingShift: ShiftName;
  unit: StakeholderUnit;
  summaryNotes: string;
  bottlenecks: string;
  pendingPriorityCount: number;
  pendingMemoRefs: string;
  nextShiftActions: string;
  status: HandoverStatus;
  outgoingByName: string;
  incomingByName: string;
  acknowledgedAtStr: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ExcelImportRecord {
  id: string;
  deskId: string;
  iasOfficer: IasOfficerKey;
  fileName: string;
  sheetName: string;
  totalRows: number;
  attendedCount: number;
  absentCount: number;
  mappedScanning: number;
  mappedUploading: number;
  mappedForwardedSib: number;
  mappedSibInvestigated: number;
  mappedScreening: number;
  mappedForwardedDm: number;
  mappedCitizenshipGranted?: number;
  syncAppliedToPipeline: boolean;
  archivedRecordCount: number;
  updatedRecordCount?: number;
  addedRecordCount?: number;
  preservedRecordCount?: number;
  mergeMode?: ExcelMergeMode;
  applicantCategory?: ApplicantCategory;
  mappingSummary: string;
  gpBreakdownSummary: string;
  importedByName: string;
  createdAtIso: string;
}

export type SibReportCaseCategory = 'old_sep_2026' | 'both_required';

export const SIB_OLD_CASE_CUTOFF_ISO = '2026-09-30';

export interface MappedCaseRecord {
  appId: string;
  name: string;
  address?: string;
  mobileNo?: string;
  gp: string;
  hearingDate: string;
  attendance: 'Attended' | 'Absent' | 'Unknown';
  category?: ApplicantCategory;
  stage: PipelineStageKey | 'unassigned';
  sibReport?: boolean;
  spDcpReport?: boolean;
  sibReceivedDate?: string;
  spDcpReceivedDate?: string;
  sibReportCategory?: SibReportCaseCategory;
  memoNo: string;
  remarks: string;
  isOnHold?: boolean;
  holdReason?: string;
  holdInstruction?: string;
  heldAtIso?: string;
  heldByName?: string;
  unheldAtIso?: string;
  unheldByName?: string;
}

export interface SibVerificationSummary {
  sibReportCount: number;
  spDcpReportCount: number;
  oldCasesSep2026Count: number;
  otherCasesBothCompleteCount: number;
  pendingSpDcpCount: number;
  pendingSibCount: number;
  readyForNextStageCount: number;
  alreadyAdvancedCount: number;
}

export function createEmptySibVerificationSummary(): SibVerificationSummary {
  return {
    sibReportCount: 0,
    spDcpReportCount: 0,
    oldCasesSep2026Count: 0,
    otherCasesBothCompleteCount: 0,
    pendingSpDcpCount: 0,
    pendingSibCount: 0,
    readyForNextStageCount: 0,
    alreadyAdvancedCount: 0,
  };
}

export interface ExcelGpSummary {
  gp: string;
  total: number;
  attended: number;
  absent: number;
  unknownAttendance: number;
  scanned: number;
  uploaded: number;
  forwardedSib: number;
  forwardedDm: number;
  citizenshipGranted: number;
}

export interface OfficerExcelSummary {
  officer: IasOfficerKey;
  totalRecords: number;
  attended: number;
  absent: number;
  unknownAttendance: number;
  stageCumulative: Record<PipelineStageKey, number>;
  stageExact: Record<PipelineStageKey, number>;
  unassignedStage: number;
  hasStageData: boolean;
  sibSummary: SibVerificationSummary;
  gpBreakdown: ExcelGpSummary[];
  categoryBreakdown: OfficerCategoryBreakdown;
}

export interface ExcelReconciliationSummary {
  suboor: OfficerExcelSummary;
  saksham: OfficerExcelSummary;
  combinedTotal: number;
  combinedAttended: number;
  combinedAbsent: number;
  combinedUnknown: number;
  combinedStageCumulative: Record<PipelineStageKey, number>;
  combinedSibSummary: SibVerificationSummary;
  combinedGpBreakdown: ExcelGpSummary[];
  combinedCategoryBreakdown: OfficerCategoryBreakdown;
  hasRecords: boolean;
}

export type DeoSex = 'Male' | 'Female';
export const DEO_SEX_OPTIONS: DeoSex[] = ['Male', 'Female'];

export type DeoOfficeType = 'BSK' | 'VLE' | 'BDO Office';
export const DEO_OFFICE_OPTIONS: DeoOfficeType[] = ['BSK', 'VLE', 'BDO Office'];

export interface DeoRosterEntry {
  id: string;
  displayName: string;
  roleTitle: string;
  sex: DeoSex;
  office: DeoOfficeType;
  isActive: boolean;
  requiresPassword: boolean;
  contactPhone?: string;
  notes?: string;
}

export interface PortalUrlConfig {
  activePath: string;
  retiredPaths: string[];
  resetCount: number;
  updatedAtIso: string;
  updatedBy: string;
}

export type MorningSnapshotSource = 'auto_baseline' | 'auto_morning' | 'manual';

export interface MorningSnapshot {
  id: string;
  deskId: string;
  snapshotDate: string; // YYYY-MM-DD
  shiftLabel: string;
  suboorScanning: number;
  suboorUploading: number;
  suboorForwardedSib: number;
  suboorForwardedDm: number;
  suboorCitizenshipGranted: number;
  sakshamScanning: number;
  sakshamUploading: number;
  sakshamForwardedSib: number;
  sakshamForwardedDm: number;
  sakshamCitizenshipGranted: number;
  capturedBy: string;
  capturedAtIso: string;
  source: MorningSnapshotSource;
  remarks: string;
}

export type NavTabId =
  | 'overview'
  | 'deo-schedule'
  | 'deo-attendance'
  | 'pipeline'
  | 'dispatch'
  | 'shifts'
  | 'excel'
  | 'calling-desk'
  | 'calling-report'
  | 'daily-increment'
  | 'sitrep'
  | 'users'
  | 'manual';

export interface MenuTabCatalogItem {
  id: NavTabId;
  label: string;
  description: string;
  lockVisible?: boolean;
}

export const MENU_TAB_CATALOG: MenuTabCatalogItem[] = [
  {
    id: 'overview',
    label: 'Analytics Overview',
    description: 'Executive KPI summary, IAS hearing baseline & pipeline charts',
  },
  {
    id: 'deo-schedule',
    label: 'DEO Shift Schedule & Entry',
    description: 'Unified DEO shift targets, schedule PDF, and Scanning/Uploading entry desk',
  },
  {
    id: 'deo-attendance',
    label: 'DEO Attendance',
    description: 'Shift-wise DEO check-in/out register with timestamps and Admin PDF report',
  },
  {
    id: 'pipeline',
    label: '7-Stage Pipeline',
    description: 'Stage-by-stage scanning, uploading, SIB, screening, DM forwarding, and citizenship granted totals',
  },
  {
    id: 'dispatch',
    label: 'Dispatch Lots',
    description: 'Memo-tracked physical file dispatch lots across stakeholder units',
  },
  {
    id: 'shifts',
    label: '24×7 Shifts & Handover',
    description: 'Shift activity ledger and outgoing/incoming shift handover records',
  },
  {
    id: 'excel',
    label: 'Excel Data Mapping',
    description: 'Spreadsheet mapping, Searchable Case Registry, and XLSX export',
  },
  {
    id: 'calling-desk',
    label: 'Absentee & Deficiency Calling',
    description: 'Direct calling desk for Absentee, Deficiency Before & After Verification applicants',
  },
  {
    id: 'calling-report',
    label: 'Absentee Calling Report',
    description: 'Dedicated report of absentee & deficiency call outcomes, remarks, and caller metrics',
  },
  {
    id: 'daily-increment',
    label: 'Daily Increment Report',
    description: 'Morning-to-Morning daily Scanning, Uploading, SIB, Forwarded to DM & Granted increment report',
  },
  {
    id: 'sitrep',
    label: 'Situation Report (SITREP)',
    description: 'Consolidated situation report with multicolor PDF export',
  },
  {
    id: 'users',
    label: 'User Management',
    description: 'Admin-only accounts, passwords, menu visibility, and backups (always visible)',
    lockVisible: true,
  },
  {
    id: 'manual',
    label: 'User Manual',
    description: 'Role-wise step-by-step operating guide for the portal',
  },
];

export interface DeskSnapshotPayload {
  desk: DeskState;
  dispatchLots: DispatchLot[];
  shiftLogs: ShiftLog[];
  handovers: ShiftHandover[];
  deoSchedules: DeoSchedule[];
  deoAttendance?: DeoAttendanceRecord[];
  morningSnapshots?: MorningSnapshot[];
  excelImports: ExcelImportRecord[];
  archivedRecordTotal: number;
  portalUrl?: PortalUrlConfig;
  deoRoster?: DeoRosterEntry[];
  hiddenNavTabs?: NavTabId[];
}

export function getCurrentShiftByClock(date: Date = new Date()): ShiftName {
  const hour = date.getHours();
  if (hour >= 6 && hour < 9) return 'Morning';
  if (hour >= 9 && hour < 18) return 'Day';
  if (hour >= 18 && hour < 23) return 'Evening';
  return 'Night';
}

export function getTodayIsoDate(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getNextIsoDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return getTodayIsoDate(new Date(y, m - 1, d + 1));
}

export function formatShiftDateWindow(shift: ShiftName, isoDate?: string): string {
  const meta = SHIFTS.find((s) => s.id === shift);
  if (shift === 'Night' && isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return `11:00 PM (${isoDate}) – 5:00 AM (${getNextIsoDate(isoDate)})`;
  }
  return meta ? meta.window : shift;
}

export function getFilenameDateTimeStamp(date: Date = new Date()): string {
  const datePart = getTodayIsoDate(date);
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${datePart}-${hh}-${min}-${ss}`;
}

export function formatDmyDate(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

export function formatReportDateDisplay(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || 'Locked Date';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatSavedTimestamp(iso?: string, fallbackDate?: string): string {
  if (iso) {
    const dt = new Date(iso);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    }
  }
  return formatReportDateDisplay(fallbackDate);
}

export function formatExactTimestamp(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatOfficerName(officer: LotOfficerKey): string {
  if (officer === 'suboor') return IAS_BASELINES.suboor.fullName;
  if (officer === 'saksham') return IAS_BASELINES.saksham.fullName;
  return 'Combined (Both IAS)';
}

export function formatStageLabel(stage: PipelineStageKey | 'unassigned'): string {
  if (stage === 'unassigned') return 'Not Assigned';
  return PIPELINE_STAGES.find((s) => s.key === stage)?.label ?? stage;
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function toValidIsoDate(y: number, m: number, d: number): string {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseFlexibleDateToIso(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return toValidIsoDate(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 30000 && raw < 90000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      return toValidIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }
  const s = String(raw).trim();
  if (!s) return '';

  // Pure numeric Excel serial string
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial > 30000 && serial < 90000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      if (!Number.isNaN(dt.getTime())) {
        return toValidIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      }
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) {
    return toValidIsoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }

  // DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12) {
      return toValidIsoDate(year, month, day);
    }
    // Fallback if MM/DD/YYYY
    return toValidIsoDate(year, day, month);
  }

  // DD-Mon-YYYY or DD Mon YYYY
  const dMonY = s.match(/^(\d{1,2})[-\s/]+([A-Za-z]+)[-\s/,]+(\d{2,4})$/);
  if (dMonY) {
    const mNum = MONTH_NAME_TO_NUM[dMonY[2].toLowerCase()];
    let year = Number(dMonY[3]);
    if (year < 100) year += 2000;
    if (mNum) return toValidIsoDate(year, mNum, Number(dMonY[1]));
  }

  // Mon YYYY or Mon-YYYY (e.g., "Sep 2026", "September 2026")
  const monY = s.match(/^([A-Za-z]+)[-\s/,]+(\d{4})$/);
  if (monY) {
    const mNum = MONTH_NAME_TO_NUM[monY[1].toLowerCase()];
    if (mNum) return toValidIsoDate(Number(monY[2]), mNum, 1);
  }

  // YYYY-MM or MM/YYYY
  const ym = s.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ym) {
    return toValidIsoDate(Number(ym[1]), Number(ym[2]), 1);
  }
  const my = s.match(/^(\d{1,2})[-/](\d{4})$/);
  if (my) {
    return toValidIsoDate(Number(my[2]), Number(my[1]), 1);
  }

  return '';
}

export function isOnOrBeforeSep2026(rawDate?: string): boolean {
  const iso = parseFlexibleDateToIso(rawDate);
  if (!iso) return false;
  return iso <= SIB_OLD_CASE_CUTOFF_ISO;
}

export type DerivedVerificationStatusCode =
  | 'citizenship_granted'
  | 'forwarded_dm'
  | 'screening'
  | 'ready_next_stage_old'
  | 'ready_next_stage_both'
  | 'pending_sp_dcp'
  | 'pending_sib'
  | 'forwarded_sib'
  | 'uploading'
  | 'scanning'
  | 'unassigned';

export interface DerivedCaseVerificationStatus {
  code: DerivedVerificationStatusCode;
  label: string;
  shortLabel: string;
  isOldCase: boolean;
  hasSibReport: boolean;
  hasSpDcpReport: boolean;
  isReadyForNextStage: boolean;
  isAdvancedStage: boolean;
}

const DERIVED_STAGE_RANK_ORDER: PipelineStageKey[] = [
  'scanning',
  'uploading',
  'forwarded_sib',
  'sib_investigated',
  'screening',
  'forwarded_dm',
  'citizenship_granted',
];

export function deriveCaseVerificationStatus(
  rec: Pick<
    MappedCaseRecord,
    'stage' | 'sibReport' | 'spDcpReport' | 'sibReceivedDate' | 'spDcpReceivedDate' | 'sibReportCategory'
  >
): DerivedCaseVerificationStatus {
  const rank =
    rec.stage && rec.stage !== 'unassigned'
      ? DERIVED_STAGE_RANK_ORDER.indexOf(rec.stage)
      : -1;
  const isAdvancedStage = rank >= 4;
  const parsedSibIso = parseFlexibleDateToIso(rec.sibReceivedDate);
  const parsedSpDcpIso = parseFlexibleDateToIso(rec.spDcpReceivedDate);
  const isOldCase = parsedSibIso
    ? parsedSibIso <= SIB_OLD_CASE_CUTOFF_ISO
    : rec.sibReportCategory === 'old_sep_2026';

  // Report receive dates also evidence received status unless explicitly marked false
  const hasSibReport =
    rec.sibReport === true ||
    (Boolean(parsedSibIso) && rec.sibReport !== false) ||
    isAdvancedStage ||
    (rec.stage === 'sib_investigated' && rec.spDcpReport !== true && !parsedSpDcpIso);
  const hasSpDcpReport =
    rec.spDcpReport === true ||
    (Boolean(parsedSpDcpIso) && rec.spDcpReport !== false) ||
    (isAdvancedStage && !isOldCase && rec.spDcpReport !== false);

  if (rec.stage === 'citizenship_granted') {
    return {
      code: 'citizenship_granted',
      label: 'Citizenship Granted',
      shortLabel: 'Granted',
      isOldCase,
      hasSibReport,
      hasSpDcpReport,
      isReadyForNextStage: false,
      isAdvancedStage: true,
    };
  }
  if (rec.stage === 'forwarded_dm') {
    return {
      code: 'forwarded_dm',
      label: 'Forwarded to DM, Nadia',
      shortLabel: 'Fwd DM',
      isOldCase,
      hasSibReport,
      hasSpDcpReport,
      isReadyForNextStage: false,
      isAdvancedStage: true,
    };
  }
  if (rec.stage === 'screening') {
    return {
      code: 'screening',
      label: isOldCase
        ? 'Forwarded to Screening (Old Case ≤ Sep 2026 · SIB Cleared)'
        : 'Forwarded to Screening (Both SIB & SP/DCP Received)',
      shortLabel: 'Screening (Cleared)',
      isOldCase,
      hasSibReport,
      hasSpDcpReport,
      isReadyForNextStage: false,
      isAdvancedStage: true,
    };
  }

  if (isOldCase && hasSibReport) {
    return {
      code: 'ready_next_stage_old',
      label: 'Ready for Next Stage (Old Case ≤ Sep 2026)',
      shortLabel: 'Ready (Old ≤ Sep 26)',
      isOldCase: true,
      hasSibReport: true,
      hasSpDcpReport,
      isReadyForNextStage: true,
      isAdvancedStage: false,
    };
  }

  if (hasSibReport && hasSpDcpReport) {
    return {
      code: 'ready_next_stage_both',
      label: 'Ready for Next Stage (SIB + SP/DCP Complete)',
      shortLabel: 'Ready (Both Reports)',
      isOldCase: false,
      hasSibReport: true,
      hasSpDcpReport: true,
      isReadyForNextStage: true,
      isAdvancedStage: false,
    };
  }

  if (hasSibReport && !hasSpDcpReport) {
    return {
      code: 'pending_sp_dcp',
      label: 'SIB Report Received · Pending SP/DCP Report',
      shortLabel: 'Pending SP/DCP',
      isOldCase: false,
      hasSibReport: true,
      hasSpDcpReport: false,
      isReadyForNextStage: false,
      isAdvancedStage: false,
    };
  }

  if (!hasSibReport && hasSpDcpReport) {
    return {
      code: 'pending_sib',
      label: 'SP/DCP Report Received · Pending SIB Report',
      shortLabel: 'Pending SIB',
      isOldCase: false,
      hasSibReport: false,
      hasSpDcpReport: true,
      isReadyForNextStage: false,
      isAdvancedStage: false,
    };
  }

  if (rec.stage === 'forwarded_sib') {
    return {
      code: 'forwarded_sib',
      label: 'Forwarded to SIB (Awaiting Reports)',
      shortLabel: 'Fwd SIB',
      isOldCase: false,
      hasSibReport: false,
      hasSpDcpReport: false,
      isReadyForNextStage: false,
      isAdvancedStage: false,
    };
  }

  if (rec.stage === 'uploading') {
    return {
      code: 'uploading',
      label: 'Uploading',
      shortLabel: 'Uploading',
      isOldCase: false,
      hasSibReport: false,
      hasSpDcpReport: false,
      isReadyForNextStage: false,
      isAdvancedStage: false,
    };
  }

  if (rec.stage === 'scanning') {
    return {
      code: 'scanning',
      label: 'Scanning',
      shortLabel: 'Scanning',
      isOldCase: false,
      hasSibReport: false,
      hasSpDcpReport: false,
      isReadyForNextStage: false,
      isAdvancedStage: false,
    };
  }

  return {
    code: 'unassigned',
    label: 'Not Assigned',
    shortLabel: 'Not Assigned',
    isOldCase: false,
    hasSibReport: false,
    hasSpDcpReport: false,
    isReadyForNextStage: false,
    isAdvancedStage: false,
  };
}

/**
 * Enforces the Stage 4 -> Stage 5 forwarding gate:
 * - Old cases (SIB received on or before Sep 2026): SIB Report alone suffices to advance to Screening.
 * - New cases (after Sep 2026 or un-dated): BOTH SIB Report and SP/DCP Report are required to enter Screening.
 * - Higher stages (Forwarded to DM / Citizenship Granted) are never downgraded.
 */
export function evaluateStageWithVerificationGate(params: {
  baseStage: PipelineStageKey | 'unassigned';
  isOldCase: boolean;
  hasSibReport: boolean;
  hasSpDcpReport: boolean;
  enforceGate?: boolean;
  allowAutoAdvanceToScreening?: boolean;
}): {
  stage: PipelineStageKey | 'unassigned';
  blockedFromScreening: boolean;
  promotedToScreening: boolean;
} {
  const rank =
    params.baseStage !== 'unassigned'
      ? DERIVED_STAGE_RANK_ORDER.indexOf(params.baseStage)
      : -1;

  // Stage 6 (Forwarded to DM) and Stage 7 (Citizenship Granted) remain intact
  if (rank >= 5) {
    return {
      stage: params.baseStage,
      blockedFromScreening: false,
      promotedToScreening: false,
    };
  }

  const passesGate =
    (params.isOldCase && params.hasSibReport) ||
    (!params.isOldCase && params.hasSibReport && params.hasSpDcpReport);

  if (passesGate) {
    if (params.allowAutoAdvanceToScreening && rank < 4) {
      return {
        stage: 'screening',
        blockedFromScreening: false,
        promotedToScreening: true,
      };
    }
    if (rank < 3) {
      return {
        stage: 'sib_investigated',
        blockedFromScreening: false,
        promotedToScreening: false,
      };
    }
    return {
      stage: params.baseStage,
      blockedFromScreening: false,
      promotedToScreening: false,
    };
  }

  // Gate NOT passed
  if (params.enforceGate && params.baseStage === 'screening') {
    const heldStage: PipelineStageKey =
      params.hasSibReport || params.hasSpDcpReport ? 'sib_investigated' : 'forwarded_sib';
    return {
      stage: heldStage,
      blockedFromScreening: true,
      promotedToScreening: false,
    };
  }

  if (rank < 3 && (params.hasSibReport || params.hasSpDcpReport)) {
    return {
      stage: 'sib_investigated',
      blockedFromScreening: false,
      promotedToScreening: false,
    };
  }

  return {
    stage: params.baseStage,
    blockedFromScreening: false,
    promotedToScreening: false,
  };
}

export interface DmForwardingStatusBreakdown {
  citizenshipGranted: number;
  forwardedDmNotGranted: number;
  alreadyForwardedAll: number;
  pendingForwardToDm: number;
  suboorAlreadyForwarded: number;
  suboorNotGranted: number;
  suboorPendingDm: number;
  sakshamAlreadyForwarded: number;
  sakshamNotGranted: number;
  sakshamPendingDm: number;
}

export function deriveDmForwardingStatusFromDesk(
  desk: Pick<
    DeskPipelineFields,
    | 'suboorScreening'
    | 'suboorForwardedDm'
    | 'suboorCitizenshipGranted'
    | 'sakshamScreening'
    | 'sakshamForwardedDm'
    | 'sakshamCitizenshipGranted'
  >
): DmForwardingStatusBreakdown {
  const suboorAlreadyForwarded = Math.max(desk.suboorForwardedDm, desk.suboorCitizenshipGranted);
  const suboorNotGranted = Math.max(0, suboorAlreadyForwarded - desk.suboorCitizenshipGranted);
  const suboorPendingDm = Math.max(0, desk.suboorScreening - suboorAlreadyForwarded);

  const sakshamAlreadyForwarded = Math.max(
    desk.sakshamForwardedDm,
    desk.sakshamCitizenshipGranted
  );
  const sakshamNotGranted = Math.max(0, sakshamAlreadyForwarded - desk.sakshamCitizenshipGranted);
  const sakshamPendingDm = Math.max(0, desk.sakshamScreening - sakshamAlreadyForwarded);

  const citizenshipGranted = desk.suboorCitizenshipGranted + desk.sakshamCitizenshipGranted;
  const alreadyForwardedAll = suboorAlreadyForwarded + sakshamAlreadyForwarded;
  const forwardedDmNotGranted = suboorNotGranted + sakshamNotGranted;
  const pendingForwardToDm = suboorPendingDm + sakshamPendingDm;

  return {
    citizenshipGranted,
    forwardedDmNotGranted,
    alreadyForwardedAll,
    pendingForwardToDm,
    suboorAlreadyForwarded,
    suboorNotGranted,
    suboorPendingDm,
    sakshamAlreadyForwarded,
    sakshamNotGranted,
    sakshamPendingDm,
  };
}
