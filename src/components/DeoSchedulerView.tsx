import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileDown,
  FileUp,
  LogIn,
  LogOut,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Save,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DEO_DUTY_TYPES,
  DEO_OFFICE_OPTIONS,
  DEO_SEX_OPTIONS,
  IAS_BASELINES,
  SHIFTS,
  formatExactTimestamp,
  formatOfficerName,
  formatShiftDateWindow,
  getCurrentShiftByClock,
  getTodayIsoDate,
  type AuthSession,
  type DeoAttendanceRecord,
  type DeoDutyType,
  type DeoOfficeType,
  type DeoRosterEntry,
  type DeoSchedule,
  type DeoScheduleStatus,
  type DeoSex,
  type DeskSnapshotPayload,
  type DeskState,
  type IasOfficerKey,
  type LotOfficerKey,
  type ShiftLog,
  type ShiftName,
} from '../types/caa';
import { apiClient } from '../lib/apiClient';
import { exportDeoSchedulePdf } from '../lib/deoSchedulePdf';
import {
  UPLOAD_FORWARD_TARGET_PER_SHIFT,
  computeShiftCoverageForDate,
  formatDeoEligibilityLabel,
  generateAutoSchedulePlan,
  validateDeoShiftAssignment,
} from '../lib/deoScheduleRules';

interface DeoSchedulerViewProps {
  token: string;
  session: AuthSession;
  canEdit: boolean;
  desk: DeskState;
  deoRoster: DeoRosterEntry[];
  deoSchedules: DeoSchedule[];
  deoAttendance: DeoAttendanceRecord[];
  shiftLogs: ShiftLog[];
  onDataChanged: (immediateSnapshot?: DeskSnapshotPayload) => Promise<void>;
}

const STATUS_STYLE: Record<DeoScheduleStatus, { label: string; tone: string }> = {
  scheduled: { label: 'Scheduled', tone: 'text-blue-700' },
  on_duty: { label: 'On Duty', tone: 'text-amber-700' },
  completed: { label: 'Completed', tone: 'text-emerald-700' },
};

export function DeoSchedulerView({
  token,
  session,
  canEdit,
  desk,
  deoRoster,
  deoSchedules,
  deoAttendance,
  shiftLogs,
  onDataChanged,
}: DeoSchedulerViewProps) {
  const isDeoUser = session.accessLevel === 'deo';
  const showLeftPanel = canEdit || isDeoUser;
  const todayIso = getTodayIsoDate();
  const activeDeoName = session.deoName || session.displayName;
  const activeDeoShift: ShiftName = session.deoShift || getCurrentShiftByClock();

  const [panelMode, setPanelMode] = useState<'schedule' | 'entry'>(
    canEdit ? 'schedule' : 'entry'
  );
  const [shiftFilter, setShiftFilter] = useState<'all' | ShiftName>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [attBusy, setAttBusy] = useState(false);

  const firstActiveDeoName =
    deoRoster.find((d) => d.isActive !== false)?.displayName ?? deoRoster[0]?.displayName ?? '';

  // Create / Modify Schedule Form State (Admin / Operational Editor)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scheduleDate, setScheduleDate] = useState(todayIso);
  const [deoName, setDeoName] = useState(firstActiveDeoName);
  const [shift, setShift] = useState<ShiftName>('Morning');
  const [duties, setDuties] = useState<DeoDutyType[]>(['Uploading', 'Forwarding']);
  const [iasOfficer, setIasOfficer] = useState<LotOfficerKey>('suboor');
  const [reportIasOfficer, setReportIasOfficer] = useState<IasOfficerKey>('suboor');
  const [assignedScanning, setAssignedScanning] = useState('0');
  const [assignedUploading, setAssignedUploading] = useState('100');
  const [assignedForwarding, setAssignedForwarding] = useState('100');
  const [scannedFiles, setScannedFiles] = useState('0');
  const [uploadedFiles, setUploadedFiles] = useState('0');
  const [forwardedFiles, setForwardedFiles] = useState('0');
  const [editStatus, setEditStatus] = useState<DeoScheduleStatus>('scheduled');
  const [workstation, setWorkstation] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Quick DEO Details Manager Drawer (Sex / Office / Active-Paused)
  const [showDeoProfiles, setShowDeoProfiles] = useState(false);
  const [profileBusyId, setProfileBusyId] = useState<string | null>(null);

  // Smart Auto-Scheduler State (Admin / Operational Editor)
  const [showAutoPlanner, setShowAutoPlanner] = useState(false);
  const [autoDate, setAutoDate] = useState(todayIso);
  const [autoIasOfficer, setAutoIasOfficer] = useState<LotOfficerKey>('combined');
  const [autoScanTarget, setAutoScanTarget] = useState('100');
  const [autoUploadTarget, setAutoUploadTarget] = useState('100');
  const [autoFwdTarget, setAutoFwdTarget] = useState('100');
  const [autoApplying, setAutoApplying] = useState(false);

  // Integrated DEO Scanning / Uploading Entry Form State
  const [linkedScheduleId, setLinkedScheduleId] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState(todayIso);
  const [entryDeoName, setEntryDeoName] = useState(
    session.deoName || firstActiveDeoName || session.displayName
  );
  const [entryShift, setEntryShift] = useState<ShiftName>(activeDeoShift);
  const [entryOfficer, setEntryOfficer] = useState<IasOfficerKey>('suboor');
  const [entryStage, setEntryStage] = useState<'scanning' | 'uploading'>('scanning');
  const [entryQty, setEntryQty] = useState('');
  const [entryMemo, setEntryMemo] = useState('');
  const [entryRemarks, setEntryRemarks] = useState('');
  const [entrySaving, setEntrySaving] = useState(false);

  // Active DEO Attendance record for quick check-in/out bar
  const myTodayAttendance = useMemo(() => {
    if (!isDeoUser) return null;
    const norm = activeDeoName.trim().toLowerCase();
    return (
      deoAttendance.find(
        (r) =>
          r.attendanceDate === todayIso &&
          r.shift === activeDeoShift &&
          (r.deoAccountId === session.accountId || r.deoName.trim().toLowerCase() === norm)
      ) ?? null
    );
  }, [isDeoUser, deoAttendance, todayIso, activeDeoShift, session.accountId, activeDeoName]);

  const handleQuickCheckIn = async () => {
    setFeedback(null);
    setAttBusy(true);
    try {
      const res = await apiClient.markDeoAttendanceCheckIn(token, {
        attendanceDate: todayIso,
        shift: activeDeoShift,
        deoName: activeDeoName,
      });
      await onDataChanged(res.snapshot);
      setFeedback({
        type: 'ok',
        msg: `Attendance marked Present for ${res.attendance.deoName} (${res.attendance.shift} Shift) at ${formatExactTimestamp(
          res.attendance.checkInAtIso
        )}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to mark attendance.',
      });
    } finally {
      setAttBusy(false);
    }
  };

  const handleQuickCheckOut = async () => {
    if (!myTodayAttendance) return;
    setFeedback(null);
    setAttBusy(true);
    try {
      const res = await apiClient.markDeoAttendanceCheckOut(token, myTodayAttendance.id);
      await onDataChanged(res.snapshot);
      setFeedback({
        type: 'ok',
        msg: `Shift check-out recorded for ${res.attendance.deoName} at ${formatExactTimestamp(
          res.attendance.checkOutAtIso
        )}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to record check-out.',
      });
    } finally {
      setAttBusy(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setScheduleDate(getTodayIsoDate());
    setDeoName(firstActiveDeoName);
    setShift('Morning');
    setDuties(['Uploading', 'Forwarding']);
    setIasOfficer('suboor');
    setReportIasOfficer('suboor');
    setAssignedScanning('0');
    setAssignedUploading('100');
    setAssignedForwarding('100');
    setScannedFiles('0');
    setUploadedFiles('0');
    setForwardedFiles('0');
    setEditStatus('scheduled');
    setWorkstation('');
    setRemarks('');
  };

  const startModify = (item: DeoSchedule) => {
    setPanelMode('schedule');
    setLinkedScheduleId(null);
    setEditingId(item.id);
    setScheduleDate(item.scheduleDate);
    setDeoName(item.deoName);
    setShift(item.shift);
    setDuties([...item.duties]);
    setIasOfficer(item.iasOfficer);
    setReportIasOfficer(item.iasOfficer === 'saksham' ? 'saksham' : 'suboor');
    setAssignedScanning(String(item.assignedScanning ?? 0));
    setAssignedUploading(String(item.assignedUploading ?? 0));
    setAssignedForwarding(String(item.assignedForwarding ?? 0));
    setScannedFiles(String(item.scannedFiles ?? 0));
    setUploadedFiles(String(item.uploadedFiles ?? 0));
    setForwardedFiles(String(item.forwardedFiles ?? 0));
    setEditStatus(item.status);
    setWorkstation(item.workstation || '');
    setRemarks(item.remarks || '');
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openEntryForSchedule = (item: DeoSchedule) => {
    setPanelMode('entry');
    setEditingId(null);
    setLinkedScheduleId(item.id);
    setEntryDate(item.scheduleDate);
    setEntryDeoName(isDeoUser ? activeDeoName : item.deoName);
    setEntryShift(isDeoUser ? activeDeoShift : item.shift);
    setEntryOfficer(item.iasOfficer === 'saksham' ? 'saksham' : 'suboor');
    if ((item.assignedUploading ?? 0) > 0 && (item.assignedScanning ?? 0) === 0) {
      setEntryStage('uploading');
    } else {
      setEntryStage('scanning');
    }
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleShiftSelectChange = (nextShift: ShiftName) => {
    setShift(nextShift);
    if (nextShift !== 'Day') {
      setAssignedScanning('0');
      setDuties((prev) => {
        const withoutScan = prev.filter((d) => d !== 'Scanning');
        return withoutScan.length > 0 ? withoutScan : ['Uploading', 'Forwarding'];
      });
    }
  };

  const toggleDuty = (duty: DeoDutyType) => {
    if (duty === 'Scanning' && shift !== 'Day') return;
    setDuties((prev) =>
      prev.includes(duty) ? prev.filter((d) => d !== duty) : [...prev, duty]
    );
  };

  const filtered = useMemo(() => {
    return deoSchedules.filter((s) => {
      if (shiftFilter !== 'all' && s.shift !== shiftFilter) return false;
      if (dateFilter && s.scheduleDate !== dateFilter) return false;
      return true;
    });
  }, [deoSchedules, shiftFilter, dateFilter]);

  const recentDeoLogs = useMemo(() => {
    return shiftLogs
      .filter((log) => log.stage === 'scanning' || log.stage === 'uploading')
      .slice(0, 12);
  }, [shiftLogs]);

  const linkedSchedule = useMemo(
    () => (linkedScheduleId ? deoSchedules.find((s) => s.id === linkedScheduleId) ?? null : null),
    [linkedScheduleId, deoSchedules]
  );

  const parsedFormScanning = Math.max(0, parseInt(assignedScanning || '0', 10) || 0);

  // Live conflict check for the currently selected DEO, date, shift, and duties
  const liveValidation = useMemo(
    () =>
      validateDeoShiftAssignment({
        deoName,
        scheduleDate,
        shift,
        duties,
        assignedScanning: parsedFormScanning,
        existingSchedules: deoSchedules,
        deoRoster,
        excludeScheduleId: editingId,
      }),
    [deoName, scheduleDate, shift, duties, parsedFormScanning, deoSchedules, deoRoster, editingId]
  );

  // Per-DEO availability map for the currently selected date & shift
  const rosterAvailabilityMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof validateDeoShiftAssignment>>();
    for (const entry of deoRoster) {
      map.set(
        entry.displayName,
        validateDeoShiftAssignment({
          deoName: entry.displayName,
          scheduleDate,
          shift,
          existingSchedules: deoSchedules,
          deoRoster,
          excludeScheduleId: editingId,
        })
      );
    }
    return map;
  }, [deoRoster, scheduleDate, shift, deoSchedules, editingId]);

  const handleQuickUpdateDeoProfile = async (
    deo: DeoRosterEntry,
    patch: { sex?: DeoSex; office?: DeoOfficeType; isActive?: boolean }
  ) => {
    setProfileBusyId(deo.id);
    setFeedback(null);
    try {
      await apiClient.updateDeoRoster(token, deo.id, patch);
      await onDataChanged();
      setFeedback({
        type: 'ok',
        msg: `Updated ${deo.displayName}: ${patch.sex ?? deo.sex} · ${patch.office ?? deo.office} · ${
          (patch.isActive ?? deo.isActive) ? 'Active' : 'Paused'
        }.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update DEO details.',
      });
    } finally {
      setProfileBusyId(null);
    }
  };

  const coverageDate = dateFilter || scheduleDate || todayIso;
  const liveCoverage = useMemo(
    () => computeShiftCoverageForDate(deoSchedules, coverageDate, UPLOAD_FORWARD_TARGET_PER_SHIFT),
    [deoSchedules, coverageDate]
  );

  // Conflict-free auto-schedule preview for selected target date
  const autoPlan = useMemo(
    () =>
      generateAutoSchedulePlan({
        scheduleDate: autoDate,
        roster: deoRoster,
        existingSchedules: deoSchedules,
        uploadFwdPerShift: UPLOAD_FORWARD_TARGET_PER_SHIFT,
        assignedScanning: Math.max(0, parseInt(autoScanTarget || '0', 10) || 0),
        assignedUploading: Math.max(0, parseInt(autoUploadTarget || '0', 10) || 0),
        assignedForwarding: Math.max(0, parseInt(autoFwdTarget || '0', 10) || 0),
        iasOfficer: autoIasOfficer,
      }),
    [
      autoDate,
      deoRoster,
      deoSchedules,
      autoScanTarget,
      autoUploadTarget,
      autoFwdTarget,
      autoIasOfficer,
    ]
  );

  const handleDeleteDuty = async (item: DeoSchedule) => {
    setDeletingId(item.id);
    setFeedback(null);
    try {
      const res = await apiClient.deleteDeoSchedule(token, item.id);
      await onDataChanged(res.snapshot);
      if (editingId === item.id) resetForm();
      if (linkedScheduleId === item.id) setLinkedScheduleId(null);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'ok',
        msg: `Deleted shift duty for ${item.deoName} (${item.scheduleDate} · ${item.shift} Shift).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to delete assigned duty.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const sumScanTarget = filtered.reduce((acc, s) => acc + (s.assignedScanning ?? 0), 0);
  const sumScanDone = filtered.reduce((acc, s) => acc + (s.scannedFiles ?? 0), 0);
  const sumUploadTarget = filtered.reduce((acc, s) => acc + (s.assignedUploading ?? 0), 0);
  const sumUploadDone = filtered.reduce((acc, s) => acc + (s.uploadedFiles ?? 0), 0);
  const sumFwdTarget = filtered.reduce((acc, s) => acc + (s.assignedForwarding ?? 0), 0);
  const sumFwdDone = filtered.reduce((acc, s) => acc + (s.forwardedFiles ?? 0), 0);

  const liveTotalScan = (desk.suboorScanning || 0) + (desk.sakshamScanning || 0);
  const liveTotalUpload = (desk.suboorUploading || 0) + (desk.sakshamUploading || 0);
  const liveTotalSib = (desk.suboorForwardedSib || 0) + (desk.sakshamForwardedSib || 0);

  const morningCount = filtered.filter((s) => s.shift === 'Morning').length;
  const dayCount = filtered.filter((s) => s.shift === 'Day').length;
  const eveningCount = filtered.filter((s) => s.shift === 'Evening').length;
  const nightCount = filtered.filter((s) => s.shift === 'Night').length;

  const parsedEntryQty = parseInt(entryQty || '0', 10) || 0;
  const currentOfficerScan =
    entryOfficer === 'suboor' ? desk.suboorScanning || 0 : desk.sakshamScanning || 0;
  const currentOfficerUpload =
    entryOfficer === 'suboor' ? desk.suboorUploading || 0 : desk.sakshamUploading || 0;
  const currentOfficerSib =
    entryOfficer === 'suboor' ? desk.suboorForwardedSib || 0 : desk.sakshamForwardedSib || 0;

  return (
    <div className="space-y-6">
      {/* Quick DEO Shift Attendance Check-In / Check-Out Bar (DEO Login) */}
      {isDeoUser && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <UserCheck className="w-5 h-5 text-[#1E3A8A] mt-0.5 shrink-0" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  DEO Shift Attendance · {activeDeoName}
                </h2>
                <span className="text-xs font-medium text-slate-600">
                  ({activeDeoShift} Shift · {formatShiftDateWindow(activeDeoShift, todayIso)})
                </span>
              </div>
              {myTodayAttendance ? (
                <p className="text-xs text-slate-600 mt-1">
                  Status:{' '}
                  <strong
                    className={
                      myTodayAttendance.status === 'Present'
                        ? 'text-emerald-700'
                        : 'text-slate-800'
                    }
                  >
                    {myTodayAttendance.status}
                  </strong>{' '}
                  · Check-In:{' '}
                  <span className="font-mono text-slate-900">
                    {formatExactTimestamp(myTodayAttendance.checkInAtIso)}
                  </span>
                  {myTodayAttendance.checkOutAtIso && (
                    <>
                      {' '}
                      · Check-Out:{' '}
                      <span className="font-mono text-slate-900">
                        {formatExactTimestamp(myTodayAttendance.checkOutAtIso)}
                      </span>
                    </>
                  )}
                </p>
              ) : (
                <p className="text-xs text-amber-700 mt-1">
                  Attendance not yet recorded for today&apos;s {activeDeoShift} Shift. Click Mark
                  Attendance (Check-In) to log your timestamp.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!myTodayAttendance ? (
              <button
                type="button"
                disabled={attBusy}
                onClick={() => void handleQuickCheckIn()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                {attBusy ? 'Recording...' : 'Mark Attendance (Check-In)'}
              </button>
            ) : myTodayAttendance.status === 'Present' ? (
              <button
                type="button"
                disabled={attBusy}
                onClick={() => void handleQuickCheckOut()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                {attBusy ? 'Recording...' : 'Mark Shift Check-Out'}
              </button>
            ) : (
              <span className="text-xs font-semibold text-emerald-700">Shift Completed</span>
            )}
          </div>
        </div>
      )}

      {/* KPI Summary Strip: Live Report Totals + Schedule Targets vs Done */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Scheduled DEO Shifts</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {filtered.length.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            M: {morningCount} · Day: {dayCount} · Eve: {eveningCount} · Night: {nightCount}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-blue-700">1. Scanning (Live Report)</p>
            <span className="text-[11px] font-mono text-slate-500">
              Sched: {sumScanDone.toLocaleString('en-IN')}/{sumScanTarget.toLocaleString('en-IN')}
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {liveTotalScan.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono">
            Suboor: {(desk.suboorScanning || 0).toLocaleString('en-IN')} · Saksham:{' '}
            {(desk.sakshamScanning || 0).toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-cyan-700">2. Uploading (Live Report)</p>
            <span className="text-[11px] font-mono text-slate-500">
              Sched: {sumUploadDone.toLocaleString('en-IN')}/{sumUploadTarget.toLocaleString('en-IN')}
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-cyan-700">
            {liveTotalUpload.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono">
            Suboor: {(desk.suboorUploading || 0).toLocaleString('en-IN')} · Saksham:{' '}
            {(desk.sakshamUploading || 0).toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-amber-700">3. Forwarded to SIB (Live)</p>
            <span className="text-[11px] font-mono text-slate-500">
              Sched: {sumFwdDone.toLocaleString('en-IN')}/{sumFwdTarget.toLocaleString('en-IN')}
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {liveTotalSib.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono">
            Suboor: {(desk.suboorForwardedSib || 0).toLocaleString('en-IN')} · Saksham:{' '}
            {(desk.sakshamForwardedSib || 0).toLocaleString('en-IN')}
          </p>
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Column: Schedule/Modify Form OR Unified DEO Scan/Upload Entry Form */}
        {showLeftPanel && (
          <div
            className={`xl:col-span-4 bg-white border rounded-xl p-6 h-fit space-y-4 ${
              editingId ? 'border-[#1E3A8A] ring-1 ring-blue-100' : 'border-slate-200'
            }`}
          >
            {/* Mode Switcher for Admin / Operational Editors */}
            {canEdit && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setLinkedScheduleId(null);
                    setPanelMode('schedule');
                  }}
                  className={`flex-1 py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    panelMode === 'schedule'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {editingId ? 'Modify Schedule' : 'Schedule / Target'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setPanelMode('entry');
                  }}
                  className={`flex-1 py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    panelMode === 'entry'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  DEO Scan / Upload Entry
                </button>
              </div>
            )}

            {panelMode === 'schedule' && canEdit ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {editingId ? (
                      <Pencil className="w-4 h-4 text-[#1E3A8A] shrink-0" />
                    ) : showAutoPlanner ? (
                      <Sparkles className="w-4 h-4 text-[#1E3A8A] shrink-0" />
                    ) : (
                      <CalendarClock className="w-4 h-4 text-[#1E3A8A] shrink-0" />
                    )}
                    <h2 className="text-base font-semibold text-slate-900 truncate">
                      {editingId
                        ? 'Modify Assigned DEO Schedule'
                        : showAutoPlanner
                        ? 'Auto-Schedule DEO Roster'
                        : 'Schedule DEO Shift & Stage Targets'}
                    </h2>
                  </div>
                  {editingId ? (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900 shrink-0"
                    >
                      Cancel
                    </button>
                  ) : (
                    deoRoster.length > 0 && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowDeoProfiles((prev) => !prev);
                            setFeedback(null);
                          }}
                          title="Edit DEO Sex, Office, and Active/Paused status"
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded-md whitespace-nowrap ${
                            showDeoProfiles
                              ? 'text-white bg-slate-800 border-slate-800'
                              : 'text-slate-700 bg-slate-50 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          DEO Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAutoDate(scheduleDate);
                            setShowAutoPlanner((prev) => !prev);
                            setFeedback(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3" />
                          {showAutoPlanner ? 'Manual Assign' : 'Auto-Schedule'}
                        </button>
                      </div>
                    )
                  )}
                </div>

                {/* Inline DEO Details Manager (Sex · Office · Active/Paused) */}
                {showDeoProfiles && deoRoster.length > 0 && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        DEO Details ({deoRoster.filter((d) => d.isActive !== false).length} Active ·{' '}
                        {deoRoster.filter((d) => d.isActive === false).length} Paused)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowDeoProfiles(false)}
                        className="text-slate-500 hover:text-slate-800"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {deoRoster.map((deo) => {
                        const isPaused = deo.isActive === false;
                        const busy = profileBusyId === deo.id;
                        return (
                          <div
                            key={deo.id}
                            className={`px-3 py-2 space-y-1.5 ${isPaused ? 'bg-amber-50/40' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-xs font-semibold truncate ${
                                  isPaused ? 'text-slate-500 line-through' : 'text-slate-900'
                                }`}
                              >
                                {deo.displayName}
                              </span>
                              <span className="text-[10px] font-medium text-[#1E3A8A] shrink-0">
                                {formatDeoEligibilityLabel(deo)}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5 items-center">
                              <select
                                disabled={busy}
                                value={deo.sex}
                                onChange={(e) =>
                                  void handleQuickUpdateDeoProfile(deo, {
                                    sex: e.target.value as DeoSex,
                                  })
                                }
                                className="px-2 py-1 text-[11px] border border-slate-300 rounded bg-white"
                              >
                                {DEO_SEX_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              <select
                                disabled={busy}
                                value={deo.office}
                                onChange={(e) =>
                                  void handleQuickUpdateDeoProfile(deo, {
                                    office: e.target.value as DeoOfficeType,
                                  })
                                }
                                className="px-2 py-1 text-[11px] border border-slate-300 rounded bg-white"
                              >
                                {DEO_OFFICE_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleQuickUpdateDeoProfile(deo, {
                                    isActive: isPaused,
                                  })
                                }
                                className={`inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border ${
                                  isPaused
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                }`}
                              >
                                {isPaused ? (
                                  <>
                                    <PlayCircle className="w-3 h-3" />
                                    Paused
                                  </>
                                ) : (
                                  <>
                                    <PauseCircle className="w-3 h-3" />
                                    Active
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Scheduling Policy Banner */}
                <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed space-y-1">
                  <div>
                    <strong className="text-slate-800">Deployment Rules:</strong>{' '}
                    <strong className="text-slate-800">BDO Office</strong> → Morning only ·{' '}
                    <strong className="text-slate-800">Female DEOs</strong> → Day Shift only ·{' '}
                    <strong className="text-slate-800">Others (BSK/VLE)</strong> → Day / Evening /
                    Night · <strong className="text-amber-800">Paused DEOs</strong> not deployed.
                  </div>
                  <div>
                    <strong className="text-slate-800">Shift &amp; Rest Blueprint:</strong> Only{' '}
                    <strong className="text-slate-800">Night Shift DEOs</strong> skipped next day ·
                    No simultaneous/consecutive shifts ·{' '}
                    <strong className="text-cyan-800">3 Upload &amp; Forwarding/shift</strong> ·{' '}
                    <strong className="text-blue-800">Scanning in Day Shift only</strong>.
                  </div>
                </div>

                {showAutoPlanner && !editingId ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Schedule Date
                        </label>
                        <input
                          type="date"
                          value={autoDate}
                          onChange={(e) => setAutoDate(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          IAS Lot Scope
                        </label>
                        <select
                          value={autoIasOfficer}
                          onChange={(e) => setAutoIasOfficer(e.target.value as LotOfficerKey)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="combined">Combined</option>
                          <option value="suboor">Mohd Suboor Khan, IAS</option>
                          <option value="saksham">Saksham Bhatia, IAS</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <span className="block text-[11px] font-medium text-blue-700 mb-1">
                          Day Scan Target
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50000}
                          value={autoScanTarget}
                          onChange={(e) => setAutoScanTarget(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <span className="block text-[11px] font-medium text-cyan-700 mb-1">
                          Upload Target
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50000}
                          value={autoUploadTarget}
                          onChange={(e) => setAutoUploadTarget(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <span className="block text-[11px] font-medium text-amber-700 mb-1">
                          Fwd Target
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50000}
                          value={autoFwdTarget}
                          onChange={(e) => setAutoFwdTarget(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    {/* Projected 4-Shift Coverage Grid */}
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-between">
                        <span className="font-medium text-slate-700">Morning</span>
                        <span className="font-mono font-semibold text-cyan-800">
                          {autoPlan.projectedCoverage.Morning.uploadFwd}/
                          {autoPlan.projectedCoverage.Morning.targetUploadFwd} Up/Fwd
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-md border border-blue-200 bg-blue-50/50 flex items-center justify-between gap-1">
                        <span className="font-medium text-slate-800">Day</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {autoPlan.projectedCoverage.Day.uploadFwd}/
                          {autoPlan.projectedCoverage.Day.targetUploadFwd} Up ·{' '}
                          <span className="text-blue-700">
                            {autoPlan.projectedCoverage.Day.scanning} Scan
                          </span>
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-between">
                        <span className="font-medium text-slate-700">Evening</span>
                        <span className="font-mono font-semibold text-cyan-800">
                          {autoPlan.projectedCoverage.Evening.uploadFwd}/
                          {autoPlan.projectedCoverage.Evening.targetUploadFwd} Up/Fwd
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-between">
                        <span className="font-medium text-slate-700">Night</span>
                        <span className="font-mono font-semibold text-cyan-800">
                          {autoPlan.projectedCoverage.Night.uploadFwd}/
                          {autoPlan.projectedCoverage.Night.targetUploadFwd} Up/Fwd
                        </span>
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          Proposed Roster ({autoPlan.plan.length} DEOs)
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{autoDate}</span>
                      </div>
                      {autoPlan.plan.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500">
                          All active roster DEOs are already scheduled or on post-Night rest on{' '}
                          {autoDate}.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                          {autoPlan.plan.map((item) => (
                            <div
                              key={`${item.deoName}-${item.shift}`}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">
                                  {item.deoName}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {item.roleLabel}
                                </div>
                              </div>
                              <span
                                className={`font-mono font-semibold shrink-0 ${
                                  item.roleLabel === 'Scanning (Day Only)'
                                    ? 'text-blue-700'
                                    : 'text-[#1E3A8A]'
                                }`}
                              >
                                {item.shift}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {autoPlan.skipped.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] text-amber-950 space-y-0.5">
                        <div className="font-semibold text-amber-900">
                          Skipped ({autoPlan.skipped.length}):
                        </div>
                        {autoPlan.skipped.map((sk) => (
                          <div key={sk.deoName}>
                            • <strong>{sk.deoName}</strong>: {sk.reason}
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={autoApplying || autoPlan.plan.length === 0}
                      onClick={async () => {
                        setFeedback(null);
                        setAutoApplying(true);
                        try {
                          const res = await apiClient.createBulkDeoSchedules(
                            token,
                            autoPlan.plan.map((p) => ({
                              scheduleDate: p.scheduleDate,
                              deoName: p.deoName,
                              shift: p.shift,
                              duties: p.duties,
                              iasOfficer: p.iasOfficer,
                              assignedScanning: p.assignedScanning,
                              assignedUploading: p.assignedUploading,
                              assignedForwarding: p.assignedForwarding,
                              remarks: p.reason,
                            }))
                          );
                          await onDataChanged(res.snapshot);
                          setShowAutoPlanner(false);
                          setFeedback({
                            type: 'ok',
                            msg: `Auto-scheduled ${res.createdCount} conflict-free DEO duties for ${autoDate} (simultaneous & night-shift rules verified).`,
                          });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            msg:
                              err instanceof Error
                                ? err.message
                                : 'Unable to apply auto-schedule.',
                          });
                        } finally {
                          setAutoApplying(false);
                        }
                      }}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <Sparkles className="w-4 h-4" />
                      {autoApplying
                        ? 'Assigning Roster...'
                        : `Apply Auto-Schedule (${autoPlan.plan.length} Duties)`}
                    </button>
                  </div>
                ) : (
                <form
                  className="space-y-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setFeedback(null);
                    const tScan = Math.max(0, parseInt(assignedScanning || '0', 10) || 0);
                    const tUpload = Math.max(0, parseInt(assignedUploading || '0', 10) || 0);
                    const tFwd = Math.max(0, parseInt(assignedForwarding || '0', 10) || 0);
                    const totalTarget = tScan + tUpload + tFwd;

                    const dScan = Math.max(0, parseInt(scannedFiles || '0', 10) || 0);
                    const dUpload = Math.max(0, parseInt(uploadedFiles || '0', 10) || 0);
                    const dFwd = Math.max(0, parseInt(forwardedFiles || '0', 10) || 0);

                    if (deoName.trim().length < 2) {
                      setFeedback({ type: 'err', msg: 'Enter the DEO name.' });
                      return;
                    }
                    if (!liveValidation.ok) {
                      setFeedback({
                        type: 'err',
                        msg:
                          liveValidation.message ||
                          'Scheduling conflict: simultaneous or invalid post-night shift.',
                      });
                      return;
                    }
                    if (totalTarget < 1) {
                      setFeedback({
                        type: 'err',
                        msg: 'Enter a target count (> 0) for at least one stage: Scanned, Uploaded, or Forwarded.',
                      });
                      return;
                    }

                    const activeDuties: DeoDutyType[] = Array.from(
                      new Set([
                        ...duties,
                        ...(tScan > 0 ? (['Scanning'] as DeoDutyType[]) : []),
                        ...(tUpload > 0 ? (['Uploading'] as DeoDutyType[]) : []),
                        ...(tFwd > 0 ? (['Forwarding'] as DeoDutyType[]) : []),
                      ])
                    );

                    setSaving(true);
                    try {
                      if (editingId) {
                        const res = await apiClient.updateDeoSchedule(token, editingId, {
                          scheduleDate,
                          deoName: deoName.trim(),
                          shift,
                          duties: activeDuties,
                          iasOfficer,
                          reportIasOfficer:
                            iasOfficer === 'combined' ? reportIasOfficer : undefined,
                          assignedFiles: totalTarget,
                          assignedScanning: tScan,
                          assignedUploading: tUpload,
                          assignedForwarding: tFwd,
                          scannedFiles: dScan,
                          uploadedFiles: dUpload,
                          forwardedFiles: dFwd,
                          status: editStatus,
                          workstation: workstation.trim(),
                          remarks: remarks.trim(),
                        });
                        await onDataChanged(res.snapshot);
                        const updatedName = deoName.trim();
                        resetForm();
                        setFeedback({
                          type: 'ok',
                          msg: `Updated schedule & live reports for ${updatedName} (Done — Scanned: ${dScan}, Uploaded: ${dUpload}, Forwarded: ${dFwd}).`,
                        });
                      } else {
                        const res = await apiClient.createDeoSchedule(token, {
                          scheduleDate,
                          deoName: deoName.trim(),
                          shift,
                          duties: activeDuties,
                          iasOfficer,
                          assignedFiles: totalTarget,
                          assignedScanning: tScan,
                          assignedUploading: tUpload,
                          assignedForwarding: tFwd,
                          workstation: workstation.trim(),
                          remarks: remarks.trim(),
                        });
                        await onDataChanged(res.snapshot);
                        const savedName = deoName.trim();
                        setDeoName(deoRoster[0]?.displayName ?? '');
                        setWorkstation('');
                        setRemarks('');
                        setFeedback({
                          type: 'ok',
                          msg: `Scheduled ${savedName} for ${shift} Shift (Targets — Scanned: ${tScan}, Uploaded: ${tUpload}, Forwarded: ${tFwd}).`,
                        });
                      }
                    } catch (err) {
                      setFeedback({
                        type: 'err',
                        msg: err instanceof Error ? err.message : 'Unable to save schedule.',
                      });
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Date
                      </label>
                      <input
                        type="date"
                        required
                        value={scheduleDate}
                        onChange={(e) => setScheduleDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Shift
                      </label>
                      <select
                        value={shift}
                        onChange={(e) => handleShiftSelectChange(e.target.value as ShiftName)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {SHIFTS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.id} ({s.window})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {shift === 'Day' && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-slate-500 font-medium">Day Duty Preset:</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDuties(['Uploading', 'Forwarding']);
                          setAssignedScanning('0');
                          setAssignedUploading('100');
                          setAssignedForwarding('100');
                        }}
                        className="px-2 py-1 font-semibold rounded border border-cyan-200 bg-cyan-50 text-cyan-900 hover:bg-cyan-100"
                      >
                        Upload &amp; Fwd (3/shift)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDuties(['Scanning']);
                          setAssignedScanning('100');
                          setAssignedUploading('0');
                          setAssignedForwarding('0');
                        }}
                        className="px-2 py-1 font-semibold rounded border border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100"
                      >
                        Scanning Only
                      </button>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      DEO Full Name
                    </label>
                    {deoRoster.length > 0 ? (
                      <select
                        required
                        value={deoName}
                        onChange={(e) => setDeoName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Select Registered DEO...</option>
                        {deoName &&
                          !deoRoster.some((d) => d.displayName === deoName) && (
                            <option value={deoName}>{deoName} (Existing Schedule)</option>
                          )}
                        {deoRoster.map((d) => {
                          const avail = rosterAvailabilityMap.get(d.displayName);
                          const statusSuffix =
                            avail && !avail.ok
                              ? avail.code === 'deo_paused'
                                ? ' [Paused — Not Deployed]'
                                : avail.code === 'female_day_only'
                                ? ' [Day Shift Only — Female]'
                                : avail.code === 'bdo_morning_only'
                                ? ' [Morning Shift Only — BDO]'
                                : avail.code === 'others_rest_shifts_only'
                                ? ' [Day/Eve/Night Only]'
                                : avail.code === 'night_next_day_skip'
                                ? ' [Skipped — Post-Night Rest]'
                                : ' [Conflict — Blocked]'
                              : '';
                          return (
                            <option key={d.id} value={d.displayName}>
                              {d.displayName} · {d.sex} · {d.office}
                              {statusSuffix}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={deoName}
                        onChange={(e) => setDeoName(e.target.value)}
                        placeholder="Add DEOs in User Management → DEO Roster"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    )}
                    {!liveValidation.ok && liveValidation.message && (
                      <div className="mt-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{liveValidation.message}</span>
                      </div>
                    )}
                    {liveValidation.ok && liveValidation.note && (
                      <div className="mt-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{liveValidation.note}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Separate Stage File Targets (Scanned · Uploaded · Forwarded)
                    </label>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <span className="block text-[11px] font-medium text-blue-700 mb-1">
                          Scanned Target{shift !== 'Day' ? ' (Day Only)' : ''}
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50000}
                          disabled={shift !== 'Day'}
                          value={shift !== 'Day' ? '0' : assignedScanning}
                          onChange={(e) => setAssignedScanning(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </div>
                      <div>
                        <span className="block text-[11px] font-medium text-cyan-700 mb-1">
                          Uploaded Target
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50000}
                          value={assignedUploading}
                          onChange={(e) => setAssignedUploading(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <span className="block text-[11px] font-medium text-amber-700 mb-1">
                          Forwarded Target
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50000}
                          value={assignedForwarding}
                          onChange={(e) => setAssignedForwarding(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>

                  {editingId && (
                    <div className="space-y-2.5 p-3 rounded-lg bg-blue-50/50 border border-blue-200">
                      <label className="block text-xs font-semibold text-slate-800">
                        Achieved Counts (Syncs Immediately with Live Reports)
                      </label>
                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <span className="block text-[11px] text-slate-600 mb-1">
                            Scanned Done
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={50000}
                            value={scannedFiles}
                            onChange={(e) => setScannedFiles(e.target.value)}
                            className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <span className="block text-[11px] text-slate-600 mb-1">
                            Uploaded Done
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={50000}
                            value={uploadedFiles}
                            onChange={(e) => setUploadedFiles(e.target.value)}
                            className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <span className="block text-[11px] text-slate-600 mb-1">
                            Forwarded Done
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={50000}
                            value={forwardedFiles}
                            onChange={(e) => setForwardedFiles(e.target.value)}
                            className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                      {iasOfficer === 'combined' && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Apply Count Difference to IAS Officer Report
                          </label>
                          <select
                            value={reportIasOfficer}
                            onChange={(e) => setReportIasOfficer(e.target.value as IasOfficerKey)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="suboor">Mohd Suboor Khan, IAS</option>
                            <option value="saksham">Saksham Bhatia, IAS</option>
                          </select>
                        </div>
                      )}
                      <p className="text-[11px] text-slate-600">
                        Any change here updates Analytics Overview, Daily Increment Report,
                        7-Stage Pipeline, and SITREP automatically.
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Duty Tags
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {DEO_DUTY_TYPES.map((duty) => {
                        const isScanBlocked = duty === 'Scanning' && shift !== 'Day';
                        const checked = !isScanBlocked && duties.includes(duty);
                        return (
                          <button
                            key={duty}
                            type="button"
                            disabled={isScanBlocked}
                            title={
                              isScanBlocked
                                ? 'Scanning is assigned in Day Shift only'
                                : undefined
                            }
                            onClick={() => toggleDuty(duty)}
                            className={`py-1.5 px-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                              checked
                                ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {duty}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        IAS Lot Scope
                      </label>
                      <select
                        value={iasOfficer}
                        onChange={(e) => setIasOfficer(e.target.value as LotOfficerKey)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="suboor">Mohd Suboor Khan, IAS</option>
                        <option value="saksham">Saksham Bhatia, IAS</option>
                        <option value="combined">Combined</option>
                      </select>
                    </div>
                    {editingId ? (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Schedule Status
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as DeoScheduleStatus)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="scheduled">Scheduled</option>
                          <option value="on_duty">On Duty</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Workstation (Opt.)
                        </label>
                        <input
                          type="text"
                          maxLength={60}
                          value={workstation}
                          onChange={(e) => setWorkstation(e.target.value)}
                          placeholder="e.g. Laptop-1"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    )}
                  </div>

                  {editingId && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Workstation / Scanner Desk (Opt.)
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={workstation}
                        onChange={(e) => setWorkstation(e.target.value)}
                        placeholder="e.g. Laptop-1 / Scanner-A"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Duty Instructions (Opt.)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="GP file range or SIB forwarding note..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={saving || !liveValidation.ok}
                      className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                      {saving
                        ? 'Saving...'
                        : editingId
                        ? 'Save Schedule Changes'
                        : 'Assign DEO Shift Duty'}
                    </button>
                    {editingId && (
                      <button
                        type="button"
                        onClick={resetForm}
                        className="py-2.5 px-3.5 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
                )}
              </>
            ) : (
              /* Unified DEO Scanning / Uploading Entry Panel */
              <>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    DEO Scanning & Uploading Entry
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Immediately updates the DEO shift schedule, live Analytics Overview, Daily
                    Increment Report, 7-Stage Pipeline, and SITREP.
                  </p>
                </div>

                {linkedSchedule && (
                  <div className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-xs text-blue-950">
                    <span className="truncate">
                      Linked shift: <strong>{linkedSchedule.deoName}</strong> ({linkedSchedule.scheduleDate} · {linkedSchedule.shift})
                    </span>
                    <button
                      type="button"
                      onClick={() => setLinkedScheduleId(null)}
                      className="text-blue-700 hover:text-blue-900 font-medium shrink-0"
                    >
                      Unlink
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEntryStage('scanning')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      entryStage === 'scanning'
                        ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-xs">
                      <ScanLine className="w-4 h-4 text-blue-700" />
                      1. Scanned
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">Updates Scanning</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEntryStage('uploading')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      entryStage === 'uploading'
                        ? 'border-cyan-700 bg-cyan-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-xs">
                      <FileUp className="w-4 h-4 text-cyan-700" />
                      2. Uploaded
                    </div>
                    <p className="text-[11px] text-cyan-800 mt-0.5">+ Auto Forwarded SIB</p>
                  </button>
                </div>

                <form
                  className="space-y-3.5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setFeedback(null);
                    const qty = parseInt(entryQty, 10);
                    if (!Number.isFinite(qty) || qty < 1) {
                      setFeedback({
                        type: 'err',
                        msg: 'Enter a valid number of files (at least 1).',
                      });
                      return;
                    }
                    const resolvedEntryDeoName =
                      deoRoster.length > 0 && !deoRoster.some((d) => d.displayName === entryDeoName)
                        ? deoRoster[0].displayName
                        : entryDeoName;
                    const operatorName = isDeoUser
                      ? activeDeoName
                      : resolvedEntryDeoName.trim();
                    const operatorShift = isDeoUser ? activeDeoShift : entryShift;

                    if (operatorName.length < 2) {
                      setFeedback({ type: 'err', msg: 'Enter the DEO operator name.' });
                      return;
                    }

                    setEntrySaving(true);
                    try {
                      const res = await apiClient.submitDeoEntry(token, {
                        logDate: entryDate,
                        iasOfficer: entryOfficer,
                        stage: entryStage,
                        filesProcessed: qty,
                        memoRef: entryMemo,
                        remarks: entryRemarks,
                        deoName: operatorName,
                        shift: operatorShift,
                        scheduleId: linkedScheduleId ?? undefined,
                      });
                      await onDataChanged(res.snapshot);
                      setEntryQty('');
                      setEntryMemo('');
                      setEntryRemarks('');
                      setFeedback({
                        type: 'ok',
                        msg: res.autoForwardedSib
                          ? `Logged +${qty.toLocaleString('en-IN')} Uploaded & Auto-Forwarded to SIB for ${operatorName} (${IAS_BASELINES[entryOfficer].shortName}). Schedule & all reports updated.`
                          : `Logged +${qty.toLocaleString('en-IN')} Scanned for ${operatorName} (${IAS_BASELINES[entryOfficer].shortName}). Schedule & all reports updated.`,
                      });
                    } catch (err) {
                      setFeedback({
                        type: 'err',
                        msg: err instanceof Error ? err.message : 'Unable to save DEO entry.',
                      });
                    } finally {
                      setEntrySaving(false);
                    }
                  }}
                >
                  {!isDeoUser && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          DEO Full Name
                        </label>
                        {deoRoster.length > 0 ? (
                          <select
                            required
                            value={
                              deoRoster.some((d) => d.displayName === entryDeoName)
                                ? entryDeoName
                                : deoRoster[0].displayName
                            }
                            onChange={(e) => setEntryDeoName(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                          >
                            {deoRoster.map((d) => (
                              <option key={d.id} value={d.displayName}>
                                {d.displayName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={entryDeoName}
                            onChange={(e) => setEntryDeoName(e.target.value)}
                            placeholder="Match scheduled DEO"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Shift
                        </label>
                        <select
                          value={entryShift}
                          onChange={(e) => setEntryShift(e.target.value as ShiftName)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {SHIFTS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.id}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                      <input
                        type="date"
                        required
                        value={entryDate}
                        onChange={(e) => setEntryDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        IAS Officer
                      </label>
                      <select
                        value={entryOfficer}
                        onChange={(e) => setEntryOfficer(e.target.value as IasOfficerKey)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="suboor">Mohd Suboor Khan, IAS</option>
                        <option value="saksham">Saksham Bhatia, IAS</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {entryStage === 'scanning' ? 'Scanned Count' : 'Uploaded Count'}
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={50000}
                        value={entryQty}
                        onChange={(e) => setEntryQty(e.target.value)}
                        placeholder="Files count"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Memo Ref (Opt.)
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={entryMemo}
                        onChange={(e) => setEntryMemo(e.target.value)}
                        placeholder="Optional ref"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Live Report Preview before submit */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                    <div className="font-semibold text-slate-900">
                      Live Report Impact · {IAS_BASELINES[entryOfficer].shortName}
                    </div>
                    {entryStage === 'scanning' ? (
                      <div className="flex items-center justify-between font-mono">
                        <span>Scanning Total:</span>
                        <span>
                          {currentOfficerScan.toLocaleString('en-IN')}
                          {parsedEntryQty > 0 && (
                            <span className="text-blue-700 font-bold">
                              {' '}
                              → {(currentOfficerScan + parsedEntryQty).toLocaleString('en-IN')}
                            </span>
                          )}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between font-mono">
                          <span>Uploading Total:</span>
                          <span>
                            {currentOfficerUpload.toLocaleString('en-IN')}
                            {parsedEntryQty > 0 && (
                              <span className="text-cyan-700 font-bold">
                                {' '}
                                → {(currentOfficerUpload + parsedEntryQty).toLocaleString('en-IN')}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="flex items-center justify-between font-mono">
                          <span>Forwarded to SIB (Auto):</span>
                          <span>
                            {currentOfficerSib.toLocaleString('en-IN')}
                            {parsedEntryQty > 0 && (
                              <span className="text-amber-700 font-bold">
                                {' '}
                                → {(currentOfficerSib + parsedEntryQty).toLocaleString('en-IN')}
                              </span>
                            )}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {entryStage === 'uploading' && (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center justify-between gap-2">
                      <span>Automatically adds identical count to Forwarded to SIB.</span>
                      {parsedEntryQty > 0 && (
                        <span className="font-mono font-bold text-amber-800 whitespace-nowrap inline-flex items-center gap-1">
                          +{parsedEntryQty.toLocaleString('en-IN')}
                          <ArrowRight className="w-3 h-3" />
                          Fwd
                        </span>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Remarks (Opt.)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={entryRemarks}
                      onChange={(e) => setEntryRemarks(e.target.value)}
                      placeholder="Workstation or batch note"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={entrySaving}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {entrySaving
                      ? 'Submitting...'
                      : entryStage === 'uploading'
                      ? 'Submit Uploaded & Auto-Forwarded'
                      : 'Submit Scanned Count'}
                  </button>
                </form>
              </>
            )}
          </div>
        )}

        {/* Right Column: Schedule Roster Table + Recent DEO Entries Audit */}
        <div
          className={`${showLeftPanel ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-6`}
        >
          {/* DEO Shift Duty Roster Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['all', 'Morning', 'Day', 'Evening', 'Night'] as const).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setShiftFilter(sh)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      shiftFilter === sh
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {sh === 'all' ? 'All Shifts' : sh}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
                {dateFilter && (
                  <button
                    type="button"
                    onClick={() => setDateFilter('')}
                    className="text-xs text-slate-500 hover:text-slate-800"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={() => {
                    const filename = exportDeoSchedulePdf({
                      schedules: filtered,
                      shiftFilter,
                      dateFilter,
                      generatedBy: session.deoName || session.displayName,
                    });
                    setFeedback({
                      type: 'ok',
                      msg: `DEO Shift Schedule PDF downloaded: ${filename}`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Download Schedule PDF
                </button>
              </div>
            </div>

            {/* Live 4-Shift Staffing Coverage Bar (3 Upload & Forwarding per shift + Day-Only Scanning) */}
            <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700">
                Shift Coverage (<span className="font-mono">{coverageDate}</span>):
              </span>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded border ${
                    liveCoverage.Morning.uploadFwd >= liveCoverage.Morning.targetUploadFwd
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  Morning: {liveCoverage.Morning.uploadFwd}/{liveCoverage.Morning.targetUploadFwd}{' '}
                  Up/Fwd
                </span>
                <span
                  className={`px-2 py-0.5 rounded border ${
                    liveCoverage.Day.uploadFwd >= liveCoverage.Day.targetUploadFwd
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  Day: {liveCoverage.Day.uploadFwd}/{liveCoverage.Day.targetUploadFwd} Up/Fwd ·{' '}
                  <strong className="text-blue-800">{liveCoverage.Day.scanning} Scan</strong>
                </span>
                <span
                  className={`px-2 py-0.5 rounded border ${
                    liveCoverage.Evening.uploadFwd >= liveCoverage.Evening.targetUploadFwd
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  Evening: {liveCoverage.Evening.uploadFwd}/{liveCoverage.Evening.targetUploadFwd}{' '}
                  Up/Fwd
                </span>
                <span
                  className={`px-2 py-0.5 rounded border ${
                    liveCoverage.Night.uploadFwd >= liveCoverage.Night.targetUploadFwd
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  Night: {liveCoverage.Night.uploadFwd}/{liveCoverage.Night.targetUploadFwd} Up/Fwd
                </span>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No DEO shift duties scheduled yet
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {canEdit
                    ? 'Assign DEOs to Morning, Day, Evening, or Night shifts with separate Scanned, Uploaded, and Forwarded targets.'
                    : 'Scheduled DEO shift assignments from Admin and BDMO will appear here.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 font-medium">
                      <th className="text-left py-3 px-4">Date & Shift</th>
                      <th className="text-left py-3 px-3">DEO & IAS Lot</th>
                      <th className="text-right py-3 px-3 text-blue-700">Scanned</th>
                      <th className="text-right py-3 px-3 text-cyan-700">Uploaded</th>
                      <th className="text-right py-3 px-3 text-amber-700">Forwarded</th>
                      <th className="text-left py-3 px-3">Status</th>
                      {showLeftPanel && <th className="text-right py-3 px-4">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filtered.map((item) => {
                      const stMeta = STATUS_STYLE[item.status];
                      const isBusy = busyId === item.id;
                      const isEditingRow = editingId === item.id || linkedScheduleId === item.id;
                      const scDone = item.scannedFiles ?? 0;
                      const scTgt = item.assignedScanning ?? 0;
                      const upDone = item.uploadedFiles ?? 0;
                      const upTgt = item.assignedUploading ?? 0;
                      const fwDone = item.forwardedFiles ?? 0;
                      const fwTgt = item.assignedForwarding ?? 0;

                      return (
                        <tr
                          key={item.id}
                          className={`align-top ${
                            isEditingRow ? 'bg-blue-50/60' : 'hover:bg-slate-50/60'
                          }`}
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono text-xs text-slate-900">
                              {item.scheduleDate}
                            </div>
                            <div className="text-xs font-medium text-slate-700 mt-0.5">
                              {item.shift} Shift
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {formatShiftDateWindow(item.shift, item.scheduleDate)}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-900 text-xs">
                              {item.deoName}
                            </div>
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              {formatOfficerName(item.iasOfficer)}
                              {item.workstation ? ` · ${item.workstation}` : ''}
                            </div>
                            {item.remarks && (
                              <div className="text-[11px] text-slate-500 mt-0.5 max-w-[180px]">
                                {item.remarks}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                            <span className="font-semibold text-blue-700">
                              {scDone.toLocaleString('en-IN')}
                            </span>
                            <span className="text-slate-400">
                              {' '}
                              / {scTgt.toLocaleString('en-IN')}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                            <span className="font-semibold text-cyan-800">
                              {upDone.toLocaleString('en-IN')}
                            </span>
                            <span className="text-slate-400">
                              {' '}
                              / {upTgt.toLocaleString('en-IN')}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                            <span className="font-semibold text-amber-700">
                              {fwDone.toLocaleString('en-IN')}
                            </span>
                            <span className="text-slate-400">
                              {' '}
                              / {fwTgt.toLocaleString('en-IN')}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-xs font-semibold whitespace-nowrap">
                            <span className={stMeta.tone}>{stMeta.label}</span>
                          </td>
                          {showLeftPanel && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {confirmDeleteId === item.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <span className="text-[11px] font-medium text-rose-700 mr-1">
                                    Delete duty?
                                  </span>
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => void handleDeleteDuty(item)}
                                    className="px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 rounded-md hover:bg-rose-700 disabled:opacity-50"
                                  >
                                    {deletingId === item.id ? 'Deleting...' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1 text-xs font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openEntryForSchedule(item)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-cyan-800 border border-cyan-200 rounded-md hover:bg-cyan-50 disabled:opacity-50"
                                  >
                                    <ScanLine className="w-3.5 h-3.5" />
                                    {isDeoUser ? 'Enter Count' : 'Log'}
                                  </button>
                                  {canEdit && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => {
                                          setShowAutoPlanner(false);
                                          startModify(item);
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#1E3A8A] border border-blue-200 rounded-md hover:bg-blue-50 disabled:opacity-50"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                        Modify
                                      </button>
                                      {item.status !== 'completed' && (
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={async () => {
                                            setBusyId(item.id);
                                            try {
                                              const res = await apiClient.updateDeoSchedule(
                                                token,
                                                item.id,
                                                {
                                                  status:
                                                    item.status === 'scheduled'
                                                      ? 'on_duty'
                                                      : 'completed',
                                                }
                                              );
                                              await onDataChanged(res.snapshot);
                                            } finally {
                                              setBusyId(null);
                                            }
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 rounded-md hover:bg-emerald-50 disabled:opacity-50"
                                        >
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          {item.status === 'scheduled' ? 'Start' : 'Done'}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setConfirmDeleteId(item.id)}
                                        title="Delete assigned duty"
                                        aria-label={`Delete duty for ${item.deoName}`}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-rose-700 border border-rose-200 rounded-md hover:bg-rose-50 disabled:opacity-50"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Delete
                                      </button>
                                    </>
                                  )}
                                </div>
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

          {/* Recent Scanning & Uploading Entries Log */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Recent DEO Scanning & Uploading Entries
                </h3>
                <p className="text-xs text-slate-500">
                  Every submitted entry below is reflected live in Analytics Overview, Daily
                  Increment Report, Pipeline, and SITREP.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                Latest {recentDeoLogs.length}
              </span>
            </div>

            {recentDeoLogs.length === 0 ? (
              <div className="py-8 px-6 text-center text-xs text-slate-500">
                No Scanning or Uploading entries recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                      <th className="text-left py-2.5 px-4">Date & Shift</th>
                      <th className="text-left py-2.5 px-3">DEO Operator</th>
                      <th className="text-left py-2.5 px-3">IAS Officer</th>
                      <th className="text-left py-2.5 px-3">Stage</th>
                      <th className="text-right py-2.5 px-4">Files</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {recentDeoLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono text-slate-700">
                          {log.logDate} · {log.shift}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          {log.deoName || log.createdByName}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          {IAS_BASELINES[log.iasOfficer].shortName}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`font-semibold ${
                              log.stage === 'scanning' ? 'text-blue-700' : 'text-cyan-700'
                            }`}
                          >
                            {log.stage === 'scanning' ? 'Scanning' : 'Uploading'}
                          </span>
                          {log.autoForwardedSib && (
                            <span className="ml-1.5 text-[11px] text-amber-700 font-medium">
                              (+ Auto Fwd SIB)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          +{log.filesProcessed.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
