import type {
  AccessLevel,
  AccountPasswordStatus,
  ApplicantCategory,
  AuthSession,
  CallingEligibleCategory,
  CallingOutcome,
  DeoAttendanceRecord,
  DeoDutyType,
  DeoOfficeType,
  DeoRosterEntry,
  DeoSchedule,
  DeoScheduleStatus,
  DeoSex,
  DeskPipelineFields,
  DeskSnapshotPayload,
  DispatchLotStatus,
  ExcelMergeMode,
  ExcelUploadCategoryChoice,
  IasOfficerKey,
  LoginAccountId,
  LotOfficerKey,
  MappedCaseRecord,
  MorningSnapshot,
  NavTabId,
  PipelineStageKey,
  PortalUrlConfig,
  ShiftName,
  StakeholderUnit,
} from '../types/caa';
import {
  acknowledgeHandoverInFirestore,
  buildSnapshotFromCache,
  captureMorningSnapshotInFirestore,
  clearExcelDataInFirestore,
  commitExcelImportInFirestore,
  createBulkDeoSchedulesInFirestore,
  createDeoRosterEntry,
  createDeoScheduleInFirestore,
  createDispatchLotInFirestore,
  createHandoverInFirestore,
  createShiftLogInFirestore,
  deleteCallingLogInFirestore,
  deleteDeoRosterEntry,
  deleteDeoScheduleInFirestore,
  deleteLastMergedExcelInFirestore,
  deleteMorningSnapshotInFirestore,
  exportFullBackupFromCache,
  getAttendedNotUploadedForwardedFromCache,
  inspectExcelAgainstDatabase,
  markDeoAttendanceCheckInInFirestore,
  markDeoAttendanceCheckOutInFirestore,
  markPendingCasesForwardedToDmInFirestore,
  reconcileDeskFromExcelInFirestore,
  reconcilePipelineInFirestore,
  resetPortalUrlInFirestore,
  restoreBackupToFirestore,
  searchCaseRecordsFromCache,
  setCaseRecordHoldInFirestore,
  submitCallingLogInFirestore,
  submitDeoEntryInFirestore,
  syncCallingQueueChunksInFirestore,
  syncPendingAttendedCallLogsInFirestore,
  updateCaseRecordInFirestore,
  updateDeoRosterEntry,
  updateDeoScheduleInFirestore,
  updateDispatchLotInFirestore,
  updateHandoverInFirestore,
  updateMenuVisibilityInFirestore,
  updateMorningSnapshotInFirestore,
  updateShiftLogInFirestore,
} from './firestoreStore';

export interface AuthStatusAccount {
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
  passwordConfigured: boolean;
}

export interface AuthStatusResponse {
  adminConfigured: boolean;
  envAdminSet: boolean;
  portalUrl: PortalUrlConfig;
  deoRoster?: DeoRosterEntry[];
  accounts: AuthStatusAccount[];
}

export class ApiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

export const apiClient = {
  getDeskState: async (_token: string): Promise<DeskSnapshotPayload> => buildSnapshotFromCache(),

  resetPortalUrl: async (_token: string, customSlug?: string) =>
    resetPortalUrlInFirestore(customSlug),

  createDeoRoster: async (
    _token: string,
    input: {
      displayName: string;
      roleTitle?: string;
      sex?: DeoSex;
      office?: DeoOfficeType;
      isActive?: boolean;
      notes?: string;
    }
  ) => createDeoRosterEntry(input),

  updateDeoRoster: async (
    _token: string,
    id: string,
    input: {
      displayName?: string;
      roleTitle?: string;
      sex?: DeoSex;
      office?: DeoOfficeType;
      isActive?: boolean;
      notes?: string;
    }
  ) => updateDeoRosterEntry(id, input),

  deleteDeoRoster: async (_token: string, id: string) => deleteDeoRosterEntry(id),

  submitDeoEntry: async (
    _token: string,
    input: {
      logDate: string;
      iasOfficer: IasOfficerKey;
      stage: 'scanning' | 'uploading';
      filesProcessed: number;
      memoRef?: string;
      remarks?: string;
      deoName?: string;
      shift?: ShiftName;
      scheduleId?: string;
    }
  ) => submitDeoEntryInFirestore(input),

  createShiftLog: async (
    _token: string,
    input: {
      logDate: string;
      shift: ShiftName;
      iasOfficer: IasOfficerKey;
      stage: PipelineStageKey;
      filesProcessed: number;
      unit: StakeholderUnit;
      memoRef: string;
      remarks: string;
      autoSyncSib?: boolean;
    }
  ) => createShiftLogInFirestore(input),

  updateShiftLog: async (
    _token: string,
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
  ) => updateShiftLogInFirestore(id, input),

  reconcilePipeline: async (
    _token: string,
    input: {
      unit: StakeholderUnit;
      activeShift: ShiftName;
      counts: DeskPipelineFields;
      baselines?: {
        suboorBaselineTotal: number;
        suboorBaselineAttended: number;
        sakshamBaselineTotal: number;
        sakshamBaselineAttended: number;
      };
    }
  ) => reconcilePipelineInFirestore(input),

  createDeoSchedule: async (
    _token: string,
    input: {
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
    }
  ) => createDeoScheduleInFirestore(input),

  updateDeoSchedule: async (
    _token: string,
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
  ) => updateDeoScheduleInFirestore(id, input),

  createBulkDeoSchedules: async (
    _token: string,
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
  ) => createBulkDeoSchedulesInFirestore(entries),

  deleteDeoSchedule: async (_token: string, id: string) => deleteDeoScheduleInFirestore(id),

  markDeoAttendanceCheckIn: async (
    _token: string,
    input: {
      attendanceDate?: string;
      deoAccountId?: string;
      deoName?: string;
      shift?: ShiftName;
      workstation?: string;
      remarks?: string;
    }
  ): Promise<{ ok: boolean; attendance: DeoAttendanceRecord; snapshot?: DeskSnapshotPayload }> =>
    markDeoAttendanceCheckInInFirestore(input),

  markDeoAttendanceCheckOut: async (
    _token: string,
    id: string,
    remarks?: string
  ): Promise<{ ok: boolean; attendance: DeoAttendanceRecord; snapshot?: DeskSnapshotPayload }> =>
    markDeoAttendanceCheckOutInFirestore(id, remarks),

  createDispatchLot: async (
    _token: string,
    input: {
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
    }
  ) => createDispatchLotInFirestore(input),

  transitionDispatchLot: async (
    _token: string,
    id: string,
    status: DispatchLotStatus,
    remarks?: string
  ) => updateDispatchLotInFirestore(id, { status, remarks }),

  updateDispatchLot: async (
    _token: string,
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
  ) => updateDispatchLotInFirestore(id, input),

  createHandover: async (
    _token: string,
    input: {
      handoverDate: string;
      outgoingShift: ShiftName;
      incomingShift: ShiftName;
      unit: StakeholderUnit;
      summaryNotes: string;
      bottlenecks: string;
      pendingPriorityCount: number;
      pendingMemoRefs: string;
      nextShiftActions: string;
    }
  ) => createHandoverInFirestore(input),

  updateHandover: async (
    _token: string,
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
  ) => updateHandoverInFirestore(id, input),

  acknowledgeHandover: async (_token: string, id: string) =>
    acknowledgeHandoverInFirestore(id),

  inspectExcelAgainstDatabase: (records: MappedCaseRecord[]) =>
    inspectExcelAgainstDatabase(records),

  commitExcelImport: async (
    _token: string,
    input: {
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
    }
  ) => commitExcelImportInFirestore(input),

  clearExcelData: async (
    _token: string,
    input: {
      scope: 'suboor' | 'saksham' | 'all';
      resetPipelineCounts?: boolean;
      clearImportHistory?: boolean;
    }
  ) => clearExcelDataInFirestore(input),

  deleteLastMergedExcel: async (
    _token: string,
    input?: {
      importId?: string;
      resetPipelineCountsIfLegacy?: boolean;
    }
  ) => deleteLastMergedExcelInFirestore(input),

  reconcileDeskFromExcel: async (_token: string) => reconcileDeskFromExcelInFirestore(),

  searchCaseRecords: async (
    _token: string,
    params: {
      q: string;
      officer: string;
      stage: string;
      attendance?: string;
      category?: string;
      exportAll?: boolean;
    }
  ) => searchCaseRecordsFromCache(params),

  getAttendedNotUploadedForwarded: async (
    _token: string,
    params?: {
      q?: string;
      officer?: string;
      stage?: string;
      gp?: string;
      exportAll?: boolean;
    }
  ) => getAttendedNotUploadedForwardedFromCache(params),

  markPendingCasesForwardedToDm: async (
    _token: string,
    input: {
      officer?: 'all' | IasOfficerKey;
      memoNo?: string;
      remarks?: string;
      activeUnit?: StakeholderUnit;
    }
  ) => markPendingCasesForwardedToDmInFirestore(input),

  updateCaseRecord: async (
    _token: string,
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
      sibReportCategory?: 'old_sep_2026' | 'both_required';
      memoNo?: string;
      remarks?: string;
    }
  ) => updateCaseRecordInFirestore(input),

  setCaseRecordHold: async (
    _token: string,
    input: {
      iasOfficer: IasOfficerKey;
      appId: string;
      isOnHold: boolean;
      reason?: string;
      instruction?: string;
    }
  ) => setCaseRecordHoldInFirestore(input),

  downloadBackup: async (_token: string): Promise<Record<string, unknown>> =>
    exportFullBackupFromCache(),

  restoreBackup: async (_token: string, backup: Record<string, unknown>) =>
    restoreBackupToFirestore(backup),

  captureMorningSnapshot: async (
    _token: string,
    input: {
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
    }
  ): Promise<{ ok: boolean; morningSnapshot: MorningSnapshot; snapshot: DeskSnapshotPayload }> =>
    captureMorningSnapshotInFirestore(input),

  updateMorningSnapshot: async (
    _token: string,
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
  ): Promise<{ ok: boolean; morningSnapshot: MorningSnapshot; snapshot: DeskSnapshotPayload }> =>
    updateMorningSnapshotInFirestore(id, input),

  deleteMorningSnapshot: async (_token: string, id: string) =>
    deleteMorningSnapshotInFirestore(id),

  updateMenuVisibility: async (_token: string, hiddenNavTabs: NavTabId[]) =>
    updateMenuVisibilityInFirestore(hiddenNavTabs),

  submitCallingLog: async (input: {
    appId: string;
    iasOfficer: IasOfficerKey;
    applicantName: string;
    mobileNo: string;
    category: CallingEligibleCategory;
    callOutcome: CallingOutcome;
    remarks: string;
    callerName: string;
  }) => submitCallingLogInFirestore(input),

  syncCallingQueue: async (_token: string) => syncCallingQueueChunksInFirestore(),

  syncPendingAttendedCallLogs: async (_token: string) => syncPendingAttendedCallLogsInFirestore(),

  deleteCallingLog: async (_token: string, id: string) => deleteCallingLogInFirestore(id),
};

export type { AccountPasswordStatus, AuthSession, DeoSchedule };
