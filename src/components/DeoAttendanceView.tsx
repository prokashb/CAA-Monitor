import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileDown,
  LogIn,
  LogOut,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import {
  SHIFTS,
  formatExactTimestamp,
  formatShiftDateWindow,
  getTodayIsoDate,
  type AuthSession,
  type DeoAttendanceRecord,
  type ShiftName,
} from '../types/caa';
import { apiClient } from '../lib/apiClient';
import { exportDeoAttendancePdf } from '../lib/deoAttendancePdf';

interface DeoAttendanceViewProps {
  token: string;
  session: AuthSession;
  isAdmin: boolean;
  isDeo: boolean;
  deoAttendance: DeoAttendanceRecord[];
  onDataChanged: () => Promise<void>;
}

export function DeoAttendanceView({
  token,
  session,
  isAdmin,
  isDeo,
  deoAttendance,
  onDataChanged,
}: DeoAttendanceViewProps) {
  const today = getTodayIsoDate();
  const [nowClock, setNowClock] = useState(() => new Date());
  const [workstation, setWorkstation] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyOutId, setBusyOutId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'all' | ShiftName>('all');
  const [dateFilter, setDateFilter] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const currentDeoName = (session.deoName || session.displayName).trim();
  const currentShift: ShiftName = session.deoShift || 'Morning';

  const myActiveTodayRecord = useMemo(() => {
    if (!isDeo) return null;
    const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
    const target = norm(currentDeoName);
    return (
      deoAttendance.find(
        (rec) =>
          rec.attendanceDate === today &&
          rec.shift === currentShift &&
          norm(rec.deoName) === target
      ) ?? null
    );
  }, [deoAttendance, isDeo, today, currentShift, currentDeoName]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deoAttendance.filter((rec) => {
      if (shiftFilter !== 'all' && rec.shift !== shiftFilter) return false;
      if (dateFilter && rec.attendanceDate !== dateFilter) return false;
      if (!q) return true;
      return (
        rec.deoName.toLowerCase().includes(q) ||
        (rec.workstation || '').toLowerCase().includes(q) ||
        (rec.remarks || '').toLowerCase().includes(q)
      );
    });
  }, [deoAttendance, shiftFilter, dateFilter, searchQuery]);

  const presentTodayCount = useMemo(
    () => deoAttendance.filter((r) => r.attendanceDate === today).length,
    [deoAttendance, today]
  );
  const onDutyCount = useMemo(
    () => filtered.filter((r) => r.status === 'Present').length,
    [filtered]
  );
  const checkedOutCount = useMemo(
    () => filtered.filter((r) => r.status === 'Checked Out').length,
    [filtered]
  );
  const uniqueDeosCount = useMemo(
    () => new Set(filtered.map((r) => r.deoName.trim().toLowerCase())).size,
    [filtered]
  );

  const shiftBreakdown = useMemo(
    () => ({
      Morning: filtered.filter((r) => r.shift === 'Morning').length,
      Day: filtered.filter((r) => r.shift === 'Day').length,
      Evening: filtered.filter((r) => r.shift === 'Evening').length,
      Night: filtered.filter((r) => r.shift === 'Night').length,
    }),
    [filtered]
  );

  const handleMarkCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await apiClient.markDeoAttendanceCheckIn(token, {
        attendanceDate: today,
        deoAccountId: session.accountId,
        deoName: currentDeoName,
        shift: currentShift,
        workstation: workstation.trim(),
        remarks: remarks.trim(),
      });
      await onDataChanged();
      setWorkstation('');
      setRemarks('');
      setFeedback({
        type: 'ok',
        msg: `Attendance marked for ${res.attendance.deoName} (${res.attendance.shift} Shift) at ${formatExactTimestamp(res.attendance.checkInAtIso)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to mark DEO attendance.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkCheckOut = async (rec: DeoAttendanceRecord) => {
    setFeedback(null);
    setBusyOutId(rec.id);
    try {
      const res = await apiClient.markDeoAttendanceCheckOut(token, rec.id);
      await onDataChanged();
      setFeedback({
        type: 'ok',
        msg: `Shift check-out recorded for ${res.attendance.deoName} at ${formatExactTimestamp(res.attendance.checkOutAtIso)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to record shift check-out.',
      });
    } finally {
      setBusyOutId(null);
    }
  };

  const canCheckOutRow = (rec: DeoAttendanceRecord): boolean => {
    if (rec.status === 'Checked Out') return false;
    if (isAdmin) return true;
    if (!isDeo) return false;
    const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
    return rec.deoAccountId === session.accountId || norm(rec.deoName) === norm(currentDeoName);
  };

  return (
    <div className="space-y-6">
      {/* 4-Card Executive Attendance KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Attendance Logs (Filtered)</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {filtered.length.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            M: {shiftBreakdown.Morning} · Day: {shiftBreakdown.Day} · Eve: {shiftBreakdown.Evening}{' '}
            · Night: {shiftBreakdown.Night}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-emerald-700">Marked Today ({today})</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {presentTodayCount.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {onDutyCount.toLocaleString('en-IN')} currently on duty in view
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-blue-700">Shift Completed (Checked Out)</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {checkedOutCount.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Both check-in and check-out stamped</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-amber-700">Unique DEOs Marked</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {uniqueDeosCount.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Permanent server-verified timestamps</p>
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
        {/* Left Panel: DEO Attendance Marking Card (shown for DEO Login) */}
        {isDeo && (
          <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 h-fit space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#1E3A8A]" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Mark My Shift Attendance
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Attendance is permanently recorded with an official server timestamp.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">DEO Full Name</span>
                <span className="font-semibold text-slate-900">{currentDeoName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Duty Shift</span>
                <span className="font-semibold text-[#1E3A8A]">{currentShift} Shift</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Shift Timing</span>
                <span className="text-right font-mono text-[11px] text-slate-700">
                  {formatShiftDateWindow(currentShift, today)}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <span className="text-slate-500 inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Live Clock
                </span>
                <span className="font-mono font-semibold text-slate-900">
                  {nowClock.toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: true,
                  })}
                </span>
              </div>
            </div>

            {myActiveTodayRecord ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Attendance Marked ({myActiveTodayRecord.status})
                </div>
                <div className="space-y-1.5 text-xs text-emerald-950">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-emerald-800">Check-In Timestamp:</span>
                    <span className="font-mono font-semibold">
                      {formatExactTimestamp(myActiveTodayRecord.checkInAtIso)}
                    </span>
                  </div>
                  {myActiveTodayRecord.checkOutAtIso && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-emerald-800">Check-Out Timestamp:</span>
                      <span className="font-mono font-semibold">
                        {formatExactTimestamp(myActiveTodayRecord.checkOutAtIso)}
                      </span>
                    </div>
                  )}
                </div>

                {myActiveTodayRecord.status === 'Present' && (
                  <button
                    type="button"
                    disabled={busyOutId === myActiveTodayRecord.id}
                    onClick={() => void handleMarkCheckOut(myActiveTodayRecord)}
                    className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-slate-800 rounded-lg hover:bg-slate-900 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <LogOut className="w-4 h-4" />
                    {busyOutId === myActiveTodayRecord.id
                      ? 'Recording Check-Out...'
                      : 'Mark Shift Check-Out'}
                  </button>
                )}
              </div>
            ) : (
              <form className="space-y-4" onSubmit={handleMarkCheckIn}>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Workstation / Desk (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={workstation}
                    onChange={(e) => setWorkstation(e.target.value)}
                    placeholder="e.g., Scanner PC-02 / Room 4"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Remarks (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Shift reporting note"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  {submitting ? 'Marking Attendance...' : 'Mark Present (Check In Now)'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Right Panel: Timestamped Attendance Register */}
        <div
          className={`${
            isDeo ? 'xl:col-span-8' : 'xl:col-span-12'
          } bg-white border border-slate-200 rounded-xl overflow-hidden`}
        >
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[190px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search DEO name or desk..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['all', ...SHIFTS.map((s) => s.id)] as const).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setShiftFilter(sh)}
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      shiftFilter === sh
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {sh === 'all' ? 'All' : sh}
                  </button>
                ))}
              </div>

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

              {/* PDF Generation strictly in Admin Login */}
              {isAdmin && (
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={() => {
                    const filename = exportDeoAttendancePdf({
                      records: filtered,
                      shiftFilter,
                      dateFilter,
                      searchFilter: searchQuery.trim(),
                      generatedBy: session.displayName,
                    });
                    setFeedback({
                      type: 'ok',
                      msg: `DEO Attendance Register PDF downloaded: ${filename}`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Download Attendance PDF
                </button>
              )}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-medium text-slate-700">
                No DEO attendance records found
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {isDeo
                  ? 'Use the "Mark Present (Check In Now)" button on the left to record your shift attendance with an exact timestamp.'
                  : 'Timestamped attendance marked by DEOs upon login will appear here automatically in real time.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="text-left py-2.5 px-4">Date</th>
                    <th className="text-left py-2.5 px-3">DEO Full Name</th>
                    <th className="text-left py-2.5 px-3">Shift & Timing</th>
                    <th className="text-left py-2.5 px-3 text-emerald-700">Check-In Timestamp</th>
                    <th className="text-left py-2.5 px-3 text-blue-700">Check-Out Timestamp</th>
                    <th className="text-left py-2.5 px-3">Status</th>
                    <th className="text-left py-2.5 px-4">Workstation / Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filtered.map((rec) => {
                    const showCheckout = canCheckOutRow(rec);
                    const isOutBusy = busyOutId === rec.id;
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/60 align-top">
                        <td className="py-3 px-4 font-mono text-slate-900 whitespace-nowrap">
                          {rec.attendanceDate}
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {rec.deoName}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-slate-800">{rec.shift} Shift</div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {formatShiftDateWindow(rec.shift, rec.attendanceDate)}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono font-semibold text-emerald-800 whitespace-nowrap">
                          {formatExactTimestamp(rec.checkInAtIso)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {rec.checkOutAtIso ? (
                            <span className="font-mono font-medium text-blue-800">
                              {formatExactTimestamp(rec.checkOutAtIso)}
                            </span>
                          ) : showCheckout ? (
                            <button
                              type="button"
                              disabled={isOutBusy}
                              onClick={() => void handleMarkCheckOut(rec)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 disabled:opacity-50"
                            >
                              <LogOut className="w-3 h-3" />
                              {isOutBusy ? 'Saving...' : 'Check Out'}
                            </button>
                          ) : (
                            <span className="text-slate-400">On Duty</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              rec.status === 'Present' ? 'text-emerald-700' : 'text-blue-700'
                            }`}
                          >
                            {rec.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-[200px]">
                          {[rec.workstation, rec.remarks].filter(Boolean).join(' · ') || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
