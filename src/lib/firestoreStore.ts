import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from './supabaseDb';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, type AppAuthUser as User } from './supabase';
import { db } from './supabaseDb';
import {
  handleFirestoreError,
  isFirestoreQuotaExceeded,
  isQuotaExceededError,
  markFirestoreQuotaExceeded,
  OperationType,
} from './firestoreErrors';
import { validateDeoShiftAssignment } from './deoScheduleRules';
import {
  APPLICANT_CATEGORIES,
  DESK_ID,
  DISTRICT_NAME,
  IAS_BASELINES,
  OFFICE_NAME,
  PORTAL_TITLE,
  VALID_APPLICANT_CATEGORIES,
  VALID_CALLING_CATEGORIES,
  VALID_CALLING_OUTCOMES,
  createEmptyOfficerCategoryBreakdown,
  createEmptySibVerificationSummary,
  deriveCaseVerificationStatus,
  evaluateStageWithVerificationGate,
  formatApplicantCategoryLabel,
  getCurrentShiftByClock,
  getTodayIsoDate,
  isOnOrBeforeSep2026,
  normalizeApplicantCategory,
  parseFlexibleDateToIso,
  splitApplicantNameAndAddress,
  type AccessLevel,
  type ApplicantCategory,
  type AuthSession,
  type CallingEligibleCategory,
  type CallingLogRecord,
  type CallingOutcome,
  type CallingQueueChunkDoc,
  type CallingQueueItem,
  type DeoAttendanceRecord,
  type DeoDutyType,
  type DeoOfficeType,
  type DeoRosterEntry,
  type DeoSchedule,
  type DeoScheduleStatus,
  type DeoSex,
  type DeskCategorySummary,
  type DeskPipelineFields,
  type DeskSnapshotPayload,
  type DeskState,
  type DispatchLot,
  type DispatchLotStatus,
  type ExcelGpSummary,
  type ExcelImportRecord,
  type ExcelMergeMode,
  type ExcelReconciliationSummary,
  type ExcelUploadCategoryChoice,
  type IasOfficerKey,
  type LotOfficerKey,
  type MappedCaseRecord,
  type MorningSnapshot,
  type NavTabId,
  type OfficerCategoryBreakdown,
  type OfficerExcelSummary,
  type PipelineStageKey,
  type PortalUrlConfig,
  type ShiftHandover,
  type ShiftLog,
  type ShiftName,
  type SibReportCaseCategory,
  type SibVerificationSummary,
  type StakeholderUnit,
} from '../types/caa';

export const INITIAL_MORNING_BASELINE_DATE = '2026-12-09';
export const DEFAULT_PORTAL_ACTIVE_PATH = '/caa-rgt1-v2';

const VALID_UNITS = new Set<StakeholderUnit>([
  'BDO Desk',
  'IAS Nodal',
  'SIB Office',
  'Screening Cell',
  'DM Office Nadia',
]);

const VALID_SHIFTS = new Set<ShiftName>(['Morning', 'Day', 'Evening', 'Night']);

const VALID_STAGES = new Set<PipelineStageKey>([
  'scanning',
  'uploading',
  'forwarded_sib',
  'sib_investigated',
  'screening',
  'forwarded_dm',
  'citizenship_granted',
]);

const VALID_MANAGEABLE_NAV_TABS = new Set<NavTabId>([
  'overview',
  'deo-schedule',
  'deo-attendance',
  'pipeline',
  'dispatch',
  'shifts',
  'excel',
  'calling-desk',
  'calling-report',
  'daily-increment',
  'sitrep',
  'manual',
]);

const STAGE_ORDER: PipelineStageKey[] = [
  'scanning',
  'uploading',
  'forwarded_sib',
  'sib_investigated',
  'screening',
  'forwarded_dm',
  'citizenship_granted',
];

export interface DeskMemberRecord {
  uid: string;
  deskId: string;
  displayName: string;
  designation: string;
  unit: StakeholderUnit;
  role: 'operator' | 'coordinator' | 'admin';
  accessLevel: AccessLevel;
  deoName: string;
  status: 'active' | 'revoked';
  approvedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface MemberRequestRecord {
  uid: string;
  deskId: string;
  displayName: string;
  email: string;
  designation: string;
  requestedUnit: StakeholderUnit;
  requestedAccessLevel: 'view' | 'full' | 'deo';
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CaseChunkDoc {
  id: string;
  deskId: string;
  importId: string;
  iasOfficer: IasOfficerKey;
  chunkIndex: number;
  recordCount: number;
  records: MappedCaseRecord[];
  importedByUid: string;
}

export interface LiveFirestoreCache {
  desk: DeskState;
  portalUrl: PortalUrlConfig;
  hiddenNavTabs: NavTabId[];
  deoRoster: DeoRosterEntry[];
  deoSchedules: DeoSchedule[];
  deoAttendance: DeoAttendanceRecord[];
  morningSnapshots: MorningSnapshot[];
  dispatchLots: DispatchLot[];
  shiftLogs: ShiftLog[];
  handovers: ShiftHandover[];
  excelImports: ExcelImportRecord[];
  caseChunks: CaseChunkDoc[];
  callingQueueChunks: CallingQueueChunkDoc[];
  callingLogs: CallingLogRecord[];
  session: AuthSession | null;
}

export function defaultDeskState(): DeskState {
  return {
    deskId: DESK_ID,
    officeName: OFFICE_NAME,
    district: DISTRICT_NAME,
    portalTitle: PORTAL_TITLE,
    reportDate: getTodayIsoDate(),
    activeShift: getCurrentShiftByClock(),
    suboorBaselineTotal: IAS_BASELINES.suboor.totalHeardScheduled,
    suboorBaselineAttended: IAS_BASELINES.suboor.attended,
    sakshamBaselineTotal: IAS_BASELINES.saksham.totalHeardScheduled,
    sakshamBaselineAttended: IAS_BASELINES.saksham.attended,
    suboorScanning: 0,
    suboorUploading: 0,
    suboorForwardedSib: 0,
    suboorSibInvestigated: 0,
    suboorSibReport: 0,
    suboorSpDcpReport: 0,
    suboorScreening: 0,
    suboorForwardedDm: 0,
    suboorCitizenshipGranted: 0,
    sakshamScanning: 0,
    sakshamUploading: 0,
    sakshamForwardedSib: 0,
    sakshamSibInvestigated: 0,
    sakshamSibReport: 0,
    sakshamSpDcpReport: 0,
    sakshamScreening: 0,
    sakshamForwardedDm: 0,
    sakshamCitizenshipGranted: 0,
    lastUpdatedBy: 'System Baseline',
    lastUpdatedUnit: 'BDO Desk',
    updatedAtIso: new Date().toISOString(),
  };
}

export function defaultPortalUrl(): PortalUrlConfig {
  return {
    activePath: DEFAULT_PORTAL_ACTIVE_PATH,
    retiredPaths: ['/'],
    resetCount: 1,
    updatedAtIso: new Date().toISOString(),
    updatedBy: 'Prokash Barman, Admin',
  };
}

const liveCache: LiveFirestoreCache = {
  desk: defaultDeskState(),
  portalUrl: defaultPortalUrl(),
  hiddenNavTabs: [],
  deoRoster: [],
  deoSchedules: [],
  deoAttendance: [],
  morningSnapshots: [],
  dispatchLots: [],
  shiftLogs: [],
  handovers: [],
  excelImports: [],
  caseChunks: [],
  callingQueueChunks: [],
  callingLogs: [],
  session: null,
};

export function getLiveCache(): LiveFirestoreCache {
  return liveCache;
}

export function setLiveSession(session: AuthSession | null) {
  liveCache.session = session;
}

export function updateLiveCacheSlice<K extends keyof LiveFirestoreCache>(
  key: K,
  value: LiveFirestoreCache[K]
) {
  liveCache[key] = value;
}

export function buildSnapshotFromCache(): DeskSnapshotPayload {
  const archivedRecordTotal = liveCache.caseChunks.reduce(
    (sum, c) => sum + (Array.isArray(c.records) ? c.records.length : 0),
    0
  );
  return {
    desk: liveCache.desk,
    dispatchLots: liveCache.dispatchLots,
    shiftLogs: liveCache.shiftLogs,
    handovers: liveCache.handovers,
    deoSchedules: liveCache.deoSchedules,
    deoAttendance: liveCache.deoAttendance,
    morningSnapshots: liveCache.morningSnapshots,
    excelImports: liveCache.excelImports,
    archivedRecordTotal,
    portalUrl: liveCache.portalUrl,
    deoRoster: liveCache.deoRoster,
    hiddenNavTabs: liveCache.hiddenNavTabs,
  };
}

export function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: unknown }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      // ignore
    }
  }
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

export function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

export function clampInt(val: unknown, min: number, max: number, fallback = 0): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

export function makeSafeId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'doc';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(36).slice(2, 12);
  return `${safePrefix}_${Date.now().toString(36)}_${rand}`;
}

function sanitizeId(raw: unknown, fallbackPrefix: string): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    if (cleaned.length >= 1 && /^[a-zA-Z0-9_-]+$/.test(cleaned)) {
      return cleaned;
    }
  }
  return makeSafeId(fallbackPrefix);
}

function sanitizeDateStr(val: unknown, fallback?: string): string {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback ?? getTodayIsoDate();
}

function sanitizeUnit(val: unknown, fallback: StakeholderUnit = 'BDO Desk'): StakeholderUnit {
  return typeof val === 'string' && VALID_UNITS.has(val as StakeholderUnit)
    ? (val as StakeholderUnit)
    : fallback;
}

function sanitizeShift(val: unknown, fallback?: ShiftName): ShiftName {
  return typeof val === 'string' && VALID_SHIFTS.has(val as ShiftName)
    ? (val as ShiftName)
    : fallback ?? getCurrentShiftByClock();
}

function sanitizeStage(val: unknown, fallback: PipelineStageKey = 'scanning'): PipelineStageKey {
  return typeof val === 'string' && VALID_STAGES.has(val as PipelineStageKey)
    ? (val as PipelineStageKey)
    : fallback;
}

function sanitizeHiddenNavTabs(raw: unknown): NavTabId[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<NavTabId>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_MANAGEABLE_NAV_TABS.has(item as NavTabId)) {
      set.add(item as NavTabId);
    }
  }
  return Array.from(set).slice(0, 15);
}

function sanitizeDuties(raw: unknown): DeoDutyType[] {
  const valid: DeoDutyType[] = ['Scanning', 'Uploading', 'Forwarding'];
  if (!Array.isArray(raw)) return ['Scanning'];
  const out = Array.from(new Set(raw.filter((d): d is DeoDutyType => valid.includes(d as DeoDutyType))));
  return out.length > 0 ? out : ['Scanning'];
}

function sanitizeMemoNumber(val: unknown, fallback = 'MEMO-NA'): string {
  const cleaned = cleanStr(val, 80).replace(/[^a-zA-Z0-9_\-/().\s]/g, '').trim();
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function getIstDateAndHour(date: Date = new Date()): { isoDate: string; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const h = Number(get('hour'));
    if (y && m && d && Number.isFinite(h)) {
      return { isoDate: `${y}-${m}-${d}`, hour: h };
    }
  } catch {
    // fallback
  }
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  return {
    isoDate: `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(
      ist.getUTCDate()
    ).padStart(2, '0')}`,
    hour: ist.getUTCHours(),
  };
}

function requireCurrentUser(): { uid: string; email: string; displayName: string; session: AuthSession } {
  const user = auth.currentUser;
  if (!user || !user.uid) {
    throw new Error('Your session has ended. Please sign in with Google to continue.');
  }
  const session: AuthSession = liveCache.session ?? {
    accountId: user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL ? 'prokash_admin' : user.uid,
    displayName: user.displayName || user.email || 'Authorized Officer',
    roleTitle: user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL ? 'System Administrator' : 'Stakeholder Officer',
    accessLevel: user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL ? 'admin' : 'view',
    unit: 'BDO Desk',
  };
  return {
    uid: user.uid,
    email: user.email || '',
    displayName: session.displayName || user.displayName || 'Authorized Officer',
    session,
  };
}

export function isBootstrappedAdminUser(user: User | null | undefined): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      typeof user.email === 'string' &&
      user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );
}

// =========================================================================
// Document Parsers (Firestore -> App Types)
// =========================================================================

function parseOfficerCategoryBreakdown(raw: unknown): OfficerCategoryBreakdown {
  const out = createEmptyOfficerCategoryBreakdown();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const cat of APPLICANT_CATEGORIES) {
    const entry = obj[cat.id];
    if (entry && typeof entry === 'object') {
      const m = entry as Record<string, unknown>;
      const total = clampInt(m.total, 0, 200000, 0);
      const attended = clampInt(m.attended, 0, 200000, 0);
      const absent = clampInt(m.absent, 0, 200000, 0);
      const pending = clampInt(m.pending, 0, 200000, Math.max(0, total - attended));
      out[cat.id] = { total, attended, absent, pending };
    }
  }
  return out;
}

function parseCategorySummaryField(raw: unknown): DeskCategorySummary | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (!obj.suboor || !obj.saksham) return undefined;
  return {
    suboor: parseOfficerCategoryBreakdown(obj.suboor),
    saksham: parseOfficerCategoryBreakdown(obj.saksham),
  };
}

export function parseDeskStateDoc(data: DocumentData | undefined): DeskState {
  const base = defaultDeskState();
  if (!data) return base;
  const categorySummary = parseCategorySummaryField(data.categorySummary);
  return {
    deskId: DESK_ID,
    officeName: cleanStr(data.officeName, 160) || OFFICE_NAME,
    district: cleanStr(data.district, 80) || DISTRICT_NAME,
    portalTitle: cleanStr(data.portalTitle, 80) || PORTAL_TITLE,
    reportDate: sanitizeDateStr(data.reportDate, base.reportDate),
    activeShift: sanitizeShift(data.activeShift, base.activeShift),
    suboorBaselineTotal: clampInt(data.suboorBaselineTotal, 0, 200000, base.suboorBaselineTotal),
    suboorBaselineAttended: clampInt(data.suboorBaselineAttended, 0, 200000, base.suboorBaselineAttended),
    sakshamBaselineTotal: clampInt(data.sakshamBaselineTotal, 0, 200000, base.sakshamBaselineTotal),
    sakshamBaselineAttended: clampInt(data.sakshamBaselineAttended, 0, 200000, base.sakshamBaselineAttended),
    suboorScanning: clampInt(data.suboorScanning, 0, 200000, 0),
    suboorUploading: clampInt(data.suboorUploading, 0, 200000, 0),
    suboorForwardedSib: clampInt(data.suboorForwardedSib, 0, 200000, 0),
    suboorSibInvestigated: clampInt(data.suboorSibInvestigated, 0, 200000, 0),
    suboorSibReport: clampInt(data.suboorSibReport, 0, 200000, 0),
    suboorSpDcpReport: clampInt(data.suboorSpDcpReport, 0, 200000, 0),
    suboorScreening: clampInt(data.suboorScreening, 0, 200000, 0),
    suboorForwardedDm: clampInt(data.suboorForwardedDm, 0, 200000, 0),
    suboorCitizenshipGranted: clampInt(data.suboorCitizenshipGranted, 0, 200000, 0),
    sakshamScanning: clampInt(data.sakshamScanning, 0, 200000, 0),
    sakshamUploading: clampInt(data.sakshamUploading, 0, 200000, 0),
    sakshamForwardedSib: clampInt(data.sakshamForwardedSib, 0, 200000, 0),
    sakshamSibInvestigated: clampInt(data.sakshamSibInvestigated, 0, 200000, 0),
    sakshamSibReport: clampInt(data.sakshamSibReport, 0, 200000, 0),
    sakshamSpDcpReport: clampInt(data.sakshamSpDcpReport, 0, 200000, 0),
    sakshamScreening: clampInt(data.sakshamScreening, 0, 200000, 0),
    sakshamForwardedDm: clampInt(data.sakshamForwardedDm, 0, 200000, 0),
    sakshamCitizenshipGranted: clampInt(data.sakshamCitizenshipGranted, 0, 200000, 0),
    ...(categorySummary ? { categorySummary } : {}),
    lastUpdatedBy: cleanStr(data.lastUpdatedBy, 120) || 'System Baseline',
    lastUpdatedUnit: sanitizeUnit(data.lastUpdatedUnit, 'BDO Desk'),
    updatedAtIso: tsToIso(data.updatedAt),
  };
}

export function parseDeoScheduleDoc(id: string, d: DocumentData): DeoSchedule {
  return {
    id,
    deskId: DESK_ID,
    scheduleDate: sanitizeDateStr(d.scheduleDate),
    deoName: cleanStr(d.deoName, 120) || 'DEO',
    shift: sanitizeShift(d.shift),
    duties: sanitizeDuties(d.duties),
    iasOfficer: d.iasOfficer === 'suboor' || d.iasOfficer === 'saksham' || d.iasOfficer === 'combined' ? d.iasOfficer : 'combined',
    assignedFiles: clampInt(d.assignedFiles, 0, 100000, 0),
    completedFiles: clampInt(d.completedFiles, 0, 100000, 0),
    assignedScanning: clampInt(d.assignedScanning, 0, 100000, 0),
    assignedUploading: clampInt(d.assignedUploading, 0, 100000, 0),
    assignedForwarding: clampInt(d.assignedForwarding, 0, 100000, 0),
    scannedFiles: clampInt(d.scannedFiles, 0, 100000, 0),
    uploadedFiles: clampInt(d.uploadedFiles, 0, 100000, 0),
    forwardedFiles: clampInt(d.forwardedFiles, 0, 100000, 0),
    status: d.status === 'on_duty' || d.status === 'completed' ? d.status : 'scheduled',
    workstation: cleanStr(d.workstation, 100),
    remarks: cleanStr(d.remarks, 500),
    createdByName: cleanStr(d.createdByName, 120) || 'Admin',
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

export function parseDeoAttendanceDoc(id: string, d: DocumentData): DeoAttendanceRecord {
  const checkOut = cleanStr(d.checkOutAtIso, 40);
  return {
    id,
    deskId: DESK_ID,
    attendanceDate: sanitizeDateStr(d.attendanceDate),
    deoAccountId: cleanStr(d.deoAccountId, 128) || id,
    deoName: cleanStr(d.deoName, 120) || 'DEO',
    shift: sanitizeShift(d.shift),
    status: d.status === 'Checked Out' ? 'Checked Out' : 'Present',
    checkInAtIso: cleanStr(d.checkInAtIso, 40) || tsToIso(d.createdAt),
    ...(checkOut ? { checkOutAtIso: checkOut } : {}),
    workstation: cleanStr(d.workstation, 100),
    remarks: cleanStr(d.remarks, 500),
    recordedByName: cleanStr(d.recordedByName, 120) || 'DEO',
  };
}

export function parseMorningSnapshotDoc(id: string, d: DocumentData): MorningSnapshot {
  return {
    id,
    deskId: DESK_ID,
    snapshotDate: sanitizeDateStr(d.snapshotDate),
    shiftLabel: cleanStr(d.shiftLabel, 80) || 'Morning Shift Start (6:00 AM)',
    suboorScanning: clampInt(d.suboorScanning, 0, 200000, 0),
    suboorUploading: clampInt(d.suboorUploading, 0, 200000, 0),
    suboorForwardedSib: clampInt(d.suboorForwardedSib, 0, 200000, 0),
    suboorForwardedDm: clampInt(d.suboorForwardedDm, 0, 200000, 0),
    suboorCitizenshipGranted: clampInt(d.suboorCitizenshipGranted, 0, 200000, 0),
    sakshamScanning: clampInt(d.sakshamScanning, 0, 200000, 0),
    sakshamUploading: clampInt(d.sakshamUploading, 0, 200000, 0),
    sakshamForwardedSib: clampInt(d.sakshamForwardedSib, 0, 200000, 0),
    sakshamForwardedDm: clampInt(d.sakshamForwardedDm, 0, 200000, 0),
    sakshamCitizenshipGranted: clampInt(d.sakshamCitizenshipGranted, 0, 200000, 0),
    capturedBy: cleanStr(d.capturedBy, 120) || 'System Baseline',
    capturedAtIso: cleanStr(d.capturedAtIso, 40) || tsToIso(d.createdAt),
    source:
      d.source === 'auto_baseline' || d.source === 'auto_morning' || d.source === 'manual'
        ? d.source
        : 'manual',
    remarks: cleanStr(d.remarks, 500),
  };
}

export function parseDispatchLotDoc(id: string, d: DocumentData): DispatchLot {
  return {
    id,
    deskId: DESK_ID,
    memoNumber: cleanStr(d.memoNumber, 80),
    dispatchDate: sanitizeDateStr(d.dispatchDate),
    iasOfficer: d.iasOfficer === 'suboor' || d.iasOfficer === 'saksham' || d.iasOfficer === 'combined' ? d.iasOfficer : 'combined',
    fromStage: sanitizeStage(d.fromStage, 'scanning'),
    toStage: sanitizeStage(d.toStage, 'forwarded_sib'),
    fileCount: clampInt(d.fileCount, 1, 50000, 1),
    sendingUnit: sanitizeUnit(d.sendingUnit, 'BDO Desk'),
    receivingUnit: sanitizeUnit(d.receivingUnit, 'SIB Office'),
    messengerName: cleanStr(d.messengerName, 100),
    remarks: cleanStr(d.remarks, 500),
    status:
      d.status === 'in_transit' || d.status === 'acknowledged' || d.status === 'returned'
        ? d.status
        : 'dispatched',
    createdByName: cleanStr(d.createdByName, 120) || 'Officer',
    acknowledgedByName: cleanStr(d.acknowledgedByName, 120),
    acknowledgedAtStr: cleanStr(d.acknowledgedAtStr, 40),
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

export function parseShiftLogDoc(id: string, d: DocumentData): ShiftLog {
  const deoName = cleanStr(d.deoName, 120);
  return {
    id,
    deskId: DESK_ID,
    logDate: sanitizeDateStr(d.logDate),
    shift: sanitizeShift(d.shift),
    iasOfficer: d.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
    stage: sanitizeStage(d.stage, 'scanning'),
    filesProcessed: clampInt(d.filesProcessed, 1, 50000, 1),
    unit: sanitizeUnit(d.unit, 'BDO Desk'),
    memoRef: cleanStr(d.memoRef, 80),
    remarks: cleanStr(d.remarks, 500),
    createdByName: cleanStr(d.createdByName, 120) || 'Officer',
    ...(deoName ? { deoName } : {}),
    autoForwardedSib: Boolean(d.autoForwardedSib),
    createdAtIso: tsToIso(d.createdAt),
  };
}

export function parseHandoverDoc(id: string, d: DocumentData): ShiftHandover {
  return {
    id,
    deskId: DESK_ID,
    handoverDate: sanitizeDateStr(d.handoverDate),
    outgoingShift: sanitizeShift(d.outgoingShift),
    incomingShift: sanitizeShift(d.incomingShift),
    unit: sanitizeUnit(d.unit, 'BDO Desk'),
    summaryNotes: cleanStr(d.summaryNotes, 1200),
    bottlenecks: cleanStr(d.bottlenecks, 800),
    pendingPriorityCount: clampInt(d.pendingPriorityCount, 0, 50000, 0),
    pendingMemoRefs: cleanStr(d.pendingMemoRefs, 400),
    nextShiftActions: cleanStr(d.nextShiftActions, 1000),
    status: d.status === 'acknowledged' ? 'acknowledged' : 'pending',
    outgoingByName: cleanStr(d.outgoingByName, 120) || 'Officer',
    incomingByName: cleanStr(d.incomingByName, 120),
    acknowledgedAtStr: cleanStr(d.acknowledgedAtStr, 40),
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

export function parseExcelImportDoc(id: string, d: DocumentData): ExcelImportRecord {
  const applicantCategory =
    typeof d.applicantCategory === 'string' &&
    VALID_APPLICANT_CATEGORIES.has(d.applicantCategory as ApplicantCategory)
      ? (d.applicantCategory as ApplicantCategory)
      : undefined;
  return {
    id,
    deskId: DESK_ID,
    iasOfficer: d.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
    fileName: cleanStr(d.fileName, 200) || 'workbook.xlsx',
    sheetName: cleanStr(d.sheetName, 120) || 'Sheet1',
    totalRows: clampInt(d.totalRows, 0, 100000, 0),
    attendedCount: clampInt(d.attendedCount, 0, 100000, 0),
    absentCount: clampInt(d.absentCount, 0, 100000, 0),
    mappedScanning: clampInt(d.mappedScanning, 0, 100000, 0),
    mappedUploading: clampInt(d.mappedUploading, 0, 100000, 0),
    mappedForwardedSib: clampInt(d.mappedForwardedSib, 0, 100000, 0),
    mappedSibInvestigated: clampInt(d.mappedSibInvestigated, 0, 100000, 0),
    mappedScreening: clampInt(d.mappedScreening, 0, 100000, 0),
    mappedForwardedDm: clampInt(d.mappedForwardedDm, 0, 100000, 0),
    mappedCitizenshipGranted: clampInt(d.mappedCitizenshipGranted, 0, 100000, 0),
    syncAppliedToPipeline: Boolean(d.syncAppliedToPipeline),
    archivedRecordCount: clampInt(d.archivedRecordCount, 0, 100000, 0),
    updatedRecordCount: clampInt(d.updatedRecordCount, 0, 100000, 0),
    addedRecordCount: clampInt(d.addedRecordCount, 0, 100000, 0),
    preservedRecordCount: clampInt(d.preservedRecordCount, 0, 100000, 0),
    mergeMode:
      d.mergeMode === 'update_existing_only'
        ? 'update_existing_only'
        : d.mergeMode === 'replace_officer'
        ? 'replace_officer'
        : 'merge_append',
    applicantCategory,
    mappingSummary: cleanStr(d.mappingSummary, 800),
    gpBreakdownSummary: cleanStr(d.gpBreakdownSummary, 1500),
    importedByName: cleanStr(d.importedByName, 120) || 'Admin',
    createdAtIso: tsToIso(d.createdAt),
  };
}

export function parseCaseChunkDoc(id: string, d: DocumentData): CaseChunkDoc {
  const rawRecords = Array.isArray(d.records) ? d.records : [];
  const records: MappedCaseRecord[] = rawRecords.map((r: Record<string, unknown>) => {
    const attendance: 'Attended' | 'Absent' | 'Unknown' =
      r?.attendance === 'Attended' || r?.attendance === 'Absent' ? r.attendance : 'Unknown';
    const split = splitApplicantNameAndAddress(r?.name, r?.address);
    const hasStoredCat =
      typeof r?.category === 'string' &&
      VALID_APPLICANT_CATEGORIES.has(r.category as ApplicantCategory);
    const parsedCategory: ApplicantCategory | undefined = hasStoredCat
      ? normalizeApplicantCategory(r.category, attendance)
      : attendance === 'Absent'
      ? 'rescheduled_normal'
      : undefined;
    const rawSibDate = cleanStr(r?.sibReceivedDate, 30);
    const parsedSibDate = rawSibDate ? parseFlexibleDateToIso(rawSibDate) || rawSibDate : '';
    const parsedSibIso = parseFlexibleDateToIso(parsedSibDate);
    const rawSpDcpDate = cleanStr(r?.spDcpReceivedDate, 30);
    const parsedSpDcpDate = rawSpDcpDate
      ? parseFlexibleDateToIso(rawSpDcpDate) || rawSpDcpDate
      : '';
    const parsedSibCat: SibReportCaseCategory | undefined = parsedSibIso
      ? parsedSibIso <= '2026-09-30'
        ? 'old_sep_2026'
        : 'both_required'
      : r?.sibReportCategory === 'old_sep_2026'
      ? 'old_sep_2026'
      : r?.sibReportCategory === 'both_required'
      ? 'both_required'
      : undefined;
    const isOnHold = r?.isOnHold === true;
    const holdReason = cleanStr(r?.holdReason, 160);
    const holdInstruction = cleanStr(r?.holdInstruction, 240);
    const heldAtIso = cleanStr(r?.heldAtIso, 40);
    const heldByName = cleanStr(r?.heldByName, 80);
    const unheldAtIso = cleanStr(r?.unheldAtIso, 40);
    const unheldByName = cleanStr(r?.unheldByName, 80);
    return {
      appId: cleanStr(r?.appId, 60),
      name: cleanStr(split.name, 80),
      address: cleanStr(split.address, 180),
      mobileNo: cleanStr(r?.mobileNo, 30),
      gp: cleanStr(r?.gp, 60) || 'Unspecified',
      hearingDate: cleanStr(r?.hearingDate, 30),
      attendance,
      ...(parsedCategory ? { category: parsedCategory } : {}),
      stage:
        typeof r?.stage === 'string' && VALID_STAGES.has(r.stage as PipelineStageKey)
          ? (r.stage as PipelineStageKey)
          : 'unassigned',
      ...(typeof r?.sibReport === 'boolean' ? { sibReport: r.sibReport } : {}),
      ...(typeof r?.spDcpReport === 'boolean' ? { spDcpReport: r.spDcpReport } : {}),
      ...(parsedSibDate ? { sibReceivedDate: parsedSibDate } : {}),
      ...(parsedSpDcpDate ? { spDcpReceivedDate: parsedSpDcpDate } : {}),
      ...(parsedSibCat ? { sibReportCategory: parsedSibCat } : {}),
      memoNo: cleanStr(r?.memoNo, 60),
      remarks: cleanStr(r?.remarks, 120),
      ...(isOnHold
        ? {
            isOnHold: true,
            ...(holdReason ? { holdReason } : {}),
            ...(holdInstruction ? { holdInstruction } : {}),
            ...(heldAtIso ? { heldAtIso } : {}),
            ...(heldByName ? { heldByName } : {}),
          }
        : {
            ...(unheldAtIso ? { unheldAtIso } : {}),
            ...(unheldByName ? { unheldByName } : {}),
          }),
    };
  });
  return {
    id,
    deskId: DESK_ID,
    importId: cleanStr(d.importId, 128) || 'imp_legacy',
    iasOfficer: d.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
    chunkIndex: clampInt(d.chunkIndex, 0, 1000, 0),
    recordCount: records.length,
    records,
    importedByUid: cleanStr(d.importedByUid, 128),
  };
}

export function parseDeskMemberDoc(id: string, d: DocumentData): DeskMemberRecord {
  const accessLevel: AccessLevel =
    d.accessLevel === 'admin' || d.accessLevel === 'full' || d.accessLevel === 'deo' || d.accessLevel === 'view'
      ? d.accessLevel
      : d.role === 'admin'
      ? 'admin'
      : d.role === 'coordinator'
      ? 'full'
      : 'view';
  return {
    uid: cleanStr(d.uid, 128) || id,
    deskId: DESK_ID,
    displayName: cleanStr(d.displayName, 120) || 'Authorized Officer',
    designation: cleanStr(d.designation, 120) || 'Stakeholder Officer',
    unit: sanitizeUnit(d.unit, 'BDO Desk'),
    role: d.role === 'admin' || d.role === 'coordinator' ? d.role : 'operator',
    accessLevel,
    deoName: cleanStr(d.deoName, 120),
    status: d.status === 'revoked' ? 'revoked' : 'active',
    approvedBy: cleanStr(d.approvedBy, 128) || 'Admin',
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

export function parseMemberRequestDoc(id: string, d: DocumentData): MemberRequestRecord {
  return {
    uid: cleanStr(d.uid, 128) || id,
    deskId: DESK_ID,
    displayName: cleanStr(d.displayName, 120) || 'Officer',
    email: cleanStr(d.email, 160),
    designation: cleanStr(d.designation, 120) || 'Stakeholder Officer',
    requestedUnit: sanitizeUnit(d.requestedUnit, 'BDO Desk'),
    requestedAccessLevel:
      d.requestedAccessLevel === 'full' || d.requestedAccessLevel === 'deo'
        ? d.requestedAccessLevel
        : 'view',
    note: cleanStr(d.note, 300),
    status: d.status === 'approved' || d.status === 'rejected' ? d.status : 'pending',
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

// =========================================================================
// Non-Destructive Admin Bootstrap (Runs ONLY when docs do NOT exist!)
// =========================================================================

let activeBootstrapPromise: Promise<void> | null = null;
const writtenAutoMorningDates = new Set<string>();

export async function awaitBootstrapIfRunning(): Promise<void> {
  if (activeBootstrapPromise) {
    try {
      await activeBootstrapPromise;
    } catch {
      // handled inside ensureDeskBootstrappedForAdmin
    }
  }
}

export async function ensureDeskBootstrappedForAdmin(user: User): Promise<void> {
  if (isFirestoreQuotaExceeded()) return;
  if (activeBootstrapPromise) return activeBootstrapPromise;
  activeBootstrapPromise = runDeskBootstrapForAdmin(user)
    .catch((err) => {
      if (isQuotaExceededError(err)) {
        markFirestoreQuotaExceeded();
      }
      throw err;
    })
    .finally(() => {
      activeBootstrapPromise = null;
    });
  return activeBootstrapPromise;
}

const CANONICAL_DESK_KEYS = [
  'deskId', 'officeName', 'district', 'portalTitle', 'reportDate', 'activeShift',
  'suboorBaselineTotal', 'suboorBaselineAttended',
  'sakshamBaselineTotal', 'sakshamBaselineAttended',
  'suboorScanning', 'suboorUploading', 'suboorForwardedSib',
  'suboorSibInvestigated', 'suboorScreening', 'suboorForwardedDm', 'suboorCitizenshipGranted',
  'sakshamScanning', 'sakshamUploading', 'sakshamForwardedSib',
  'sakshamSibInvestigated', 'sakshamScreening', 'sakshamForwardedDm', 'sakshamCitizenshipGranted',
  'lastUpdatedBy', 'lastUpdatedUnit', 'createdAt', 'updatedAt',
] as const;

const CANONICAL_DESK_OPTIONAL_KEYS = new Set<string>([
  'categorySummary',
  'suboorSibReport',
  'suboorSpDcpReport',
  'sakshamSibReport',
  'sakshamSpDcpReport',
]);

function isCanonicalDeskDoc(data: DocumentData | undefined): boolean {
  if (!data) return false;
  const canonicalSet = new Set<string>(CANONICAL_DESK_KEYS);
  const keys = Object.keys(data);
  for (const k of CANONICAL_DESK_KEYS) {
    if (!(k in data)) return false;
  }
  for (const k of keys) {
    if (!canonicalSet.has(k) && !CANONICAL_DESK_OPTIONAL_KEYS.has(k)) return false;
  }
  if ('categorySummary' in data) {
    const cs = data.categorySummary as Record<string, unknown> | undefined;
    if (!cs || typeof cs !== 'object' || Object.keys(cs).length !== 2 || !cs.suboor || !cs.saksham) {
      return false;
    }
  }
  return (
    data.deskId === DESK_ID &&
    (data.createdAt instanceof Timestamp || typeof data.createdAt === 'string') &&
    (data.updatedAt instanceof Timestamp || typeof data.updatedAt === 'string') &&
    typeof data.reportDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.reportDate) &&
    VALID_SHIFTS.has(data.activeShift as ShiftName) &&
    VALID_UNITS.has(data.lastUpdatedUnit as StakeholderUnit)
  );
}

function buildCanonicalDeskPayload(desk: DeskState, existingCreatedAt?: unknown) {
  return {
    deskId: DESK_ID,
    officeName: cleanStr(desk.officeName, 160) || OFFICE_NAME,
    district: cleanStr(desk.district, 80) || DISTRICT_NAME,
    portalTitle: cleanStr(desk.portalTitle, 80) || PORTAL_TITLE,
    reportDate: sanitizeDateStr(desk.reportDate, getTodayIsoDate()),
    activeShift: sanitizeShift(desk.activeShift),
    suboorBaselineTotal: clampInt(desk.suboorBaselineTotal, 0, 200000, IAS_BASELINES.suboor.totalHeardScheduled),
    suboorBaselineAttended: clampInt(desk.suboorBaselineAttended, 0, 200000, IAS_BASELINES.suboor.attended),
    sakshamBaselineTotal: clampInt(desk.sakshamBaselineTotal, 0, 200000, IAS_BASELINES.saksham.totalHeardScheduled),
    sakshamBaselineAttended: clampInt(desk.sakshamBaselineAttended, 0, 200000, IAS_BASELINES.saksham.attended),
    suboorScanning: clampInt(desk.suboorScanning, 0, 200000, 0),
    suboorUploading: clampInt(desk.suboorUploading, 0, 200000, 0),
    suboorForwardedSib: clampInt(desk.suboorForwardedSib, 0, 200000, 0),
    suboorSibInvestigated: clampInt(desk.suboorSibInvestigated, 0, 200000, 0),
    suboorSibReport: clampInt(desk.suboorSibReport, 0, 200000, 0),
    suboorSpDcpReport: clampInt(desk.suboorSpDcpReport, 0, 200000, 0),
    suboorScreening: clampInt(desk.suboorScreening, 0, 200000, 0),
    suboorForwardedDm: clampInt(desk.suboorForwardedDm, 0, 200000, 0),
    suboorCitizenshipGranted: clampInt(desk.suboorCitizenshipGranted, 0, 200000, 0),
    sakshamScanning: clampInt(desk.sakshamScanning, 0, 200000, 0),
    sakshamUploading: clampInt(desk.sakshamUploading, 0, 200000, 0),
    sakshamForwardedSib: clampInt(desk.sakshamForwardedSib, 0, 200000, 0),
    sakshamSibInvestigated: clampInt(desk.sakshamSibInvestigated, 0, 200000, 0),
    sakshamSibReport: clampInt(desk.sakshamSibReport, 0, 200000, 0),
    sakshamSpDcpReport: clampInt(desk.sakshamSpDcpReport, 0, 200000, 0),
    sakshamScreening: clampInt(desk.sakshamScreening, 0, 200000, 0),
    sakshamForwardedDm: clampInt(desk.sakshamForwardedDm, 0, 200000, 0),
    sakshamCitizenshipGranted: clampInt(desk.sakshamCitizenshipGranted, 0, 200000, 0),
    ...(desk.categorySummary ? { categorySummary: desk.categorySummary } : {}),
    lastUpdatedBy: cleanStr(desk.lastUpdatedBy, 120) || 'Prokash Barman, Admin',
    lastUpdatedUnit: sanitizeUnit(desk.lastUpdatedUnit, 'BDO Desk'),
    createdAt:
      existingCreatedAt instanceof Timestamp ||
      (typeof existingCreatedAt === 'string' && existingCreatedAt.length > 0)
        ? existingCreatedAt
        : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function runDeskBootstrapForAdmin(user: User): Promise<void> {
  const deskRef = doc(db, 'desks', DESK_ID);
  const portalStateRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  const settingsRef = doc(db, 'desks', DESK_ID, 'portalSettings', 'config');
  const memberRef = doc(db, 'desks', DESK_ID, 'members', user.uid);
  const userProfileRef = doc(db, 'users', user.uid);

  try {
    const [deskSnap, liveSnap, settingsSnap, memberSnap, userSnap] = await Promise.all([
      getDoc(deskRef),
      getDoc(portalStateRef),
      getDoc(settingsRef),
      getDoc(memberRef),
      getDoc(userProfileRef),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    const base = defaultDeskState();

    if (!deskSnap.exists()) {
      batch.set(deskRef, buildCanonicalDeskPayload(base));
      hasWrites = true;
    }

    if (!liveSnap.exists()) {
      batch.set(portalStateRef, buildCanonicalDeskPayload(base));
      hasWrites = true;
    }

    if (!settingsSnap.exists()) {
      batch.set(settingsRef, {
        deskId: DESK_ID,
        hiddenNavTabs: [],
        activePath: DEFAULT_PORTAL_ACTIVE_PATH,
        retiredPaths: ['/'],
        resetCount: 1,
        updatedBy: 'Prokash Barman, Admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!memberSnap.exists()) {
      batch.set(memberRef, {
        uid: user.uid,
        deskId: DESK_ID,
        displayName:
          user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
            ? 'Prokash Barman, Admin'
            : cleanStr(user.displayName, 120) || 'System Administrator',
        designation: 'System Administrator',
        unit: 'BDO Desk',
        role: 'admin',
        accessLevel: 'admin',
        deoName: '',
        status: 'active',
        approvedBy: 'System Bootstrap',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!userSnap.exists()) {
      batch.set(userProfileRef, {
        uid: user.uid,
        displayName: cleanStr(user.displayName, 120) || 'Prokash Barman, Admin',
        email: cleanStr(user.email, 160),
        photoURL: cleanStr(user.photoURL, 500),
        designation: 'System Administrator',
        requestedUnit: 'BDO Desk',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }

    // Ensure initial 09-12-2026 morning baseline exists only if morningSnapshots collection is empty
    const msnapCol = collection(db, 'desks', DESK_ID, 'morningSnapshots');
    const existingSnaps = await getDocs(query(msnapCol, where('deskId', '==', DESK_ID), limit(1)));
    if (existingSnaps.empty) {
      const currentDesk = liveSnap.exists() ? parseDeskStateDoc(liveSnap.data()) : base;
      const snapId = `msnap_${INITIAL_MORNING_BASELINE_DATE.replace(/-/g, '')}_base`;
      await setDoc(doc(db, 'desks', DESK_ID, 'morningSnapshots', snapId), {
        deskId: DESK_ID,
        snapshotDate: INITIAL_MORNING_BASELINE_DATE,
        shiftLabel: 'Morning Shift Start (6:00 AM)',
        suboorScanning: currentDesk.suboorScanning,
        suboorUploading: currentDesk.suboorUploading,
        suboorForwardedSib: currentDesk.suboorForwardedSib,
        suboorForwardedDm: currentDesk.suboorForwardedDm,
        suboorCitizenshipGranted: currentDesk.suboorCitizenshipGranted,
        sakshamScanning: currentDesk.sakshamScanning,
        sakshamUploading: currentDesk.sakshamUploading,
        sakshamForwardedSib: currentDesk.sakshamForwardedSib,
        sakshamForwardedDm: currentDesk.sakshamForwardedDm,
        sakshamCitizenshipGranted: currentDesk.sakshamCitizenshipGranted,
        capturedBy: 'System Baseline (Current Report)',
        capturedByUid: user.uid,
        capturedAtIso: new Date().toISOString(),
        source: 'auto_baseline',
        remarks: 'Initial Morning Shift Started Report (09-12-2026) captured from live report.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}`);
  }
}

// Helper: ensure today's 6 AM IST morning snapshot exists (appended to batch when missing)
function appendAutoMorningSnapshotIfNeeded(
  batch: ReturnType<typeof writeBatch>,
  currentDesk: DeskState,
  uid: string
) {
  const { isoDate: todayIst, hour: istHour } = getIstDateAndHour();
  if (todayIst > INITIAL_MORNING_BASELINE_DATE && istHour >= 6) {
    const exists =
      writtenAutoMorningDates.has(todayIst) ||
      liveCache.morningSnapshots.some((s) => s.snapshotDate === todayIst);
    if (!exists) {
      writtenAutoMorningDates.add(todayIst);
      const snapId = `msnap_${todayIst.replace(/-/g, '')}_auto`;
      batch.set(doc(db, 'desks', DESK_ID, 'morningSnapshots', snapId), {
        deskId: DESK_ID,
        snapshotDate: todayIst,
        shiftLabel: 'Morning Shift Start (6:00 AM)',
        suboorScanning: clampInt(currentDesk.suboorScanning, 0, 200000, 0),
        suboorUploading: clampInt(currentDesk.suboorUploading, 0, 200000, 0),
        suboorForwardedSib: clampInt(currentDesk.suboorForwardedSib, 0, 200000, 0),
        suboorForwardedDm: clampInt(currentDesk.suboorForwardedDm, 0, 200000, 0),
        suboorCitizenshipGranted: clampInt(currentDesk.suboorCitizenshipGranted, 0, 200000, 0),
        sakshamScanning: clampInt(currentDesk.sakshamScanning, 0, 200000, 0),
        sakshamUploading: clampInt(currentDesk.sakshamUploading, 0, 200000, 0),
        sakshamForwardedSib: clampInt(currentDesk.sakshamForwardedSib, 0, 200000, 0),
        sakshamForwardedDm: clampInt(currentDesk.sakshamForwardedDm, 0, 200000, 0),
        sakshamCitizenshipGranted: clampInt(currentDesk.sakshamCitizenshipGranted, 0, 200000, 0),
        capturedBy: 'System Auto-Capture (Morning Shift Start)',
        capturedByUid: uid,
        capturedAtIso: new Date().toISOString(),
        source: 'auto_morning',
        remarks: `Auto-captured at Morning Shift start (6:00 AM IST window) on ${todayIst}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }
}

// =========================================================================
// Member Access Request & Approval Operations
// =========================================================================

export async function submitAccessRequest(
  user: User,
  input: {
    displayName: string;
    designation: string;
    requestedUnit: StakeholderUnit;
    requestedAccessLevel: 'view' | 'full' | 'deo';
    note: string;
  }
): Promise<void> {
  const userProfileRef = doc(db, 'users', user.uid);
  const reqRef = doc(db, 'desks', DESK_ID, 'memberRequests', user.uid);
  const displayName = cleanStr(input.displayName, 120) || cleanStr(user.displayName, 120) || 'Officer';
  const designation = cleanStr(input.designation, 120) || 'Stakeholder Officer';
  const requestedUnit = sanitizeUnit(input.requestedUnit, 'BDO Desk');
  const requestedAccessLevel =
    input.requestedAccessLevel === 'full' || input.requestedAccessLevel === 'deo'
      ? input.requestedAccessLevel
      : 'view';
  const note = cleanStr(input.note, 300);

  try {
    const [uSnap, rSnap] = await Promise.all([getDoc(userProfileRef), getDoc(reqRef)]);
    const batch = writeBatch(db);
    if (!uSnap.exists()) {
      batch.set(userProfileRef, {
        uid: user.uid,
        displayName,
        email: cleanStr(user.email, 160),
        photoURL: cleanStr(user.photoURL, 500),
        designation,
        requestedUnit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(userProfileRef, {
        displayName,
        photoURL: cleanStr(user.photoURL, 500),
        designation,
        requestedUnit,
        updatedAt: serverTimestamp(),
      });
    }

    if (!rSnap.exists()) {
      batch.set(reqRef, {
        uid: user.uid,
        deskId: DESK_ID,
        displayName,
        email: cleanStr(user.email, 160),
        designation,
        requestedUnit,
        requestedAccessLevel,
        note,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (rSnap.data()?.status === 'pending') {
      batch.update(reqRef, {
        displayName,
        designation,
        requestedUnit,
        requestedAccessLevel,
        note,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/memberRequests/${user.uid}`);
  }
}

export async function approveMemberRequest(
  req: MemberRequestRecord,
  options: {
    accessLevel: AccessLevel;
    unit: StakeholderUnit;
    deoName?: string;
    displayName?: string;
    designation?: string;
  }
): Promise<void> {
  const { displayName: adminName } = requireCurrentUser();
  const memberRef = doc(db, 'desks', DESK_ID, 'members', req.uid);
  const reqRef = doc(db, 'desks', DESK_ID, 'memberRequests', req.uid);
  const adminRef = doc(db, 'admins', req.uid);

  const role: 'operator' | 'coordinator' | 'admin' =
    options.accessLevel === 'admin'
      ? 'admin'
      : options.accessLevel === 'full'
      ? 'coordinator'
      : 'operator';

  const finalDisplayName = cleanStr(options.displayName || req.displayName, 120) || 'Officer';
  const finalDesignation = cleanStr(options.designation || req.designation, 120) || 'Stakeholder Officer';
  const finalDeoName =
    options.accessLevel === 'deo'
      ? cleanStr(options.deoName || finalDisplayName, 120)
      : '';

  try {
    const existingMember = await getDoc(memberRef);
    const batch = writeBatch(db);

    if (!existingMember.exists()) {
      batch.set(memberRef, {
        uid: req.uid,
        deskId: DESK_ID,
        displayName: finalDisplayName,
        designation: finalDesignation,
        unit: sanitizeUnit(options.unit, req.requestedUnit),
        role,
        accessLevel: options.accessLevel,
        deoName: finalDeoName,
        status: 'active',
        approvedBy: cleanStr(adminName, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(memberRef, {
        displayName: finalDisplayName,
        designation: finalDesignation,
        unit: sanitizeUnit(options.unit, req.requestedUnit),
        role,
        accessLevel: options.accessLevel,
        deoName: finalDeoName,
        status: 'active',
        approvedBy: cleanStr(adminName, 128),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(reqRef, {
      status: 'approved',
      requestedUnit: sanitizeUnit(options.unit, req.requestedUnit),
      requestedAccessLevel:
        options.accessLevel === 'full' || options.accessLevel === 'deo'
          ? options.accessLevel
          : 'view',
      updatedAt: serverTimestamp(),
    });

    if (options.accessLevel === 'admin') {
      const existingAdmin = await getDoc(adminRef);
      if (!existingAdmin.exists()) {
        batch.set(adminRef, {
          uid: req.uid,
          email: cleanStr(req.email, 160),
          displayName: finalDisplayName,
          grantedBy: cleanStr(adminName, 128),
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/members/${req.uid}`);
  }
}

export async function rejectMemberRequest(uid: string): Promise<void> {
  const reqRef = doc(db, 'desks', DESK_ID, 'memberRequests', uid);
  try {
    await updateDoc(reqRef, {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/memberRequests/${uid}`);
  }
}

export async function updateDeskMember(
  memberUid: string,
  patch: {
    displayName?: string;
    designation?: string;
    unit?: StakeholderUnit;
    accessLevel?: AccessLevel;
    deoName?: string;
    status?: 'active' | 'revoked';
  }
): Promise<void> {
  const { displayName: adminName } = requireCurrentUser();
  const memberRef = doc(db, 'desks', DESK_ID, 'members', memberUid);
  try {
    const snap = await getDoc(memberRef);
    if (!snap.exists()) throw new Error('Member record not found.');
    const cur = parseDeskMemberDoc(memberUid, snap.data());
    const nextLevel = patch.accessLevel ?? cur.accessLevel;
    const nextRole: 'operator' | 'coordinator' | 'admin' =
      nextLevel === 'admin' ? 'admin' : nextLevel === 'full' ? 'coordinator' : 'operator';

    await updateDoc(memberRef, {
      displayName: cleanStr(patch.displayName ?? cur.displayName, 120) || cur.displayName,
      designation: cleanStr(patch.designation ?? cur.designation, 120),
      unit: sanitizeUnit(patch.unit ?? cur.unit, cur.unit),
      role: nextRole,
      accessLevel: nextLevel,
      deoName:
        nextLevel === 'deo'
          ? cleanStr(patch.deoName ?? (cur.deoName || cur.displayName), 120)
          : '',
      status: patch.status === 'revoked' ? 'revoked' : 'active',
      approvedBy: cleanStr(adminName, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/members/${memberUid}`);
  }
}

// =========================================================================
// DEO Roster Directory Operations
// =========================================================================

function sanitizeDeoSex(val: unknown, fallback: DeoSex = 'Male'): DeoSex {
  return val === 'Female' ? 'Female' : val === 'Male' ? 'Male' : fallback;
}

function sanitizeDeoOffice(val: unknown, fallback: DeoOfficeType = 'BSK'): DeoOfficeType {
  return val === 'BSK' || val === 'VLE' || val === 'BDO Office' ? val : fallback;
}

export async function createDeoRosterEntry(input: {
  displayName: string;
  roleTitle?: string;
  sex?: DeoSex;
  office?: DeoOfficeType;
  isActive?: boolean;
  notes?: string;
}): Promise<DeoRosterEntry> {
  const { uid } = requireCurrentUser();
  const displayName = cleanStr(input.displayName, 120);
  if (displayName.length < 2) {
    throw new Error('Enter a valid DEO full name (at least 2 characters).');
  }
  const exists = liveCache.deoRoster.some(
    (d) => d.displayName.trim().toLowerCase() === displayName.toLowerCase()
  );
  if (exists) {
    throw new Error(`DEO "${displayName}" is already registered in the roster.`);
  }
  const id = makeSafeId('deo');
  const roleTitle = cleanStr(input.roleTitle, 120) || 'Data Entry Operator';
  const sex = sanitizeDeoSex(input.sex, 'Male');
  const office = sanitizeDeoOffice(input.office, 'BSK');
  const isActive = typeof input.isActive === 'boolean' ? input.isActive : true;
  const notes = cleanStr(input.notes, 300);
  const ref = doc(db, 'desks', DESK_ID, 'deoRoster', id);
  try {
    await setDoc(ref, {
      deskId: DESK_ID,
      displayName,
      roleTitle,
      sex,
      office,
      isActive,
      notes,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created: DeoRosterEntry = {
      id,
      displayName,
      roleTitle,
      sex,
      office,
      isActive,
      requiresPassword: false,
      notes,
    };
    liveCache.deoRoster = [...liveCache.deoRoster, created].sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/deoRoster/${id}`);
  }
}

export async function updateDeoRosterEntry(
  id: string,
  input: {
    displayName?: string;
    roleTitle?: string;
    sex?: DeoSex;
    office?: DeoOfficeType;
    isActive?: boolean;
    notes?: string;
  }
): Promise<void> {
  const ref = doc(db, 'desks', DESK_ID, 'deoRoster', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('DEO roster entry not found.');
    const cur = snap.data();
    const nextDisplayName = cleanStr(input.displayName ?? cur.displayName, 120) || cur.displayName;
    const nextRoleTitle = cleanStr(input.roleTitle ?? cur.roleTitle, 120) || 'Data Entry Operator';
    const nextSex = sanitizeDeoSex(input.sex, sanitizeDeoSex(cur.sex, 'Male'));
    const nextOffice = sanitizeDeoOffice(input.office, sanitizeDeoOffice(cur.office, 'BSK'));
    const nextIsActive =
      typeof input.isActive === 'boolean' ? input.isActive : cur.isActive !== false;
    const nextNotes = cleanStr(input.notes ?? cur.notes, 300);
    await updateDoc(ref, {
      displayName: nextDisplayName,
      roleTitle: nextRoleTitle,
      sex: nextSex,
      office: nextOffice,
      isActive: nextIsActive,
      notes: nextNotes,
      updatedAt: serverTimestamp(),
    });
    liveCache.deoRoster = liveCache.deoRoster
      .map((entry) =>
        entry.id === id
          ? {
              ...entry,
              displayName: nextDisplayName,
              roleTitle: nextRoleTitle,
              sex: nextSex,
              office: nextOffice,
              isActive: nextIsActive,
              notes: nextNotes,
            }
          : entry
      )
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/deoRoster/${id}`);
  }
}

export async function deleteDeoRosterEntry(id: string): Promise<void> {
  const ref = doc(db, 'desks', DESK_ID, 'deoRoster', id);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `desks/${DESK_ID}/deoRoster/${id}`);
  }
}

// =========================================================================
// Portal Settings (Hidden Menu Tabs & Canonical URL)
// =========================================================================

export async function updateMenuVisibilityInFirestore(
  hiddenNavTabs: NavTabId[]
): Promise<{ ok: boolean; hiddenNavTabs: NavTabId[]; snapshot: DeskSnapshotPayload }> {
  const { displayName } = requireCurrentUser();
  const sanitized = sanitizeHiddenNavTabs(hiddenNavTabs);
  const ref = doc(db, 'desks', DESK_ID, 'portalSettings', 'config');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        deskId: DESK_ID,
        hiddenNavTabs: sanitized,
        activePath: liveCache.portalUrl.activePath || DEFAULT_PORTAL_ACTIVE_PATH,
        retiredPaths: liveCache.portalUrl.retiredPaths || ['/'],
        resetCount: liveCache.portalUrl.resetCount || 1,
        updatedBy: cleanStr(displayName, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        hiddenNavTabs: sanitized,
        updatedBy: cleanStr(displayName, 120),
        updatedAt: serverTimestamp(),
      });
    }
    liveCache.hiddenNavTabs = sanitized;
    return { ok: true, hiddenNavTabs: sanitized, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/portalSettings/config`);
  }
}

export async function resetPortalUrlInFirestore(
  customSlug?: string
): Promise<{ ok: boolean; portalUrl: PortalUrlConfig }> {
  const { displayName } = requireCurrentUser();
  const cur = liveCache.portalUrl;
  let nextPath: string;
  if (customSlug && customSlug.trim()) {
    const cleaned = customSlug.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(cleaned)) {
      throw new Error('Custom URL path must be 3–40 lowercase letters, numbers, or hyphens.');
    }
    nextPath = `/${cleaned}`;
  } else {
    const rand = Math.random().toString(16).slice(2, 10);
    nextPath = `/caa-rgt1-${rand}`;
  }

  const retiredSet = new Set<string>(cur.retiredPaths);
  retiredSet.add('/');
  retiredSet.add(cur.activePath);
  retiredSet.delete(nextPath);
  const retiredPaths = Array.from(retiredSet).slice(0, 50);
  const nextResetCount = (cur.resetCount || 1) + 1;
  const nowIso = new Date().toISOString();

  const ref = doc(db, 'desks', DESK_ID, 'portalSettings', 'config');
  try {
    await updateDoc(ref, {
      activePath: nextPath,
      retiredPaths,
      resetCount: nextResetCount,
      updatedBy: cleanStr(displayName, 120),
      updatedAt: serverTimestamp(),
    });
    const nextCfg: PortalUrlConfig = {
      activePath: nextPath,
      retiredPaths,
      resetCount: nextResetCount,
      updatedAtIso: nowIso,
      updatedBy: cleanStr(displayName, 120),
    };
    liveCache.portalUrl = nextCfg;
    return { ok: true, portalUrl: nextCfg };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/portalSettings/config`);
  }
}

// =========================================================================
// Pipeline Reconciliation Helper (Single Source of Truth)
// =========================================================================

function applyStageDeltaToDesk(
  desk: DeskState,
  officer: IasOfficerKey,
  stage: PipelineStageKey,
  delta: number
): DeskState {
  const next = { ...desk };
  const clamp = (val: number) => Math.max(0, Math.min(200000, Math.trunc(val)));
  if (officer === 'suboor') {
    if (stage === 'scanning') next.suboorScanning = clamp(next.suboorScanning + delta);
    else if (stage === 'uploading') next.suboorUploading = clamp(next.suboorUploading + delta);
    else if (stage === 'forwarded_sib') next.suboorForwardedSib = clamp(next.suboorForwardedSib + delta);
    else if (stage === 'sib_investigated') next.suboorSibInvestigated = clamp(next.suboorSibInvestigated + delta);
    else if (stage === 'screening') next.suboorScreening = clamp(next.suboorScreening + delta);
    else if (stage === 'forwarded_dm') next.suboorForwardedDm = clamp(next.suboorForwardedDm + delta);
    else if (stage === 'citizenship_granted') next.suboorCitizenshipGranted = clamp(next.suboorCitizenshipGranted + delta);
  } else {
    if (stage === 'scanning') next.sakshamScanning = clamp(next.sakshamScanning + delta);
    else if (stage === 'uploading') next.sakshamUploading = clamp(next.sakshamUploading + delta);
    else if (stage === 'forwarded_sib') next.sakshamForwardedSib = clamp(next.sakshamForwardedSib + delta);
    else if (stage === 'sib_investigated') next.sakshamSibInvestigated = clamp(next.sakshamSibInvestigated + delta);
    else if (stage === 'screening') next.sakshamScreening = clamp(next.sakshamScreening + delta);
    else if (stage === 'forwarded_dm') next.sakshamForwardedDm = clamp(next.sakshamForwardedDm + delta);
    else if (stage === 'citizenship_granted') next.sakshamCitizenshipGranted = clamp(next.sakshamCitizenshipGranted + delta);
  }
  return next;
}

async function fetchLatestLiveDesk(): Promise<DeskState> {
  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  const snap = await getDoc(liveRef);
  return snap.exists() ? parseDeskStateDoc(snap.data()) : { ...liveCache.desk };
}

// =========================================================================
// 1. Reconcile 7-Stage Pipeline Board
// =========================================================================

export async function reconcilePipelineInFirestore(input: {
  unit: StakeholderUnit;
  activeShift: ShiftName;
  counts: DeskPipelineFields;
  baselines?: {
    suboorBaselineTotal: number;
    suboorBaselineAttended: number;
    sakshamBaselineTotal: number;
    sakshamBaselineAttended: number;
  };
}): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  try {
    const cur = await fetchLatestLiveDesk();
    const next: DeskState = {
      ...cur,
      activeShift: sanitizeShift(input.activeShift, cur.activeShift),
      suboorBaselineTotal: input.baselines
        ? clampInt(input.baselines.suboorBaselineTotal, 0, 200000, cur.suboorBaselineTotal)
        : cur.suboorBaselineTotal,
      suboorBaselineAttended: input.baselines
        ? clampInt(input.baselines.suboorBaselineAttended, 0, 200000, cur.suboorBaselineAttended)
        : cur.suboorBaselineAttended,
      sakshamBaselineTotal: input.baselines
        ? clampInt(input.baselines.sakshamBaselineTotal, 0, 200000, cur.sakshamBaselineTotal)
        : cur.sakshamBaselineTotal,
      sakshamBaselineAttended: input.baselines
        ? clampInt(input.baselines.sakshamBaselineAttended, 0, 200000, cur.sakshamBaselineAttended)
        : cur.sakshamBaselineAttended,
      suboorScanning: clampInt(input.counts.suboorScanning, 0, 200000, cur.suboorScanning),
      suboorUploading: clampInt(input.counts.suboorUploading, 0, 200000, cur.suboorUploading),
      suboorForwardedSib: clampInt(input.counts.suboorForwardedSib, 0, 200000, cur.suboorForwardedSib),
      suboorSibInvestigated: clampInt(input.counts.suboorSibInvestigated, 0, 200000, cur.suboorSibInvestigated),
      suboorSibReport: clampInt(input.counts.suboorSibReport, 0, 200000, cur.suboorSibReport),
      suboorSpDcpReport: clampInt(input.counts.suboorSpDcpReport, 0, 200000, cur.suboorSpDcpReport),
      suboorScreening: clampInt(input.counts.suboorScreening, 0, 200000, cur.suboorScreening),
      suboorForwardedDm: clampInt(input.counts.suboorForwardedDm, 0, 200000, cur.suboorForwardedDm),
      suboorCitizenshipGranted: clampInt(input.counts.suboorCitizenshipGranted, 0, 200000, cur.suboorCitizenshipGranted),
      sakshamScanning: clampInt(input.counts.sakshamScanning, 0, 200000, cur.sakshamScanning),
      sakshamUploading: clampInt(input.counts.sakshamUploading, 0, 200000, cur.sakshamUploading),
      sakshamForwardedSib: clampInt(input.counts.sakshamForwardedSib, 0, 200000, cur.sakshamForwardedSib),
      sakshamSibInvestigated: clampInt(input.counts.sakshamSibInvestigated, 0, 200000, cur.sakshamSibInvestigated),
      sakshamSibReport: clampInt(input.counts.sakshamSibReport, 0, 200000, cur.sakshamSibReport),
      sakshamSpDcpReport: clampInt(input.counts.sakshamSpDcpReport, 0, 200000, cur.sakshamSpDcpReport),
      sakshamScreening: clampInt(input.counts.sakshamScreening, 0, 200000, cur.sakshamScreening),
      sakshamForwardedDm: clampInt(input.counts.sakshamForwardedDm, 0, 200000, cur.sakshamForwardedDm),
      sakshamCitizenshipGranted: clampInt(input.counts.sakshamCitizenshipGranted, 0, 200000, cur.sakshamCitizenshipGranted),
      lastUpdatedBy: cleanStr(displayName, 120),
      lastUpdatedUnit: sanitizeUnit(input.unit, 'BDO Desk'),
      updatedAtIso: new Date().toISOString(),
    };

    const batch = writeBatch(db);
    appendAutoMorningSnapshotIfNeeded(batch, cur, uid);
    batch.update(liveRef, {
      activeShift: next.activeShift,
      suboorBaselineTotal: next.suboorBaselineTotal,
      suboorBaselineAttended: next.suboorBaselineAttended,
      sakshamBaselineTotal: next.sakshamBaselineTotal,
      sakshamBaselineAttended: next.sakshamBaselineAttended,
      suboorScanning: next.suboorScanning,
      suboorUploading: next.suboorUploading,
      suboorForwardedSib: next.suboorForwardedSib,
      suboorSibInvestigated: next.suboorSibInvestigated,
      suboorSibReport: next.suboorSibReport,
      suboorSpDcpReport: next.suboorSpDcpReport,
      suboorScreening: next.suboorScreening,
      suboorForwardedDm: next.suboorForwardedDm,
      suboorCitizenshipGranted: next.suboorCitizenshipGranted,
      sakshamScanning: next.sakshamScanning,
      sakshamUploading: next.sakshamUploading,
      sakshamForwardedSib: next.sakshamForwardedSib,
      sakshamSibInvestigated: next.sakshamSibInvestigated,
      sakshamSibReport: next.sakshamSibReport,
      sakshamSpDcpReport: next.sakshamSpDcpReport,
      sakshamScreening: next.sakshamScreening,
      sakshamForwardedDm: next.sakshamForwardedDm,
      sakshamCitizenshipGranted: next.sakshamCitizenshipGranted,
      lastUpdatedBy: next.lastUpdatedBy,
      lastUpdatedUnit: next.lastUpdatedUnit,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    liveCache.desk = next;
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/portalState/live`);
  }
}

// =========================================================================
// 2. DEO Scan / Upload Entry (Atomic Reconciliation with Schedule + Logs + Live Desk)
// =========================================================================

export async function submitDeoEntryInFirestore(input: {
  logDate: string;
  iasOfficer: IasOfficerKey;
  stage: 'scanning' | 'uploading';
  filesProcessed: number;
  memoRef?: string;
  remarks?: string;
  deoName?: string;
  shift?: ShiftName;
  scheduleId?: string;
}): Promise<{ ok: boolean; autoForwardedSib: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName, session } = requireCurrentUser();
  const filesProcessed = clampInt(input.filesProcessed, 1, 50000, 0);
  if (filesProcessed < 1) {
    throw new Error('Files processed must be at least 1.');
  }
  const officer: IasOfficerKey = input.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
  const stage: 'scanning' | 'uploading' = input.stage === 'uploading' ? 'uploading' : 'scanning';
  const logDate = sanitizeDateStr(input.logDate);
  const shift = sanitizeShift(input.shift ?? session.deoShift, getCurrentShiftByClock());
  const effectiveDeoName =
    cleanStr(input.deoName, 120) ||
    cleanStr(session.deoName, 120) ||
    cleanStr(displayName, 120);
  const memoRef = cleanStr(input.memoRef, 80);
  const remarks = cleanStr(input.remarks, 500);
  const autoForwardedSib = stage === 'uploading';

  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  try {
    const curDesk = await fetchLatestLiveDesk();
    let nextDesk = applyStageDeltaToDesk(curDesk, officer, stage, filesProcessed);
    if (autoForwardedSib) {
      nextDesk = applyStageDeltaToDesk(nextDesk, officer, 'forwarded_sib', filesProcessed);
    }
    const actorLabel = cleanStr(`${effectiveDeoName} (DEO · ${shift})`, 120);
    nextDesk.activeShift = shift;
    nextDesk.lastUpdatedBy = actorLabel;
    nextDesk.lastUpdatedUnit = 'BDO Desk';
    nextDesk.updatedAtIso = new Date().toISOString();

    const batch = writeBatch(db);
    appendAutoMorningSnapshotIfNeeded(batch, curDesk, uid);

    // Update live DeskState atomically (strictly DEO-permitted fields)
    batch.update(liveRef, {
      activeShift: nextDesk.activeShift,
      suboorScanning: nextDesk.suboorScanning,
      suboorUploading: nextDesk.suboorUploading,
      suboorForwardedSib: nextDesk.suboorForwardedSib,
      sakshamScanning: nextDesk.sakshamScanning,
      sakshamUploading: nextDesk.sakshamUploading,
      sakshamForwardedSib: nextDesk.sakshamForwardedSib,
      lastUpdatedBy: nextDesk.lastUpdatedBy,
      lastUpdatedUnit: nextDesk.lastUpdatedUnit,
      updatedAt: serverTimestamp(),
    });

    // Primary shift log
    const mainLogId = makeSafeId('log');
    batch.set(doc(db, 'desks', DESK_ID, 'shiftLogs', mainLogId), {
      deskId: DESK_ID,
      logDate,
      shift,
      iasOfficer: officer,
      stage,
      filesProcessed,
      unit: 'BDO Desk',
      memoRef,
      remarks: remarks || `DEO ${stage} entry by ${effectiveDeoName}`,
      deoName: effectiveDeoName,
      autoForwardedSib,
      createdByUid: uid,
      createdByName: actorLabel,
      createdAt: serverTimestamp(),
    });

    // Auto-synced Forwarded to SIB log
    if (autoForwardedSib) {
      const sibLogId = makeSafeId('logsib');
      batch.set(doc(db, 'desks', DESK_ID, 'shiftLogs', sibLogId), {
        deskId: DESK_ID,
        logDate,
        shift,
        iasOfficer: officer,
        stage: 'forwarded_sib',
        filesProcessed,
        unit: 'BDO Desk',
        memoRef,
        remarks: `Auto-synced from DEO Uploading (${effectiveDeoName})`,
        deoName: effectiveDeoName,
        autoForwardedSib: true,
        createdByUid: uid,
        createdByName: actorLabel,
        createdAt: serverTimestamp(),
      });
    }

    // Reconcile matching DEO schedule row (by explicit scheduleId or matching date+DEO+shift)
    const targetSchedule =
      (input.scheduleId
        ? liveCache.deoSchedules.find((s) => s.id === input.scheduleId)
        : undefined) ??
      liveCache.deoSchedules.find(
        (s) =>
          s.scheduleDate === logDate &&
          s.shift === shift &&
          s.deoName.trim().toLowerCase() === effectiveDeoName.trim().toLowerCase() &&
          (s.iasOfficer === officer || s.iasOfficer === 'combined')
      ) ??
      liveCache.deoSchedules.find(
        (s) =>
          s.scheduleDate === logDate &&
          s.deoName.trim().toLowerCase() === effectiveDeoName.trim().toLowerCase()
      );

    if (targetSchedule) {
      const nextScanned =
        stage === 'scanning'
          ? clampInt(targetSchedule.scannedFiles + filesProcessed, 0, 100000)
          : targetSchedule.scannedFiles;
      const nextUploaded =
        stage === 'uploading'
          ? clampInt(targetSchedule.uploadedFiles + filesProcessed, 0, 100000)
          : targetSchedule.uploadedFiles;
      const nextForwarded = autoForwardedSib
        ? clampInt(targetSchedule.forwardedFiles + filesProcessed, 0, 100000)
        : targetSchedule.forwardedFiles;
      const nextCompleted = clampInt(nextScanned + nextUploaded + nextForwarded, 0, 100000);
      const nextStatus: DeoScheduleStatus =
        targetSchedule.assignedFiles > 0 && nextCompleted >= targetSchedule.assignedFiles
          ? 'completed'
          : 'on_duty';

      batch.update(doc(db, 'desks', DESK_ID, 'deoSchedules', targetSchedule.id), {
        scannedFiles: nextScanned,
        uploadedFiles: nextUploaded,
        forwardedFiles: nextForwarded,
        completedFiles: nextCompleted,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    liveCache.desk = nextDesk;
    return { ok: true, autoForwardedSib, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/shiftLogs`);
  }
}

// =========================================================================
// 3. 24x7 Shift Logs (Create + Admin Edit with Exact Delta Reconciliation)
// =========================================================================

export async function createShiftLogInFirestore(input: {
  logDate: string;
  shift: ShiftName;
  iasOfficer: IasOfficerKey;
  stage: PipelineStageKey;
  filesProcessed: number;
  unit: StakeholderUnit;
  memoRef: string;
  remarks: string;
  autoSyncSib?: boolean;
}): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const filesProcessed = clampInt(input.filesProcessed, 1, 50000, 0);
  if (filesProcessed < 1) throw new Error('Files processed must be at least 1.');

  const officer: IasOfficerKey = input.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
  const stage = sanitizeStage(input.stage, 'scanning');
  const shift = sanitizeShift(input.shift);
  const unit = sanitizeUnit(input.unit, 'BDO Desk');
  const logDate = sanitizeDateStr(input.logDate);
  const autoSib = Boolean(input.autoSyncSib && stage === 'uploading');

  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  try {
    const curDesk = await fetchLatestLiveDesk();
    let nextDesk = applyStageDeltaToDesk(curDesk, officer, stage, filesProcessed);
    if (autoSib) {
      nextDesk = applyStageDeltaToDesk(nextDesk, officer, 'forwarded_sib', filesProcessed);
    }
    nextDesk.activeShift = shift;
    nextDesk.lastUpdatedBy = cleanStr(displayName, 120);
    nextDesk.lastUpdatedUnit = unit;
    nextDesk.updatedAtIso = new Date().toISOString();

    const batch = writeBatch(db);
    appendAutoMorningSnapshotIfNeeded(batch, curDesk, uid);

    batch.update(liveRef, {
      activeShift: nextDesk.activeShift,
      suboorScanning: nextDesk.suboorScanning,
      suboorUploading: nextDesk.suboorUploading,
      suboorForwardedSib: nextDesk.suboorForwardedSib,
      suboorSibInvestigated: nextDesk.suboorSibInvestigated,
      suboorScreening: nextDesk.suboorScreening,
      suboorForwardedDm: nextDesk.suboorForwardedDm,
      suboorCitizenshipGranted: nextDesk.suboorCitizenshipGranted,
      sakshamScanning: nextDesk.sakshamScanning,
      sakshamUploading: nextDesk.sakshamUploading,
      sakshamForwardedSib: nextDesk.sakshamForwardedSib,
      sakshamSibInvestigated: nextDesk.sakshamSibInvestigated,
      sakshamScreening: nextDesk.sakshamScreening,
      sakshamForwardedDm: nextDesk.sakshamForwardedDm,
      sakshamCitizenshipGranted: nextDesk.sakshamCitizenshipGranted,
      lastUpdatedBy: nextDesk.lastUpdatedBy,
      lastUpdatedUnit: nextDesk.lastUpdatedUnit,
      updatedAt: serverTimestamp(),
    });

    const logId = makeSafeId('log');
    batch.set(doc(db, 'desks', DESK_ID, 'shiftLogs', logId), {
      deskId: DESK_ID,
      logDate,
      shift,
      iasOfficer: officer,
      stage,
      filesProcessed,
      unit,
      memoRef: cleanStr(input.memoRef, 80),
      remarks: cleanStr(input.remarks, 500),
      deoName: '',
      autoForwardedSib: autoSib,
      createdByUid: uid,
      createdByName: cleanStr(displayName, 120),
      createdAt: serverTimestamp(),
    });

    if (autoSib) {
      const sibId = makeSafeId('logsib');
      batch.set(doc(db, 'desks', DESK_ID, 'shiftLogs', sibId), {
        deskId: DESK_ID,
        logDate,
        shift,
        iasOfficer: officer,
        stage: 'forwarded_sib',
        filesProcessed,
        unit,
        memoRef: cleanStr(input.memoRef, 80),
        remarks: `Auto-synced from Uploading shift entry (${displayName})`,
        deoName: '',
        autoForwardedSib: true,
        createdByUid: uid,
        createdByName: cleanStr(displayName, 120),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    liveCache.desk = nextDesk;
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/shiftLogs`);
  }
}

export async function updateShiftLogInFirestore(
  id: string,
  input: {
    shift?: ShiftName;
    iasOfficer?: IasOfficerKey;
    stage?: PipelineStageKey;
    filesProcessed?: number;
    unit?: StakeholderUnit;
    deoName?: string;
    memoRef?: string;
    remarks?: string;
  }
): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const logRef = doc(db, 'desks', DESK_ID, 'shiftLogs', id);
  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  try {
    const [logSnap, curDesk] = await Promise.all([getDoc(logRef), fetchLatestLiveDesk()]);
    if (!logSnap.exists()) throw new Error('Shift log entry not found.');
    const prev = parseShiftLogDoc(id, logSnap.data());

    const nextShift = sanitizeShift(input.shift ?? prev.shift, prev.shift);
    const nextOfficer: IasOfficerKey =
      input.iasOfficer === 'saksham' || input.iasOfficer === 'suboor'
        ? input.iasOfficer
        : prev.iasOfficer;
    const nextStage = sanitizeStage(input.stage ?? prev.stage, prev.stage);
    const nextFiles = clampInt(input.filesProcessed ?? prev.filesProcessed, 1, 50000, prev.filesProcessed);
    const nextUnit = sanitizeUnit(input.unit ?? prev.unit, prev.unit);
    const nextDeoName = cleanStr(input.deoName ?? prev.deoName ?? '', 120);
    const nextMemoRef = cleanStr(input.memoRef ?? prev.memoRef, 80);
    const nextRemarks = cleanStr(input.remarks ?? prev.remarks, 500);

    // Reverse previous delta and apply new delta atomically
    let nextDesk = applyStageDeltaToDesk(curDesk, prev.iasOfficer, prev.stage, -prev.filesProcessed);
    nextDesk = applyStageDeltaToDesk(nextDesk, nextOfficer, nextStage, nextFiles);
    nextDesk.lastUpdatedBy = cleanStr(displayName, 120);
    nextDesk.lastUpdatedUnit = nextUnit;
    nextDesk.updatedAtIso = new Date().toISOString();

    const batch = writeBatch(db);
    appendAutoMorningSnapshotIfNeeded(batch, curDesk, uid);

    batch.update(logRef, {
      shift: nextShift,
      iasOfficer: nextOfficer,
      stage: nextStage,
      filesProcessed: nextFiles,
      unit: nextUnit,
      deoName: nextDeoName,
      memoRef: nextMemoRef,
      remarks: nextRemarks,
    });

    batch.update(liveRef, {
      suboorScanning: nextDesk.suboorScanning,
      suboorUploading: nextDesk.suboorUploading,
      suboorForwardedSib: nextDesk.suboorForwardedSib,
      suboorSibInvestigated: nextDesk.suboorSibInvestigated,
      suboorScreening: nextDesk.suboorScreening,
      suboorForwardedDm: nextDesk.suboorForwardedDm,
      suboorCitizenshipGranted: nextDesk.suboorCitizenshipGranted,
      sakshamScanning: nextDesk.sakshamScanning,
      sakshamUploading: nextDesk.sakshamUploading,
      sakshamForwardedSib: nextDesk.sakshamForwardedSib,
      sakshamSibInvestigated: nextDesk.sakshamSibInvestigated,
      sakshamScreening: nextDesk.sakshamScreening,
      sakshamForwardedDm: nextDesk.sakshamForwardedDm,
      sakshamCitizenshipGranted: nextDesk.sakshamCitizenshipGranted,
      lastUpdatedBy: nextDesk.lastUpdatedBy,
      lastUpdatedUnit: nextDesk.lastUpdatedUnit,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    liveCache.desk = nextDesk;
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/shiftLogs/${id}`);
  }
}

// =========================================================================
// 4. DEO Shift Schedules (Create + Update with Live Report Sync)
// =========================================================================

export async function createDeoScheduleInFirestore(input: {
  scheduleDate: string;
  deoName: string;
  shift: ShiftName;
  duties: DeoDutyType[];
  iasOfficer: LotOfficerKey;
  assignedFiles: number;
  assignedScanning: number;
  assignedUploading: number;
  assignedForwarding: number;
  workstation: string;
  remarks: string;
}): Promise<{ ok: boolean; schedule: DeoSchedule; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const deoName = cleanStr(input.deoName, 120);
  if (deoName.length < 2) throw new Error('Enter or select a valid DEO name.');

  const id = makeSafeId('sched');
  const scheduleDate = sanitizeDateStr(input.scheduleDate);
  const shift = sanitizeShift(input.shift);
  const duties = sanitizeDuties(input.duties);
  const iasOfficer: LotOfficerKey =
    input.iasOfficer === 'suboor' || input.iasOfficer === 'saksham' ? input.iasOfficer : 'combined';
  const assignedScanning = clampInt(input.assignedScanning, 0, 100000, 0);
  const assignedUploading = clampInt(input.assignedUploading, 0, 100000, 0);
  const assignedForwarding = clampInt(input.assignedForwarding, 0, 100000, 0);
  const conflictCheck = validateDeoShiftAssignment({
    deoName,
    scheduleDate,
    shift,
    duties,
    assignedScanning,
    existingSchedules: liveCache.deoSchedules,
    deoRoster: liveCache.deoRoster,
  });
  if (!conflictCheck.ok) {
    throw new Error(
      conflictCheck.message ||
        'Scheduling conflict detected: invalid shift, night-shift rest, or scanning duty rule.'
    );
  }
  const sumParts = assignedScanning + assignedUploading + assignedForwarding;
  const assignedFiles = clampInt(
    sumParts > 0 ? sumParts : input.assignedFiles,
    0,
    100000,
    0
  );
  const nowIso = new Date().toISOString();

  const ref = doc(db, 'desks', DESK_ID, 'deoSchedules', id);
  try {
    await setDoc(ref, {
      deskId: DESK_ID,
      scheduleDate,
      deoName,
      shift,
      duties,
      iasOfficer,
      assignedFiles,
      completedFiles: 0,
      assignedScanning,
      assignedUploading,
      assignedForwarding,
      scannedFiles: 0,
      uploadedFiles: 0,
      forwardedFiles: 0,
      status: 'scheduled',
      workstation: cleanStr(input.workstation, 100),
      remarks: cleanStr(input.remarks, 500),
      createdByUid: uid,
      createdByName: cleanStr(displayName, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const schedule: DeoSchedule = {
      id,
      deskId: DESK_ID,
      scheduleDate,
      deoName,
      shift,
      duties,
      iasOfficer,
      assignedFiles,
      completedFiles: 0,
      assignedScanning,
      assignedUploading,
      assignedForwarding,
      scannedFiles: 0,
      uploadedFiles: 0,
      forwardedFiles: 0,
      status: 'scheduled',
      workstation: cleanStr(input.workstation, 100),
      remarks: cleanStr(input.remarks, 500),
      createdByName: cleanStr(displayName, 120),
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    liveCache.deoSchedules = [schedule, ...liveCache.deoSchedules.filter((s) => s.id !== id)];
    return { ok: true, schedule, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/deoSchedules/${id}`);
  }
}

export async function createBulkDeoSchedulesInFirestore(
  entries: {
    scheduleDate: string;
    deoName: string;
    shift: ShiftName;
    duties: DeoDutyType[];
    iasOfficer: LotOfficerKey;
    assignedScanning: number;
    assignedUploading: number;
    assignedForwarding: number;
    workstation?: string;
    remarks?: string;
  }[]
): Promise<{
  ok: boolean;
  createdCount: number;
  schedules: DeoSchedule[];
  snapshot: DeskSnapshotPayload;
}> {
  const { uid, displayName } = requireCurrentUser();
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('No DEO duties provided for auto-scheduling.');
  }

  const working: DeoSchedule[] = [...liveCache.deoSchedules];
  const created: DeoSchedule[] = [];
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();

  for (const input of entries) {
    const deoName = cleanStr(input.deoName, 120);
    if (deoName.length < 2) {
      throw new Error('Every auto-scheduled duty must have a valid DEO name.');
    }
    const scheduleDate = sanitizeDateStr(input.scheduleDate);
    const shift = sanitizeShift(input.shift);
    const duties = sanitizeDuties(input.duties);
    const assignedScanning = clampInt(input.assignedScanning, 0, 100000, 0);
    const assignedUploading = clampInt(input.assignedUploading, 0, 100000, 0);
    const assignedForwarding = clampInt(input.assignedForwarding, 0, 100000, 0);
    const check = validateDeoShiftAssignment({
      deoName,
      scheduleDate,
      shift,
      duties,
      assignedScanning,
      existingSchedules: working,
      deoRoster: liveCache.deoRoster,
    });
    if (!check.ok) {
      throw new Error(
        check.message || `Scheduling conflict for ${deoName} (${scheduleDate} · ${shift}).`
      );
    }

    const id = makeSafeId('sched');
    const iasOfficer: LotOfficerKey =
      input.iasOfficer === 'suboor' || input.iasOfficer === 'saksham' ? input.iasOfficer : 'combined';
    const assignedFiles = clampInt(
      assignedScanning + assignedUploading + assignedForwarding,
      0,
      100000,
      0
    );

    const ref = doc(db, 'desks', DESK_ID, 'deoSchedules', id);
    batch.set(ref, {
      deskId: DESK_ID,
      scheduleDate,
      deoName,
      shift,
      duties,
      iasOfficer,
      assignedFiles,
      completedFiles: 0,
      assignedScanning,
      assignedUploading,
      assignedForwarding,
      scannedFiles: 0,
      uploadedFiles: 0,
      forwardedFiles: 0,
      status: 'scheduled',
      workstation: cleanStr(input.workstation ?? '', 100),
      remarks: cleanStr(input.remarks ?? '', 500),
      createdByUid: uid,
      createdByName: cleanStr(displayName, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const sched: DeoSchedule = {
      id,
      deskId: DESK_ID,
      scheduleDate,
      deoName,
      shift,
      duties,
      iasOfficer,
      assignedFiles,
      completedFiles: 0,
      assignedScanning,
      assignedUploading,
      assignedForwarding,
      scannedFiles: 0,
      uploadedFiles: 0,
      forwardedFiles: 0,
      status: 'scheduled',
      workstation: cleanStr(input.workstation ?? '', 100),
      remarks: cleanStr(input.remarks ?? '', 500),
      createdByName: cleanStr(displayName, 120),
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    working.push(sched);
    created.push(sched);
  }

  try {
    await batch.commit();
    liveCache.deoSchedules = [...created, ...liveCache.deoSchedules];
    return {
      ok: true,
      createdCount: created.length,
      schedules: created,
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/deoSchedules`);
  }
}

export async function updateDeoScheduleInFirestore(
  id: string,
  input: {
    scheduleDate?: string;
    deoName?: string;
    shift?: ShiftName;
    iasOfficer?: LotOfficerKey;
    workstation?: string;
    status?: DeoScheduleStatus;
    assignedFiles?: number;
    completedFiles?: number;
    assignedScanning?: number;
    assignedUploading?: number;
    assignedForwarding?: number;
    scannedFiles?: number;
    uploadedFiles?: number;
    forwardedFiles?: number;
    reportIasOfficer?: IasOfficerKey;
    duties?: DeoDutyType[];
    remarks?: string;
  }
): Promise<{ ok: boolean; schedule: DeoSchedule; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const schedRef = doc(db, 'desks', DESK_ID, 'deoSchedules', id);
  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');

  try {
    const [snap, curDesk] = await Promise.all([getDoc(schedRef), fetchLatestLiveDesk()]);
    if (!snap.exists()) throw new Error('DEO shift schedule not found.');
    const prev = parseDeoScheduleDoc(id, snap.data());

    const nextScheduleDate = sanitizeDateStr(input.scheduleDate ?? prev.scheduleDate, prev.scheduleDate);
    const nextDeoName = cleanStr(input.deoName ?? prev.deoName, 120) || prev.deoName;
    const nextShift = sanitizeShift(input.shift ?? prev.shift, prev.shift);

    const nextOfficer: LotOfficerKey =
      input.iasOfficer === 'suboor' || input.iasOfficer === 'saksham' || input.iasOfficer === 'combined'
        ? input.iasOfficer
        : prev.iasOfficer;
    const nextDuties = input.duties ? sanitizeDuties(input.duties) : prev.duties;
    const nextAssignedScanning = clampInt(input.assignedScanning ?? prev.assignedScanning, 0, 100000, prev.assignedScanning);
    const nextAssignedUploading = clampInt(input.assignedUploading ?? prev.assignedUploading, 0, 100000, prev.assignedUploading);
    const nextAssignedForwarding = clampInt(input.assignedForwarding ?? prev.assignedForwarding, 0, 100000, prev.assignedForwarding);

    // Re-validate scheduling conflict and Scanning-in-Day-only rules whenever schedule parameters change
    if (
      nextScheduleDate !== prev.scheduleDate ||
      nextDeoName.trim().toLowerCase() !== prev.deoName.trim().toLowerCase() ||
      nextShift !== prev.shift ||
      input.duties !== undefined ||
      input.assignedScanning !== undefined
    ) {
      const conflictCheck = validateDeoShiftAssignment({
        deoName: nextDeoName,
        scheduleDate: nextScheduleDate,
        shift: nextShift,
        duties: nextDuties,
        assignedScanning: nextAssignedScanning,
        existingSchedules: liveCache.deoSchedules,
        deoRoster: liveCache.deoRoster,
        excludeScheduleId: id,
      });
      if (!conflictCheck.ok) {
        throw new Error(
          conflictCheck.message ||
            'Scheduling conflict detected: invalid shift, night-shift rest, or scanning duty rule.'
        );
      }
    }
    const partSum = nextAssignedScanning + nextAssignedUploading + nextAssignedForwarding;
    const nextAssignedFiles = clampInt(
      input.assignedFiles !== undefined ? input.assignedFiles : partSum > 0 ? partSum : prev.assignedFiles,
      0,
      100000,
      prev.assignedFiles
    );

    const nextScanned = clampInt(input.scannedFiles ?? prev.scannedFiles, 0, 100000, prev.scannedFiles);
    const nextUploaded = clampInt(input.uploadedFiles ?? prev.uploadedFiles, 0, 100000, prev.uploadedFiles);
    const scanDelta = nextScanned - prev.scannedFiles;
    const uploadDelta = nextUploaded - prev.uploadedFiles;

    // Auto-sync forwardedFiles when uploadedFiles changes and forwardedFiles was not manually overridden
    let nextForwarded = clampInt(input.forwardedFiles ?? prev.forwardedFiles, 0, 100000, prev.forwardedFiles);
    let forwardDelta = nextForwarded - prev.forwardedFiles;
    if (uploadDelta !== 0 && input.forwardedFiles === undefined) {
      nextForwarded = clampInt(prev.forwardedFiles + uploadDelta, 0, 100000, prev.forwardedFiles);
      forwardDelta = nextForwarded - prev.forwardedFiles;
    }

    const nextCompleted = clampInt(
      input.completedFiles !== undefined
        ? input.completedFiles
        : nextScanned + nextUploaded + nextForwarded,
      0,
      100000,
      prev.completedFiles
    );
    const nextStatus: DeoScheduleStatus =
      input.status === 'scheduled' || input.status === 'on_duty' || input.status === 'completed'
        ? input.status
        : nextAssignedFiles > 0 && nextCompleted >= nextAssignedFiles
        ? 'completed'
        : nextCompleted > 0
        ? 'on_duty'
        : prev.status;

    const batch = writeBatch(db);
    let nextDesk = { ...curDesk };

    batch.update(schedRef, {
      scheduleDate: nextScheduleDate,
      deoName: nextDeoName,
      shift: nextShift,
      duties: nextDuties,
      iasOfficer: nextOfficer,
      assignedFiles: nextAssignedFiles,
      completedFiles: nextCompleted,
      assignedScanning: nextAssignedScanning,
      assignedUploading: nextAssignedUploading,
      assignedForwarding: nextAssignedForwarding,
      scannedFiles: nextScanned,
      uploadedFiles: nextUploaded,
      forwardedFiles: nextForwarded,
      status: nextStatus,
      workstation: cleanStr(input.workstation ?? prev.workstation, 100),
      remarks: cleanStr(input.remarks ?? prev.remarks, 500),
      updatedAt: serverTimestamp(),
    });

    // Sync exact deltas into live portalState/live + shiftLogs simultaneously!
    if (scanDelta !== 0 || uploadDelta !== 0 || forwardDelta !== 0) {
      const targetIas: IasOfficerKey =
        input.reportIasOfficer === 'suboor' || input.reportIasOfficer === 'saksham'
          ? input.reportIasOfficer
          : nextOfficer === 'saksham'
          ? 'saksham'
          : 'suboor';

      appendAutoMorningSnapshotIfNeeded(batch, curDesk, uid);

      if (scanDelta !== 0) {
        nextDesk = applyStageDeltaToDesk(nextDesk, targetIas, 'scanning', scanDelta);
      }
      if (uploadDelta !== 0) {
        nextDesk = applyStageDeltaToDesk(nextDesk, targetIas, 'uploading', uploadDelta);
      }
      if (forwardDelta !== 0) {
        nextDesk = applyStageDeltaToDesk(nextDesk, targetIas, 'forwarded_sib', forwardDelta);
      }
      nextDesk.activeShift = nextShift;
      nextDesk.lastUpdatedBy = cleanStr(`${nextDeoName} (Schedule Sync · ${displayName})`, 120);
      nextDesk.lastUpdatedUnit = 'BDO Desk';
      nextDesk.updatedAtIso = new Date().toISOString();

      batch.update(liveRef, {
        activeShift: nextDesk.activeShift,
        suboorScanning: nextDesk.suboorScanning,
        suboorUploading: nextDesk.suboorUploading,
        suboorForwardedSib: nextDesk.suboorForwardedSib,
        sakshamScanning: nextDesk.sakshamScanning,
        sakshamUploading: nextDesk.sakshamUploading,
        sakshamForwardedSib: nextDesk.sakshamForwardedSib,
        lastUpdatedBy: nextDesk.lastUpdatedBy,
        lastUpdatedUnit: nextDesk.lastUpdatedUnit,
        updatedAt: serverTimestamp(),
      });

      const logEntries: { stage: PipelineStageKey; count: number; remark: string }[] = [];
      if (scanDelta > 0) {
        logEntries.push({
          stage: 'scanning',
          count: scanDelta,
          remark: `Synced from DEO Shift Schedule (${nextDeoName})`,
        });
      }
      if (uploadDelta > 0) {
        logEntries.push({
          stage: 'uploading',
          count: uploadDelta,
          remark: `Synced from DEO Shift Schedule (${nextDeoName})`,
        });
      }
      if (forwardDelta > 0) {
        logEntries.push({
          stage: 'forwarded_sib',
          count: forwardDelta,
          remark: `Synced from DEO Shift Schedule (${nextDeoName})`,
        });
      }
      for (const entry of logEntries) {
        const logId = makeSafeId('logsyn');
        batch.set(doc(db, 'desks', DESK_ID, 'shiftLogs', logId), {
          deskId: DESK_ID,
          logDate: nextScheduleDate,
          shift: nextShift,
          iasOfficer: targetIas,
          stage: entry.stage,
          filesProcessed: entry.count,
          unit: 'BDO Desk',
          memoRef: '',
          remarks: entry.remark,
          deoName: nextDeoName,
          autoForwardedSib: entry.stage === 'forwarded_sib' && uploadDelta > 0,
          createdByUid: uid,
          createdByName: cleanStr(displayName, 120),
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    liveCache.desk = nextDesk;

    const updatedSchedule: DeoSchedule = {
      ...prev,
      scheduleDate: nextScheduleDate,
      deoName: nextDeoName,
      shift: nextShift,
      duties: nextDuties,
      iasOfficer: nextOfficer,
      assignedFiles: nextAssignedFiles,
      completedFiles: nextCompleted,
      assignedScanning: nextAssignedScanning,
      assignedUploading: nextAssignedUploading,
      assignedForwarding: nextAssignedForwarding,
      scannedFiles: nextScanned,
      uploadedFiles: nextUploaded,
      forwardedFiles: nextForwarded,
      status: nextStatus,
      workstation: cleanStr(input.workstation ?? prev.workstation, 100),
      remarks: cleanStr(input.remarks ?? prev.remarks, 500),
      updatedAtIso: new Date().toISOString(),
    };
    liveCache.deoSchedules = liveCache.deoSchedules.map((s) => (s.id === id ? updatedSchedule : s));
    return { ok: true, schedule: updatedSchedule, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/deoSchedules/${id}`);
  }
}

export async function deleteDeoScheduleInFirestore(
  id: string
): Promise<{ ok: boolean; deletedId: string; snapshot: DeskSnapshotPayload }> {
  requireCurrentUser();
  const schedRef = doc(db, 'desks', DESK_ID, 'deoSchedules', id);
  try {
    await deleteDoc(schedRef);
    liveCache.deoSchedules = liveCache.deoSchedules.filter((s) => s.id !== id);
    return { ok: true, deletedId: id, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `desks/${DESK_ID}/deoSchedules/${id}`);
  }
}

// =========================================================================
// 5. DEO Attendance Check-In & Check-Out
// =========================================================================

export async function markDeoAttendanceCheckInInFirestore(input: {
  attendanceDate?: string;
  deoAccountId?: string;
  deoName?: string;
  shift?: ShiftName;
  workstation?: string;
  remarks?: string;
}): Promise<{ ok: boolean; attendance: DeoAttendanceRecord; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName, session } = requireCurrentUser();
  const attendanceDate = sanitizeDateStr(input.attendanceDate);
  const shift = sanitizeShift(input.shift ?? session.deoShift, getCurrentShiftByClock());
  const deoName =
    cleanStr(input.deoName, 120) ||
    cleanStr(session.deoName, 120) ||
    cleanStr(displayName, 120);
  const deoAccountId = cleanStr(input.deoAccountId, 128) || uid;

  // Prevent duplicate active check-in for same DEO + date + shift
  const duplicate = liveCache.deoAttendance.find(
    (a) =>
      a.attendanceDate === attendanceDate &&
      a.shift === shift &&
      a.deoName.trim().toLowerCase() === deoName.trim().toLowerCase() &&
      a.status === 'Present'
  );
  if (duplicate) {
    throw new Error(`${deoName} is already checked in for ${shift} shift on ${attendanceDate}.`);
  }

  const id = makeSafeId('att');
  const nowIso = new Date().toISOString();
  const ref = doc(db, 'desks', DESK_ID, 'deoAttendance', id);
  try {
    await setDoc(ref, {
      deskId: DESK_ID,
      attendanceDate,
      deoAccountId,
      deoName,
      shift,
      status: 'Present',
      checkInAtIso: nowIso,
      checkOutAtIso: '',
      workstation: cleanStr(input.workstation, 100),
      remarks: cleanStr(input.remarks, 500),
      recordedByUid: uid,
      recordedByName: cleanStr(displayName, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const attendance: DeoAttendanceRecord = {
      id,
      deskId: DESK_ID,
      attendanceDate,
      deoAccountId,
      deoName,
      shift,
      status: 'Present',
      checkInAtIso: nowIso,
      workstation: cleanStr(input.workstation, 100),
      remarks: cleanStr(input.remarks, 500),
      recordedByName: cleanStr(displayName, 120),
    };
    return { ok: true, attendance, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/deoAttendance/${id}`);
  }
}

export async function markDeoAttendanceCheckOutInFirestore(
  id: string,
  remarks?: string
): Promise<{ ok: boolean; attendance: DeoAttendanceRecord; snapshot: DeskSnapshotPayload }> {
  requireCurrentUser();
  const ref = doc(db, 'desks', DESK_ID, 'deoAttendance', id);
  const nowIso = new Date().toISOString();
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Attendance record not found.');
    const prev = parseDeoAttendanceDoc(id, snap.data());
    const nextRemarks = remarks !== undefined ? cleanStr(remarks, 500) : prev.remarks;
    await updateDoc(ref, {
      status: 'Checked Out',
      checkOutAtIso: nowIso,
      remarks: nextRemarks,
      updatedAt: serverTimestamp(),
    });
    const updated: DeoAttendanceRecord = {
      ...prev,
      status: 'Checked Out',
      checkOutAtIso: nowIso,
      remarks: nextRemarks,
    };
    return { ok: true, attendance: updated, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/deoAttendance/${id}`);
  }
}

// =========================================================================
// 6. Dispatch Lots (Create, Transition, Admin Update)
// =========================================================================

export async function createDispatchLotInFirestore(input: {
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
}): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const memoNumber = sanitizeMemoNumber(input.memoNumber, '');
  if (memoNumber.length < 2) {
    throw new Error('Memo number must be at least 2 alphanumeric characters.');
  }
  const id = makeSafeId('lot');
  const ref = doc(db, 'desks', DESK_ID, 'dispatchLots', id);
  try {
    await setDoc(ref, {
      deskId: DESK_ID,
      memoNumber,
      dispatchDate: sanitizeDateStr(input.dispatchDate),
      iasOfficer:
        input.iasOfficer === 'suboor' || input.iasOfficer === 'saksham'
          ? input.iasOfficer
          : 'combined',
      fromStage: sanitizeStage(input.fromStage, 'scanning'),
      toStage: sanitizeStage(input.toStage, 'forwarded_sib'),
      fileCount: clampInt(input.fileCount, 1, 50000, 1),
      sendingUnit: sanitizeUnit(input.sendingUnit, 'BDO Desk'),
      receivingUnit: sanitizeUnit(input.receivingUnit, 'SIB Office'),
      messengerName: cleanStr(input.messengerName, 100),
      remarks: cleanStr(input.remarks, 500),
      status: 'dispatched',
      createdByUid: uid,
      createdByName: cleanStr(displayName, 120),
      acknowledgedByUid: '',
      acknowledgedByName: '',
      acknowledgedAtStr: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/dispatchLots/${id}`);
  }
}

export async function updateDispatchLotInFirestore(
  id: string,
  input: {
    memoNumber?: string;
    iasOfficer?: LotOfficerKey;
    fromStage?: PipelineStageKey;
    toStage?: PipelineStageKey;
    fileCount?: number;
    sendingUnit?: StakeholderUnit;
    receivingUnit?: StakeholderUnit;
    messengerName?: string;
    status?: DispatchLotStatus;
    remarks?: string;
  }
): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName, session } = requireCurrentUser();
  const ref = doc(db, 'desks', DESK_ID, 'dispatchLots', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Dispatch lot not found.');
    const prev = parseDispatchLotDoc(id, snap.data());
    const nextStatus = input.status ?? prev.status;

    if (session.accessLevel === 'admin') {
      const ackNow =
        nextStatus === 'acknowledged' && !prev.acknowledgedAtStr
          ? new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
          : prev.acknowledgedAtStr;
      await updateDoc(ref, {
        memoNumber: input.memoNumber ? sanitizeMemoNumber(input.memoNumber, prev.memoNumber) : prev.memoNumber,
        iasOfficer:
          input.iasOfficer === 'suboor' || input.iasOfficer === 'saksham' || input.iasOfficer === 'combined'
            ? input.iasOfficer
            : prev.iasOfficer,
        fromStage: sanitizeStage(input.fromStage ?? prev.fromStage, prev.fromStage),
        toStage: sanitizeStage(input.toStage ?? prev.toStage, prev.toStage),
        fileCount: clampInt(input.fileCount ?? prev.fileCount, 1, 50000, prev.fileCount),
        sendingUnit: sanitizeUnit(input.sendingUnit ?? prev.sendingUnit, prev.sendingUnit),
        receivingUnit: sanitizeUnit(input.receivingUnit ?? prev.receivingUnit, prev.receivingUnit),
        messengerName: cleanStr(input.messengerName ?? prev.messengerName, 100),
        remarks: cleanStr(input.remarks ?? prev.remarks, 500),
        status: nextStatus,
        acknowledgedByUid: nextStatus === 'acknowledged' ? uid : '',
        acknowledgedByName:
          nextStatus === 'acknowledged' ? cleanStr(prev.acknowledgedByName || displayName, 120) : '',
        acknowledgedAtStr: nextStatus === 'acknowledged' ? cleanStr(ackNow, 40) : '',
        updatedAt: serverTimestamp(),
      });
    } else if (nextStatus === 'acknowledged') {
      await updateDoc(ref, {
        status: 'acknowledged',
        acknowledgedByUid: uid,
        acknowledgedByName: cleanStr(displayName, 120),
        acknowledgedAtStr: cleanStr(
          new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
          40
        ),
        remarks: cleanStr(input.remarks ?? prev.remarks, 500),
        updatedAt: serverTimestamp(),
      });
    } else if (nextStatus === 'in_transit') {
      await updateDoc(ref, {
        status: 'in_transit',
        messengerName: cleanStr(input.messengerName ?? prev.messengerName, 100),
        remarks: cleanStr(input.remarks ?? prev.remarks, 500),
        updatedAt: serverTimestamp(),
      });
    } else if (nextStatus === 'returned') {
      await updateDoc(ref, {
        status: 'returned',
        remarks: cleanStr(input.remarks ?? prev.remarks, 500),
        updatedAt: serverTimestamp(),
      });
    }
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/dispatchLots/${id}`);
  }
}

// =========================================================================
// 7. Shift Handovers (Create, Admin Edit, Acknowledge)
// =========================================================================

export async function createHandoverInFirestore(input: {
  handoverDate: string;
  outgoingShift: ShiftName;
  incomingShift: ShiftName;
  unit: StakeholderUnit;
  summaryNotes: string;
  bottlenecks: string;
  pendingPriorityCount: number;
  pendingMemoRefs: string;
  nextShiftActions: string;
}): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const id = makeSafeId('hnd');
  const ref = doc(db, 'desks', DESK_ID, 'handovers', id);
  const summaryNotes = cleanStr(input.summaryNotes, 1200);
  const nextShiftActions = cleanStr(input.nextShiftActions, 1000);
  if (!summaryNotes || !nextShiftActions) {
    throw new Error('Summary notes and next shift actions are required.');
  }
  try {
    await setDoc(ref, {
      deskId: DESK_ID,
      handoverDate: sanitizeDateStr(input.handoverDate),
      outgoingShift: sanitizeShift(input.outgoingShift),
      incomingShift: sanitizeShift(input.incomingShift),
      unit: sanitizeUnit(input.unit, 'BDO Desk'),
      summaryNotes,
      bottlenecks: cleanStr(input.bottlenecks, 800),
      pendingPriorityCount: clampInt(input.pendingPriorityCount, 0, 50000, 0),
      pendingMemoRefs: cleanStr(input.pendingMemoRefs, 400),
      nextShiftActions,
      status: 'pending',
      outgoingByUid: uid,
      outgoingByName: cleanStr(displayName, 120),
      incomingByUid: '',
      incomingByName: '',
      acknowledgedAtStr: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/handovers/${id}`);
  }
}

export async function updateHandoverInFirestore(
  id: string,
  input: {
    outgoingShift?: ShiftName;
    incomingShift?: ShiftName;
    unit?: StakeholderUnit;
    summaryNotes?: string;
    bottlenecks?: string;
    pendingPriorityCount?: number;
    pendingMemoRefs?: string;
    nextShiftActions?: string;
    status?: 'pending' | 'acknowledged';
  }
): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const ref = doc(db, 'desks', DESK_ID, 'handovers', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Handover record not found.');
    const prev = parseHandoverDoc(id, snap.data());
    const nextStatus = input.status ?? prev.status;
    const ackTime =
      nextStatus === 'acknowledged'
        ? cleanStr(
            prev.acknowledgedAtStr ||
              new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
            40
          )
        : '';

    await updateDoc(ref, {
      outgoingShift: sanitizeShift(input.outgoingShift ?? prev.outgoingShift, prev.outgoingShift),
      incomingShift: sanitizeShift(input.incomingShift ?? prev.incomingShift, prev.incomingShift),
      unit: sanitizeUnit(input.unit ?? prev.unit, prev.unit),
      summaryNotes: cleanStr(input.summaryNotes ?? prev.summaryNotes, 1200) || prev.summaryNotes,
      bottlenecks: cleanStr(input.bottlenecks ?? prev.bottlenecks, 800),
      pendingPriorityCount: clampInt(
        input.pendingPriorityCount ?? prev.pendingPriorityCount,
        0,
        50000,
        prev.pendingPriorityCount
      ),
      pendingMemoRefs: cleanStr(input.pendingMemoRefs ?? prev.pendingMemoRefs, 400),
      nextShiftActions:
        cleanStr(input.nextShiftActions ?? prev.nextShiftActions, 1000) || prev.nextShiftActions,
      status: nextStatus,
      incomingByUid: nextStatus === 'acknowledged' ? uid : '',
      incomingByName:
        nextStatus === 'acknowledged' ? cleanStr(prev.incomingByName || displayName, 120) : '',
      acknowledgedAtStr: ackTime,
      updatedAt: serverTimestamp(),
    });
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/handovers/${id}`);
  }
}

export async function acknowledgeHandoverInFirestore(
  id: string
): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const ref = doc(db, 'desks', DESK_ID, 'handovers', id);
  try {
    await updateDoc(ref, {
      status: 'acknowledged',
      incomingByUid: uid,
      incomingByName: cleanStr(displayName, 120),
      acknowledgedAtStr: cleanStr(
        new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
        40
      ),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/handovers/${id}`);
  }
}

// =========================================================================
// 8. Morning Snapshots (Daily Increment Report Baseline Ledger)
// =========================================================================

export async function captureMorningSnapshotInFirestore(input: {
  snapshotDate: string;
  useLiveDesk?: boolean;
  overwrite?: boolean;
  suboorScanning?: number;
  suboorUploading?: number;
  suboorForwardedSib?: number;
  suboorForwardedDm?: number;
  suboorCitizenshipGranted?: number;
  sakshamScanning?: number;
  sakshamUploading?: number;
  sakshamForwardedSib?: number;
  sakshamForwardedDm?: number;
  sakshamCitizenshipGranted?: number;
  remarks?: string;
}): Promise<{ ok: boolean; morningSnapshot: MorningSnapshot; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  const snapshotDate = sanitizeDateStr(input.snapshotDate);
  const existing = liveCache.morningSnapshots.find((s) => s.snapshotDate === snapshotDate);
  if (existing && !input.overwrite) {
    throw new Error(
      `A morning snapshot already exists for ${snapshotDate}. Enable overwrite or edit the existing row.`
    );
  }

  const curDesk = await fetchLatestLiveDesk();
  const useLive = input.useLiveDesk !== false;
  const suboorScanning = useLive
    ? curDesk.suboorScanning
    : clampInt(input.suboorScanning, 0, 200000, curDesk.suboorScanning);
  const suboorUploading = useLive
    ? curDesk.suboorUploading
    : clampInt(input.suboorUploading, 0, 200000, curDesk.suboorUploading);
  const suboorForwardedSib = useLive
    ? curDesk.suboorForwardedSib
    : clampInt(input.suboorForwardedSib, 0, 200000, curDesk.suboorForwardedSib);
  const suboorForwardedDm = useLive
    ? curDesk.suboorForwardedDm
    : clampInt(input.suboorForwardedDm, 0, 200000, curDesk.suboorForwardedDm);
  const suboorCitizenshipGranted = useLive
    ? curDesk.suboorCitizenshipGranted
    : clampInt(input.suboorCitizenshipGranted, 0, 200000, curDesk.suboorCitizenshipGranted);
  const sakshamScanning = useLive
    ? curDesk.sakshamScanning
    : clampInt(input.sakshamScanning, 0, 200000, curDesk.sakshamScanning);
  const sakshamUploading = useLive
    ? curDesk.sakshamUploading
    : clampInt(input.sakshamUploading, 0, 200000, curDesk.sakshamUploading);
  const sakshamForwardedSib = useLive
    ? curDesk.sakshamForwardedSib
    : clampInt(input.sakshamForwardedSib, 0, 200000, curDesk.sakshamForwardedSib);
  const sakshamForwardedDm = useLive
    ? curDesk.sakshamForwardedDm
    : clampInt(input.sakshamForwardedDm, 0, 200000, curDesk.sakshamForwardedDm);
  const sakshamCitizenshipGranted = useLive
    ? curDesk.sakshamCitizenshipGranted
    : clampInt(input.sakshamCitizenshipGranted, 0, 200000, curDesk.sakshamCitizenshipGranted);

  const nowIso = new Date().toISOString();
  const id = existing ? existing.id : makeSafeId(`msnap_${snapshotDate.replace(/-/g, '')}`);
  const ref = doc(db, 'desks', DESK_ID, 'morningSnapshots', id);
  const remarks = cleanStr(input.remarks, 500);

  try {
    if (existing) {
      await updateDoc(ref, {
        snapshotDate,
        shiftLabel: 'Morning Shift Start (6:00 AM)',
        suboorScanning,
        suboorUploading,
        suboorForwardedSib,
        suboorForwardedDm,
        suboorCitizenshipGranted,
        sakshamScanning,
        sakshamUploading,
        sakshamForwardedSib,
        sakshamForwardedDm,
        sakshamCitizenshipGranted,
        capturedBy: cleanStr(displayName, 120),
        capturedAtIso: nowIso,
        source: 'manual',
        remarks,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        deskId: DESK_ID,
        snapshotDate,
        shiftLabel: 'Morning Shift Start (6:00 AM)',
        suboorScanning,
        suboorUploading,
        suboorForwardedSib,
        suboorForwardedDm,
        suboorCitizenshipGranted,
        sakshamScanning,
        sakshamUploading,
        sakshamForwardedSib,
        sakshamForwardedDm,
        sakshamCitizenshipGranted,
        capturedBy: cleanStr(displayName, 120),
        capturedByUid: uid,
        capturedAtIso: nowIso,
        source: 'manual',
        remarks,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const morningSnapshot: MorningSnapshot = {
      id,
      deskId: DESK_ID,
      snapshotDate,
      shiftLabel: 'Morning Shift Start (6:00 AM)',
      suboorScanning,
      suboorUploading,
      suboorForwardedSib,
      suboorForwardedDm,
      suboorCitizenshipGranted,
      sakshamScanning,
      sakshamUploading,
      sakshamForwardedSib,
      sakshamForwardedDm,
      sakshamCitizenshipGranted,
      capturedBy: cleanStr(displayName, 120),
      capturedAtIso: nowIso,
      source: 'manual',
      remarks,
    };
    return { ok: true, morningSnapshot, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/morningSnapshots/${id}`);
  }
}

export async function updateMorningSnapshotInFirestore(
  id: string,
  input: {
    snapshotDate?: string;
    suboorScanning?: number;
    suboorUploading?: number;
    suboorForwardedSib?: number;
    suboorForwardedDm?: number;
    suboorCitizenshipGranted?: number;
    sakshamScanning?: number;
    sakshamUploading?: number;
    sakshamForwardedSib?: number;
    sakshamForwardedDm?: number;
    sakshamCitizenshipGranted?: number;
    remarks?: string;
  }
): Promise<{ ok: boolean; morningSnapshot: MorningSnapshot; snapshot: DeskSnapshotPayload }> {
  const { displayName } = requireCurrentUser();
  const ref = doc(db, 'desks', DESK_ID, 'morningSnapshots', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Morning snapshot not found.');
    const prev = parseMorningSnapshotDoc(id, snap.data());
    const nowIso = new Date().toISOString();

    const updated: MorningSnapshot = {
      ...prev,
      snapshotDate: sanitizeDateStr(input.snapshotDate ?? prev.snapshotDate, prev.snapshotDate),
      suboorScanning: clampInt(input.suboorScanning ?? prev.suboorScanning, 0, 200000, prev.suboorScanning),
      suboorUploading: clampInt(input.suboorUploading ?? prev.suboorUploading, 0, 200000, prev.suboorUploading),
      suboorForwardedSib: clampInt(input.suboorForwardedSib ?? prev.suboorForwardedSib, 0, 200000, prev.suboorForwardedSib),
      suboorForwardedDm: clampInt(input.suboorForwardedDm ?? prev.suboorForwardedDm, 0, 200000, prev.suboorForwardedDm),
      suboorCitizenshipGranted: clampInt(input.suboorCitizenshipGranted ?? prev.suboorCitizenshipGranted, 0, 200000, prev.suboorCitizenshipGranted),
      sakshamScanning: clampInt(input.sakshamScanning ?? prev.sakshamScanning, 0, 200000, prev.sakshamScanning),
      sakshamUploading: clampInt(input.sakshamUploading ?? prev.sakshamUploading, 0, 200000, prev.sakshamUploading),
      sakshamForwardedSib: clampInt(input.sakshamForwardedSib ?? prev.sakshamForwardedSib, 0, 200000, prev.sakshamForwardedSib),
      sakshamForwardedDm: clampInt(input.sakshamForwardedDm ?? prev.sakshamForwardedDm, 0, 200000, prev.sakshamForwardedDm),
      sakshamCitizenshipGranted: clampInt(input.sakshamCitizenshipGranted ?? prev.sakshamCitizenshipGranted, 0, 200000, prev.sakshamCitizenshipGranted),
      capturedBy: cleanStr(displayName, 120),
      capturedAtIso: nowIso,
      source: 'manual',
      remarks: cleanStr(input.remarks ?? prev.remarks, 500),
    };

    await updateDoc(ref, {
      snapshotDate: updated.snapshotDate,
      shiftLabel: updated.shiftLabel,
      suboorScanning: updated.suboorScanning,
      suboorUploading: updated.suboorUploading,
      suboorForwardedSib: updated.suboorForwardedSib,
      suboorForwardedDm: updated.suboorForwardedDm,
      suboorCitizenshipGranted: updated.suboorCitizenshipGranted,
      sakshamScanning: updated.sakshamScanning,
      sakshamUploading: updated.sakshamUploading,
      sakshamForwardedSib: updated.sakshamForwardedSib,
      sakshamForwardedDm: updated.sakshamForwardedDm,
      sakshamCitizenshipGranted: updated.sakshamCitizenshipGranted,
      capturedBy: updated.capturedBy,
      capturedAtIso: updated.capturedAtIso,
      source: updated.source,
      remarks: updated.remarks,
      updatedAt: serverTimestamp(),
    });
    return { ok: true, morningSnapshot: updated, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/morningSnapshots/${id}`);
  }
}

export async function deleteMorningSnapshotInFirestore(
  id: string
): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  requireCurrentUser();
  const ref = doc(db, 'desks', DESK_ID, 'morningSnapshots', id);
  try {
    await deleteDoc(ref);
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `desks/${DESK_ID}/morningSnapshots/${id}`);
  }
}

// =========================================================================
// 9. Excel Mapping Import & Searchable Case Registry (Reconciled with Live Reports)
// =========================================================================

// Keep each writeBatch small (default 4 ops) so Firestore Security Rules never
// exceed the 20 exists()/get() document-access quota per multi-document batch,
// while committing up to 4 small batches concurrently for fast large imports.
async function commitBatchedOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  batchLimit = 4,
  concurrency = 4
): Promise<void> {
  if (ops.length === 0) return;
  const batches: Array<Array<(batch: ReturnType<typeof writeBatch>) => void>> = [];
  for (let i = 0; i < ops.length; i += batchLimit) {
    batches.push(ops.slice(i, i + batchLimit));
  }
  for (let i = 0; i < batches.length; i += concurrency) {
    const windowBatches = batches.slice(i, i + concurrency);
    await Promise.all(
      windowBatches.map(async (slice) => {
        const batch = writeBatch(db);
        for (const fn of slice) {
          fn(batch);
        }
        await batch.commit();
      })
    );
  }
}

interface PrevDeskSnapshot {
  suboorBaselineTotal: number;
  suboorBaselineAttended: number;
  sakshamBaselineTotal: number;
  sakshamBaselineAttended: number;
  suboorScanning: number;
  suboorUploading: number;
  suboorForwardedSib: number;
  suboorSibInvestigated: number;
  suboorSibReport?: number;
  suboorSpDcpReport?: number;
  suboorScreening: number;
  suboorForwardedDm: number;
  suboorCitizenshipGranted: number;
  sakshamScanning: number;
  sakshamUploading: number;
  sakshamForwardedSib: number;
  sakshamSibInvestigated: number;
  sakshamSibReport?: number;
  sakshamSpDcpReport?: number;
  sakshamScreening: number;
  sakshamForwardedDm: number;
  sakshamCitizenshipGranted: number;
}

interface ExcelRollbackChunkDoc {
  id: string;
  deskId: string;
  importId: string;
  iasOfficer: IasOfficerKey;
  chunkIndex: number;
  mergeMode: ExcelMergeMode;
  addedAppIds: string[];
  previousRecords: MappedCaseRecord[];
  prevDeskSnapshot?: PrevDeskSnapshot;
}

function extractPrevDeskSnapshot(d: DeskState): PrevDeskSnapshot {
  return {
    suboorBaselineTotal: clampInt(d.suboorBaselineTotal, 0, 200000, IAS_BASELINES.suboor.totalHeardScheduled),
    suboorBaselineAttended: clampInt(d.suboorBaselineAttended, 0, 200000, IAS_BASELINES.suboor.attended),
    sakshamBaselineTotal: clampInt(d.sakshamBaselineTotal, 0, 200000, IAS_BASELINES.saksham.totalHeardScheduled),
    sakshamBaselineAttended: clampInt(d.sakshamBaselineAttended, 0, 200000, IAS_BASELINES.saksham.attended),
    suboorScanning: clampInt(d.suboorScanning, 0, 200000, 0),
    suboorUploading: clampInt(d.suboorUploading, 0, 200000, 0),
    suboorForwardedSib: clampInt(d.suboorForwardedSib, 0, 200000, 0),
    suboorSibInvestigated: clampInt(d.suboorSibInvestigated, 0, 200000, 0),
    suboorSibReport: clampInt(d.suboorSibReport, 0, 200000, 0),
    suboorSpDcpReport: clampInt(d.suboorSpDcpReport, 0, 200000, 0),
    suboorScreening: clampInt(d.suboorScreening, 0, 200000, 0),
    suboorForwardedDm: clampInt(d.suboorForwardedDm, 0, 200000, 0),
    suboorCitizenshipGranted: clampInt(d.suboorCitizenshipGranted, 0, 200000, 0),
    sakshamScanning: clampInt(d.sakshamScanning, 0, 200000, 0),
    sakshamUploading: clampInt(d.sakshamUploading, 0, 200000, 0),
    sakshamForwardedSib: clampInt(d.sakshamForwardedSib, 0, 200000, 0),
    sakshamSibInvestigated: clampInt(d.sakshamSibInvestigated, 0, 200000, 0),
    sakshamSibReport: clampInt(d.sakshamSibReport, 0, 200000, 0),
    sakshamSpDcpReport: clampInt(d.sakshamSpDcpReport, 0, 200000, 0),
    sakshamScreening: clampInt(d.sakshamScreening, 0, 200000, 0),
    sakshamForwardedDm: clampInt(d.sakshamForwardedDm, 0, 200000, 0),
    sakshamCitizenshipGranted: clampInt(d.sakshamCitizenshipGranted, 0, 200000, 0),
  };
}

function sanitizeMappedRecordForStorage(r: MappedCaseRecord): MappedCaseRecord {
  const attendance: 'Attended' | 'Absent' | 'Unknown' =
    r.attendance === 'Attended' || r.attendance === 'Absent' ? r.attendance : 'Unknown';
  const split = splitApplicantNameAndAddress(r.name, r.address);
  const hasCat =
    typeof r.category === 'string' && VALID_APPLICANT_CATEGORIES.has(r.category);
  const cat: ApplicantCategory | undefined = hasCat
    ? normalizeApplicantCategory(r.category, attendance)
    : attendance === 'Absent'
    ? 'rescheduled_normal'
    : undefined;
  const rawSibDate = cleanStr(r.sibReceivedDate, 30);
  const parsedSibDate = rawSibDate ? parseFlexibleDateToIso(rawSibDate) || rawSibDate : '';
  const parsedSibIso = parseFlexibleDateToIso(parsedSibDate);
  const rawSpDcpDate = cleanStr(r.spDcpReceivedDate, 30);
  const parsedSpDcpDate = rawSpDcpDate ? parseFlexibleDateToIso(rawSpDcpDate) || rawSpDcpDate : '';
  const sibCat: SibReportCaseCategory | undefined = parsedSibIso
    ? parsedSibIso <= '2026-09-30'
      ? 'old_sep_2026'
      : 'both_required'
    : r.sibReportCategory === 'old_sep_2026'
    ? 'old_sep_2026'
    : r.sibReportCategory === 'both_required'
    ? 'both_required'
    : undefined;
  const isOnHold = r.isOnHold === true;
  const holdReason = cleanStr(r.holdReason, 160);
  const holdInstruction = cleanStr(r.holdInstruction, 240);
  const heldAtIso = cleanStr(r.heldAtIso, 40);
  const heldByName = cleanStr(r.heldByName, 80);
  const unheldAtIso = cleanStr(r.unheldAtIso, 40);
  const unheldByName = cleanStr(r.unheldByName, 80);
  return {
    appId: cleanStr(r.appId, 60),
    name: cleanStr(split.name, 80),
    address: cleanStr(split.address, 180),
    mobileNo: cleanStr(r.mobileNo, 30),
    gp: cleanStr(r.gp, 60) || 'Unspecified',
    hearingDate: cleanStr(r.hearingDate, 30),
    attendance,
    ...(cat ? { category: cat } : {}),
    stage:
      typeof r.stage === 'string' && VALID_STAGES.has(r.stage as PipelineStageKey)
        ? (r.stage as PipelineStageKey)
        : 'unassigned',
    ...(typeof r.sibReport === 'boolean' ? { sibReport: r.sibReport } : {}),
    ...(typeof r.spDcpReport === 'boolean' ? { spDcpReport: r.spDcpReport } : {}),
    ...(parsedSibDate ? { sibReceivedDate: parsedSibDate } : {}),
    ...(parsedSpDcpDate ? { spDcpReceivedDate: parsedSpDcpDate } : {}),
    ...(sibCat ? { sibReportCategory: sibCat } : {}),
    memoNo: cleanStr(r.memoNo, 60),
    remarks: cleanStr(r.remarks, 120),
    ...(isOnHold
      ? {
          isOnHold: true,
          ...(holdReason ? { holdReason } : {}),
          ...(holdInstruction ? { holdInstruction } : {}),
          ...(heldAtIso ? { heldAtIso } : {}),
          ...(heldByName ? { heldByName } : {}),
        }
      : {
          ...(unheldAtIso ? { unheldAtIso } : {}),
          ...(unheldByName ? { unheldByName } : {}),
        }),
  };
}

function parseExcelRollbackChunkDoc(id: string, d: DocumentData): ExcelRollbackChunkDoc {
  const rawAdded = Array.isArray(d.addedAppIds) ? d.addedAppIds : [];
  const addedAppIds = rawAdded
    .map((v) => cleanStr(v, 60))
    .filter((v) => v.length > 0);
  const rawPrev = Array.isArray(d.previousRecords) ? d.previousRecords : [];
  const previousRecords: MappedCaseRecord[] = [];
  for (const item of rawPrev) {
    if (!item || typeof item !== 'object') continue;
    const rec = sanitizeMappedRecordForStorage(item as MappedCaseRecord);
    if (rec.appId) previousRecords.push(rec);
  }
  let prevDeskSnapshot: PrevDeskSnapshot | undefined;
  if (d.prevDeskSnapshot && typeof d.prevDeskSnapshot === 'object') {
    const s = d.prevDeskSnapshot as Record<string, unknown>;
    prevDeskSnapshot = {
      suboorBaselineTotal: clampInt(s.suboorBaselineTotal, 0, 200000, IAS_BASELINES.suboor.totalHeardScheduled),
      suboorBaselineAttended: clampInt(s.suboorBaselineAttended, 0, 200000, IAS_BASELINES.suboor.attended),
      sakshamBaselineTotal: clampInt(s.sakshamBaselineTotal, 0, 200000, IAS_BASELINES.saksham.totalHeardScheduled),
      sakshamBaselineAttended: clampInt(s.sakshamBaselineAttended, 0, 200000, IAS_BASELINES.saksham.attended),
      suboorScanning: clampInt(s.suboorScanning, 0, 200000, 0),
      suboorUploading: clampInt(s.suboorUploading, 0, 200000, 0),
      suboorForwardedSib: clampInt(s.suboorForwardedSib, 0, 200000, 0),
      suboorSibInvestigated: clampInt(s.suboorSibInvestigated, 0, 200000, 0),
      suboorSibReport: clampInt(s.suboorSibReport, 0, 200000, 0),
      suboorSpDcpReport: clampInt(s.suboorSpDcpReport, 0, 200000, 0),
      suboorScreening: clampInt(s.suboorScreening, 0, 200000, 0),
      suboorForwardedDm: clampInt(s.suboorForwardedDm, 0, 200000, 0),
      suboorCitizenshipGranted: clampInt(s.suboorCitizenshipGranted, 0, 200000, 0),
      sakshamScanning: clampInt(s.sakshamScanning, 0, 200000, 0),
      sakshamUploading: clampInt(s.sakshamUploading, 0, 200000, 0),
      sakshamForwardedSib: clampInt(s.sakshamForwardedSib, 0, 200000, 0),
      sakshamSibInvestigated: clampInt(s.sakshamSibInvestigated, 0, 200000, 0),
      sakshamSibReport: clampInt(s.sakshamSibReport, 0, 200000, 0),
      sakshamSpDcpReport: clampInt(s.sakshamSpDcpReport, 0, 200000, 0),
      sakshamScreening: clampInt(s.sakshamScreening, 0, 200000, 0),
      sakshamForwardedDm: clampInt(s.sakshamForwardedDm, 0, 200000, 0),
      sakshamCitizenshipGranted: clampInt(s.sakshamCitizenshipGranted, 0, 200000, 0),
    };
  }
  return {
    id,
    deskId: cleanStr(d.deskId, 64) || DESK_ID,
    importId: cleanStr(d.importId, 128),
    iasOfficer: d.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
    chunkIndex: clampInt(d.chunkIndex, 0, 1000, 0),
    mergeMode:
      d.mergeMode === 'update_existing_only'
        ? 'update_existing_only'
        : d.mergeMode === 'replace_officer'
        ? 'replace_officer'
        : 'merge_append',
    addedAppIds,
    previousRecords,
    ...(prevDeskSnapshot ? { prevDeskSnapshot } : {}),
  };
}

async function persistOfficerChunksDiffInFirestore(params: {
  officer: IasOfficerKey;
  importId: string;
  uid: string;
  existingOfficerChunks: CaseChunkDoc[];
  finalOfficerRecords: MappedCaseRecord[];
  onPhaseChange?: (path: string) => void;
}): Promise<{ writtenOfficerChunks: CaseChunkDoc[] }> {
  const { officer, importId, uid, existingOfficerChunks, finalOfficerRecords, onPhaseChange } = params;
  const targetSlices: MappedCaseRecord[][] = [];
  for (let i = 0; i < finalOfficerRecords.length; i += 100) {
    targetSlices.push(finalOfficerRecords.slice(i, i + 100).map(sanitizeMappedRecordForStorage));
  }

  const updateOrCreateOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const deleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const writtenOfficerChunks: CaseChunkDoc[] = [];

  for (let idx = 0; idx < targetSlices.length; idx += 1) {
    const slice = targetSlices[idx];
    const prevChunk = existingOfficerChunks[idx];

    if (prevChunk && prevChunk.chunkIndex === idx && JSON.stringify(prevChunk.records) === JSON.stringify(slice)) {
      writtenOfficerChunks.push(prevChunk);
      continue;
    }

    if (prevChunk && prevChunk.importedByUid === uid) {
      updateOrCreateOps.push((b) =>
        b.update(doc(db, 'desks', DESK_ID, 'caseChunks', prevChunk.id), {
          importId,
          chunkIndex: idx,
          recordCount: slice.length,
          records: slice,
          updatedAt: serverTimestamp(),
        })
      );
      writtenOfficerChunks.push({
        id: prevChunk.id,
        deskId: DESK_ID,
        importId,
        iasOfficer: officer,
        chunkIndex: idx,
        recordCount: slice.length,
        records: slice,
        importedByUid: uid,
      });
    } else {
      if (prevChunk) {
        deleteOps.push((b) => b.delete(doc(db, 'desks', DESK_ID, 'caseChunks', prevChunk.id)));
      }
      const newChunkId = `${officer}_chunk_${idx}_${importId.slice(-6)}`;
      updateOrCreateOps.push((b) =>
        b.set(doc(db, 'desks', DESK_ID, 'caseChunks', newChunkId), {
          deskId: DESK_ID,
          importId,
          iasOfficer: officer,
          chunkIndex: idx,
          recordCount: slice.length,
          records: slice,
          importedByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      writtenOfficerChunks.push({
        id: newChunkId,
        deskId: DESK_ID,
        importId,
        iasOfficer: officer,
        chunkIndex: idx,
        recordCount: slice.length,
        records: slice,
        importedByUid: uid,
      });
    }
  }

  for (let idx = targetSlices.length; idx < existingOfficerChunks.length; idx += 1) {
    const surplus = existingOfficerChunks[idx];
    deleteOps.push((b) => b.delete(doc(db, 'desks', DESK_ID, 'caseChunks', surplus.id)));
  }

  if (deleteOps.length > 0) {
    onPhaseChange?.(`desks/${DESK_ID}/caseChunks (cleanup)`);
    await commitBatchedOps(deleteOps, 10, 4);
  }
  if (updateOrCreateOps.length > 0) {
    onPhaseChange?.(`desks/${DESK_ID}/caseChunks (save)`);
    await commitBatchedOps(updateOrCreateOps, 4, 4);
  }

  return { writtenOfficerChunks };
}

const UPLOADED_FORWARDED_STAGES = new Set<PipelineStageKey>([
  'forwarded_sib',
  'sib_investigated',
  'screening',
  'forwarded_dm',
  'citizenship_granted',
]);

export interface ExcelDbCheckResult {
  totalUniqueInExcel: number;
  suboorMatchedCount: number;
  sakshamMatchedCount: number;
  matchedAnyCount: number;
  unmatchedCount: number;
  suboorMatchedIds: string[];
  sakshamMatchedIds: string[];
  suboorSampleIds: string[];
  sakshamSampleIds: string[];
  unmatchedSampleIds: string[];
  suboorDatabaseTotal: number;
  sakshamDatabaseTotal: number;
  attendedInDbTotal: number;
  attendedNotInExcelCount: number;
  attendedNotInExcelRecords: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[];
  combinedGateReadyOldCount: number;
  combinedGateReadyBothCount: number;
  combinedGatePendingSpDcpCount: number;
  combinedGatePendingSibCount: number;
  combinedBlockedRecords: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[];
}

export function inspectExcelAgainstDatabase(records: MappedCaseRecord[]): ExcelDbCheckResult {
  const suboorDbIds = new Set<string>();
  const sakshamDbIds = new Set<string>();
  const dbRecordByKey = new Map<string, MappedCaseRecord & { iasOfficer: IasOfficerKey }>();

  for (const chunk of liveCache.caseChunks) {
    const targetSet = chunk.iasOfficer === 'saksham' ? sakshamDbIds : suboorDbIds;
    for (const r of chunk.records) {
      const norm = r.appId?.trim().toLowerCase();
      if (norm) {
        targetSet.add(norm);
        if (!dbRecordByKey.has(norm)) {
          dbRecordByKey.set(norm, { ...r, iasOfficer: chunk.iasOfficer });
        }
      }
    }
  }

  const seenExcelKeys = new Set<string>();
  const suboorMatchedIds: string[] = [];
  const sakshamMatchedIds: string[] = [];
  const unmatchedIds: string[] = [];
  let matchedAnyCount = 0;

  let combinedGateReadyOldCount = 0;
  let combinedGateReadyBothCount = 0;
  let combinedGatePendingSpDcpCount = 0;
  let combinedGatePendingSibCount = 0;
  const combinedBlockedRecords: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[] = [];

  for (const rec of records) {
    const rawId = rec.appId?.trim();
    if (!rawId) continue;
    const key = rawId.toLowerCase();
    if (seenExcelKeys.has(key)) continue;
    seenExcelKeys.add(key);

    const inSuboor = suboorDbIds.has(key);
    const inSaksham = sakshamDbIds.has(key);
    if (inSuboor) suboorMatchedIds.push(rawId);
    if (inSaksham) sakshamMatchedIds.push(rawId);

    if (inSuboor || inSaksham) {
      matchedAnyCount += 1;
    } else {
      unmatchedIds.push(rawId);
    }

    const prev = dbRecordByKey.get(key);
    const mergedSibDate = rec.sibReceivedDate || prev?.sibReceivedDate || '';
    const mergedSpDcpDate = rec.spDcpReceivedDate || prev?.spDcpReceivedDate || '';
    const mergedSibIso = parseFlexibleDateToIso(mergedSibDate);
    const mergedSpDcpIso = parseFlexibleDateToIso(mergedSpDcpDate);
    const mergedSibReport =
      rec.sibReport === false
        ? false
        : rec.sibReport === true || prev?.sibReport === true || Boolean(mergedSibIso);
    const mergedSpDcpReport =
      rec.spDcpReport === false
        ? false
        : rec.spDcpReport === true || prev?.spDcpReport === true || Boolean(mergedSpDcpIso);
    const mergedSibCategory: SibReportCaseCategory | undefined = mergedSibIso
      ? mergedSibIso <= '2026-09-30'
        ? 'old_sep_2026'
        : 'both_required'
      : rec.sibReportCategory === 'old_sep_2026' ||
        (prev?.sibReportCategory === 'old_sep_2026' && rec.sibReportCategory !== 'both_required')
      ? 'old_sep_2026'
      : rec.sibReportCategory ?? prev?.sibReportCategory;
    const isOld = mergedSibCategory === 'old_sep_2026';

    const prevRank = prev?.stage && prev.stage !== 'unassigned' ? STAGE_ORDER.indexOf(prev.stage) : -1;
    const recRank = rec.stage !== 'unassigned' ? STAGE_ORDER.indexOf(rec.stage) : -1;
    const baseBestRank = Math.max(prevRank, recRank);
    const baseBestStage: PipelineStageKey | 'unassigned' =
      baseBestRank >= 0 ? STAGE_ORDER[baseBestRank] : 'unassigned';

    const gated = evaluateStageWithVerificationGate({
      baseStage: baseBestStage,
      isOldCase: isOld,
      hasSibReport: mergedSibReport,
      hasSpDcpReport: mergedSpDcpReport,
      enforceGate: true,
      allowAutoAdvanceToScreening: true,
    });

    const combinedPreviewRec: MappedCaseRecord & { iasOfficer: IasOfficerKey } = {
      ...rec,
      name: rec.name || prev?.name || '',
      address: rec.address || prev?.address || '',
      mobileNo: rec.mobileNo || prev?.mobileNo || '',
      gp: rec.gp || prev?.gp || 'Unspecified',
      stage: gated.stage,
      ...(mergedSibReport ? { sibReport: true } : {}),
      ...(mergedSpDcpReport ? { spDcpReport: true } : {}),
      ...(mergedSibDate ? { sibReceivedDate: mergedSibDate } : {}),
      ...(mergedSpDcpDate ? { spDcpReceivedDate: mergedSpDcpDate } : {}),
      ...(mergedSibCategory ? { sibReportCategory: mergedSibCategory } : {}),
      iasOfficer: prev?.iasOfficer ?? 'suboor',
    };
    const combinedDerived = deriveCaseVerificationStatus(combinedPreviewRec);
    if (combinedDerived.isOldCase && combinedDerived.hasSibReport) {
      combinedGateReadyOldCount += 1;
    } else if (!combinedDerived.isOldCase && combinedDerived.hasSibReport && combinedDerived.hasSpDcpReport) {
      combinedGateReadyBothCount += 1;
    } else if (combinedDerived.code === 'pending_sp_dcp') {
      combinedGatePendingSpDcpCount += 1;
      combinedBlockedRecords.push(combinedPreviewRec);
    } else if (combinedDerived.code === 'pending_sib') {
      combinedGatePendingSibCount += 1;
      combinedBlockedRecords.push(combinedPreviewRec);
    }
  }

  const attendedNotInExcelRecords: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[] = [];
  const seenAttendedDbKeys = new Set<string>();
  let attendedInDbTotal = 0;

  for (const chunk of liveCache.caseChunks) {
    for (const r of chunk.records) {
      if (r.attendance !== 'Attended') continue;
      const norm = r.appId?.trim().toLowerCase();
      const dedupKey = `${chunk.iasOfficer}::${norm}`;
      if (norm) {
        if (seenAttendedDbKeys.has(dedupKey)) continue;
        seenAttendedDbKeys.add(dedupKey);
      }
      attendedInDbTotal += 1;
      if (!norm || !seenExcelKeys.has(norm)) {
        const hasCat =
          typeof r.category === 'string' && VALID_APPLICANT_CATEGORIES.has(r.category);
        attendedNotInExcelRecords.push({
          ...r,
          ...(hasCat ? { category: normalizeApplicantCategory(r.category, r.attendance) } : {}),
          iasOfficer: chunk.iasOfficer,
        });
      }
    }
  }

  return {
    totalUniqueInExcel: seenExcelKeys.size,
    suboorMatchedCount: suboorMatchedIds.length,
    sakshamMatchedCount: sakshamMatchedIds.length,
    matchedAnyCount,
    unmatchedCount: unmatchedIds.length,
    suboorMatchedIds,
    sakshamMatchedIds,
    suboorSampleIds: suboorMatchedIds.slice(0, 15),
    sakshamSampleIds: sakshamMatchedIds.slice(0, 15),
    unmatchedSampleIds: unmatchedIds.slice(0, 15),
    suboorDatabaseTotal: suboorDbIds.size,
    sakshamDatabaseTotal: sakshamDbIds.size,
    attendedInDbTotal,
    attendedNotInExcelCount: attendedNotInExcelRecords.length,
    attendedNotInExcelRecords,
    combinedGateReadyOldCount,
    combinedGateReadyBothCount,
    combinedGatePendingSpDcpCount,
    combinedGatePendingSibCount,
    combinedBlockedRecords,
  };
}

export async function commitExcelImportInFirestore(input: {
  iasOfficer: IasOfficerKey;
  applicantCategory?: ExcelUploadCategoryChoice;
  fileName: string;
  sheetName: string;
  totalRows: number;
  attendedCount: number;
  absentCount: number;
  stageCounts: Record<PipelineStageKey, number>;
  mappingSummary: string;
  gpBreakdownSummary: string;
  syncAppliedToPipeline: boolean;
  syncStagesFromExcel?: boolean;
  markUploadedFilesDone?: boolean;
  minTargetStage?: 'forwarded_sib' | 'sib_investigated' | 'screening' | 'forwarded_dm' | 'citizenship_granted';
  workflowMode?: string;
  onlyUpdateRelevantColumns?: boolean;
  archiveRecords: boolean;
  mergeMode: ExcelMergeMode;
  activeUnit: StakeholderUnit;
  records: MappedCaseRecord[];
}): Promise<{
  ok: boolean;
  summary: {
    updatedCount: number;
    addedCount: number;
    preservedCount: number;
    totalOfficerRecords: number;
  };
  snapshot: DeskSnapshotPayload;
}> {
  if (isFirestoreQuotaExceeded()) {
    throw new Error(
      'Daily Firestore free-tier write quota limit has been reached. Quota resets at midnight Pacific time, or you can upgrade the database plan in the Firebase Console.'
    );
  }
  const { uid, displayName } = requireCurrentUser();
  const officer: IasOfficerKey = input.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
  const uploadCategory: ApplicantCategory | undefined =
    input.applicantCategory &&
    input.applicantCategory !== 'none' &&
    VALID_APPLICANT_CATEGORIES.has(input.applicantCategory as ApplicantCategory)
      ? (input.applicantCategory as ApplicantCategory)
      : undefined;
  const mergeMode: ExcelMergeMode =
    input.mergeMode === 'update_existing_only'
      ? 'update_existing_only'
      : input.mergeMode === 'replace_officer'
      ? 'replace_officer'
      : 'merge_append';
  const importId = makeSafeId('imp');

  // Fetch ALL existing officer chunks directly from Firestore so stale/truncated cache never misses rows
  let existingOfficerChunks: CaseChunkDoc[] = liveCache.caseChunks
    .filter((c) => c.iasOfficer === officer)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);

  let currentPhasePath = `desks/${DESK_ID}/caseChunks`;

  try {
    await awaitBootstrapIfRunning();

    // Ensure root desk document exists before subcollection writes
    const rootDeskSnap = await getDoc(doc(db, 'desks', DESK_ID));
    if (!rootDeskSnap.exists() && auth.currentUser) {
      await ensureDeskBootstrappedForAdmin(auth.currentUser);
    }

    if (input.archiveRecords) {
      const existingSnap = await getDocs(
        query(collection(db, 'desks', DESK_ID, 'caseChunks'), where('deskId', '==', DESK_ID), limit(1500))
      );
      existingOfficerChunks = existingSnap.docs
        .map((d) => parseCaseChunkDoc(d.id, d.data()))
        .filter((c) => c.iasOfficer === officer)
        .sort((a, b) => a.chunkIndex - b.chunkIndex);
    }

    const existingRecords: MappedCaseRecord[] = existingOfficerChunks.flatMap((c) => c.records);
    const existingMap = new Map<string, MappedCaseRecord>();
    for (const r of existingRecords) {
      if (r.appId) existingMap.set(r.appId.trim().toLowerCase(), r);
    }

    let updatedCount = 0;
    let addedCount = 0;
    const touchedKeys = new Set<string>();
    const rollbackAddedAppIdsSet = new Set<string>();
    const rollbackPrevRecordMap = new Map<string, MappedCaseRecord>();

    const mergedMap =
      mergeMode === 'replace_officer'
        ? new Map<string, MappedCaseRecord>()
        : new Map<string, MappedCaseRecord>(existingMap);

    if (mergeMode === 'replace_officer' && input.archiveRecords) {
      for (const prevRec of existingRecords) {
        if (prevRec.appId) {
          rollbackPrevRecordMap.set(
            prevRec.appId.trim().toLowerCase(),
            sanitizeMappedRecordForStorage(prevRec)
          );
        }
      }
    }

    const effectiveMinStage: PipelineStageKey | undefined =
      input.minTargetStage && VALID_STAGES.has(input.minTargetStage)
        ? input.minTargetStage
        : input.markUploadedFilesDone
        ? 'forwarded_sib'
        : undefined;
    const markAsWorkflowDone = Boolean(effectiveMinStage);
    const onlyRelevant = Boolean(input.onlyUpdateRelevantColumns ?? true);
    const minTargetIdx = effectiveMinStage ? STAGE_ORDER.indexOf(effectiveMinStage) : -1;
    const seenIncomingKeys = new Set<string>();

    if (input.archiveRecords && Array.isArray(input.records)) {
      for (const rawRec of input.records) {
        const appId = cleanStr(rawRec.appId, 60);
        if (!appId) continue;
        const key = appId.toLowerCase();
        const prev = mergedMap.get(key);
        const origPreMerge = existingMap.get(key);
        const alreadyTouchedThisRun = seenIncomingKeys.has(key);
        seenIncomingKeys.add(key);

        const nextAttendance: 'Attended' | 'Absent' | 'Unknown' = markAsWorkflowDone
          ? 'Attended'
          : rawRec.attendance === 'Attended' || rawRec.attendance === 'Absent'
          ? rawRec.attendance
          : prev?.attendance ?? 'Unknown';

        let nextCategory: ApplicantCategory | undefined;
        if (rawRec.category && VALID_APPLICANT_CATEGORIES.has(rawRec.category)) {
          nextCategory = normalizeApplicantCategory(rawRec.category, nextAttendance);
        } else if (uploadCategory) {
          nextCategory = normalizeApplicantCategory(uploadCategory, nextAttendance);
        } else if (prev?.category && VALID_APPLICANT_CATEGORIES.has(prev.category)) {
          nextCategory = normalizeApplicantCategory(prev.category, nextAttendance);
        } else if (nextAttendance === 'Absent') {
          nextCategory = 'rescheduled_normal';
        } else {
          nextCategory = undefined;
        }

        const prevStageRank =
          prev?.stage && prev.stage !== 'unassigned' ? STAGE_ORDER.indexOf(prev.stage) : -1;
        const incomingStage: PipelineStageKey | 'unassigned' =
          rawRec.stage && rawRec.stage !== 'unassigned' && VALID_STAGES.has(rawRec.stage)
            ? rawRec.stage
            : 'unassigned';
        const incomingStageRank =
          incomingStage !== 'unassigned' ? STAGE_ORDER.indexOf(incomingStage) : -1;

        let nextStage: PipelineStageKey | 'unassigned';
        if (markAsWorkflowDone && minTargetIdx >= 0) {
          nextStage = STAGE_ORDER[Math.max(prevStageRank, incomingStageRank, minTargetIdx)];
        } else if (prev && onlyRelevant) {
          const bestRank = Math.max(prevStageRank, incomingStageRank);
          nextStage = bestRank >= 0 ? STAGE_ORDER[bestRank] : 'unassigned';
        } else {
          nextStage =
            incomingStage !== 'unassigned' ? incomingStage : prev?.stage ?? 'unassigned';
        }

        const split = splitApplicantNameAndAddress(rawRec.name, rawRec.address);
        const incomingGp = cleanStr(rawRec.gp, 60);
        const validIncomingGp =
          incomingGp && incomingGp.toLowerCase() !== 'unspecified' ? incomingGp : '';
        const validPrevGp =
          prev?.gp && prev.gp.toLowerCase() !== 'unspecified' ? prev.gp : '';

        const rawSibDate = cleanStr(rawRec.sibReceivedDate, 30);
        const incomingSibDate = rawSibDate ? parseFlexibleDateToIso(rawSibDate) || rawSibDate : '';
        const prevSibDate = prev?.sibReceivedDate
          ? parseFlexibleDateToIso(prev.sibReceivedDate) || prev.sibReceivedDate
          : '';
        const nextSibDate = incomingSibDate || prevSibDate;

        const rawSpDcpDate = cleanStr(rawRec.spDcpReceivedDate, 30);
        const incomingSpDcpDate = rawSpDcpDate
          ? parseFlexibleDateToIso(rawSpDcpDate) || rawSpDcpDate
          : '';
        const prevSpDcpDate = prev?.spDcpReceivedDate
          ? parseFlexibleDateToIso(prev.spDcpReceivedDate) || prev.spDcpReceivedDate
          : '';
        const nextSpDcpDate = incomingSpDcpDate || prevSpDcpDate;

        const nextSibDateIso = parseFlexibleDateToIso(nextSibDate);
        const nextSpDcpDateIso = parseFlexibleDateToIso(nextSpDcpDate);

        const nextSibReport =
          rawRec.sibReport === false
            ? false
            : rawRec.sibReport === true ||
              prev?.sibReport === true ||
              Boolean(nextSibDateIso);
        const nextSpDcpReport =
          rawRec.spDcpReport === false
            ? false
            : rawRec.spDcpReport === true ||
              prev?.spDcpReport === true ||
              Boolean(nextSpDcpDateIso);

        const nextSibCategory: SibReportCaseCategory | undefined = nextSibDateIso
          ? nextSibDateIso <= '2026-09-30'
            ? 'old_sep_2026'
            : 'both_required'
          : rawRec.sibReportCategory === 'old_sep_2026' ||
            (prev?.sibReportCategory === 'old_sep_2026' &&
              rawRec.sibReportCategory !== 'both_required')
          ? 'old_sep_2026'
          : rawRec.sibReportCategory === 'both_required' ||
            prev?.sibReportCategory === 'both_required'
          ? 'both_required'
          : undefined;

        const isVerificationWorkflow =
          input.workflowMode === 'sib_sp_dcp_check' ||
          input.workflowMode === 'sib_report_old_sep2026' ||
          input.workflowMode === 'sib_report_new' ||
          input.workflowMode === 'sp_dcp_report_cases';
        const hasVerificationSignals =
          isVerificationWorkflow ||
          rawRec.sibReport !== undefined ||
          rawRec.spDcpReport !== undefined ||
          Boolean(incomingSibDate) ||
          Boolean(incomingSpDcpDate);

        if (hasVerificationSignals) {
          const gated = evaluateStageWithVerificationGate({
            baseStage: nextStage,
            isOldCase: nextSibCategory === 'old_sep_2026',
            hasSibReport: nextSibReport,
            hasSpDcpReport: nextSpDcpReport,
            enforceGate: true,
            allowAutoAdvanceToScreening: true,
          });
          nextStage = gated.stage;
        }

        // IRONCLAD HOLD GUARD: Never drop an active hold during Excel merge/re-upload,
        // and never advance a held applicant to Forwarded to DM or Citizenship Granted.
        const holdSource = prev ?? origPreMerge;
        const preserveHold = holdSource?.isOnHold === true;
        if (preserveHold) {
          const dmRank = STAGE_ORDER.indexOf('forwarded_dm');
          const nextRankCheck =
            nextStage !== 'unassigned' ? STAGE_ORDER.indexOf(nextStage) : -1;
          const prevRankCheck =
            holdSource?.stage && holdSource.stage !== 'unassigned'
              ? STAGE_ORDER.indexOf(holdSource.stage)
              : -1;
          if (nextRankCheck >= dmRank && prevRankCheck < dmRank) {
            nextStage = prevRankCheck >= 0 ? STAGE_ORDER[prevRankCheck] : 'screening';
          }
        }

        const cleanRec: MappedCaseRecord = {
          appId: prev?.appId || appId,
          name: cleanStr(split.name, 80) || prev?.name || '',
          address: cleanStr(split.address, 180) || prev?.address || '',
          mobileNo: cleanStr(rawRec.mobileNo, 30) || prev?.mobileNo || '',
          gp: validIncomingGp || validPrevGp || 'Unspecified',
          hearingDate: prev?.hearingDate || cleanStr(rawRec.hearingDate, 30),
          attendance: nextAttendance,
          ...(nextCategory ? { category: nextCategory } : {}),
          stage: nextStage,
          ...(nextSibReport ? { sibReport: true } : rawRec.sibReport === false ? { sibReport: false } : {}),
          ...(nextSpDcpReport ? { spDcpReport: true } : rawRec.spDcpReport === false ? { spDcpReport: false } : {}),
          ...(nextSibDate ? { sibReceivedDate: nextSibDate } : {}),
          ...(nextSpDcpDate ? { spDcpReceivedDate: nextSpDcpDate } : {}),
          ...(nextSibCategory ? { sibReportCategory: nextSibCategory } : {}),
          memoNo: cleanStr(rawRec.memoNo, 60) || prev?.memoNo || '',
          remarks: cleanStr(rawRec.remarks, 120) || prev?.remarks || '',
          ...(preserveHold
            ? {
                isOnHold: true,
                ...(holdSource?.holdReason ? { holdReason: holdSource.holdReason } : {}),
                ...(holdSource?.holdInstruction
                  ? { holdInstruction: holdSource.holdInstruction }
                  : {}),
                ...(holdSource?.heldAtIso ? { heldAtIso: holdSource.heldAtIso } : {}),
                ...(holdSource?.heldByName ? { heldByName: holdSource.heldByName } : {}),
              }
            : {
                ...(holdSource?.unheldAtIso ? { unheldAtIso: holdSource.unheldAtIso } : {}),
                ...(holdSource?.unheldByName ? { unheldByName: holdSource.unheldByName } : {}),
              }),
        };

        if (mergeMode === 'replace_officer') {
          mergedMap.set(key, cleanRec);
          if (!alreadyTouchedThisRun) addedCount += 1;
          touchedKeys.add(key);
        } else if (prev) {
          if (origPreMerge && !rollbackPrevRecordMap.has(key)) {
            rollbackPrevRecordMap.set(key, sanitizeMappedRecordForStorage(origPreMerge));
          }
          mergedMap.set(key, cleanRec);
          if (!alreadyTouchedThisRun) updatedCount += 1;
          touchedKeys.add(key);
        } else if (mergeMode === 'merge_append') {
          rollbackAddedAppIdsSet.add(cleanRec.appId);
          mergedMap.set(key, cleanRec);
          if (!alreadyTouchedThisRun) addedCount += 1;
          touchedKeys.add(key);
        }
      }
    }

    const finalOfficerRecords = Array.from(mergedMap.values());
    const preservedCount =
      mergeMode === 'replace_officer' ? 0 : Math.max(0, existingMap.size - touchedKeys.size);
    const chunkCount = input.archiveRecords ? Math.ceil(finalOfficerRecords.length / 100) : 0;

    // 1. Diff-based chunk persistence: keep unchanged chunks untouched (0 delete / 0 write units!),
    //    update only modified chunks in-place, create new tail chunks, and delete only surplus chunks.
    if (input.archiveRecords) {
      const { writtenOfficerChunks } = await persistOfficerChunksDiffInFirestore({
        officer,
        importId,
        uid,
        existingOfficerChunks,
        finalOfficerRecords,
        onPhaseChange: (p) => {
          currentPhasePath = p;
        },
      });

      // Immediately refresh local caseChunks cache for instant UI reconciliation
      liveCache.caseChunks = [
        ...liveCache.caseChunks.filter((c) => c.iasOfficer !== officer),
        ...writtenOfficerChunks,
      ].sort((a, b) => a.iasOfficer.localeCompare(b.iasOfficer) || a.chunkIndex - b.chunkIndex);
    }

    // 2. Read live desk state BEFORE updating it so we can store pre-merge counts in rollback chunks
    currentPhasePath = `desks/${DESK_ID}/portalState/live`;
    const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
    const liveSnap = await getDoc(liveRef);
    const preMergeDesk = liveSnap.exists() ? parseDeskStateDoc(liveSnap.data()) : defaultDeskState();
    const prevDeskSnapshot = extractPrevDeskSnapshot(preMergeDesk);

    // 2b. Save compact rollback delta chunks so "Delete Last Merged Excel" can restore exact prior state
    const rollbackAddedIds = Array.from(rollbackAddedAppIdsSet);
    const rollbackPrevRecords = Array.from(rollbackPrevRecordMap.values());
    const rollbackChunkTotal = Math.max(
      1,
      Math.ceil(rollbackAddedIds.length / 500),
      Math.ceil(rollbackPrevRecords.length / 100)
    );
    const rollbackOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (let rIdx = 0; rIdx < rollbackChunkTotal; rIdx += 1) {
      const idSlice = rollbackAddedIds.slice(rIdx * 500, (rIdx + 1) * 500);
      const prevSlice = rollbackPrevRecords.slice(rIdx * 100, (rIdx + 1) * 100);
      const rbId = `rb_${importId}_${rIdx}`;
      rollbackOps.push((b) =>
        b.set(doc(db, 'desks', DESK_ID, 'excelRollbackChunks', rbId), {
          deskId: DESK_ID,
          importId,
          iasOfficer: officer,
          chunkIndex: rIdx,
          mergeMode,
          addedAppIds: idSlice,
          previousRecords: prevSlice,
          ...(rIdx === 0 ? { prevDeskSnapshot } : {}),
          createdByUid: uid,
          createdAt: serverTimestamp(),
        })
      );
    }
    if (rollbackOps.length > 0) {
      currentPhasePath = `desks/${DESK_ID}/excelRollbackChunks`;
      await commitBatchedOps(rollbackOps, 4, 4);
    }

    // 3. Write ExcelImport audit record cleanly in its own call
    currentPhasePath = `desks/${DESK_ID}/excelImports/${importId}`;
    await setDoc(doc(db, 'desks', DESK_ID, 'excelImports', importId), {
      deskId: DESK_ID,
      iasOfficer: officer,
      fileName: cleanStr(input.fileName, 200) || 'workbook.xlsx',
      sheetName: cleanStr(input.sheetName, 120) || 'Sheet1',
      totalRows: clampInt(input.totalRows, 0, 100000, 0),
      attendedCount: clampInt(input.attendedCount, 0, 100000, 0),
      absentCount: clampInt(input.absentCount, 0, 100000, 0),
      mappedScanning: clampInt(input.stageCounts.scanning, 0, 100000, 0),
      mappedUploading: clampInt(input.stageCounts.uploading, 0, 100000, 0),
      mappedForwardedSib: clampInt(input.stageCounts.forwarded_sib, 0, 100000, 0),
      mappedSibInvestigated: clampInt(input.stageCounts.sib_investigated, 0, 100000, 0),
      mappedScreening: clampInt(input.stageCounts.screening, 0, 100000, 0),
      mappedForwardedDm: clampInt(input.stageCounts.forwarded_dm, 0, 100000, 0),
      mappedCitizenshipGranted: clampInt(input.stageCounts.citizenship_granted, 0, 100000, 0),
      syncAppliedToPipeline: Boolean(input.syncAppliedToPipeline),
      archivedRecordCount: clampInt(finalOfficerRecords.length, 0, 100000, 0),
      updatedRecordCount: clampInt(updatedCount, 0, 100000, 0),
      addedRecordCount: clampInt(addedCount, 0, 100000, 0),
      preservedRecordCount: clampInt(preservedCount, 0, 100000, 0),
      mergeMode,
      chunkCount: clampInt(chunkCount, 0, 1000, 0),
      ...(uploadCategory ? { applicantCategory: uploadCategory } : {}),
      mappingSummary: cleanStr(input.mappingSummary, 800),
      gpBreakdownSummary: cleanStr(input.gpBreakdownSummary, 1500),
      importedByUid: uid,
      importedByName: cleanStr(displayName, 120) || 'Authorized Officer',
      createdAt: serverTimestamp(),
    });

    // 4. Reconcile live DeskState when syncAppliedToPipeline is true (and always refresh aggregate categorySummary)
    currentPhasePath = `desks/${DESK_ID}/portalState/live`;
    let nextDesk = { ...preMergeDesk };
    const updatedCategorySummary = buildDeskCategorySummaryFromExcel(
      computeExcelSummaryFromChunks(liveCache.caseChunks)
    );
    if (input.archiveRecords) {
      nextDesk.categorySummary = updatedCategorySummary;
    }

    if (input.syncAppliedToPipeline) {
      const curDesk = { ...nextDesk };
      const unit = sanitizeUnit(input.activeUnit, 'BDO Desk');

      // Recompute exact totals & cumulative stage counts from the reconciled officer records
      const useArchived = input.archiveRecords && finalOfficerRecords.length > 0;
      const calcTotal = useArchived
        ? finalOfficerRecords.length
        : clampInt(input.totalRows, 0, 200000, 0);
      const calcAttended = useArchived
        ? finalOfficerRecords.filter((r) => r.attendance === 'Attended').length
        : clampInt(input.attendedCount, 0, 200000, 0);
      const calcAbsent = useArchived
        ? finalOfficerRecords.filter((r) => r.attendance === 'Absent').length
        : clampInt(input.absentCount, 0, 200000, 0);

      const stageCumulative: Record<PipelineStageKey, number> = {
        scanning: 0,
        uploading: 0,
        forwarded_sib: 0,
        sib_investigated: 0,
        screening: 0,
        forwarded_dm: 0,
        citizenship_granted: 0,
      };

      if (useArchived) {
        for (const rec of finalOfficerRecords) {
          const rank = STAGE_ORDER.indexOf(rec.stage as PipelineStageKey);
          if (rank >= 0) {
            for (let s = 0; s <= rank; s += 1) {
              stageCumulative[STAGE_ORDER[s]] += 1;
            }
          }
        }
      } else {
        // Compute cumulative rollup from incoming exact stageCounts
        for (let i = 0; i < STAGE_ORDER.length; i += 1) {
          const exactVal = clampInt(input.stageCounts[STAGE_ORDER[i]], 0, 200000, 0);
          if (exactVal > 0) {
            for (let s = 0; s <= i; s += 1) {
              stageCumulative[STAGE_ORDER[s]] += exactVal;
            }
          }
        }
      }

      let sibReportTotal = 0;
      let spDcpReportTotal = 0;
      const sourceForSibCounts = useArchived ? finalOfficerRecords : input.records;
      for (const rec of sourceForSibCounts) {
        const derived = deriveCaseVerificationStatus(rec);
        if (derived.hasSibReport) sibReportTotal += 1;
        if (derived.hasSpDcpReport) spDcpReportTotal += 1;
      }

      const hasStageData = stageCumulative.scanning > 0;
      const hasAttendanceData = calcAttended > 0 || calcAbsent > 0;
      const shouldSyncStages = Boolean(input.syncStagesFromExcel) && (mergeMode === 'replace_officer' || hasStageData);

      if (officer === 'suboor') {
        if (calcTotal > 0) {
          nextDesk.suboorBaselineTotal = Math.max(calcTotal, calcAttended);
        }
        if (hasAttendanceData) {
          nextDesk.suboorBaselineAttended = Math.min(nextDesk.suboorBaselineTotal, calcAttended);
        }
        if (shouldSyncStages) {
          nextDesk.suboorScanning = stageCumulative.scanning;
          nextDesk.suboorUploading = stageCumulative.uploading;
          nextDesk.suboorForwardedSib = stageCumulative.forwarded_sib;
          nextDesk.suboorSibInvestigated =
            mergeMode === 'replace_officer' || stageCumulative.sib_investigated > 0
              ? stageCumulative.sib_investigated
              : preMergeDesk.suboorSibInvestigated;
          nextDesk.suboorSibReport =
            mergeMode === 'replace_officer' || sibReportTotal > 0
              ? sibReportTotal
              : preMergeDesk.suboorSibReport;
          nextDesk.suboorSpDcpReport =
            mergeMode === 'replace_officer' || spDcpReportTotal > 0
              ? spDcpReportTotal
              : preMergeDesk.suboorSpDcpReport;
          nextDesk.suboorScreening =
            mergeMode === 'replace_officer' || stageCumulative.screening > 0
              ? stageCumulative.screening
              : preMergeDesk.suboorScreening;
          nextDesk.suboorForwardedDm =
            mergeMode === 'replace_officer' || stageCumulative.forwarded_dm > 0
              ? stageCumulative.forwarded_dm
              : preMergeDesk.suboorForwardedDm;
          nextDesk.suboorCitizenshipGranted =
            mergeMode === 'replace_officer' || stageCumulative.citizenship_granted > 0
              ? stageCumulative.citizenship_granted
              : preMergeDesk.suboorCitizenshipGranted;
        }
      } else {
        if (calcTotal > 0) {
          nextDesk.sakshamBaselineTotal = Math.max(calcTotal, calcAttended);
        }
        if (hasAttendanceData) {
          nextDesk.sakshamBaselineAttended = Math.min(nextDesk.sakshamBaselineTotal, calcAttended);
        }
        if (shouldSyncStages) {
          nextDesk.sakshamScanning = stageCumulative.scanning;
          nextDesk.sakshamUploading = stageCumulative.uploading;
          nextDesk.sakshamForwardedSib = stageCumulative.forwarded_sib;
          nextDesk.sakshamSibInvestigated =
            mergeMode === 'replace_officer' || stageCumulative.sib_investigated > 0
              ? stageCumulative.sib_investigated
              : preMergeDesk.sakshamSibInvestigated;
          nextDesk.sakshamSibReport =
            mergeMode === 'replace_officer' || sibReportTotal > 0
              ? sibReportTotal
              : preMergeDesk.sakshamSibReport;
          nextDesk.sakshamSpDcpReport =
            mergeMode === 'replace_officer' || spDcpReportTotal > 0
              ? spDcpReportTotal
              : preMergeDesk.sakshamSpDcpReport;
          nextDesk.sakshamScreening =
            mergeMode === 'replace_officer' || stageCumulative.screening > 0
              ? stageCumulative.screening
              : preMergeDesk.sakshamScreening;
          nextDesk.sakshamForwardedDm =
            mergeMode === 'replace_officer' || stageCumulative.forwarded_dm > 0
              ? stageCumulative.forwarded_dm
              : preMergeDesk.sakshamForwardedDm;
          nextDesk.sakshamCitizenshipGranted =
            mergeMode === 'replace_officer' || stageCumulative.citizenship_granted > 0
              ? stageCumulative.citizenship_granted
              : preMergeDesk.sakshamCitizenshipGranted;
        }
      }
      nextDesk.lastUpdatedBy = cleanStr(`${displayName} (Excel Hearing Sync)`, 120) || 'Excel Hearing Sync';
      nextDesk.lastUpdatedUnit = unit;
      nextDesk.updatedAtIso = new Date().toISOString();

      const syncBatch = writeBatch(db);

      // Check Firestore directly before adding today's auto morning snapshot to avoid create/update collision
      const { isoDate: todayIst, hour: istHour } = getIstDateAndHour();
      if (
        todayIst > INITIAL_MORNING_BASELINE_DATE &&
        istHour >= 6 &&
        !writtenAutoMorningDates.has(todayIst) &&
        !liveCache.morningSnapshots.some((s) => s.snapshotDate === todayIst)
      ) {
        const snapId = `msnap_${todayIst.replace(/-/g, '')}_auto`;
        const existingAutoSnap = await getDoc(doc(db, 'desks', DESK_ID, 'morningSnapshots', snapId));
        if (!existingAutoSnap.exists()) {
          appendAutoMorningSnapshotIfNeeded(syncBatch, curDesk, uid);
        } else {
          writtenAutoMorningDates.add(todayIst);
        }
      }

      if (!liveSnap.exists() || !isCanonicalDeskDoc(liveSnap.data())) {
        syncBatch.set(liveRef, buildCanonicalDeskPayload(nextDesk, liveSnap.data()?.createdAt));
      } else if (shouldSyncStages) {
        syncBatch.update(liveRef, {
          suboorBaselineTotal: nextDesk.suboorBaselineTotal,
          suboorBaselineAttended: nextDesk.suboorBaselineAttended,
          sakshamBaselineTotal: nextDesk.sakshamBaselineTotal,
          sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
          suboorScanning: nextDesk.suboorScanning,
          suboorUploading: nextDesk.suboorUploading,
          suboorForwardedSib: nextDesk.suboorForwardedSib,
          suboorSibInvestigated: nextDesk.suboorSibInvestigated,
          suboorSibReport: nextDesk.suboorSibReport,
          suboorSpDcpReport: nextDesk.suboorSpDcpReport,
          suboorScreening: nextDesk.suboorScreening,
          suboorForwardedDm: nextDesk.suboorForwardedDm,
          suboorCitizenshipGranted: nextDesk.suboorCitizenshipGranted,
          sakshamScanning: nextDesk.sakshamScanning,
          sakshamUploading: nextDesk.sakshamUploading,
          sakshamForwardedSib: nextDesk.sakshamForwardedSib,
          sakshamSibInvestigated: nextDesk.sakshamSibInvestigated,
          sakshamSibReport: nextDesk.sakshamSibReport,
          sakshamSpDcpReport: nextDesk.sakshamSpDcpReport,
          sakshamScreening: nextDesk.sakshamScreening,
          sakshamForwardedDm: nextDesk.sakshamForwardedDm,
          sakshamCitizenshipGranted: nextDesk.sakshamCitizenshipGranted,
          ...(nextDesk.categorySummary ? { categorySummary: nextDesk.categorySummary } : {}),
          lastUpdatedBy: nextDesk.lastUpdatedBy,
          lastUpdatedUnit: nextDesk.lastUpdatedUnit,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Reconcile Hearing denominators & categorical counts — keep live Scanning, Uploading & Forwarding untouched
        syncBatch.update(liveRef, {
          suboorBaselineTotal: nextDesk.suboorBaselineTotal,
          suboorBaselineAttended: nextDesk.suboorBaselineAttended,
          sakshamBaselineTotal: nextDesk.sakshamBaselineTotal,
          sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
          ...(nextDesk.categorySummary ? { categorySummary: nextDesk.categorySummary } : {}),
          lastUpdatedBy: nextDesk.lastUpdatedBy,
          lastUpdatedUnit: nextDesk.lastUpdatedUnit,
          updatedAt: serverTimestamp(),
        });
      }

      await syncBatch.commit();
    } else if (input.archiveRecords && nextDesk.categorySummary) {
      nextDesk.lastUpdatedBy =
        cleanStr(`${displayName} (Excel Category Sync)`, 120) || 'Excel Category Sync';
      nextDesk.updatedAtIso = new Date().toISOString();
      if (!liveSnap.exists() || !isCanonicalDeskDoc(liveSnap.data())) {
        await setDoc(liveRef, buildCanonicalDeskPayload(nextDesk, liveSnap.data()?.createdAt));
      } else {
        await updateDoc(liveRef, {
          categorySummary: nextDesk.categorySummary,
          lastUpdatedBy: nextDesk.lastUpdatedBy,
          updatedAt: serverTimestamp(),
        });
      }
    }

    liveCache.desk = nextDesk;

    if (input.archiveRecords) {
      await syncCallingQueueChunksInFirestore(liveCache.caseChunks).catch((err) => {
        console.warn('Calling queue publish after Excel import skipped:', err);
      });
    }

    return {
      ok: true,
      summary: {
        updatedCount,
        addedCount,
        preservedCount,
        totalOfficerRecords: finalOfficerRecords.length,
      },
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPhasePath);
  }
}

export async function clearExcelDataInFirestore(input: {
  scope: 'suboor' | 'saksham' | 'all';
  resetPipelineCounts?: boolean;
  clearImportHistory?: boolean;
}): Promise<{
  ok: boolean;
  removedChunks: number;
  removedRecords: number;
  removedImports: number;
  snapshot: DeskSnapshotPayload;
}> {
  const { displayName, session } = requireCurrentUser();
  const scope = input.scope === 'suboor' || input.scope === 'saksham' ? input.scope : 'all';
  let currentPhasePath = `desks/${DESK_ID}/caseChunks`;

  try {
    await awaitBootstrapIfRunning();

    // 1. Query and delete matching caseChunks directly from Firestore
    const chunkSnap = await getDocs(
      query(collection(db, 'desks', DESK_ID, 'caseChunks'), where('deskId', '==', DESK_ID), limit(1500))
    );
    const deleteChunkOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    let removedRecords = 0;

    for (const d of chunkSnap.docs) {
      const data = d.data();
      const docOfficer = data.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
      if (scope === 'all' || docOfficer === scope) {
        deleteChunkOps.push((b) => b.delete(d.ref));
        removedRecords += Array.isArray(data.records)
          ? data.records.length
          : clampInt(data.recordCount, 0, 100, 0);
      }
    }

    if (deleteChunkOps.length > 0) {
      await commitBatchedOps(deleteChunkOps, 10, 4);
    }

    // Update local cache immediately for instant UI responsiveness
    liveCache.caseChunks = liveCache.caseChunks.filter(
      (c) => scope !== 'all' && c.iasOfficer !== scope
    );

    // 2. Optionally remove matching Excel import history logs & rollback chunks
    let removedImports = 0;
    if (input.clearImportHistory && (session.accessLevel === 'admin' || session.accessLevel === 'full')) {
      currentPhasePath = `desks/${DESK_ID}/excelImports`;
      const [impSnap, rbSnap] = await Promise.all([
        getDocs(query(collection(db, 'desks', DESK_ID, 'excelImports'), where('deskId', '==', DESK_ID), limit(500))),
        getDocs(query(collection(db, 'desks', DESK_ID, 'excelRollbackChunks'), where('deskId', '==', DESK_ID), limit(1500))),
      ]);
      const deleteImpOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      for (const d of impSnap.docs) {
        const docOfficer = d.data().iasOfficer === 'saksham' ? 'saksham' : 'suboor';
        if (scope === 'all' || docOfficer === scope) {
          deleteImpOps.push((b) => b.delete(d.ref));
          removedImports += 1;
        }
      }
      for (const d of rbSnap.docs) {
        const docOfficer = d.data().iasOfficer === 'saksham' ? 'saksham' : 'suboor';
        if (scope === 'all' || docOfficer === scope) {
          deleteImpOps.push((b) => b.delete(d.ref));
        }
      }
      if (deleteImpOps.length > 0) {
        await commitBatchedOps(deleteImpOps, 10, 4);
      }
      liveCache.excelImports = liveCache.excelImports.filter(
        (imp) => scope !== 'all' && imp.iasOfficer !== scope
      );
    }

    // 3. Refresh categorySummary on live portalState (and optionally reset 7-stage pipeline counts)
    currentPhasePath = `desks/${DESK_ID}/portalState/live`;
    const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
    const liveSnap = await getDoc(liveRef);
    const nextDesk = liveSnap.exists() ? parseDeskStateDoc(liveSnap.data()) : defaultDeskState();
    nextDesk.categorySummary = buildDeskCategorySummaryFromExcel(
      computeExcelSummaryFromChunks(liveCache.caseChunks)
    );

    if (input.resetPipelineCounts) {
      if (scope === 'all' || scope === 'suboor') {
        nextDesk.suboorBaselineTotal = IAS_BASELINES.suboor.totalHeardScheduled;
        nextDesk.suboorBaselineAttended = IAS_BASELINES.suboor.attended;
        nextDesk.suboorScanning = 0;
        nextDesk.suboorUploading = 0;
        nextDesk.suboorForwardedSib = 0;
        nextDesk.suboorSibInvestigated = 0;
        nextDesk.suboorSibReport = 0;
        nextDesk.suboorSpDcpReport = 0;
        nextDesk.suboorScreening = 0;
        nextDesk.suboorForwardedDm = 0;
        nextDesk.suboorCitizenshipGranted = 0;
      }
      if (scope === 'all' || scope === 'saksham') {
        nextDesk.sakshamBaselineTotal = IAS_BASELINES.saksham.totalHeardScheduled;
        nextDesk.sakshamBaselineAttended = IAS_BASELINES.saksham.attended;
        nextDesk.sakshamScanning = 0;
        nextDesk.sakshamUploading = 0;
        nextDesk.sakshamForwardedSib = 0;
        nextDesk.sakshamSibInvestigated = 0;
        nextDesk.sakshamSibReport = 0;
        nextDesk.sakshamSpDcpReport = 0;
        nextDesk.sakshamScreening = 0;
        nextDesk.sakshamForwardedDm = 0;
        nextDesk.sakshamCitizenshipGranted = 0;
      }
      nextDesk.lastUpdatedBy = cleanStr(`${displayName} (Excel Cleared)`, 120) || 'Excel Cleared';
      nextDesk.updatedAtIso = new Date().toISOString();

      if (!liveSnap.exists() || !isCanonicalDeskDoc(liveSnap.data())) {
        await setDoc(liveRef, buildCanonicalDeskPayload(nextDesk, liveSnap.data()?.createdAt));
      } else {
        await updateDoc(liveRef, {
          suboorBaselineTotal: nextDesk.suboorBaselineTotal,
          suboorBaselineAttended: nextDesk.suboorBaselineAttended,
          sakshamBaselineTotal: nextDesk.sakshamBaselineTotal,
          sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
          suboorScanning: nextDesk.suboorScanning,
          suboorUploading: nextDesk.suboorUploading,
          suboorForwardedSib: nextDesk.suboorForwardedSib,
          suboorSibInvestigated: nextDesk.suboorSibInvestigated,
          suboorSibReport: nextDesk.suboorSibReport,
          suboorSpDcpReport: nextDesk.suboorSpDcpReport,
          suboorScreening: nextDesk.suboorScreening,
          suboorForwardedDm: nextDesk.suboorForwardedDm,
          suboorCitizenshipGranted: nextDesk.suboorCitizenshipGranted,
          sakshamScanning: nextDesk.sakshamScanning,
          sakshamUploading: nextDesk.sakshamUploading,
          sakshamForwardedSib: nextDesk.sakshamForwardedSib,
          sakshamSibInvestigated: nextDesk.sakshamSibInvestigated,
          sakshamSibReport: nextDesk.sakshamSibReport,
          sakshamSpDcpReport: nextDesk.sakshamSpDcpReport,
          sakshamScreening: nextDesk.sakshamScreening,
          sakshamForwardedDm: nextDesk.sakshamForwardedDm,
          sakshamCitizenshipGranted: nextDesk.sakshamCitizenshipGranted,
          categorySummary: nextDesk.categorySummary,
          lastUpdatedBy: nextDesk.lastUpdatedBy,
          updatedAt: serverTimestamp(),
        });
      }
      liveCache.desk = nextDesk;
    } else if (liveSnap.exists() && isCanonicalDeskDoc(liveSnap.data())) {
      nextDesk.lastUpdatedBy = cleanStr(`${displayName} (Excel Cleared)`, 120) || 'Excel Cleared';
      nextDesk.updatedAtIso = new Date().toISOString();
      await updateDoc(liveRef, {
        categorySummary: nextDesk.categorySummary,
        lastUpdatedBy: nextDesk.lastUpdatedBy,
        updatedAt: serverTimestamp(),
      });
      liveCache.desk = nextDesk;
    }

    await syncCallingQueueChunksInFirestore(liveCache.caseChunks).catch((err) => {
      console.warn('Calling queue sync after Excel clear skipped:', err);
    });

    return {
      ok: true,
      removedChunks: deleteChunkOps.length,
      removedRecords,
      removedImports,
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, currentPhasePath);
  }
}

export async function deleteLastMergedExcelInFirestore(input?: {
  importId?: string;
  resetPipelineCountsIfLegacy?: boolean;
}): Promise<{
  ok: boolean;
  deletedImport: ExcelImportRecord;
  removedRecords: number;
  revertedUpdatedRecords: number;
  restoredTotalOfficerRecords: number;
  usedExactRollback: boolean;
  snapshot: DeskSnapshotPayload;
}> {
  if (isFirestoreQuotaExceeded()) {
    throw new Error(
      'Daily Firestore free-tier write quota limit has been reached. Quota resets at midnight Pacific time, or you can upgrade the database plan in the Firebase Console.'
    );
  }
  const { uid, displayName } = requireCurrentUser();
  let currentPhasePath = `desks/${DESK_ID}/excelImports`;

  try {
    await awaitBootstrapIfRunning();

    const [impSnap, chunkSnap, rbSnap] = await Promise.all([
      getDocs(query(collection(db, 'desks', DESK_ID, 'excelImports'), where('deskId', '==', DESK_ID), limit(500))),
      getDocs(query(collection(db, 'desks', DESK_ID, 'caseChunks'), where('deskId', '==', DESK_ID), limit(1500))),
      getDocs(query(collection(db, 'desks', DESK_ID, 'excelRollbackChunks'), where('deskId', '==', DESK_ID), limit(1500))),
    ]);

    const sortedImports = impSnap.docs
      .map((d) => parseExcelImportDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

    if (sortedImports.length === 0) {
      throw new Error('No merged Excel import found in audit history to delete.');
    }

    const targetImp = sortedImports[0];
    if (input?.importId && targetImp.id !== input.importId) {
      throw new Error(
        'A newer Excel import was committed after this entry. Refresh and delete the latest merged Excel first.'
      );
    }

    const officer: IasOfficerKey = targetImp.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
    const allChunks = chunkSnap.docs
      .map((d) => parseCaseChunkDoc(d.id, d.data()))
      .sort((a, b) => a.iasOfficer.localeCompare(b.iasOfficer) || a.chunkIndex - b.chunkIndex);
    const existingOfficerChunks = allChunks.filter((c) => c.iasOfficer === officer);
    const currentOfficerRecords = existingOfficerChunks.flatMap((c) => c.records);

    const matchingRollbackDocs = rbSnap.docs
      .filter((d) => cleanStr(d.data().importId, 128) === targetImp.id)
      .sort((a, b) => clampInt(a.data().chunkIndex, 0, 1000, 0) - clampInt(b.data().chunkIndex, 0, 1000, 0));
    const parsedRollbacks = matchingRollbackDocs.map((d) =>
      parseExcelRollbackChunkDoc(d.id, d.data())
    );

    const otherOfficerImports = sortedImports.filter(
      (imp) => imp.id !== targetImp.id && imp.iasOfficer === officer
    );
    const prevImportId = otherOfficerImports[0]?.id || 'imp_restored';

    let restoredOfficerRecords: MappedCaseRecord[] = [];
    let removedRecords = 0;
    let revertedUpdatedRecords = 0;
    let usedExactRollback = false;
    let prevDeskSnapshot: PrevDeskSnapshot | undefined;

    if (parsedRollbacks.length > 0) {
      usedExactRollback = true;
      prevDeskSnapshot = parsedRollbacks[0]?.prevDeskSnapshot;
      const addedSet = new Set<string>();
      const prevMap = new Map<string, MappedCaseRecord>();

      for (const rb of parsedRollbacks) {
        for (const id of rb.addedAppIds) {
          const norm = id.trim().toLowerCase();
          if (norm) addedSet.add(norm);
        }
        for (const prevRec of rb.previousRecords) {
          const norm = prevRec.appId.trim().toLowerCase();
          if (norm && !prevMap.has(norm)) prevMap.set(norm, prevRec);
        }
      }

      if (targetImp.mergeMode === 'replace_officer') {
        restoredOfficerRecords = Array.from(prevMap.values());
        removedRecords = currentOfficerRecords.length;
        revertedUpdatedRecords = restoredOfficerRecords.length;
      } else {
        for (const rec of currentOfficerRecords) {
          const key = rec.appId.trim().toLowerCase();
          if (addedSet.has(key)) {
            removedRecords += 1;
            continue;
          }
          const prevRec = prevMap.get(key);
          if (prevRec) {
            restoredOfficerRecords.push(prevRec);
            revertedUpdatedRecords += 1;
          } else {
            restoredOfficerRecords.push(rec);
          }
        }
      }
    } else {
      // Legacy import committed before rollback chunks existed:
      // 1) If replace_officer, or no prior imports exist for this officer, or preservedRecordCount == 0 -> clear this officer's chunks
      // 2) Else if merge_append added tail rows -> trim the exact addedRecordCount rows appended at the end
      if (
        targetImp.mergeMode === 'replace_officer' ||
        otherOfficerImports.length === 0 ||
        (targetImp.preservedRecordCount ?? 0) === 0
      ) {
        restoredOfficerRecords = [];
        removedRecords = currentOfficerRecords.length;
      } else if ((targetImp.addedRecordCount ?? 0) > 0) {
        const toTrim = Math.min(currentOfficerRecords.length, targetImp.addedRecordCount ?? 0);
        restoredOfficerRecords = currentOfficerRecords.slice(
          0,
          currentOfficerRecords.length - toTrim
        );
        removedRecords = toTrim;
      } else {
        restoredOfficerRecords = currentOfficerRecords;
      }
    }

    // 1. Diff-persist restoredOfficerRecords back to caseChunks
    const { writtenOfficerChunks } = await persistOfficerChunksDiffInFirestore({
      officer,
      importId: prevImportId,
      uid,
      existingOfficerChunks,
      finalOfficerRecords: restoredOfficerRecords,
      onPhaseChange: (p) => {
        currentPhasePath = p;
      },
    });

    liveCache.caseChunks = [
      ...allChunks.filter((c) => c.iasOfficer !== officer),
      ...writtenOfficerChunks,
    ].sort((a, b) => a.iasOfficer.localeCompare(b.iasOfficer) || a.chunkIndex - b.chunkIndex);

    // 2. Reconcile portalState/live
    currentPhasePath = `desks/${DESK_ID}/portalState/live`;
    const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
    const liveSnap = await getDoc(liveRef);
    const nextDesk = liveSnap.exists() ? parseDeskStateDoc(liveSnap.data()) : defaultDeskState();
    nextDesk.categorySummary = buildDeskCategorySummaryFromExcel(
      computeExcelSummaryFromChunks(liveCache.caseChunks)
    );

    const restoredAttended = restoredOfficerRecords.filter((r) => r.attendance === 'Attended').length;

    if (officer === 'suboor') {
      if (restoredOfficerRecords.length > 0) {
        nextDesk.suboorBaselineTotal = restoredOfficerRecords.length;
        nextDesk.suboorBaselineAttended = restoredAttended;
      } else if (prevDeskSnapshot && targetImp.syncAppliedToPipeline) {
        nextDesk.suboorBaselineTotal = prevDeskSnapshot.suboorBaselineTotal;
        nextDesk.suboorBaselineAttended = prevDeskSnapshot.suboorBaselineAttended;
      } else if (targetImp.syncAppliedToPipeline) {
        nextDesk.suboorBaselineTotal = IAS_BASELINES.suboor.totalHeardScheduled;
        nextDesk.suboorBaselineAttended = IAS_BASELINES.suboor.attended;
      }

      if (targetImp.syncAppliedToPipeline) {
        if (prevDeskSnapshot) {
          nextDesk.suboorScanning = prevDeskSnapshot.suboorScanning;
          nextDesk.suboorUploading = prevDeskSnapshot.suboorUploading;
          nextDesk.suboorForwardedSib = prevDeskSnapshot.suboorForwardedSib;
          nextDesk.suboorSibInvestigated = prevDeskSnapshot.suboorSibInvestigated;
          nextDesk.suboorSibReport = prevDeskSnapshot.suboorSibReport ?? 0;
          nextDesk.suboorSpDcpReport = prevDeskSnapshot.suboorSpDcpReport ?? 0;
          nextDesk.suboorScreening = prevDeskSnapshot.suboorScreening;
          nextDesk.suboorForwardedDm = prevDeskSnapshot.suboorForwardedDm;
          nextDesk.suboorCitizenshipGranted = prevDeskSnapshot.suboorCitizenshipGranted;
        } else if (input?.resetPipelineCountsIfLegacy) {
          nextDesk.suboorScanning = 0;
          nextDesk.suboorUploading = 0;
          nextDesk.suboorForwardedSib = 0;
          nextDesk.suboorSibInvestigated = 0;
          nextDesk.suboorSibReport = 0;
          nextDesk.suboorSpDcpReport = 0;
          nextDesk.suboorScreening = 0;
          nextDesk.suboorForwardedDm = 0;
          nextDesk.suboorCitizenshipGranted = 0;
        }
      }
    } else {
      if (restoredOfficerRecords.length > 0) {
        nextDesk.sakshamBaselineTotal = restoredOfficerRecords.length;
        nextDesk.sakshamBaselineAttended = restoredAttended;
      } else if (prevDeskSnapshot && targetImp.syncAppliedToPipeline) {
        nextDesk.sakshamBaselineTotal = prevDeskSnapshot.sakshamBaselineTotal;
        nextDesk.sakshamBaselineAttended = prevDeskSnapshot.sakshamBaselineAttended;
      } else if (targetImp.syncAppliedToPipeline) {
        nextDesk.sakshamBaselineTotal = IAS_BASELINES.saksham.totalHeardScheduled;
        nextDesk.sakshamBaselineAttended = IAS_BASELINES.saksham.attended;
      }

      if (targetImp.syncAppliedToPipeline) {
        if (prevDeskSnapshot) {
          nextDesk.sakshamScanning = prevDeskSnapshot.sakshamScanning;
          nextDesk.sakshamUploading = prevDeskSnapshot.sakshamUploading;
          nextDesk.sakshamForwardedSib = prevDeskSnapshot.sakshamForwardedSib;
          nextDesk.sakshamSibInvestigated = prevDeskSnapshot.sakshamSibInvestigated;
          nextDesk.sakshamSibReport = prevDeskSnapshot.sakshamSibReport ?? 0;
          nextDesk.sakshamSpDcpReport = prevDeskSnapshot.sakshamSpDcpReport ?? 0;
          nextDesk.sakshamScreening = prevDeskSnapshot.sakshamScreening;
          nextDesk.sakshamForwardedDm = prevDeskSnapshot.sakshamForwardedDm;
          nextDesk.sakshamCitizenshipGranted = prevDeskSnapshot.sakshamCitizenshipGranted;
        } else if (input?.resetPipelineCountsIfLegacy) {
          nextDesk.sakshamScanning = 0;
          nextDesk.sakshamUploading = 0;
          nextDesk.sakshamForwardedSib = 0;
          nextDesk.sakshamSibInvestigated = 0;
          nextDesk.sakshamSibReport = 0;
          nextDesk.sakshamSpDcpReport = 0;
          nextDesk.sakshamScreening = 0;
          nextDesk.sakshamForwardedDm = 0;
          nextDesk.sakshamCitizenshipGranted = 0;
        }
      }
    }

    nextDesk.lastUpdatedBy =
      cleanStr(`${displayName} (Deleted Last Excel)`, 120) || 'Deleted Last Excel';
    nextDesk.updatedAtIso = new Date().toISOString();

    if (!liveSnap.exists() || !isCanonicalDeskDoc(liveSnap.data())) {
      await setDoc(liveRef, buildCanonicalDeskPayload(nextDesk, liveSnap.data()?.createdAt));
    } else {
      await updateDoc(liveRef, {
        suboorBaselineTotal: nextDesk.suboorBaselineTotal,
        suboorBaselineAttended: nextDesk.suboorBaselineAttended,
        sakshamBaselineTotal: nextDesk.sakshamBaselineTotal,
        sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
        suboorScanning: nextDesk.suboorScanning,
        suboorUploading: nextDesk.suboorUploading,
        suboorForwardedSib: nextDesk.suboorForwardedSib,
        suboorSibInvestigated: nextDesk.suboorSibInvestigated,
        suboorSibReport: nextDesk.suboorSibReport,
        suboorSpDcpReport: nextDesk.suboorSpDcpReport,
        suboorScreening: nextDesk.suboorScreening,
        suboorForwardedDm: nextDesk.suboorForwardedDm,
        suboorCitizenshipGranted: nextDesk.suboorCitizenshipGranted,
        sakshamScanning: nextDesk.sakshamScanning,
        sakshamUploading: nextDesk.sakshamUploading,
        sakshamForwardedSib: nextDesk.sakshamForwardedSib,
        sakshamSibInvestigated: nextDesk.sakshamSibInvestigated,
        sakshamSibReport: nextDesk.sakshamSibReport,
        sakshamSpDcpReport: nextDesk.sakshamSpDcpReport,
        sakshamScreening: nextDesk.sakshamScreening,
        sakshamForwardedDm: nextDesk.sakshamForwardedDm,
        sakshamCitizenshipGranted: nextDesk.sakshamCitizenshipGranted,
        categorySummary: nextDesk.categorySummary,
        lastUpdatedBy: nextDesk.lastUpdatedBy,
        updatedAt: serverTimestamp(),
      });
    }
    liveCache.desk = nextDesk;

    // 3. Delete the excelImports audit entry & its rollback chunks
    currentPhasePath = `desks/${DESK_ID}/excelImports/${targetImp.id}`;
    const deleteMetaOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
      (b) => b.delete(doc(db, 'desks', DESK_ID, 'excelImports', targetImp.id)),
      ...matchingRollbackDocs.map((d) => (b: ReturnType<typeof writeBatch>) => b.delete(d.ref)),
    ];
    await commitBatchedOps(deleteMetaOps, 10, 4);

    liveCache.excelImports = sortedImports.filter((imp) => imp.id !== targetImp.id);

    // 4. Sync callingQueueChunks (diff-based)
    await syncCallingQueueChunksInFirestore(liveCache.caseChunks).catch((err) => {
      console.warn('Calling queue sync after deleting last merged Excel skipped:', err);
    });

    return {
      ok: true,
      deletedImport: targetImp,
      removedRecords,
      revertedUpdatedRecords,
      restoredTotalOfficerRecords: restoredOfficerRecords.length,
      usedExactRollback,
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, currentPhasePath);
  }
}

function emptyStageMap(): Record<PipelineStageKey, number> {
  return {
    scanning: 0,
    uploading: 0,
    forwarded_sib: 0,
    sib_investigated: 0,
    screening: 0,
    forwarded_dm: 0,
    citizenship_granted: 0,
  };
}

function aggregateOfficerExcelRecords(
  officer: IasOfficerKey,
  chunks: CaseChunkDoc[]
): OfficerExcelSummary {
  const dedup = new Map<string, MappedCaseRecord>();
  const officerChunks = chunks
    .filter((c) => c.iasOfficer === officer)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);

  let fallbackIdx = 0;
  for (const chunk of officerChunks) {
    for (const rec of chunk.records) {
      const rawKey = String(rec.appId ?? '').trim().toLowerCase();
      const key = rawKey || `__row_${fallbackIdx++}`;
      dedup.set(key, rec);
    }
  }

  const stageCumulative = emptyStageMap();
  const stageExact = emptyStageMap();
  const categoryBreakdown = createEmptyOfficerCategoryBreakdown();
  const sibSummary = createEmptySibVerificationSummary();
  let attended = 0;
  let absent = 0;
  let unknownAttendance = 0;
  let unassignedStage = 0;

  const gpMap = new Map<string, ExcelGpSummary>();

  for (const rec of dedup.values()) {
    if (rec.attendance === 'Attended') attended += 1;
    else if (rec.attendance === 'Absent') absent += 1;
    else unknownAttendance += 1;

    const cat = normalizeApplicantCategory(rec.category, rec.attendance);
    const catBucket = categoryBreakdown[cat];
    catBucket.total += 1;
    if (rec.attendance === 'Attended') catBucket.attended += 1;
    else if (rec.attendance === 'Absent') catBucket.absent += 1;
    catBucket.pending = Math.max(0, catBucket.total - catBucket.attended);

    const rank = STAGE_ORDER.indexOf(rec.stage as PipelineStageKey);
    if (rank >= 0) {
      const stageKey = STAGE_ORDER[rank];
      stageExact[stageKey] += 1;
      for (let s = 0; s <= rank; s += 1) {
        stageCumulative[STAGE_ORDER[s]] += 1;
      }
    } else {
      unassignedStage += 1;
    }

    const derived = deriveCaseVerificationStatus(rec);
    if (derived.hasSibReport) sibSummary.sibReportCount += 1;
    if (derived.hasSpDcpReport) sibSummary.spDcpReportCount += 1;
    if (derived.isOldCase && derived.hasSibReport) sibSummary.oldCasesSep2026Count += 1;
    if (!derived.isOldCase && derived.hasSibReport && derived.hasSpDcpReport) {
      sibSummary.otherCasesBothCompleteCount += 1;
    }
    if (derived.code === 'pending_sp_dcp') sibSummary.pendingSpDcpCount += 1;
    if (derived.code === 'pending_sib') sibSummary.pendingSibCount += 1;
    if (
      (derived.isOldCase && derived.hasSibReport) ||
      (!derived.isOldCase && derived.hasSibReport && derived.hasSpDcpReport) ||
      derived.isReadyForNextStage ||
      derived.isAdvancedStage
    ) {
      sibSummary.readyForNextStageCount += 1;
    }
    if (derived.isAdvancedStage) sibSummary.alreadyAdvancedCount += 1;

    const gpName = (rec.gp || 'Unspecified').trim() || 'Unspecified';
    const gpEntry = gpMap.get(gpName) ?? {
      gp: gpName,
      total: 0,
      attended: 0,
      absent: 0,
      unknownAttendance: 0,
      scanned: 0,
      uploaded: 0,
      forwardedSib: 0,
      forwardedDm: 0,
      citizenshipGranted: 0,
    };
    gpEntry.total += 1;
    if (rec.attendance === 'Attended') gpEntry.attended += 1;
    else if (rec.attendance === 'Absent') gpEntry.absent += 1;
    else gpEntry.unknownAttendance += 1;
    if (rank >= 0) gpEntry.scanned += 1;
    if (rank >= 1) gpEntry.uploaded += 1;
    if (rank >= 2) gpEntry.forwardedSib += 1;
    if (rank >= 5) gpEntry.forwardedDm += 1;
    if (rank >= 6) gpEntry.citizenshipGranted += 1;
    gpMap.set(gpName, gpEntry);
  }

  const gpBreakdown = Array.from(gpMap.values()).sort((a, b) => b.total - a.total);

  return {
    officer,
    totalRecords: dedup.size,
    attended,
    absent,
    unknownAttendance,
    stageCumulative,
    stageExact,
    unassignedStage,
    hasStageData: stageCumulative.scanning > 0,
    sibSummary,
    gpBreakdown,
    categoryBreakdown,
  };
}

export function computeExcelSummaryFromChunks(chunks: CaseChunkDoc[]): ExcelReconciliationSummary {
  const suboor = aggregateOfficerExcelRecords('suboor', chunks);
  const saksham = aggregateOfficerExcelRecords('saksham', chunks);

  const combinedStageCumulative = emptyStageMap();
  for (const st of STAGE_ORDER) {
    combinedStageCumulative[st] = suboor.stageCumulative[st] + saksham.stageCumulative[st];
  }

  const combinedSibSummary: SibVerificationSummary = {
    sibReportCount: suboor.sibSummary.sibReportCount + saksham.sibSummary.sibReportCount,
    spDcpReportCount: suboor.sibSummary.spDcpReportCount + saksham.sibSummary.spDcpReportCount,
    oldCasesSep2026Count: suboor.sibSummary.oldCasesSep2026Count + saksham.sibSummary.oldCasesSep2026Count,
    otherCasesBothCompleteCount:
      suboor.sibSummary.otherCasesBothCompleteCount + saksham.sibSummary.otherCasesBothCompleteCount,
    pendingSpDcpCount: suboor.sibSummary.pendingSpDcpCount + saksham.sibSummary.pendingSpDcpCount,
    pendingSibCount: suboor.sibSummary.pendingSibCount + saksham.sibSummary.pendingSibCount,
    readyForNextStageCount:
      suboor.sibSummary.readyForNextStageCount + saksham.sibSummary.readyForNextStageCount,
    alreadyAdvancedCount: suboor.sibSummary.alreadyAdvancedCount + saksham.sibSummary.alreadyAdvancedCount,
  };

  const combinedCategoryBreakdown = createEmptyOfficerCategoryBreakdown();
  for (const cat of APPLICANT_CATEGORIES) {
    const s = suboor.categoryBreakdown[cat.id];
    const k = saksham.categoryBreakdown[cat.id];
    const total = s.total + k.total;
    const attended = s.attended + k.attended;
    combinedCategoryBreakdown[cat.id] = {
      total,
      attended,
      absent: s.absent + k.absent,
      pending: Math.max(0, total - attended),
    };
  }

  const combinedGpMap = new Map<string, ExcelGpSummary>();
  for (const row of [...suboor.gpBreakdown, ...saksham.gpBreakdown]) {
    const key = row.gp.trim().toLowerCase();
    const existing = combinedGpMap.get(key);
    if (existing) {
      existing.total += row.total;
      existing.attended += row.attended;
      existing.absent += row.absent;
      existing.unknownAttendance += row.unknownAttendance;
      existing.scanned += row.scanned;
      existing.uploaded += row.uploaded;
      existing.forwardedSib += row.forwardedSib;
      existing.forwardedDm += row.forwardedDm;
      existing.citizenshipGranted += row.citizenshipGranted;
    } else {
      combinedGpMap.set(key, { ...row });
    }
  }

  const combinedGpBreakdown = Array.from(combinedGpMap.values()).sort((a, b) => b.total - a.total);
  const combinedTotal = suboor.totalRecords + saksham.totalRecords;

  return {
    suboor,
    saksham,
    combinedTotal,
    combinedAttended: suboor.attended + saksham.attended,
    combinedAbsent: suboor.absent + saksham.absent,
    combinedUnknown: suboor.unknownAttendance + saksham.unknownAttendance,
    combinedStageCumulative,
    combinedSibSummary,
    combinedGpBreakdown,
    combinedCategoryBreakdown,
    hasRecords: combinedTotal > 0,
  };
}

function sanitizeOfficerCategoryBreakdown(raw: OfficerCategoryBreakdown): OfficerCategoryBreakdown {
  const out = createEmptyOfficerCategoryBreakdown();
  for (const cat of APPLICANT_CATEGORIES) {
    const entry = raw[cat.id];
    const total = clampInt(entry?.total, 0, 200000, 0);
    const attended = clampInt(entry?.attended, 0, 200000, 0);
    const absent = clampInt(entry?.absent, 0, 200000, 0);
    const pending = clampInt(entry?.pending, 0, 200000, Math.max(0, total - attended));
    out[cat.id] = { total, attended, absent, pending };
  }
  return out;
}

export function buildDeskCategorySummaryFromExcel(
  summary: ExcelReconciliationSummary
): DeskCategorySummary {
  return {
    suboor: sanitizeOfficerCategoryBreakdown(summary.suboor.categoryBreakdown),
    saksham: sanitizeOfficerCategoryBreakdown(summary.saksham.categoryBreakdown),
  };
}

export function getLiveExcelReconciliationSummary(): ExcelReconciliationSummary {
  return computeExcelSummaryFromChunks(liveCache.caseChunks);
}

export function checkOfficerOutOfSync(desk: DeskState, summary: OfficerExcelSummary): boolean {
  if (summary.totalRecords === 0) return false;
  const hasAtt = summary.attended > 0 || summary.absent > 0;
  const expectedTotal = Math.max(summary.totalRecords, summary.attended);
  if (summary.officer === 'suboor') {
    if (desk.suboorBaselineTotal !== expectedTotal) return true;
    if (hasAtt && desk.suboorBaselineAttended !== Math.min(expectedTotal, summary.attended)) {
      return true;
    }
    return false;
  }
  if (desk.sakshamBaselineTotal !== expectedTotal) return true;
  if (hasAtt && desk.sakshamBaselineAttended !== Math.min(expectedTotal, summary.attended)) {
    return true;
  }
  return false;
}

export function applyExcelHearingReconciliationToDesk(
  desk: DeskState,
  summary: ExcelReconciliationSummary
): DeskState {
  if (!summary.hasRecords) return desk;
  let changed = false;
  const next = { ...desk };

  if (summary.suboor.totalRecords > 0) {
    const targetTotal = Math.max(summary.suboor.totalRecords, summary.suboor.attended);
    if (next.suboorBaselineTotal !== targetTotal) {
      next.suboorBaselineTotal = targetTotal;
      changed = true;
    }
    if (summary.suboor.attended > 0 || summary.suboor.absent > 0) {
      const targetAttended = Math.min(targetTotal, summary.suboor.attended);
      if (next.suboorBaselineAttended !== targetAttended) {
        next.suboorBaselineAttended = targetAttended;
        changed = true;
      }
    }
  }

  if (summary.saksham.totalRecords > 0) {
    const targetTotal = Math.max(summary.saksham.totalRecords, summary.saksham.attended);
    if (next.sakshamBaselineTotal !== targetTotal) {
      next.sakshamBaselineTotal = targetTotal;
      changed = true;
    }
    if (summary.saksham.attended > 0 || summary.saksham.absent > 0) {
      const targetAttended = Math.min(targetTotal, summary.saksham.attended);
      if (next.sakshamBaselineAttended !== targetAttended) {
        next.sakshamBaselineAttended = targetAttended;
        changed = true;
      }
    }
  }

  return changed ? next : desk;
}

export async function reconcileDeskFromExcelInFirestore(): Promise<{
  ok: boolean;
  summary: ExcelReconciliationSummary;
  reconciledOfficers: IasOfficerKey[];
  snapshot: DeskSnapshotPayload;
}> {
  if (isFirestoreQuotaExceeded()) {
    return {
      ok: false,
      summary: computeExcelSummaryFromChunks(liveCache.caseChunks),
      reconciledOfficers: [],
      snapshot: buildSnapshotFromCache(),
    };
  }
  const { displayName } = requireCurrentUser();
  let currentPhasePath = `desks/${DESK_ID}/caseChunks`;

  try {
    await awaitBootstrapIfRunning();

    const freshChunks =
      liveCache.caseChunks.length > 0
        ? liveCache.caseChunks
        : (
            await getDocs(
              query(
                collection(db, 'desks', DESK_ID, 'caseChunks'),
                where('deskId', '==', DESK_ID),
                limit(1500)
              )
            )
          ).docs
            .map((d) => parseCaseChunkDoc(d.id, d.data()))
            .sort((a, b) => a.iasOfficer.localeCompare(b.iasOfficer) || a.chunkIndex - b.chunkIndex);

    liveCache.caseChunks = freshChunks;
    const summary = computeExcelSummaryFromChunks(freshChunks);

    if (!summary.hasRecords) {
      throw new Error('No stored Excel case records found in the database to reconcile.');
    }

    currentPhasePath = `desks/${DESK_ID}/portalState/live`;
    const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
    const liveSnap = await getDoc(liveRef);
    const curDesk = liveSnap.exists() ? parseDeskStateDoc(liveSnap.data()) : defaultDeskState();
    // Reconcile ONLY Total Hearing & Attended (and therefore Pending Hearing) from Excel.
    // Current live Scanning, Uploading, Forwarded to SIB, SIB Investigated, Screening & Forwarded DM are kept intact!
    const nextDesk: DeskState = applyExcelHearingReconciliationToDesk(curDesk, summary);
    const nextCatSummary = buildDeskCategorySummaryFromExcel(summary);
    const reconciledOfficers: IasOfficerKey[] = [];
    if (summary.suboor.totalRecords > 0) reconciledOfficers.push('suboor');
    if (summary.saksham.totalRecords > 0) reconciledOfficers.push('saksham');

    const alreadySynced =
      liveSnap.exists() &&
      isCanonicalDeskDoc(liveSnap.data()) &&
      curDesk.suboorBaselineTotal === nextDesk.suboorBaselineTotal &&
      curDesk.suboorBaselineAttended === nextDesk.suboorBaselineAttended &&
      curDesk.sakshamBaselineTotal === nextDesk.sakshamBaselineTotal &&
      curDesk.sakshamBaselineAttended === nextDesk.sakshamBaselineAttended &&
      JSON.stringify(curDesk.categorySummary ?? null) === JSON.stringify(nextCatSummary);

    if (alreadySynced) {
      liveCache.desk = curDesk;
      return {
        ok: true,
        summary,
        reconciledOfficers,
        snapshot: buildSnapshotFromCache(),
      };
    }

    nextDesk.categorySummary = nextCatSummary;
    nextDesk.lastUpdatedBy =
      cleanStr(`${displayName} (Excel Hearing Sync)`, 120) || 'Excel Hearing Sync';
    nextDesk.updatedAtIso = new Date().toISOString();

    if (!liveSnap.exists() || !isCanonicalDeskDoc(liveSnap.data())) {
      await setDoc(liveRef, buildCanonicalDeskPayload(nextDesk, liveSnap.data()?.createdAt));
    } else {
      await updateDoc(liveRef, {
        suboorBaselineTotal: nextDesk.suboorBaselineTotal,
        suboorBaselineAttended: nextDesk.suboorBaselineAttended,
        sakshamBaselineTotal: nextDesk.sakshamBaselineTotal,
        sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
        categorySummary: nextDesk.categorySummary,
        lastUpdatedBy: nextDesk.lastUpdatedBy,
        updatedAt: serverTimestamp(),
      });
    }

    liveCache.desk = nextDesk;

    return {
      ok: true,
      summary,
      reconciledOfficers,
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPhasePath);
  }
}

export function searchCaseRecordsFromCache(params: {
  q: string;
  officer: string;
  stage: string;
  attendance?: string;
  category?: string;
  exportAll?: boolean;
}): {
  totalArchived: number;
  matchedCount: number;
  records: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[];
} {
  const q = cleanStr(params.q, 80).toLowerCase();
  const officer = cleanStr(params.officer, 20);
  const stage = cleanStr(params.stage, 40);
  const attendance = cleanStr(params.attendance, 20);
  const category = cleanStr(params.category, 40);

  const all: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[] = [];
  for (const chunk of liveCache.caseChunks) {
    for (const rec of chunk.records) {
      const hasCat =
        typeof rec.category === 'string' && VALID_APPLICANT_CATEGORIES.has(rec.category);
      const preservedCat: ApplicantCategory | undefined = hasCat
        ? normalizeApplicantCategory(rec.category, rec.attendance)
        : rec.attendance === 'Absent'
        ? 'rescheduled_normal'
        : undefined;
      all.push({
        ...rec,
        ...(preservedCat ? { category: preservedCat } : { category: undefined }),
        iasOfficer: chunk.iasOfficer,
      });
    }
  }

  const matched = all.filter((rec) => {
    const hasCat = Boolean(rec.category);
    const effCat = hasCat ? normalizeApplicantCategory(rec.category, rec.attendance) : undefined;
    const derived = deriveCaseVerificationStatus(rec);
    if (officer && officer !== 'all' && rec.iasOfficer !== officer) return false;
    if (stage && stage !== 'all') {
      if (stage === 'pending_upload_forward') {
        if (rec.isOnHold) return false;
        if (UPLOADED_FORWARDED_STAGES.has(rec.stage as PipelineStageKey)) return false;
      } else if (stage === 'uploaded_and_forwarded') {
        if (!UPLOADED_FORWARDED_STAGES.has(rec.stage as PipelineStageKey)) return false;
      } else if (stage === 'on_hold') {
        if (!rec.isOnHold) return false;
      } else if (stage === 'sib_report_received') {
        if (!derived.hasSibReport) return false;
      } else if (stage === 'sp_dcp_report_received') {
        if (!derived.hasSpDcpReport) return false;
      } else if (stage === 'sib_old_sep2026') {
        if (!derived.isOldCase || !derived.hasSibReport) return false;
      } else if (stage === 'sib_both_complete') {
        if (derived.isOldCase || !derived.hasSibReport || !derived.hasSpDcpReport) return false;
      } else if (stage === 'sib_cleared_next_stage') {
        if (
          !(
            (derived.isOldCase && derived.hasSibReport) ||
            (!derived.isOldCase && derived.hasSibReport && derived.hasSpDcpReport) ||
            derived.isReadyForNextStage ||
            derived.isAdvancedStage
          )
        ) {
          return false;
        }
      } else if (stage === 'sib_ready_next_stage') {
        if (rec.isOnHold || !derived.isReadyForNextStage) return false;
      } else if (stage === 'sib_pending_sp_dcp') {
        if (derived.code !== 'pending_sp_dcp') return false;
      } else if (stage === 'sib_pending_sib') {
        if (derived.code !== 'pending_sib') return false;
      } else if (stage === 'forwarded_dm_all') {
        if (rec.stage !== 'forwarded_dm' && rec.stage !== 'citizenship_granted') return false;
      } else if (stage === 'pending_forward_dm') {
        if (rec.isOnHold) return false;
        if (rec.stage === 'forwarded_dm' || rec.stage === 'citizenship_granted') return false;
        if (rec.stage !== 'screening' && !derived.isReadyForNextStage) return false;
      } else if (stage === 'not_yet_forwarded_dm') {
        if (rec.isOnHold) return false;
        if (rec.stage === 'forwarded_dm' || rec.stage === 'citizenship_granted') return false;
      } else if (rec.stage !== stage) {
        return false;
      }
    }
    if (attendance && attendance !== 'all' && rec.attendance !== attendance) return false;
    if (category && category !== 'all') {
      if (category === 'none') {
        if (hasCat) return false;
      } else if (effCat !== category) {
        return false;
      }
    }
    if (!q) return true;
    const catLabel = effCat ? formatApplicantCategoryLabel(effCat) : 'No Category';
    return (
      String(rec.appId ?? '').toLowerCase().includes(q) ||
      String(rec.name ?? '').toLowerCase().includes(q) ||
      String(rec.address ?? '').toLowerCase().includes(q) ||
      String(rec.mobileNo ?? '').toLowerCase().includes(q) ||
      String(rec.gp ?? '').toLowerCase().includes(q) ||
      String(rec.sibReceivedDate ?? '').toLowerCase().includes(q) ||
      String(rec.spDcpReceivedDate ?? '').toLowerCase().includes(q) ||
      String(rec.holdReason ?? '').toLowerCase().includes(q) ||
      String(rec.holdInstruction ?? '').toLowerCase().includes(q) ||
      derived.label.toLowerCase().includes(q) ||
      catLabel.toLowerCase().includes(q)
    );
  });

  return {
    totalArchived: all.length,
    matchedCount: matched.length,
    records: params.exportAll ? matched : matched.slice(0, 120),
  };
}

export interface DmForwardingSummary {
  totalArchived: number;
  citizenshipGranted: number;
  forwardedDmNotGranted: number;
  alreadyForwardedAll: number;
  pendingForwardToDm: number;
  pendingForwardOld: number;
  pendingForwardNewBoth: number;
  pendingForwardOtherScreening: number;
  onHoldCount: number;
  onHoldEligiblePendingDm: number;
  earlierStagesNotReady: number;
  allNotYetForwarded: number;
}

export function getDmForwardingSummaryFromCache(officer?: string): DmForwardingSummary {
  const officerFilter = cleanStr(officer, 20);
  const seen = new Set<string>();
  const summary: DmForwardingSummary = {
    totalArchived: 0,
    citizenshipGranted: 0,
    forwardedDmNotGranted: 0,
    alreadyForwardedAll: 0,
    pendingForwardToDm: 0,
    pendingForwardOld: 0,
    pendingForwardNewBoth: 0,
    pendingForwardOtherScreening: 0,
    onHoldCount: 0,
    onHoldEligiblePendingDm: 0,
    earlierStagesNotReady: 0,
    allNotYetForwarded: 0,
  };

  for (const chunk of liveCache.caseChunks) {
    if (officerFilter && officerFilter !== 'all' && chunk.iasOfficer !== officerFilter) {
      continue;
    }
    for (const rec of chunk.records) {
      const appKey = String(rec.appId ?? '').trim().toLowerCase();
      if (appKey) {
        const dedupKey = `${chunk.iasOfficer}::${appKey}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
      }

      summary.totalArchived += 1;

      if (rec.stage === 'citizenship_granted') {
        summary.citizenshipGranted += 1;
        summary.alreadyForwardedAll += 1;
        continue;
      }
      if (rec.stage === 'forwarded_dm') {
        summary.forwardedDmNotGranted += 1;
        summary.alreadyForwardedAll += 1;
        continue;
      }

      const derived = deriveCaseVerificationStatus(rec);
      if (rec.isOnHold) {
        summary.onHoldCount += 1;
        if (rec.stage === 'screening' || derived.isReadyForNextStage) {
          summary.onHoldEligiblePendingDm += 1;
        }
        continue;
      }

      summary.allNotYetForwarded += 1;
      if (rec.stage === 'screening' || derived.isReadyForNextStage) {
        summary.pendingForwardToDm += 1;
        if (derived.isOldCase && derived.hasSibReport) {
          summary.pendingForwardOld += 1;
        } else if (!derived.isOldCase && derived.hasSibReport && derived.hasSpDcpReport) {
          summary.pendingForwardNewBoth += 1;
        } else {
          summary.pendingForwardOtherScreening += 1;
        }
      } else {
        summary.earlierStagesNotReady += 1;
      }
    }
  }

  return summary;
}

export async function markPendingCasesForwardedToDmInFirestore(input: {
  officer?: 'all' | IasOfficerKey;
  memoNo?: string;
  remarks?: string;
  activeUnit?: StakeholderUnit;
}): Promise<{
  ok: boolean;
  updatedCount: number;
  suboorUpdated: number;
  sakshamUpdated: number;
  snapshot: DeskSnapshotPayload;
}> {
  if (isFirestoreQuotaExceeded()) {
    throw new Error(
      'Daily Firestore free-tier write quota limit has been reached. Quota resets at midnight Pacific time, or you can upgrade the database plan in the Firebase Console.'
    );
  }
  const { uid, displayName, session } = requireCurrentUser();
  if (session.accessLevel !== 'admin' && session.accessLevel !== 'full') {
    throw new Error('Only Admin or Full-Access officers can mark cases as Forwarded to DM.');
  }

  const officerFilter: 'all' | IasOfficerKey =
    input.officer === 'suboor' || input.officer === 'saksham' ? input.officer : 'all';
  const memoClean = cleanStr(input.memoNo, 60);
  const remarkClean = cleanStr(input.remarks, 120);
  const forwardedStageRank = STAGE_ORDER.indexOf('forwarded_dm');

  const modifiedChunks: { chunk: CaseChunkDoc; records: MappedCaseRecord[] }[] = [];
  const nextChunksAll: CaseChunkDoc[] = [];
  const seenKeys = new Set<string>();
  const stageDeltas: Record<IasOfficerKey, Record<PipelineStageKey, number>> = {
    suboor: emptyStageMap(),
    saksham: emptyStageMap(),
  };
  let suboorUpdated = 0;
  let sakshamUpdated = 0;
  const nowDateIso = getIstDateAndHour().isoDate;

  for (const chunk of liveCache.caseChunks) {
    const matchesOfficer = officerFilter === 'all' || chunk.iasOfficer === officerFilter;
    let chunkDirty = false;
    const nextRecords: MappedCaseRecord[] = [];

    for (const rec of chunk.records) {
      const appKey = String(rec.appId ?? '').trim().toLowerCase();
      const dedupKey = appKey ? `${chunk.iasOfficer}::${appKey}` : '';
      const alreadySeen = Boolean(dedupKey && seenKeys.has(dedupKey));
      if (dedupKey) seenKeys.add(dedupKey);

      const isAlreadyDmOrGranted =
        rec.stage === 'forwarded_dm' || rec.stage === 'citizenship_granted';
      const derived = deriveCaseVerificationStatus(rec);
      const isEligiblePendingDm =
        matchesOfficer &&
        !rec.isOnHold &&
        !isAlreadyDmOrGranted &&
        (rec.stage === 'screening' || derived.isReadyForNextStage);

      if (!isEligiblePendingDm) {
        nextRecords.push(rec);
        continue;
      }

      const prevRank = STAGE_ORDER.indexOf(rec.stage as PipelineStageKey);
      const mergedRemark = remarkClean
        ? cleanStr(rec.remarks ? `${rec.remarks} | ${remarkClean}` : remarkClean, 120)
        : cleanStr(
            rec.remarks
              ? rec.remarks
              : `Marked Forwarded to DM (${nowDateIso})`,
            120
          );

      const updatedRec: MappedCaseRecord = sanitizeMappedRecordForStorage({
        ...rec,
        stage: 'forwarded_dm',
        ...(memoClean ? { memoNo: memoClean } : {}),
        remarks: mergedRemark,
      });

      nextRecords.push(updatedRec);
      chunkDirty = true;

      if (!alreadySeen) {
        if (chunk.iasOfficer === 'suboor') suboorUpdated += 1;
        else sakshamUpdated += 1;

        for (let r = prevRank + 1; r <= forwardedStageRank; r += 1) {
          stageDeltas[chunk.iasOfficer][STAGE_ORDER[r]] += 1;
        }
      }
    }

    if (chunkDirty) {
      const nextChunk: CaseChunkDoc = {
        ...chunk,
        recordCount: nextRecords.length,
        records: nextRecords,
      };
      modifiedChunks.push({ chunk, records: nextRecords });
      nextChunksAll.push(nextChunk);
    } else {
      nextChunksAll.push(chunk);
    }
  }

  const updatedCount = suboorUpdated + sakshamUpdated;
  const nextExcelSummary = computeExcelSummaryFromChunks(nextChunksAll);

  let currentPhasePath = `desks/${DESK_ID}/caseChunks`;
  try {
    // 1. Commit modified caseChunks in safe batches (max 380 ops per batch)
    const BATCH_LIMIT = 380;
    for (let i = 0; i < modifiedChunks.length; i += BATCH_LIMIT) {
      const slice = modifiedChunks.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const item of slice) {
        const ref = doc(db, 'desks', DESK_ID, 'caseChunks', item.chunk.id);
        batch.update(ref, {
          records: item.records,
          recordCount: item.records.length,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    if (modifiedChunks.length > 0) {
      liveCache.caseChunks = nextChunksAll;
    }

    // 2. Reconcile portalState/live cumulative stage counts (and self-heal if behind caseChunks)
    currentPhasePath = `desks/${DESK_ID}/portalState/live`;
    const curDesk = await fetchLatestLiveDesk();
    const minSuboorScreening = nextExcelSummary.suboor.stageCumulative.screening;
    const minSuboorForwardedDm = nextExcelSummary.suboor.stageCumulative.forwarded_dm;
    const minSakshamScreening = nextExcelSummary.saksham.stageCumulative.screening;
    const minSakshamForwardedDm = nextExcelSummary.saksham.stageCumulative.forwarded_dm;
    const needsDeskHeal =
      curDesk.suboorScreening < minSuboorScreening ||
      curDesk.suboorForwardedDm < minSuboorForwardedDm ||
      curDesk.sakshamScreening < minSakshamScreening ||
      curDesk.sakshamForwardedDm < minSakshamForwardedDm;

    if (updatedCount === 0 && !needsDeskHeal) {
      liveCache.desk = curDesk;
      return {
        ok: true,
        updatedCount: 0,
        suboorUpdated: 0,
        sakshamUpdated: 0,
        snapshot: buildSnapshotFromCache(),
      };
    }

    let nextDesk: DeskState = {
      ...curDesk,
      categorySummary: buildDeskCategorySummaryFromExcel(nextExcelSummary),
    };

    for (const officerKey of ['suboor', 'saksham'] as IasOfficerKey[]) {
      for (const st of STAGE_ORDER) {
        const d = stageDeltas[officerKey][st];
        if (d > 0) {
          nextDesk = applyStageDeltaToDesk(nextDesk, officerKey, st, d);
        }
      }
    }

    nextDesk.suboorScreening = clampInt(
      Math.max(nextDesk.suboorScreening, minSuboorScreening),
      0,
      200000,
      0
    );
    nextDesk.suboorForwardedDm = clampInt(
      Math.max(nextDesk.suboorForwardedDm, minSuboorForwardedDm),
      0,
      200000,
      0
    );
    nextDesk.sakshamScreening = clampInt(
      Math.max(nextDesk.sakshamScreening, minSakshamScreening),
      0,
      200000,
      0
    );
    nextDesk.sakshamForwardedDm = clampInt(
      Math.max(nextDesk.sakshamForwardedDm, minSakshamForwardedDm),
      0,
      200000,
      0
    );

    const liveBatch = writeBatch(db);
    const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');

    const { isoDate: todayIst, hour: istHour } = getIstDateAndHour();
    if (
      todayIst > INITIAL_MORNING_BASELINE_DATE &&
      istHour >= 6 &&
      !writtenAutoMorningDates.has(todayIst) &&
      !liveCache.morningSnapshots.some((s) => s.snapshotDate === todayIst)
    ) {
      const snapId = `msnap_${todayIst.replace(/-/g, '')}_auto`;
      const existingAutoSnap = await getDoc(doc(db, 'desks', DESK_ID, 'morningSnapshots', snapId));
      if (!existingAutoSnap.exists()) {
        appendAutoMorningSnapshotIfNeeded(liveBatch, curDesk, uid);
      } else {
        writtenAutoMorningDates.add(todayIst);
      }
    }

    nextDesk.lastUpdatedBy = cleanStr(displayName, 120);
    nextDesk.lastUpdatedUnit = input.activeUnit ?? session.unit;
    nextDesk.updatedAtIso = new Date().toISOString();

    liveBatch.update(liveRef, {
      suboorScreening: nextDesk.suboorScreening,
      suboorForwardedDm: nextDesk.suboorForwardedDm,
      sakshamScreening: nextDesk.sakshamScreening,
      sakshamForwardedDm: nextDesk.sakshamForwardedDm,
      categorySummary: nextDesk.categorySummary,
      lastUpdatedBy: nextDesk.lastUpdatedBy,
      lastUpdatedUnit: nextDesk.lastUpdatedUnit,
      updatedAt: serverTimestamp(),
    });

    await liveBatch.commit();

    liveCache.caseChunks = nextChunksAll;
    liveCache.desk = nextDesk;

    return {
      ok: true,
      updatedCount,
      suboorUpdated,
      sakshamUpdated,
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPhasePath);
  }
}

export interface AttendedNotUploadedForwardedSummary {
  totalAttendedInDb: number;
  uploadedForwardedCount: number;
  pendingTotalCount: number;
  suboorPendingCount: number;
  sakshamPendingCount: number;
  onHoldExcludedCount?: number;
  stageBreakdown: {
    unassigned: number;
    scanning: number;
    uploading: number;
  };
  availableGps: string[];
  matchedCount: number;
  records: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[];
}

export function getAttendedNotUploadedForwardedFromCache(params?: {
  q?: string;
  officer?: string;
  stage?: string;
  gp?: string;
  exportAll?: boolean;
}): AttendedNotUploadedForwardedSummary {
  const q = cleanStr(params?.q, 80).toLowerCase();
  const officer = cleanStr(params?.officer, 20);
  const stage = cleanStr(params?.stage, 30);
  const gpFilter = cleanStr(params?.gp, 60).toLowerCase();

  let totalAttendedInDb = 0;
  let uploadedForwardedCount = 0;
  let suboorPendingCount = 0;
  let sakshamPendingCount = 0;
  let onHoldExcludedCount = 0;
  const stageBreakdown = {
    unassigned: 0,
    scanning: 0,
    uploading: 0,
  };
  const gpSet = new Set<string>();
  const pendingAll: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[] = [];
  const seenKeys = new Set<string>();

  for (const chunk of liveCache.caseChunks) {
    for (const rec of chunk.records) {
      if (rec.attendance !== 'Attended') continue;
      const norm = rec.appId?.trim().toLowerCase();
      if (norm) {
        const key = `${chunk.iasOfficer}::${norm}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
      }

      totalAttendedInDb += 1;
      if (UPLOADED_FORWARDED_STAGES.has(rec.stage as PipelineStageKey)) {
        uploadedForwardedCount += 1;
        continue;
      }

      // Exclude ON HOLD applicants from pending lists and pending Excel downloads
      if (rec.isOnHold) {
        onHoldExcludedCount += 1;
        continue;
      }

      if (chunk.iasOfficer === 'saksham') sakshamPendingCount += 1;
      else suboorPendingCount += 1;

      if (rec.stage === 'scanning') stageBreakdown.scanning += 1;
      else if (rec.stage === 'uploading') stageBreakdown.uploading += 1;
      else stageBreakdown.unassigned += 1;

      const gpVal = (rec.gp || 'Unspecified').trim() || 'Unspecified';
      gpSet.add(gpVal);

      const hasCat =
        typeof rec.category === 'string' && VALID_APPLICANT_CATEGORIES.has(rec.category);
      const preservedCat: ApplicantCategory | undefined = hasCat
        ? normalizeApplicantCategory(rec.category, rec.attendance)
        : undefined;

      pendingAll.push({
        ...rec,
        ...(preservedCat ? { category: preservedCat } : { category: undefined }),
        iasOfficer: chunk.iasOfficer,
      });
    }
  }

  const matched = pendingAll.filter((rec) => {
    if (officer && officer !== 'all' && rec.iasOfficer !== officer) return false;
    if (stage && stage !== 'all' && rec.stage !== stage) return false;
    if (gpFilter && gpFilter !== 'all') {
      const recGp = ((rec.gp || 'Unspecified').trim() || 'Unspecified').toLowerCase();
      if (recGp !== gpFilter) return false;
    }
    if (!q) return true;
    return (
      String(rec.appId ?? '').toLowerCase().includes(q) ||
      String(rec.name ?? '').toLowerCase().includes(q) ||
      String(rec.address ?? '').toLowerCase().includes(q) ||
      String(rec.mobileNo ?? '').toLowerCase().includes(q) ||
      String(rec.gp ?? '').toLowerCase().includes(q) ||
      String(rec.remarks ?? '').toLowerCase().includes(q)
    );
  });

  return {
    totalAttendedInDb,
    uploadedForwardedCount,
    pendingTotalCount: pendingAll.length,
    suboorPendingCount,
    sakshamPendingCount,
    onHoldExcludedCount,
    stageBreakdown,
    availableGps: Array.from(gpSet).sort((a, b) => a.localeCompare(b)),
    matchedCount: matched.length,
    records: params?.exportAll ? matched : matched.slice(0, 150),
  };
}

export async function setCaseRecordHoldInFirestore(input: {
  iasOfficer: IasOfficerKey;
  appId: string;
  isOnHold: boolean;
  reason?: string;
  instruction?: string;
}): Promise<{
  ok: boolean;
  record: MappedCaseRecord & { iasOfficer: IasOfficerKey };
  snapshot: DeskSnapshotPayload;
}> {
  if (isFirestoreQuotaExceeded()) {
    throw new Error(
      'Daily Firestore free-tier write quota limit has been reached. Quota resets at midnight Pacific time, or you can upgrade the database plan in the Firebase Console.'
    );
  }
  const { displayName, session } = requireCurrentUser();
  if (session.accessLevel !== 'admin' && session.accessLevel !== 'full') {
    throw new Error('Only Admin or Full-Access officers can hold or unhold an applicant.');
  }

  const officer: IasOfficerKey = input.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
  const appIdLower = cleanStr(input.appId, 60).toLowerCase();
  if (!appIdLower) throw new Error('Application ID is required.');

  let targetChunk: CaseChunkDoc | null = null;
  let targetIdx = -1;
  for (const chunk of liveCache.caseChunks) {
    if (chunk.iasOfficer !== officer) continue;
    const idx = chunk.records.findIndex(
      (r) => String(r.appId ?? '').trim().toLowerCase() === appIdLower
    );
    if (idx !== -1) {
      targetChunk = chunk;
      targetIdx = idx;
      break;
    }
  }

  if (!targetChunk || targetIdx === -1) {
    throw new Error('Archived applicant record not found.');
  }

  const prev = targetChunk.records[targetIdx];
  const actorName = cleanStr(displayName, 80);
  const nowIso = new Date().toISOString();

  let updatedRec: MappedCaseRecord;
  if (input.isOnHold) {
    if (prev.stage === 'citizenship_granted') {
      throw new Error('Citizenship Granted cases cannot be placed on hold.');
    }
    const reason = cleanStr(input.reason, 160);
    const instruction = cleanStr(input.instruction, 240);
    if (!reason || reason.length < 3) {
      throw new Error('Please enter a valid hold reason (at least 3 characters).');
    }
    if (!instruction || instruction.length < 3) {
      throw new Error('Please enter hold instructions (at least 3 characters).');
    }
    updatedRec = sanitizeMappedRecordForStorage({
      ...prev,
      isOnHold: true,
      holdReason: reason,
      holdInstruction: instruction,
      heldAtIso: nowIso,
      heldByName: actorName,
      unheldAtIso: undefined,
      unheldByName: undefined,
    });
  } else {
    updatedRec = sanitizeMappedRecordForStorage({
      ...prev,
      isOnHold: false,
      holdReason: undefined,
      holdInstruction: undefined,
      heldAtIso: undefined,
      heldByName: undefined,
      unheldAtIso: nowIso,
      unheldByName: actorName,
    });
  }

  const nextRecords = [...targetChunk.records];
  nextRecords[targetIdx] = updatedRec;
  const chunkRef = doc(db, 'desks', DESK_ID, 'caseChunks', targetChunk.id);

  try {
    await updateDoc(chunkRef, {
      records: nextRecords,
      recordCount: nextRecords.length,
      updatedAt: serverTimestamp(),
    });
    liveCache.caseChunks = liveCache.caseChunks.map((c) =>
      c.id === targetChunk!.id ? { ...c, records: nextRecords, recordCount: nextRecords.length } : c
    );
    return {
      ok: true,
      record: { ...updatedRec, iasOfficer: officer },
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}/caseChunks/${targetChunk.id}`);
  }
}

export async function updateCaseRecordInFirestore(
  input: {
    iasOfficer: IasOfficerKey;
    appId: string;
    name?: string;
    address?: string;
    mobileNo?: string;
    gp?: string;
    attendance?: 'Attended' | 'Absent' | 'Unknown';
    category?: ApplicantCategory;
    stage?: PipelineStageKey | 'unassigned';
    sibReport?: boolean;
    spDcpReport?: boolean;
    sibReceivedDate?: string;
    spDcpReceivedDate?: string;
    sibReportCategory?: SibReportCaseCategory;
    memoNo?: string;
    remarks?: string;
  },
  options?: { skipCallingQueueSync?: boolean }
): Promise<{
  ok: boolean;
  record: MappedCaseRecord & { iasOfficer: IasOfficerKey };
  snapshot: DeskSnapshotPayload;
}> {
  const { uid, displayName, session } = requireCurrentUser();
  const officer: IasOfficerKey = input.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
  const appIdLower = cleanStr(input.appId, 60).toLowerCase();
  if (!appIdLower) throw new Error('Application ID is required.');

  const isSuperAdmin = session.accessLevel === 'admin';
  const quickStages = new Set<PipelineStageKey>(['scanning', 'uploading', 'forwarded_sib']);

  // Locate chunk containing the case record
  let targetChunk: CaseChunkDoc | null = null;
  let targetIdx = -1;
  for (const chunk of liveCache.caseChunks) {
    if (chunk.iasOfficer !== officer) continue;
    const idx = chunk.records.findIndex(
      (r) => String(r.appId ?? '').trim().toLowerCase() === appIdLower
    );
    if (idx !== -1) {
      targetChunk = chunk;
      targetIdx = idx;
      break;
    }
  }

  if (!targetChunk || targetIdx === -1) {
    throw new Error('Archived case record not found.');
  }

  const prev = targetChunk.records[targetIdx];
  const prevCategory = normalizeApplicantCategory(prev.category, prev.attendance);
  const hadExplicitCategory =
    typeof prev.category === 'string' && VALID_APPLICANT_CATEGORIES.has(prev.category);

  const hasExplicitAttendance =
    input.attendance === 'Attended' ||
    input.attendance === 'Absent' ||
    (isSuperAdmin && input.attendance === 'Unknown');
  let nextAttendance: 'Attended' | 'Absent' | 'Unknown' = hasExplicitAttendance
    ? (input.attendance as 'Attended' | 'Absent' | 'Unknown')
    : prev.attendance;

  const hasExplicitCategory =
    typeof input.category === 'string' &&
    VALID_APPLICANT_CATEGORIES.has(input.category as ApplicantCategory);

  let nextCategory: ApplicantCategory = prevCategory;
  let storedNextCategory: ApplicantCategory | undefined;
  if (hasExplicitCategory) {
    const requestedCat = input.category as ApplicantCategory;
    if (!hasExplicitAttendance) {
      if (requestedCat === 'rescheduled_normal' && nextAttendance === 'Attended') {
        nextAttendance = 'Absent';
      } else if (requestedCat === 'normal' && nextAttendance === 'Absent') {
        nextAttendance = 'Attended';
      }
    }
    nextCategory = normalizeApplicantCategory(requestedCat, nextAttendance);
    storedNextCategory = nextCategory;
  } else if (hadExplicitCategory) {
    nextCategory = normalizeApplicantCategory(prevCategory, nextAttendance);
    storedNextCategory = nextCategory;
  } else if (nextAttendance === 'Absent') {
    nextCategory = 'rescheduled_normal';
    storedNextCategory = 'rescheduled_normal';
  } else {
    nextCategory = 'normal';
    storedNextCategory = undefined;
  }

  let nextStage = prev.stage;
  if (typeof input.stage === 'string') {
    if (isSuperAdmin || session.accessLevel === 'full') {
      if (input.stage === 'unassigned' || VALID_STAGES.has(input.stage as PipelineStageKey)) {
        nextStage = input.stage as PipelineStageKey | 'unassigned';
      }
    } else if (quickStages.has(input.stage as PipelineStageKey)) {
      nextStage = input.stage as PipelineStageKey;
    }
  }

  const canEditReports = isSuperAdmin || session.accessLevel === 'full';
  const rawInputSibDate =
    canEditReports && typeof input.sibReceivedDate === 'string'
      ? cleanStr(input.sibReceivedDate, 30)
      : prev.sibReceivedDate ?? '';
  const nextSibDate = rawInputSibDate
    ? parseFlexibleDateToIso(rawInputSibDate) || rawInputSibDate
    : '';
  const rawInputSpDcpDate =
    canEditReports && typeof input.spDcpReceivedDate === 'string'
      ? cleanStr(input.spDcpReceivedDate, 30)
      : prev.spDcpReceivedDate ?? '';
  const nextSpDcpDate = rawInputSpDcpDate
    ? parseFlexibleDateToIso(rawInputSpDcpDate) || rawInputSpDcpDate
    : '';

  const nextSibReport =
    canEditReports && typeof input.sibReport === 'boolean'
      ? input.sibReport || (Boolean(parseFlexibleDateToIso(nextSibDate)) && input.sibReport !== false)
      : Boolean(prev.sibReport);
  const nextSpDcpReport =
    canEditReports && typeof input.spDcpReport === 'boolean'
      ? input.spDcpReport || (Boolean(parseFlexibleDateToIso(nextSpDcpDate)) && input.spDcpReport !== false)
      : Boolean(prev.spDcpReport);

  const nextSibIso = parseFlexibleDateToIso(nextSibDate);
  const nextSibCat: SibReportCaseCategory | undefined = nextSibIso
    ? nextSibIso <= '2026-09-30'
      ? 'old_sep_2026'
      : 'both_required'
    : canEditReports &&
      (input.sibReportCategory === 'old_sep_2026' || input.sibReportCategory === 'both_required')
    ? input.sibReportCategory
    : prev.sibReportCategory;

  if (canEditReports && (typeof input.sibReport === 'boolean' || typeof input.spDcpReport === 'boolean' || typeof input.sibReceivedDate === 'string' || typeof input.spDcpReceivedDate === 'string')) {
    const gated = evaluateStageWithVerificationGate({
      baseStage: nextStage,
      isOldCase: nextSibCat === 'old_sep_2026',
      hasSibReport: nextSibReport,
      hasSpDcpReport: nextSpDcpReport,
      enforceGate: true,
      allowAutoAdvanceToScreening: true,
    });
    nextStage = gated.stage;
  }

  // IRONCLAD HOLD GUARD: Cannot forward an applicant who is ON HOLD to DM or Granted
  if (
    prev.isOnHold === true &&
    (nextStage === 'forwarded_dm' || nextStage === 'citizenship_granted') &&
    prev.stage !== nextStage
  ) {
    throw new Error(
      `Applicant ${prev.appId} is currently ON HOLD (${prev.holdReason || 'Hold active'}). Unhold this applicant before forwarding to DM.`
    );
  }

  const nextRec: MappedCaseRecord = {
    appId: prev.appId,
    name: isSuperAdmin && typeof input.name === 'string' ? cleanStr(input.name, 80) : prev.name,
    address:
      isSuperAdmin && typeof input.address === 'string'
        ? cleanStr(input.address, 180)
        : String(prev.address ?? ''),
    mobileNo:
      isSuperAdmin && typeof input.mobileNo === 'string'
        ? cleanStr(input.mobileNo, 30)
        : String(prev.mobileNo ?? ''),
    gp:
      isSuperAdmin && typeof input.gp === 'string'
        ? cleanStr(input.gp, 60) || 'Unspecified'
        : prev.gp,
    hearingDate: prev.hearingDate,
    attendance: nextAttendance,
    ...(storedNextCategory ? { category: storedNextCategory } : {}),
    stage: nextStage,
    ...(nextSibReport ? { sibReport: true } : {}),
    ...(nextSpDcpReport ? { spDcpReport: true } : {}),
    ...(nextSibDate ? { sibReceivedDate: nextSibDate } : {}),
    ...(nextSpDcpDate ? { spDcpReceivedDate: nextSpDcpDate } : {}),
    ...(nextSibCat ? { sibReportCategory: nextSibCat } : {}),
    memoNo: isSuperAdmin && typeof input.memoNo === 'string' ? cleanStr(input.memoNo, 60) : prev.memoNo,
    remarks: isSuperAdmin && typeof input.remarks === 'string' ? cleanStr(input.remarks, 120) : prev.remarks,
    ...(prev.isOnHold
      ? {
          isOnHold: true,
          ...(prev.holdReason ? { holdReason: prev.holdReason } : {}),
          ...(prev.holdInstruction ? { holdInstruction: prev.holdInstruction } : {}),
          ...(prev.heldAtIso ? { heldAtIso: prev.heldAtIso } : {}),
          ...(prev.heldByName ? { heldByName: prev.heldByName } : {}),
        }
      : {
          ...(prev.unheldAtIso ? { unheldAtIso: prev.unheldAtIso } : {}),
          ...(prev.unheldByName ? { unheldByName: prev.unheldByName } : {}),
        }),
  };

  // Skip no-op Firestore writes when the record is already identical
  if (JSON.stringify(nextRec) === JSON.stringify(prev)) {
    return {
      ok: true,
      record: { ...prev, iasOfficer: officer },
      snapshot: buildSnapshotFromCache(),
    };
  }

  const nextRecords = [...targetChunk.records];
  nextRecords[targetIdx] = nextRec;
  const nextChunks = liveCache.caseChunks.map((c) =>
    c.id === targetChunk!.id ? { ...c, records: nextRecords } : c
  );
  const nextCategorySummary = buildDeskCategorySummaryFromExcel(
    computeExcelSummaryFromChunks(nextChunks)
  );

  const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
  const chunkRef = doc(db, 'desks', DESK_ID, 'caseChunks', targetChunk.id);

  try {
    const curDesk = await fetchLatestLiveDesk();
    let nextDesk: DeskState = { ...curDesk, categorySummary: nextCategorySummary };

    const attendedDelta =
      (nextRec.attendance === 'Attended' ? 1 : 0) - (prev.attendance === 'Attended' ? 1 : 0);
    if (attendedDelta !== 0) {
      if (officer === 'suboor') {
        nextDesk.suboorBaselineAttended = clampInt(
          nextDesk.suboorBaselineAttended + attendedDelta,
          0,
          nextDesk.suboorBaselineTotal
        );
      } else {
        nextDesk.sakshamBaselineAttended = clampInt(
          nextDesk.sakshamBaselineAttended + attendedDelta,
          0,
          nextDesk.sakshamBaselineTotal
        );
      }
    }

    const prevRank = STAGE_ORDER.indexOf(prev.stage as PipelineStageKey);
    const nextRank = STAGE_ORDER.indexOf(nextRec.stage as PipelineStageKey);
    if (nextRank > prevRank) {
      for (let i = prevRank + 1; i <= nextRank; i += 1) {
        nextDesk = applyStageDeltaToDesk(nextDesk, officer, STAGE_ORDER[i], 1);
      }
    } else if (nextRank < prevRank) {
      for (let i = nextRank + 1; i <= prevRank; i += 1) {
        nextDesk = applyStageDeltaToDesk(nextDesk, officer, STAGE_ORDER[i], -1);
      }
    }

    const prevDerived = deriveCaseVerificationStatus(prev);
    const nextDerived = deriveCaseVerificationStatus(nextRec);
    const sibReportDelta = (nextDerived.hasSibReport ? 1 : 0) - (prevDerived.hasSibReport ? 1 : 0);
    const spDcpReportDelta =
      (nextDerived.hasSpDcpReport ? 1 : 0) - (prevDerived.hasSpDcpReport ? 1 : 0);
    if (sibReportDelta !== 0) {
      if (officer === 'suboor') {
        nextDesk.suboorSibReport = clampInt(nextDesk.suboorSibReport + sibReportDelta, 0, 200000);
      } else {
        nextDesk.sakshamSibReport = clampInt(nextDesk.sakshamSibReport + sibReportDelta, 0, 200000);
      }
    }
    if (spDcpReportDelta !== 0) {
      if (officer === 'suboor') {
        nextDesk.suboorSpDcpReport = clampInt(nextDesk.suboorSpDcpReport + spDcpReportDelta, 0, 200000);
      } else {
        nextDesk.sakshamSpDcpReport = clampInt(nextDesk.sakshamSpDcpReport + spDcpReportDelta, 0, 200000);
      }
    }

    const batch = writeBatch(db);
    batch.update(chunkRef, {
      records: nextRecords,
      recordCount: nextRecords.length,
      updatedAt: serverTimestamp(),
    });

    const categoryChanged = nextCategory !== prevCategory;
    if (
      attendedDelta !== 0 ||
      nextRank !== prevRank ||
      categoryChanged ||
      sibReportDelta !== 0 ||
      spDcpReportDelta !== 0
    ) {
      const { isoDate: todayIst, hour: istHour } = getIstDateAndHour();
      if (
        todayIst > INITIAL_MORNING_BASELINE_DATE &&
        istHour >= 6 &&
        !writtenAutoMorningDates.has(todayIst) &&
        !liveCache.morningSnapshots.some((s) => s.snapshotDate === todayIst)
      ) {
        const snapId = `msnap_${todayIst.replace(/-/g, '')}_auto`;
        const existingAutoSnap = await getDoc(doc(db, 'desks', DESK_ID, 'morningSnapshots', snapId));
        if (!existingAutoSnap.exists()) {
          appendAutoMorningSnapshotIfNeeded(batch, curDesk, uid);
        } else {
          writtenAutoMorningDates.add(todayIst);
        }
      }
      nextDesk.lastUpdatedBy = cleanStr(
        session.deoName ? `${session.deoName} (DEO)` : displayName,
        120
      );
      nextDesk.lastUpdatedUnit = session.unit;
      nextDesk.updatedAtIso = new Date().toISOString();

      if (session.accessLevel === 'deo') {
        // DEO-scoped allowed keys in Supabase RLS policies
        batch.update(liveRef, {
          suboorBaselineAttended: nextDesk.suboorBaselineAttended,
          sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
          suboorScanning: nextDesk.suboorScanning,
          suboorUploading: nextDesk.suboorUploading,
          suboorForwardedSib: nextDesk.suboorForwardedSib,
          sakshamScanning: nextDesk.sakshamScanning,
          sakshamUploading: nextDesk.sakshamUploading,
          sakshamForwardedSib: nextDesk.sakshamForwardedSib,
          categorySummary: nextCategorySummary,
          lastUpdatedBy: nextDesk.lastUpdatedBy,
          lastUpdatedUnit: nextDesk.lastUpdatedUnit,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(liveRef, {
          suboorBaselineAttended: nextDesk.suboorBaselineAttended,
          sakshamBaselineAttended: nextDesk.sakshamBaselineAttended,
          suboorScanning: nextDesk.suboorScanning,
          suboorUploading: nextDesk.suboorUploading,
          suboorForwardedSib: nextDesk.suboorForwardedSib,
          suboorSibInvestigated: nextDesk.suboorSibInvestigated,
          suboorSibReport: nextDesk.suboorSibReport,
          suboorSpDcpReport: nextDesk.suboorSpDcpReport,
          suboorScreening: nextDesk.suboorScreening,
          suboorForwardedDm: nextDesk.suboorForwardedDm,
          suboorCitizenshipGranted: nextDesk.suboorCitizenshipGranted,
          sakshamScanning: nextDesk.sakshamScanning,
          sakshamUploading: nextDesk.sakshamUploading,
          sakshamForwardedSib: nextDesk.sakshamForwardedSib,
          sakshamSibInvestigated: nextDesk.sakshamSibInvestigated,
          sakshamSibReport: nextDesk.sakshamSibReport,
          sakshamSpDcpReport: nextDesk.sakshamSpDcpReport,
          sakshamScreening: nextDesk.sakshamScreening,
          sakshamForwardedDm: nextDesk.sakshamForwardedDm,
          sakshamCitizenshipGranted: nextDesk.sakshamCitizenshipGranted,
          categorySummary: nextCategorySummary,
          lastUpdatedBy: nextDesk.lastUpdatedBy,
          lastUpdatedUnit: nextDesk.lastUpdatedUnit,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    liveCache.desk = nextDesk;
    liveCache.caseChunks = nextChunks;

    const touchedCallingPool =
      prevCategory !== 'normal' || nextCategory !== 'normal';
    if (
      !options?.skipCallingQueueSync &&
      touchedCallingPool &&
      (attendedDelta !== 0 ||
        categoryChanged ||
        nextRec.name !== prev.name ||
        nextRec.mobileNo !== prev.mobileNo)
    ) {
      // Patch ONLY the single callingQueueChunk containing this applicant (avoids rewriting all 20-50 chunks!)
      const patched = await patchCallingQueueItemInPlaceInFirestore({
        iasOfficer: officer,
        appId: nextRec.appId,
        name: nextRec.name,
        mobileNo: nextRec.mobileNo ?? '',
        attendance: nextRec.attendance,
        category: nextCategory === 'normal' ? undefined : nextCategory,
      }).catch((err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
        console.warn('In-place calling queue patch skipped:', err);
        return true;
      });
      if (!patched && nextCategory !== 'normal') {
        await syncCallingQueueChunksInFirestore(nextChunks).catch((err) => {
          if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
          console.warn('Calling queue sync after case update skipped:', err);
        });
      }
    }

    return {
      ok: true,
      record: { ...nextRec, iasOfficer: officer },
      snapshot: buildSnapshotFromCache(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `desks/${DESK_ID}/caseChunks/${targetChunk.id}`);
  }
}

// =========================================================================
// 10. Full Cloud Database JSON Backup Export & One-Click Restore
// =========================================================================

export function exportFullBackupFromCache(): Record<string, unknown> {
  const caseRecords: (MappedCaseRecord & { iasOfficer: IasOfficerKey })[] = [];
  for (const chunk of liveCache.caseChunks) {
    for (const r of chunk.records) {
      caseRecords.push({ ...r, iasOfficer: chunk.iasOfficer });
    }
  }
  return {
    exportedAtIso: new Date().toISOString(),
    deskId: DESK_ID,
    portalTitle: PORTAL_TITLE,
    desk: liveCache.desk,
    portalUrl: liveCache.portalUrl,
    hiddenNavTabs: liveCache.hiddenNavTabs,
    deoRoster: liveCache.deoRoster,
    deoSchedules: liveCache.deoSchedules,
    deoAttendance: liveCache.deoAttendance,
    morningSnapshots: liveCache.morningSnapshots,
    dispatchLots: liveCache.dispatchLots,
    shiftLogs: liveCache.shiftLogs,
    handovers: liveCache.handovers,
    excelImports: liveCache.excelImports,
    caseRecords,
  };
}

export async function restoreBackupToFirestore(
  backup: Record<string, unknown>
): Promise<{ ok: boolean; snapshot: DeskSnapshotPayload }> {
  const { uid, displayName } = requireCurrentUser();
  if (!backup || typeof backup !== 'object' || !backup.desk || typeof backup.desk !== 'object') {
    throw new Error('Invalid backup JSON file: missing "desk" record.');
  }

  const rawDesk = backup.desk as Record<string, unknown>;
  const base = defaultDeskState();
  const parsedDesk: DeskState = {
    deskId: DESK_ID,
    officeName: cleanStr(rawDesk.officeName, 160) || OFFICE_NAME,
    district: cleanStr(rawDesk.district, 80) || DISTRICT_NAME,
    portalTitle: PORTAL_TITLE,
    reportDate: sanitizeDateStr(rawDesk.reportDate, base.reportDate),
    activeShift: sanitizeShift(rawDesk.activeShift, base.activeShift),
    suboorBaselineTotal: clampInt(rawDesk.suboorBaselineTotal, 0, 200000, base.suboorBaselineTotal),
    suboorBaselineAttended: clampInt(rawDesk.suboorBaselineAttended, 0, 200000, base.suboorBaselineAttended),
    sakshamBaselineTotal: clampInt(rawDesk.sakshamBaselineTotal, 0, 200000, base.sakshamBaselineTotal),
    sakshamBaselineAttended: clampInt(rawDesk.sakshamBaselineAttended, 0, 200000, base.sakshamBaselineAttended),
    suboorScanning: clampInt(rawDesk.suboorScanning, 0, 200000, 0),
    suboorUploading: clampInt(rawDesk.suboorUploading, 0, 200000, 0),
    suboorForwardedSib: clampInt(rawDesk.suboorForwardedSib, 0, 200000, 0),
    suboorSibInvestigated: clampInt(rawDesk.suboorSibInvestigated, 0, 200000, 0),
    suboorSibReport: clampInt(rawDesk.suboorSibReport, 0, 200000, 0),
    suboorSpDcpReport: clampInt(rawDesk.suboorSpDcpReport, 0, 200000, 0),
    suboorScreening: clampInt(rawDesk.suboorScreening, 0, 200000, 0),
    suboorForwardedDm: clampInt(rawDesk.suboorForwardedDm, 0, 200000, 0),
    suboorCitizenshipGranted: clampInt(rawDesk.suboorCitizenshipGranted, 0, 200000, 0),
    sakshamScanning: clampInt(rawDesk.sakshamScanning, 0, 200000, 0),
    sakshamUploading: clampInt(rawDesk.sakshamUploading, 0, 200000, 0),
    sakshamForwardedSib: clampInt(rawDesk.sakshamForwardedSib, 0, 200000, 0),
    sakshamSibInvestigated: clampInt(rawDesk.sakshamSibInvestigated, 0, 200000, 0),
    sakshamSibReport: clampInt(rawDesk.sakshamSibReport, 0, 200000, 0),
    sakshamSpDcpReport: clampInt(rawDesk.sakshamSpDcpReport, 0, 200000, 0),
    sakshamScreening: clampInt(rawDesk.sakshamScreening, 0, 200000, 0),
    sakshamForwardedDm: clampInt(rawDesk.sakshamForwardedDm, 0, 200000, 0),
    sakshamCitizenshipGranted: clampInt(rawDesk.sakshamCitizenshipGranted, 0, 200000, 0),
    lastUpdatedBy: cleanStr(`${displayName} (Backup Restored)`, 120),
    lastUpdatedUnit: 'BDO Desk',
    updatedAtIso: new Date().toISOString(),
  };

  try {
    // Batch 1: Update root desk, live portalState, and portalSettings
    const deskRef = doc(db, 'desks', DESK_ID);
    const liveRef = doc(db, 'desks', DESK_ID, 'portalState', 'live');
    const settingsRef = doc(db, 'desks', DESK_ID, 'portalSettings', 'config');
    const [deskSnap, liveSnap, settingsSnap] = await Promise.all([
      getDoc(deskRef),
      getDoc(liveRef),
      getDoc(settingsRef),
    ]);

    const hiddenTabs = sanitizeHiddenNavTabs(backup.hiddenNavTabs);
    const rawPortalUrl = backup.portalUrl as Partial<PortalUrlConfig> | undefined;
    const activePath =
      typeof rawPortalUrl?.activePath === 'string' && rawPortalUrl.activePath.startsWith('/')
        ? rawPortalUrl.activePath.slice(0, 64)
        : liveCache.portalUrl.activePath;
    const retiredPaths = Array.isArray(rawPortalUrl?.retiredPaths)
      ? rawPortalUrl.retiredPaths.filter((p): p is string => typeof p === 'string').slice(0, 50)
      : ['/'];
    const resetCount = clampInt(rawPortalUrl?.resetCount, 1, 10000, 1);

    const b1 = writeBatch(db);
    b1.set(deskRef, buildCanonicalDeskPayload(parsedDesk, deskSnap.data()?.createdAt));
    b1.set(liveRef, buildCanonicalDeskPayload(parsedDesk, liveSnap.data()?.createdAt));
    b1.set(settingsRef, {
      deskId: DESK_ID,
      hiddenNavTabs: hiddenTabs,
      activePath,
      retiredPaths,
      resetCount,
      updatedBy: cleanStr(displayName, 120) || 'Prokash Barman, Admin',
      createdAt:
        settingsSnap.data()?.createdAt instanceof Timestamp ||
        typeof settingsSnap.data()?.createdAt === 'string'
          ? settingsSnap.data()!.createdAt
          : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await b1.commit();

    // Helper: clear existing docs FIRST (separate from creates so doc IDs never collide)
    const deleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    const clearCollection = async (subcol: string) => {
      const snap = await getDocs(
        query(collection(db, 'desks', DESK_ID, subcol), where('deskId', '==', DESK_ID), limit(1500))
      );
      snap.docs.forEach((d) => {
        deleteOps.push((b) => b.delete(d.ref));
      });
    };

    await Promise.all([
      clearCollection('deoSchedules'),
      clearCollection('deoAttendance'),
      clearCollection('morningSnapshots'),
      clearCollection('dispatchLots'),
      clearCollection('shiftLogs'),
      clearCollection('handovers'),
      clearCollection('excelImports'),
      clearCollection('caseChunks'),
      clearCollection('excelRollbackChunks'),
    ]);

    // DEO Roster (extract from backup.deoRoster or legacy backup.customUsers with accessLevel === 'deo')
    const backupDeos: {
      id: string;
      displayName: string;
      roleTitle: string;
      sex: DeoSex;
      office: DeoOfficeType;
      isActive: boolean;
      notes: string;
    }[] = [];
    if (Array.isArray(backup.deoRoster)) {
      for (const item of backup.deoRoster as Record<string, unknown>[]) {
        const name = cleanStr(item?.displayName, 120);
        if (name) {
          backupDeos.push({
            id: sanitizeId(item?.id, 'deo'),
            displayName: name,
            roleTitle: cleanStr(item?.roleTitle, 120) || 'Data Entry Operator',
            sex: sanitizeDeoSex(item?.sex, 'Male'),
            office: sanitizeDeoOffice(item?.office, 'BSK'),
            isActive: item?.isActive !== false,
            notes: cleanStr(item?.notes, 300),
          });
        }
      }
    } else if (Array.isArray(backup.customUsers)) {
      for (const u of backup.customUsers as Record<string, unknown>[]) {
        if (u?.accessLevel === 'deo' && u?.isActive !== false) {
          const name = cleanStr(u?.displayName, 120);
          if (name) {
            backupDeos.push({
              id: sanitizeId(u?.id, 'deo'),
              displayName: name,
              roleTitle: cleanStr(u?.roleTitle, 120) || 'Data Entry Operator',
              sex: sanitizeDeoSex(u?.sex, 'Male'),
              office: sanitizeDeoOffice(u?.office, 'BSK'),
              isActive: true,
              notes: cleanStr(u?.notes, 300),
            });
          }
        }
      }
    }
    if (backupDeos.length > 0) {
      await clearCollection('deoRoster');
      for (const d of backupDeos) {
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'deoRoster', d.id), {
            deskId: DESK_ID,
            displayName: d.displayName,
            roleTitle: d.roleTitle,
            sex: d.sex,
            office: d.office,
            isActive: d.isActive,
            notes: d.notes,
            createdByUid: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    // DEO Schedules
    if (Array.isArray(backup.deoSchedules)) {
      for (const s of backup.deoSchedules as Record<string, unknown>[]) {
        const id = sanitizeId(s?.id, 'sched');
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'deoSchedules', id), {
            deskId: DESK_ID,
            scheduleDate: sanitizeDateStr(s?.scheduleDate),
            deoName: cleanStr(s?.deoName, 120) || 'DEO',
            shift: sanitizeShift(s?.shift),
            duties: sanitizeDuties(s?.duties),
            iasOfficer:
              s?.iasOfficer === 'suboor' || s?.iasOfficer === 'saksham' ? s.iasOfficer : 'combined',
            assignedFiles: clampInt(s?.assignedFiles, 0, 100000, 0),
            completedFiles: clampInt(s?.completedFiles, 0, 100000, 0),
            assignedScanning: clampInt(s?.assignedScanning, 0, 100000, 0),
            assignedUploading: clampInt(s?.assignedUploading, 0, 100000, 0),
            assignedForwarding: clampInt(s?.assignedForwarding, 0, 100000, 0),
            scannedFiles: clampInt(s?.scannedFiles, 0, 100000, 0),
            uploadedFiles: clampInt(s?.uploadedFiles, 0, 100000, 0),
            forwardedFiles: clampInt(s?.forwardedFiles, 0, 100000, 0),
            status: s?.status === 'on_duty' || s?.status === 'completed' ? s.status : 'scheduled',
            workstation: cleanStr(s?.workstation, 100),
            remarks: cleanStr(s?.remarks, 500),
            createdByUid: uid,
            createdByName: cleanStr(s?.createdByName, 120) || cleanStr(displayName, 120),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    // DEO Attendance
    if (Array.isArray(backup.deoAttendance)) {
      for (const a of backup.deoAttendance as Record<string, unknown>[]) {
        const id = sanitizeId(a?.id, 'att');
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'deoAttendance', id), {
            deskId: DESK_ID,
            attendanceDate: sanitizeDateStr(a?.attendanceDate),
            deoAccountId: cleanStr(a?.deoAccountId, 128) || id,
            deoName: cleanStr(a?.deoName, 120) || 'DEO',
            shift: sanitizeShift(a?.shift),
            status: a?.status === 'Checked Out' ? 'Checked Out' : 'Present',
            checkInAtIso: cleanStr(a?.checkInAtIso, 40) || new Date().toISOString(),
            checkOutAtIso: cleanStr(a?.checkOutAtIso, 40),
            workstation: cleanStr(a?.workstation, 100),
            remarks: cleanStr(a?.remarks, 500),
            recordedByUid: uid,
            recordedByName: cleanStr(a?.recordedByName, 120) || cleanStr(displayName, 120),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    // Morning Snapshots
    const backupSnaps = Array.isArray(backup.morningSnapshots)
      ? (backup.morningSnapshots as Record<string, unknown>[])
      : [];
    if (backupSnaps.length > 0) {
      for (const m of backupSnaps) {
        const snapDate = sanitizeDateStr(m?.snapshotDate, INITIAL_MORNING_BASELINE_DATE);
        const id = sanitizeId(m?.id, `msnap_${snapDate.replace(/-/g, '')}`);
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'morningSnapshots', id), {
            deskId: DESK_ID,
            snapshotDate: snapDate,
            shiftLabel: cleanStr(m?.shiftLabel, 80) || 'Morning Shift Start (6:00 AM)',
            suboorScanning: clampInt(m?.suboorScanning, 0, 200000, 0),
            suboorUploading: clampInt(m?.suboorUploading, 0, 200000, 0),
            suboorForwardedSib: clampInt(m?.suboorForwardedSib, 0, 200000, 0),
            suboorForwardedDm: clampInt(m?.suboorForwardedDm, 0, 200000, 0),
            suboorCitizenshipGranted: clampInt(m?.suboorCitizenshipGranted, 0, 200000, 0),
            sakshamScanning: clampInt(m?.sakshamScanning, 0, 200000, 0),
            sakshamUploading: clampInt(m?.sakshamUploading, 0, 200000, 0),
            sakshamForwardedSib: clampInt(m?.sakshamForwardedSib, 0, 200000, 0),
            sakshamForwardedDm: clampInt(m?.sakshamForwardedDm, 0, 200000, 0),
            sakshamCitizenshipGranted: clampInt(m?.sakshamCitizenshipGranted, 0, 200000, 0),
            capturedBy: cleanStr(m?.capturedBy, 120) || 'Restored Snapshot',
            capturedByUid: uid,
            capturedAtIso: cleanStr(m?.capturedAtIso, 40) || new Date().toISOString(),
            source:
              m?.source === 'auto_baseline' || m?.source === 'auto_morning' ? m.source : 'manual',
            remarks: cleanStr(m?.remarks, 500),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    } else {
      // Ensure baseline snapshot from restored desk
      ops.push((b) =>
        b.set(doc(db, 'desks', DESK_ID, 'morningSnapshots', `msnap_${INITIAL_MORNING_BASELINE_DATE.replace(/-/g, '')}_base`), {
          deskId: DESK_ID,
          snapshotDate: INITIAL_MORNING_BASELINE_DATE,
          shiftLabel: 'Morning Shift Start (6:00 AM)',
          suboorScanning: parsedDesk.suboorScanning,
          suboorUploading: parsedDesk.suboorUploading,
          suboorForwardedSib: parsedDesk.suboorForwardedSib,
          suboorForwardedDm: parsedDesk.suboorForwardedDm,
          suboorCitizenshipGranted: parsedDesk.suboorCitizenshipGranted,
          sakshamScanning: parsedDesk.sakshamScanning,
          sakshamUploading: parsedDesk.sakshamUploading,
          sakshamForwardedSib: parsedDesk.sakshamForwardedSib,
          sakshamForwardedDm: parsedDesk.sakshamForwardedDm,
          sakshamCitizenshipGranted: parsedDesk.sakshamCitizenshipGranted,
          capturedBy: 'Restored Baseline',
          capturedByUid: uid,
          capturedAtIso: new Date().toISOString(),
          source: 'auto_baseline',
          remarks: 'Captured during JSON backup restore.',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Dispatch Lots
    if (Array.isArray(backup.dispatchLots)) {
      for (const l of backup.dispatchLots as Record<string, unknown>[]) {
        const id = sanitizeId(l?.id, 'lot');
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'dispatchLots', id), {
            deskId: DESK_ID,
            memoNumber: sanitizeMemoNumber(l?.memoNumber, `MEMO-${id.slice(-4)}`),
            dispatchDate: sanitizeDateStr(l?.dispatchDate),
            iasOfficer:
              l?.iasOfficer === 'suboor' || l?.iasOfficer === 'saksham' ? l.iasOfficer : 'combined',
            fromStage: sanitizeStage(l?.fromStage, 'scanning'),
            toStage: sanitizeStage(l?.toStage, 'forwarded_sib'),
            fileCount: clampInt(l?.fileCount, 1, 50000, 1),
            sendingUnit: sanitizeUnit(l?.sendingUnit, 'BDO Desk'),
            receivingUnit: sanitizeUnit(l?.receivingUnit, 'SIB Office'),
            messengerName: cleanStr(l?.messengerName, 100),
            remarks: cleanStr(l?.remarks, 500),
            status:
              l?.status === 'in_transit' || l?.status === 'acknowledged' || l?.status === 'returned'
                ? l.status
                : 'dispatched',
            createdByUid: uid,
            createdByName: cleanStr(l?.createdByName, 120) || cleanStr(displayName, 120),
            acknowledgedByUid: l?.status === 'acknowledged' ? uid : '',
            acknowledgedByName: cleanStr(l?.acknowledgedByName, 120),
            acknowledgedAtStr: cleanStr(l?.acknowledgedAtStr, 40),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    // Shift Logs (cap to latest 400 logs for fast restore)
    if (Array.isArray(backup.shiftLogs)) {
      const logs = (backup.shiftLogs as Record<string, unknown>[]).slice(0, 400);
      for (const s of logs) {
        const id = sanitizeId(s?.id, 'log');
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'shiftLogs', id), {
            deskId: DESK_ID,
            logDate: sanitizeDateStr(s?.logDate),
            shift: sanitizeShift(s?.shift),
            iasOfficer: s?.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
            stage: sanitizeStage(s?.stage, 'scanning'),
            filesProcessed: clampInt(s?.filesProcessed, 1, 50000, 1),
            unit: sanitizeUnit(s?.unit, 'BDO Desk'),
            memoRef: cleanStr(s?.memoRef, 80),
            remarks: cleanStr(s?.remarks, 500),
            deoName: cleanStr(s?.deoName, 120),
            autoForwardedSib: Boolean(s?.autoForwardedSib),
            createdByUid: uid,
            createdByName: cleanStr(s?.createdByName, 120) || cleanStr(displayName, 120),
            createdAt: serverTimestamp(),
          })
        );
      }
    }

    // Handovers
    if (Array.isArray(backup.handovers)) {
      for (const h of backup.handovers as Record<string, unknown>[]) {
        const id = sanitizeId(h?.id, 'hnd');
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'handovers', id), {
            deskId: DESK_ID,
            handoverDate: sanitizeDateStr(h?.handoverDate),
            outgoingShift: sanitizeShift(h?.outgoingShift),
            incomingShift: sanitizeShift(h?.incomingShift),
            unit: sanitizeUnit(h?.unit, 'BDO Desk'),
            summaryNotes: cleanStr(h?.summaryNotes, 1200) || 'Restored handover record',
            bottlenecks: cleanStr(h?.bottlenecks, 800),
            pendingPriorityCount: clampInt(h?.pendingPriorityCount, 0, 50000, 0),
            pendingMemoRefs: cleanStr(h?.pendingMemoRefs, 400),
            nextShiftActions: cleanStr(h?.nextShiftActions, 1000) || 'Continue shift operations',
            status: h?.status === 'acknowledged' ? 'acknowledged' : 'pending',
            outgoingByUid: uid,
            outgoingByName: cleanStr(h?.outgoingByName, 120) || cleanStr(displayName, 120),
            incomingByUid: h?.status === 'acknowledged' ? uid : '',
            incomingByName: cleanStr(h?.incomingByName, 120),
            acknowledgedAtStr: cleanStr(h?.acknowledgedAtStr, 40),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    // Excel Imports
    if (Array.isArray(backup.excelImports)) {
      for (const imp of (backup.excelImports as Record<string, unknown>[]).slice(0, 100)) {
        const id = sanitizeId(imp?.id, 'imp');
        ops.push((b) =>
          b.set(doc(db, 'desks', DESK_ID, 'excelImports', id), {
            deskId: DESK_ID,
            iasOfficer: imp?.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
            fileName: cleanStr(imp?.fileName, 200) || 'restored.xlsx',
            sheetName: cleanStr(imp?.sheetName, 120) || 'Sheet1',
            totalRows: clampInt(imp?.totalRows, 0, 100000, 0),
            attendedCount: clampInt(imp?.attendedCount, 0, 100000, 0),
            absentCount: clampInt(imp?.absentCount, 0, 100000, 0),
            mappedScanning: clampInt(imp?.mappedScanning, 0, 100000, 0),
            mappedUploading: clampInt(imp?.mappedUploading, 0, 100000, 0),
            mappedForwardedSib: clampInt(imp?.mappedForwardedSib, 0, 100000, 0),
            mappedSibInvestigated: clampInt(imp?.mappedSibInvestigated, 0, 100000, 0),
            mappedScreening: clampInt(imp?.mappedScreening, 0, 100000, 0),
            mappedForwardedDm: clampInt(imp?.mappedForwardedDm, 0, 100000, 0),
            mappedCitizenshipGranted: clampInt(imp?.mappedCitizenshipGranted, 0, 100000, 0),
            syncAppliedToPipeline: Boolean(imp?.syncAppliedToPipeline),
            archivedRecordCount: clampInt(imp?.archivedRecordCount, 0, 100000, 0),
            updatedRecordCount: clampInt(imp?.updatedRecordCount, 0, 100000, 0),
            addedRecordCount: clampInt(imp?.addedRecordCount, 0, 100000, 0),
            preservedRecordCount: clampInt(imp?.preservedRecordCount, 0, 100000, 0),
            mergeMode:
              imp?.mergeMode === 'update_existing_only'
                ? 'update_existing_only'
                : imp?.mergeMode === 'replace_officer'
                ? 'replace_officer'
                : 'merge_append',
            chunkCount: clampInt(imp?.chunkCount, 0, 1000, 0),
            ...(typeof imp?.applicantCategory === 'string' &&
            VALID_APPLICANT_CATEGORIES.has(imp.applicantCategory as ApplicantCategory)
              ? { applicantCategory: imp.applicantCategory as ApplicantCategory }
              : {}),
            mappingSummary: cleanStr(imp?.mappingSummary, 800),
            gpBreakdownSummary: cleanStr(imp?.gpBreakdownSummary, 1500),
            importedByUid: uid,
            importedByName: cleanStr(imp?.importedByName, 120) || cleanStr(displayName, 120),
            createdAt: serverTimestamp(),
          })
        );
      }
    }

    // Case Records (partition into <= 100 record chunks per officer)
    if (Array.isArray(backup.caseRecords) && backup.caseRecords.length > 0) {
      const byOfficer: Record<IasOfficerKey, MappedCaseRecord[]> = { suboor: [], saksham: [] };
      for (const raw of backup.caseRecords as Record<string, unknown>[]) {
        const appId = cleanStr(raw?.appId, 60);
        if (!appId) continue;
        const off: IasOfficerKey = raw?.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
        const restoredAttendance: 'Attended' | 'Absent' | 'Unknown' =
          raw?.attendance === 'Attended' || raw?.attendance === 'Absent'
            ? raw.attendance
            : 'Unknown';
        const split = splitApplicantNameAndAddress(raw?.name, raw?.address);
        const hasRestoredCat =
          typeof raw?.category === 'string' &&
          VALID_APPLICANT_CATEGORIES.has(raw.category as ApplicantCategory);
        const restoredCategory: ApplicantCategory | undefined = hasRestoredCat
          ? normalizeApplicantCategory(raw.category, restoredAttendance)
          : restoredAttendance === 'Absent'
          ? 'rescheduled_normal'
          : undefined;
        byOfficer[off].push({
          appId,
          name: cleanStr(split.name, 80),
          address: cleanStr(split.address, 180),
          mobileNo: cleanStr(raw?.mobileNo, 30),
          gp: cleanStr(raw?.gp, 60) || 'Unspecified',
          hearingDate: cleanStr(raw?.hearingDate, 30),
          attendance: restoredAttendance,
          ...(restoredCategory ? { category: restoredCategory } : {}),
          stage:
            typeof raw?.stage === 'string' && VALID_STAGES.has(raw.stage as PipelineStageKey)
              ? (raw.stage as PipelineStageKey)
              : 'unassigned',
          memoNo: cleanStr(raw?.memoNo, 60),
          remarks: cleanStr(raw?.remarks, 120),
        });
      }
      const restoreImpId = makeSafeId('restore');
      for (const off of ['suboor', 'saksham'] as IasOfficerKey[]) {
        const list = byOfficer[off];
        for (let i = 0; i < list.length; i += 100) {
          const slice = list.slice(i, i + 100);
          const idx = Math.floor(i / 100);
          const chunkId = `${off}_chunk_${idx}_${restoreImpId.slice(-6)}`;
          ops.push((b) =>
            b.set(doc(db, 'desks', DESK_ID, 'caseChunks', chunkId), {
              deskId: DESK_ID,
              importId: restoreImpId,
              iasOfficer: off,
              chunkIndex: idx,
              recordCount: slice.length,
              records: slice,
              importedByUid: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
    }

    await commitBatchedOps(deleteOps, 10, 4);
    await commitBatchedOps(ops, 4, 4);
    writtenAutoMorningDates.clear();
    liveCache.desk = parsedDesk;
    liveCache.hiddenNavTabs = hiddenTabs;
    return { ok: true, snapshot: buildSnapshotFromCache() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `desks/${DESK_ID}`);
  }
}

// =========================================================================
// Absentee & Deficiency Calling Queue and Calling Logs (No-Login Public Desk + DB Sync)
// =========================================================================

export function parseCallingQueueChunkDoc(id: string, d: DocumentData): CallingQueueChunkDoc {
  const rawItems = Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [];
  const items: CallingQueueItem[] = [];
  for (const r of rawItems) {
    const appId = cleanStr(r?.appId, 60);
    if (!appId) continue;
    const rawCat = typeof r?.category === 'string' ? r.category : 'rescheduled_normal';
    const category: CallingEligibleCategory = VALID_CALLING_CATEGORIES.has(
      rawCat as CallingEligibleCategory
    )
      ? (rawCat as CallingEligibleCategory)
      : 'rescheduled_normal';
    const attendance: 'Attended' | 'Absent' | 'Unknown' =
      r?.attendance === 'Attended' || r?.attendance === 'Absent' ? r.attendance : 'Unknown';
    items.push({
      appId,
      iasOfficer: r?.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
      name: cleanStr(r?.name, 120) || 'Unnamed Applicant',
      mobileNo: cleanStr(r?.mobileNo, 30),
      category,
      attendance,
    });
  }
  return {
    id,
    deskId: cleanStr(d.deskId, 64) || DESK_ID,
    chunkIndex: clampInt(d.chunkIndex, 0, 1000, 0),
    recordCount: items.length,
    items,
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

export function parseCallingLogDoc(id: string, d: DocumentData): CallingLogRecord {
  const rawCat = typeof d.category === 'string' ? d.category : 'rescheduled_normal';
  const category: CallingEligibleCategory = VALID_CALLING_CATEGORIES.has(
    rawCat as CallingEligibleCategory
  )
    ? (rawCat as CallingEligibleCategory)
    : 'rescheduled_normal';
  const rawOut = typeof d.callOutcome === 'string' ? d.callOutcome : 'not_received';
  const callOutcome: CallingOutcome = VALID_CALLING_OUTCOMES.has(rawOut as CallingOutcome)
    ? (rawOut as CallingOutcome)
    : 'not_received';
  return {
    id,
    deskId: cleanStr(d.deskId, 64) || DESK_ID,
    appId: cleanStr(d.appId, 60),
    iasOfficer: d.iasOfficer === 'saksham' ? 'saksham' : 'suboor',
    applicantName: cleanStr(d.applicantName, 120) || 'Applicant',
    mobileNo: cleanStr(d.mobileNo, 30),
    category,
    callOutcome,
    remarks: cleanStr(d.remarks, 500),
    callerName: cleanStr(d.callerName, 120) || 'Caller',
    callDate: sanitizeDateStr(d.callDate, getTodayIsoDate()),
    calledAtIso: cleanStr(d.calledAtIso, 40) || tsToIso(d.createdAt),
    syncedToRegistry: Boolean(d.syncedToRegistry),
  };
}

const CALLING_CAT_PRIORITY: Record<CallingEligibleCategory, number> = {
  rescheduled_normal: 0,
  deficiency_before_verification: 1,
  deficiency_after_verification: 2,
};

/**
 * Extracts strictly Category, Applicant Name, and Contact No (plus minimal appId/officer/attendance
 * reference for DB attendance sync) ONLY for Absentee (Rescheduled Normal),
 * Deficiency Before Verification, and Deficiency After Verification applicants.
 */
export function buildEligibleCallingQueueItems(chunks: CaseChunkDoc[]): CallingQueueItem[] {
  const items: CallingQueueItem[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    for (const rec of chunk.records) {
      const effCat = normalizeApplicantCategory(rec.category, rec.attendance);
      if (
        effCat !== 'rescheduled_normal' &&
        effCat !== 'deficiency_before_verification' &&
        effCat !== 'deficiency_after_verification'
      ) {
        continue;
      }
      const key = `${chunk.iasOfficer}:${rec.appId.trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        appId: cleanStr(rec.appId, 60),
        iasOfficer: chunk.iasOfficer,
        name: cleanStr(rec.name, 120) || 'Unnamed Applicant',
        mobileNo: cleanStr(rec.mobileNo, 30),
        category: effCat,
        attendance: rec.attendance,
      });
    }
  }
  items.sort(
    (a, b) =>
      CALLING_CAT_PRIORITY[a.category] - CALLING_CAT_PRIORITY[b.category] ||
      a.name.localeCompare(b.name)
  );
  return items;
}

async function patchCallingQueueItemInPlaceInFirestore(input: {
  iasOfficer: IasOfficerKey;
  appId: string;
  name: string;
  mobileNo: string;
  attendance: 'Attended' | 'Absent' | 'Unknown';
  category?: CallingEligibleCategory;
}): Promise<boolean> {
  if (isFirestoreQuotaExceeded()) return true;
  const { uid } = requireCurrentUser();
  const appIdLower = cleanStr(input.appId, 60).toLowerCase();
  const chunks = liveCache.callingQueueChunks;
  if (chunks.length === 0) return false;

  for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
    const chunk = chunks[cIdx];
    const itemIdx = chunk.items.findIndex(
      (it) =>
        it.iasOfficer === input.iasOfficer &&
        String(it.appId ?? '').trim().toLowerCase() === appIdLower
    );
    if (itemIdx === -1) continue;

    const prevItem = chunk.items[itemIdx];
    const nextItem: CallingQueueItem = {
      ...prevItem,
      name: cleanStr(input.name, 80) || prevItem.name,
      mobileNo: cleanStr(input.mobileNo, 30),
      attendance: input.attendance,
      ...(input.category ? { category: input.category } : {}),
    };
    if (JSON.stringify(nextItem) === JSON.stringify(prevItem)) {
      return true;
    }

    const nextItems = [...chunk.items];
    nextItems[itemIdx] = nextItem;
    const ref = doc(db, 'desks', DESK_ID, 'callingQueueChunks', chunk.id);
    await updateDoc(ref, {
      chunkIndex: chunk.chunkIndex,
      recordCount: nextItems.length,
      items: nextItems,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
    liveCache.callingQueueChunks = chunks.map((c, i) =>
      i === cIdx ? { ...c, items: nextItems, updatedAtIso: new Date().toISOString() } : c
    );
    return true;
  }

  return false;
}

export async function syncCallingQueueChunksInFirestore(
  sourceChunks?: CaseChunkDoc[]
): Promise<{ ok: boolean; totalQueued: number; chunkCount: number }> {
  if (isFirestoreQuotaExceeded()) {
    return {
      ok: false,
      totalQueued: liveCache.callingQueueChunks.reduce((sum, c) => sum + c.recordCount, 0),
      chunkCount: liveCache.callingQueueChunks.length,
    };
  }
  const { uid } = requireCurrentUser();
  const chunksToUse = sourceChunks ?? liveCache.caseChunks;
  const items = buildEligibleCallingQueueItems(chunksToUse);

  // Use hydrated liveCache when available to avoid redundant full-collection reads;
  // fall back to getDocs only if cache is empty.
  const existingById = new Map<string, { items: CallingQueueItem[]; chunkIndex: number }>();
  if (liveCache.callingQueueChunks.length > 0) {
    for (const c of liveCache.callingQueueChunks) {
      existingById.set(c.id, { items: c.items, chunkIndex: c.chunkIndex });
    }
  } else {
    const existingSnap = await getDocs(
      query(
        collection(db, 'desks', DESK_ID, 'callingQueueChunks'),
        where('deskId', '==', DESK_ID),
        limit(500)
      )
    );
    for (const d of existingSnap.docs) {
      const parsed = parseCallingQueueChunkDoc(d.id, d.data());
      existingById.set(d.id, { items: parsed.items, chunkIndex: parsed.chunkIndex });
    }
  }

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const neededIds = new Set<string>();
  const newChunkDocs: CallingQueueChunkDoc[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < items.length; i += 100) {
    const slice = items.slice(i, i + 100);
    const idx = Math.floor(i / 100);
    const chunkId = `cq_chunk_${idx}`;
    neededIds.add(chunkId);
    const existingChunk = existingById.get(chunkId);
    const ref = doc(db, 'desks', DESK_ID, 'callingQueueChunks', chunkId);

    const isUnchanged =
      Boolean(existingChunk) &&
      existingChunk!.chunkIndex === idx &&
      existingChunk!.items.length === slice.length &&
      JSON.stringify(existingChunk!.items) === JSON.stringify(slice);

    if (!isUnchanged) {
      if (existingChunk) {
        ops.push((b) =>
          b.update(ref, {
            chunkIndex: idx,
            recordCount: slice.length,
            items: slice,
            updatedByUid: uid,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        ops.push((b) =>
          b.set(ref, {
            deskId: DESK_ID,
            chunkIndex: idx,
            recordCount: slice.length,
            items: slice,
            updatedByUid: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    newChunkDocs.push({
      id: chunkId,
      deskId: DESK_ID,
      chunkIndex: idx,
      recordCount: slice.length,
      items: slice,
      updatedAtIso: nowIso,
    });
  }

  for (const existingId of existingById.keys()) {
    if (!neededIds.has(existingId)) {
      ops.push((b) => b.delete(doc(db, 'desks', DESK_ID, 'callingQueueChunks', existingId)));
    }
  }

  if (ops.length > 0) {
    try {
      await commitBatchedOps(ops, 5, 4);
    } catch (err) {
      if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      throw err;
    }
  }
  liveCache.callingQueueChunks = newChunkDocs;
  return { ok: true, totalQueued: items.length, chunkCount: newChunkDocs.length };
}

export async function submitCallingLogInFirestore(input: {
  appId: string;
  iasOfficer: IasOfficerKey;
  applicantName: string;
  mobileNo: string;
  category: CallingEligibleCategory;
  callOutcome: CallingOutcome;
  remarks: string;
  callerName: string;
}): Promise<{ ok: boolean; log: CallingLogRecord; syncedToRegistry: boolean }> {
  if (isFirestoreQuotaExceeded()) {
    throw new Error(
      'Daily Firestore free-tier write quota limit has been reached. Quota resets at midnight Pacific time, or you can upgrade the database plan in the Firebase Console.'
    );
  }
  const appId = cleanStr(input.appId, 60);
  if (!appId) throw new Error('Application reference is required.');
  const callerName = cleanStr(input.callerName, 120);
  if (callerName.length < 2) {
    throw new Error('Please enter your name (at least 2 characters) before starting calls.');
  }
  const category: CallingEligibleCategory = VALID_CALLING_CATEGORIES.has(input.category)
    ? input.category
    : 'rescheduled_normal';
  const callOutcome: CallingOutcome = VALID_CALLING_OUTCOMES.has(input.callOutcome)
    ? input.callOutcome
    : 'not_received';
  const officer: IasOfficerKey = input.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
  const applicantName = cleanStr(input.applicantName, 120) || 'Applicant';
  const mobileNo = cleanStr(input.mobileNo, 30);
  const remarks = cleanStr(input.remarks, 500);
  const callDate = getTodayIsoDate();
  const calledAtIso = new Date().toISOString();
  const logId = makeSafeId('call');

  const canDirectlyUpdateRegistry = Boolean(
    auth.currentUser?.emailVerified &&
      liveCache.session &&
      liveCache.session.accessLevel !== 'view' &&
      liveCache.caseChunks.length > 0
  );

  let syncedToRegistry = false;

  // If an authorized officer/DEO/Admin is signed in, update attendance in caseChunks & live DB immediately
  if (canDirectlyUpdateRegistry) {
    if (callOutcome === 'attended') {
      try {
        await updateCaseRecordInFirestore({
          iasOfficer: officer,
          appId,
          attendance: 'Attended',
          ...(remarks ? { remarks: `Called by ${callerName}: ${remarks}`.slice(0, 120) } : {}),
        });
        syncedToRegistry = true;
      } catch (err) {
        if (isQuotaExceededError(err)) {
          markFirestoreQuotaExceeded();
          throw err;
        }
        console.warn('Direct registry sync on attended call deferred:', err);
        syncedToRegistry = false;
      }
    } else {
      // Not Received / Will attend next day keeps current Absent/Pending status; log is authoritative
      syncedToRegistry = true;
    }
  }

  const ref = doc(db, 'desks', DESK_ID, 'callingLogs', logId);
  try {
    await setDoc(ref, {
      deskId: DESK_ID,
      appId,
      iasOfficer: officer,
      applicantName,
      mobileNo,
      category,
      callOutcome,
      remarks,
      callerName,
      callDate,
      calledAtIso,
      syncedToRegistry,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `desks/${DESK_ID}/callingLogs/${logId}`);
  }

  const record: CallingLogRecord = {
    id: logId,
    deskId: DESK_ID,
    appId,
    iasOfficer: officer,
    applicantName,
    mobileNo,
    category,
    callOutcome,
    remarks,
    callerName,
    callDate,
    calledAtIso,
    syncedToRegistry,
  };

  return { ok: true, log: record, syncedToRegistry };
}

/**
 * Reconciles unauthenticated public calling logs into caseChunks, portalState/live,
 * and callingQueueChunks whenever an authorized Admin / Editor / DEO is signed in.
 */
export async function syncPendingAttendedCallLogsInFirestore(): Promise<{
  ok: boolean;
  syncedAttendedCount: number;
  markedSyncedLogs: number;
}> {
  if (isFirestoreQuotaExceeded()) {
    return { ok: false, syncedAttendedCount: 0, markedSyncedLogs: 0 };
  }
  const { session } = requireCurrentUser();
  if (session.accessLevel === 'view') {
    return { ok: true, syncedAttendedCount: 0, markedSyncedLogs: 0 };
  }

  const unsyncedLogs = [...liveCache.callingLogs]
    .filter((l) => !l.syncedToRegistry)
    .sort((a, b) => a.calledAtIso.localeCompare(b.calledAtIso));

  if (unsyncedLogs.length === 0) {
    return { ok: true, syncedAttendedCount: 0, markedSyncedLogs: 0 };
  }

  // Track latest outcome per applicant among unsynced logs
  const latestAttendedByKey = new Map<string, CallingLogRecord>();
  for (const log of unsyncedLogs) {
    if (log.callOutcome === 'attended') {
      const key = `${log.iasOfficer}:${log.appId.trim().toLowerCase()}`;
      latestAttendedByKey.set(key, log);
    }
  }

  let syncedAttendedCount = 0;
  for (const log of latestAttendedByKey.values()) {
    if (isFirestoreQuotaExceeded()) break;
    try {
      await updateCaseRecordInFirestore(
        {
          iasOfficer: log.iasOfficer,
          appId: log.appId,
          attendance: 'Attended',
          ...(log.remarks
            ? { remarks: `Called by ${log.callerName}: ${log.remarks}`.slice(0, 120) }
            : {}),
        },
        { skipCallingQueueSync: true }
      );
      await patchCallingQueueItemInPlaceInFirestore({
        iasOfficer: log.iasOfficer,
        appId: log.appId,
        name: log.applicantName,
        mobileNo: log.mobileNo,
        attendance: 'Attended',
      }).catch(() => false);
      syncedAttendedCount += 1;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        markFirestoreQuotaExceeded();
        break;
      }
      console.warn(`Unable to reconcile calling log ${log.id} (${log.appId}):`, err);
    }
  }

  if (isFirestoreQuotaExceeded()) {
    return { ok: false, syncedAttendedCount, markedSyncedLogs: 0 };
  }

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = unsyncedLogs.map((log) => {
    const ref = doc(db, 'desks', DESK_ID, 'callingLogs', log.id);
    return (b) =>
      b.update(ref, {
        syncedToRegistry: true,
        updatedAt: serverTimestamp(),
      });
  });

  if (ops.length > 0) {
    try {
      await commitBatchedOps(ops, 10, 4);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        markFirestoreQuotaExceeded();
        return { ok: false, syncedAttendedCount, markedSyncedLogs: 0 };
      }
      throw err;
    }
  }

  return {
    ok: true,
    syncedAttendedCount,
    markedSyncedLogs: unsyncedLogs.length,
  };
}

export async function deleteCallingLogInFirestore(id: string): Promise<{ ok: boolean }> {
  requireCurrentUser();
  const safeId = cleanStr(id, 128);
  if (!safeId) throw new Error('Calling log ID is required.');
  try {
    await deleteDoc(doc(db, 'desks', DESK_ID, 'callingLogs', safeId));
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `desks/${DESK_ID}/callingLogs/${safeId}`);
  }
}
