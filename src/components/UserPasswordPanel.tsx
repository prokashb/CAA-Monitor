import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  Lock,
  PauseCircle,
  Pencil,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  DEO_OFFICE_OPTIONS,
  DEO_SEX_OPTIONS,
  MENU_TAB_CATALOG,
  STAKEHOLDER_UNITS,
  UNIT_DESCRIPTIONS,
  getFilenameDateTimeStamp,
  type AccessLevel,
  type DeoOfficeType,
  type DeoRosterEntry,
  type DeoSex,
  type DeskSnapshotPayload,
  type NavTabId,
  type PortalUrlConfig,
  type StakeholderUnit,
} from '../types/caa';
import { apiClient } from '../lib/apiClient';
import { formatDeoEligibilityLabel } from '../lib/deoScheduleRules';
import {
  approveMemberRequest,
  rejectMemberRequest,
  updateDeskMember,
  type DeskMemberRecord,
  type MemberRequestRecord,
} from '../lib/firestoreStore';

interface UserPasswordPanelProps {
  token: string;
  isAdmin: boolean;
  currentUid: string;
  activeUnit: StakeholderUnit;
  setActiveUnit: (unit: StakeholderUnit) => void;
  portalUrl: PortalUrlConfig | null;
  hiddenNavTabs: NavTabId[];
  deoRoster: DeoRosterEntry[];
  members: DeskMemberRecord[];
  memberRequests: MemberRequestRecord[];
  onMenuVisibilityChanged: (snapshot?: DeskSnapshotPayload) => void;
  onPortalUrlChanged: (next: PortalUrlConfig) => void;
  onDataChanged: () => void;
}

const ACCESS_LABEL: Record<AccessLevel, { text: string; tone: string }> = {
  admin: { text: 'Super Admin · Full Governance', tone: 'text-indigo-800' },
  full: { text: 'Operational Editor · Data Entry', tone: 'text-blue-700' },
  view: { text: 'View Only · Reports & Charts', tone: 'text-slate-700' },
  deo: { text: 'DEO Entry · Scan, Upload & Attendance', tone: 'text-teal-700' },
};

export function UserPasswordPanel({
  token,
  isAdmin,
  currentUid,
  activeUnit,
  setActiveUnit,
  portalUrl,
  hiddenNavTabs,
  deoRoster,
  members,
  memberRequests,
  onMenuVisibilityChanged,
  onPortalUrlChanged,
  onDataChanged,
}: UserPasswordPanelProps) {
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Pending Access Request approval selections (keyed by uid)
  const [approvalRole, setApprovalRole] = useState<Record<string, AccessLevel>>({});
  const [approvalUnit, setApprovalUnit] = useState<Record<string, StakeholderUnit>>({});
  const [approvalDeoName, setApprovalDeoName] = useState<Record<string, string>>({});
  const [requestBusyUid, setRequestBusyUid] = useState<string | null>(null);

  // Member inline editor state
  const [editingMember, setEditingMember] = useState<DeskMemberRecord | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editAccessLevel, setEditAccessLevel] = useState<AccessLevel>('view');
  const [editUnit, setEditUnit] = useState<StakeholderUnit>('BDO Desk');
  const [editDeoName, setEditDeoName] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'revoked'>('active');
  const [savingMember, setSavingMember] = useState(false);

  // DEO Roster creation & edit state
  const [deoFullName, setDeoFullName] = useState('');
  const [deoRoleTitle, setDeoRoleTitle] = useState('Data Entry Operator');
  const [deoSex, setDeoSex] = useState<DeoSex>('Male');
  const [deoOffice, setDeoOffice] = useState<DeoOfficeType>('BSK');
  const [deoIsActive, setDeoIsActive] = useState<boolean>(true);
  const [deoNotes, setDeoNotes] = useState('');
  const [addingDeo, setAddingDeo] = useState(false);
  const [editingDeoId, setEditingDeoId] = useState<string | null>(null);
  const [editDeoTitle, setEditDeoTitle] = useState('');
  const [editDeoRole, setEditDeoRole] = useState('');
  const [editDeoSex, setEditDeoSex] = useState<DeoSex>('Male');
  const [editDeoOffice, setEditDeoOffice] = useState<DeoOfficeType>('BSK');
  const [editDeoIsActive, setEditDeoIsActive] = useState<boolean>(true);
  const [editDeoNotes, setEditDeoNotes] = useState('');
  const [deoBusyId, setDeoBusyId] = useState<string | null>(null);

  // Menu visibility, Backup & Portal URL controls
  const [menuVisBusy, setMenuVisBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [customUrlSlug, setCustomUrlSlug] = useState('');
  const [resettingUrl, setResettingUrl] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const pendingRequests = memberRequests.filter((r) => r.status === 'pending');

  const activeFullUrl =
    typeof window !== 'undefined' && portalUrl?.activePath
      ? `${window.location.origin}${portalUrl.activePath}/`
      : '';

  const handleApproveRequest = async (req: MemberRequestRecord) => {
    setFeedback(null);
    setRequestBusyUid(req.uid);
    const chosenAccess = approvalRole[req.uid] ?? req.requestedAccessLevel;
    const chosenUnit = approvalUnit[req.uid] ?? req.requestedUnit;
    const chosenDeoName =
      chosenAccess === 'deo' ? (approvalDeoName[req.uid] ?? req.displayName).trim() : '';
    try {
      await approveMemberRequest(req, {
        accessLevel: chosenAccess,
        unit: chosenUnit,
        deoName: chosenDeoName,
      });
      setFeedback({
        type: 'ok',
        msg: `Approved ${req.displayName} (${ACCESS_LABEL[chosenAccess].text}). Their portal access is now live.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to approve access request.',
      });
    } finally {
      setRequestBusyUid(null);
    }
  };

  const handleRejectRequest = async (req: MemberRequestRecord) => {
    setFeedback(null);
    setRequestBusyUid(req.uid);
    try {
      await rejectMemberRequest(req.uid);
      setFeedback({
        type: 'ok',
        msg: `Declined access request from ${req.displayName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to decline access request.',
      });
    } finally {
      setRequestBusyUid(null);
    }
  };

  const openMemberEditor = (member: DeskMemberRecord) => {
    setEditingMember(member);
    setEditDisplayName(member.displayName);
    setEditDesignation(member.designation);
    setEditAccessLevel(member.accessLevel);
    setEditUnit(member.unit);
    setEditDeoName(member.deoName || member.displayName);
    setEditStatus(member.status);
    setFeedback(null);
  };

  const handleSaveMemberEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setFeedback(null);
    if (editDisplayName.trim().length < 2) {
      setFeedback({ type: 'err', msg: 'Full name must be at least 2 characters.' });
      return;
    }
    setSavingMember(true);
    try {
      const isSelf = editingMember.uid === currentUid;
      await updateDeskMember(editingMember.uid, {
        displayName: editDisplayName.trim(),
        designation: editDesignation.trim() || 'Stakeholder Officer',
        unit: editUnit,
        accessLevel: isSelf ? editingMember.accessLevel : editAccessLevel,
        deoName: editAccessLevel === 'deo' ? editDeoName.trim() || editDisplayName.trim() : '',
        status: isSelf ? 'active' : editStatus,
      });
      setEditingMember(null);
      setFeedback({
        type: 'ok',
        msg: `Updated access profile for ${editDisplayName.trim()}. Changes sync immediately across all active sessions.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update member profile.',
      });
    } finally {
      setSavingMember(false);
    }
  };

  const handleAddDeoProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (deoFullName.trim().length < 2) {
      setFeedback({ type: 'err', msg: 'Enter the DEO Full Name (at least 2 characters).' });
      return;
    }
    setAddingDeo(true);
    try {
      await apiClient.createDeoRoster(token, {
        displayName: deoFullName.trim(),
        roleTitle: deoRoleTitle.trim() || 'Data Entry Operator',
        sex: deoSex,
        office: deoOffice,
        isActive: deoIsActive,
        notes: deoNotes.trim(),
      });
      const addedName = deoFullName.trim();
      setDeoFullName('');
      setDeoRoleTitle('Data Entry Operator');
      setDeoSex('Male');
      setDeoOffice('BSK');
      setDeoIsActive(true);
      setDeoNotes('');
      setFeedback({
        type: 'ok',
        msg: `Added DEO "${addedName}" (${deoSex} · ${deoOffice} · ${deoIsActive ? 'Active' : 'Paused'}) to the live roster.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to add DEO to roster.',
      });
    } finally {
      setAddingDeo(false);
    }
  };

  const startEditDeo = (deo: DeoRosterEntry) => {
    setEditingDeoId(deo.id);
    setEditDeoTitle(deo.displayName);
    setEditDeoRole(deo.roleTitle);
    setEditDeoSex(deo.sex || 'Male');
    setEditDeoOffice(deo.office || 'BSK');
    setEditDeoIsActive(deo.isActive !== false);
    setEditDeoNotes(deo.notes || '');
    setFeedback(null);
  };

  const handleSaveDeoEdit = async (id: string) => {
    if (editDeoTitle.trim().length < 2) {
      setFeedback({ type: 'err', msg: 'DEO name must be at least 2 characters.' });
      return;
    }
    setDeoBusyId(id);
    setFeedback(null);
    try {
      await apiClient.updateDeoRoster(token, id, {
        displayName: editDeoTitle.trim(),
        roleTitle: editDeoRole.trim() || 'Data Entry Operator',
        sex: editDeoSex,
        office: editDeoOffice,
        isActive: editDeoIsActive,
        notes: editDeoNotes.trim(),
      });
      setEditingDeoId(null);
      setFeedback({
        type: 'ok',
        msg: `Updated DEO profile "${editDeoTitle.trim()}" (${editDeoSex} · ${editDeoOffice} · ${editDeoIsActive ? 'Active' : 'Paused'}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update DEO profile.',
      });
    } finally {
      setDeoBusyId(null);
    }
  };

  const handleToggleDeoActive = async (deo: DeoRosterEntry) => {
    const nextActive = deo.isActive === false;
    setDeoBusyId(deo.id);
    setFeedback(null);
    try {
      await apiClient.updateDeoRoster(token, deo.id, { isActive: nextActive });
      setFeedback({
        type: 'ok',
        msg: nextActive
          ? `${deo.displayName} is now Active and eligible for shift deployment.`
          : `${deo.displayName} has been Paused and will not be deployed to any shift.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update DEO status.',
      });
    } finally {
      setDeoBusyId(null);
    }
  };

  const handleDeleteDeo = async (deo: DeoRosterEntry) => {
    setDeoBusyId(deo.id);
    setFeedback(null);
    try {
      await apiClient.deleteDeoRoster(token, deo.id);
      setFeedback({
        type: 'ok',
        msg: `Removed "${deo.displayName}" from the active DEO dropdown roster. Historical shift & attendance logs remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to remove DEO from roster.',
      });
    } finally {
      setDeoBusyId(null);
    }
  };

  const handleToggleMenuTab = async (tabId: NavTabId, tabLabel: string) => {
    if (tabId === 'users') return;
    setFeedback(null);
    setMenuVisBusy(true);
    const isCurrentlyHidden = hiddenNavTabs.includes(tabId);
    const nextHidden = isCurrentlyHidden
      ? hiddenNavTabs.filter((id) => id !== tabId)
      : [...hiddenNavTabs, tabId];
    try {
      const res = await apiClient.updateMenuVisibility(token, nextHidden);
      onMenuVisibilityChanged(res.snapshot);
      setFeedback({
        type: 'ok',
        msg: isCurrentlyHidden
          ? `Menu tab "${tabLabel}" is now visible in the sidebar.`
          : `Menu tab "${tabLabel}" has been hidden from the sidebar.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update menu tab visibility.',
      });
    } finally {
      setMenuVisBusy(false);
    }
  };

  const handleShowAllMenuTabs = async () => {
    if (hiddenNavTabs.length === 0) return;
    setFeedback(null);
    setMenuVisBusy(true);
    try {
      const res = await apiClient.updateMenuVisibility(token, []);
      onMenuVisibilityChanged(res.snapshot);
      setFeedback({ type: 'ok', msg: 'All sidebar menu tabs are now visible.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to restore menu tabs.',
      });
    } finally {
      setMenuVisBusy(false);
    }
  };

  const handleDownloadBackup = async () => {
    setFeedback(null);
    setBackupBusy(true);
    try {
      const data = await apiClient.downloadBackup(token);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const filename = `CAA Hearing Monitoring Backup-${getFilenameDateTimeStamp()}.json`;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setFeedback({ type: 'ok', msg: `Full cloud database backup downloaded: ${filename}` });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to export database backup.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      await apiClient.restoreBackup(token, parsed);
      onDataChanged();
      setFeedback({
        type: 'ok',
        msg: 'Backup permanently restored into the cloud database and reconciled live across all tabs, reports, and users.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to restore backup file.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCopyActiveUrl = async () => {
    if (!activeFullUrl) return;
    try {
      await navigator.clipboard.writeText(activeFullUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setFeedback({ type: 'err', msg: 'Copy failed — please copy the active URL manually.' });
    }
  };

  const handleResetPortalUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setResettingUrl(true);
    try {
      const res = await apiClient.resetPortalUrl(token, customUrlSlug.trim() || undefined);
      setCustomUrlSlug('');
      setFeedback({
        type: 'ok',
        msg: `Portal URL updated to ${res.portalUrl.activePath}/. Previous paths are retained in history.`,
      });
      onPortalUrlChanged(res.portalUrl);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to update portal URL.',
      });
    } finally {
      setResettingUrl(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">Admin Access Required</h2>
        <p className="text-xs text-slate-500">
          User permissions, DEO roster, menu visibility, and database backup controls can only be
          managed by an authorized Portal Administrator.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.msg}</span>
          <button type="button" onClick={() => setFeedback(null)} className="shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Cloud Database Backup & One-Click Restore (Prominent for Seamless Continuity) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-2.5 max-w-2xl">
          <Database className="w-4 h-4 text-[#1E3A8A] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Cloud Database Backup &amp; One-Click Restore
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              All operational tables are saved automatically in the live cloud database across
              browser refreshes and multi-user sessions. Upload your latest saved JSON backup once
              to populate all historical records permanently, or download a snapshot archive anytime.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={backupBusy}
            onClick={() => void handleDownloadBackup()}
            className="px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download Backup JSON
          </button>
          <label className="px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            {backupBusy ? 'Restoring to Cloud...' : 'Restore Backup JSON'}
            <input
              type="file"
              accept="application/json,.json"
              disabled={backupBusy}
              onChange={(e) => void handleRestoreBackupFile(e)}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* 2. Pending Officer / DEO Access Requests */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-amber-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Pending Google Access Requests ({pendingRequests.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Officers and DEOs who sign in with Google appear here until approved. Assign their
                exact role, unit, and DEO name before approving.
              </p>
            </div>
          </div>
          {pendingRequests.length > 0 && (
            <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
              {pendingRequests.length} awaiting review
            </span>
          )}
        </div>

        {pendingRequests.length === 0 ? (
          <div className="px-6 py-7 text-center text-xs text-slate-500">
            No pending access requests. New officers or DEOs signing in with Google will appear here
            automatically.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingRequests.map((req) => {
              const selectedAccess = approvalRole[req.uid] ?? req.requestedAccessLevel;
              const selectedUnit = approvalUnit[req.uid] ?? req.requestedUnit;
              const selectedDeo = approvalDeoName[req.uid] ?? req.displayName;
              const isBusy = requestBusyUid === req.uid;

              return (
                <div key={req.uid} className="p-5 space-y-3 bg-amber-50/20">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{req.displayName}</div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {req.designation} · <span className="font-mono">{req.email}</span>
                      </div>
                      {req.note && (
                        <div className="text-xs text-slate-500 mt-1">Note: {req.note}</div>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 font-mono">
                      Requested: {req.requestedAccessLevel.toUpperCase()} · {req.requestedUnit}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Assign Access Level
                      </label>
                      <select
                        value={selectedAccess}
                        onChange={(e) =>
                          setApprovalRole((prev) => ({
                            ...prev,
                            [req.uid]: e.target.value as AccessLevel,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                      >
                        <option value="view">View Only · Reports &amp; Charts</option>
                        <option value="deo">DEO Entry · Scan, Upload &amp; Attendance</option>
                        <option value="full">Operational Editor · Full Data Entry</option>
                        <option value="admin">Super Admin · Governance</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Assign Stakeholder Unit
                      </label>
                      <select
                        value={selectedUnit}
                        onChange={(e) =>
                          setApprovalUnit((prev) => ({
                            ...prev,
                            [req.uid]: e.target.value as StakeholderUnit,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                      >
                        {STAKEHOLDER_UNITS.map((unit) => (
                          <option key={unit} value={unit}>
                            {unit}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      {selectedAccess === 'deo' ? (
                        <>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Official DEO Name (for Attendance &amp; Schedule)
                          </label>
                          <input
                            type="text"
                            value={selectedDeo}
                            onChange={(e) =>
                              setApprovalDeoName((prev) => ({
                                ...prev,
                                [req.uid]: e.target.value,
                              }))
                            }
                            placeholder="DEO Full Name"
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                          />
                        </>
                      ) : (
                        <div className="text-[11px] text-slate-400 pb-2">
                          Immediate live activation on approval
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRejectRequest(req)}
                        className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApproveRequest(req)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        {isBusy ? 'Saving...' : 'Approve Access'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Edit Member Modal/Panel */}
      {editingMember && (
        <div className="bg-white border-2 border-[#1E3A8A] rounded-xl p-6 space-y-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <Pencil className="w-4 h-4 text-[#1E3A8A]" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Edit Authorized Member — {editingMember.displayName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Adjust display name, designation, access level, unit, DEO binding, or active
                  status. Changes take effect instantaneously.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditingMember(null)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>

          <form onSubmit={handleSaveMemberEdit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Designation / Role Title
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editDesignation}
                  onChange={(e) => setEditDesignation(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Access Level
                </label>
                {editingMember.uid === currentUid ? (
                  <input
                    type="text"
                    disabled
                    value="Super Admin · Current Session (Locked)"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-600 font-medium"
                  />
                ) : (
                  <select
                    value={editAccessLevel}
                    onChange={(e) => setEditAccessLevel(e.target.value as AccessLevel)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                  >
                    <option value="view">View Only · Reports &amp; Charts</option>
                    <option value="deo">DEO Entry · Scan, Upload &amp; Attendance</option>
                    <option value="full">Operational Editor · Data Entry</option>
                    <option value="admin">Super Admin · Governance</option>
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Stakeholder Unit
                </label>
                <select
                  value={editUnit}
                  onChange={(e) => setEditUnit(e.target.value as StakeholderUnit)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                >
                  {STAKEHOLDER_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              {editAccessLevel === 'deo' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Linked DEO Full Name (for Attendance &amp; Shift Logs)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={editDeoName}
                    onChange={(e) => setEditDeoName(e.target.value)}
                    placeholder="e.g. Asit Kumar Saha"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
              ) : (
                <div className="text-xs text-slate-500 flex items-center">
                  All changes sync to this user&apos;s live session without requiring re-login.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Account Status
                </label>
                {editingMember.uid === currentUid ? (
                  <div className="text-xs font-medium text-indigo-800 py-2">
                    Your active Super Admin session cannot be revoked.
                  </div>
                ) : (
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as 'active' | 'revoked')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
                  >
                    <option value="active">Active (Authorized Portal Access)</option>
                    <option value="revoked">Revoked (Access Blocked)</option>
                  </select>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMember}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                {savingMember ? 'Saving...' : 'Save Member Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4. Authorized Portal Members Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-[#1E3A8A]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Authorized Portal Members ({members.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every authorized officer and DEO shares the exact same live reconciled database.
                Role changes or revocations apply immediately.
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            Google Verified RBAC
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 font-medium">
                <th className="text-left py-3 px-6">Officer / DEO Profile</th>
                <th className="text-left py-3 px-4">Access Level &amp; Unit</th>
                <th className="text-left py-3 px-4">Status</th>
                <th className="text-right py-3 px-6">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {members.map((m) => {
                const accessMeta = ACCESS_LABEL[m.accessLevel] ?? ACCESS_LABEL.view;
                return (
                  <tr
                    key={m.uid}
                    className={`hover:bg-slate-50/50 ${m.status === 'revoked' ? 'opacity-60' : ''}`}
                  >
                    <td className="py-3.5 px-6">
                      <div className="font-semibold text-slate-900">
                        {m.displayName}
                        {m.uid === currentUid && (
                          <span className="ml-2 text-[11px] font-medium text-indigo-700">
                            (You)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {m.designation}
                        {m.accessLevel === 'deo' && m.deoName ? ` · DEO: ${m.deoName}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className={`font-semibold ${accessMeta.tone}`}>{accessMeta.text}</div>
                      <div className="text-slate-500 mt-0.5">{m.unit}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {m.status === 'active' ? (
                        <span className="font-semibold text-emerald-700">Active</span>
                      ) : (
                        <span className="font-semibold text-red-700">Revoked</span>
                      )}
                      {m.approvedBy && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Approved by {m.approvedBy}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => openMemberEditor(m)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit Role
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. DEO Roster Directory (Feeds DEO Shift Schedule & Attendance Dropdowns) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-[#1E3A8A]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                DEO Roster Directory ({deoRoster.filter((d) => d.isActive !== false).length} Active
                {deoRoster.some((d) => d.isActive === false)
                  ? ` · ${deoRoster.filter((d) => d.isActive === false).length} Paused`
                  : ''}
                )
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure <strong>Sex</strong> (Female = Day Shift only), <strong>Office</strong>{' '}
                (BDO Office = Morning Shift only; BSK/VLE = Day/Evening/Night), and{' '}
                <strong>Active / Paused</strong> deployment status. Paused DEOs are never deployed.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleAddDeoProfile} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">DEO Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={deoFullName}
              onChange={(e) => setDeoFullName(e.target.value)}
              placeholder="e.g. Asit Kumar Saha"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Sex</label>
            <select
              value={deoSex}
              onChange={(e) => setDeoSex(e.target.value as DeoSex)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
            >
              {DEO_SEX_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Office</label>
            <select
              value={deoOffice}
              onChange={(e) => setDeoOffice(e.target.value as DeoOfficeType)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
            >
              {DEO_OFFICE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Status</label>
            <select
              value={deoIsActive ? 'active' : 'paused'}
              onChange={(e) => setDeoIsActive(e.target.value === 'active')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
            >
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={addingDeo}
            className="py-2 px-4 text-sm font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            {addingDeo ? 'Adding...' : 'Add DEO'}
          </button>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Designation / Desk
            </label>
            <input
              type="text"
              maxLength={80}
              value={deoRoleTitle}
              onChange={(e) => setDeoRoleTitle(e.target.value)}
              placeholder="Data Entry Operator"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Workstation / Notes (Opt.)
            </label>
            <input
              type="text"
              maxLength={240}
              value={deoNotes}
              onChange={(e) => setDeoNotes(e.target.value)}
              placeholder="e.g. Desk-2 / Contact note"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>
        </form>

        {deoRoster.length === 0 ? (
          <div className="p-4 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500 text-center">
            No DEOs in the roster yet. Add DEO names above or restore your JSON backup.
          </div>
        ) : (
          <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {deoRoster.map((deo) => {
              const isEditing = editingDeoId === deo.id;
              const isBusy = deoBusyId === deo.id;
              const isPaused = deo.isActive === false;
              const eligibilityText = formatDeoEligibilityLabel(deo);
              return (
                <div
                  key={deo.id}
                  className={`p-3.5 rounded-lg border space-y-2.5 ${
                    isPaused
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editDeoTitle}
                        onChange={(e) => setEditDeoTitle(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        placeholder="DEO Full Name"
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        <select
                          value={editDeoSex}
                          onChange={(e) => setEditDeoSex(e.target.value as DeoSex)}
                          className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          {DEO_SEX_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <select
                          value={editDeoOffice}
                          onChange={(e) => setEditDeoOffice(e.target.value as DeoOfficeType)}
                          className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          {DEO_OFFICE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <select
                          value={editDeoIsActive ? 'active' : 'paused'}
                          onChange={(e) => setEditDeoIsActive(e.target.value === 'active')}
                          className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          <option value="active">Active</option>
                          <option value="paused">Paused</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        value={editDeoRole}
                        onChange={(e) => setEditDeoRole(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        placeholder="Designation"
                      />
                      <input
                        type="text"
                        value={editDeoNotes}
                        onChange={(e) => setEditDeoNotes(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        placeholder="Workstation / Notes"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingDeoId(null)}
                          className="px-2.5 py-1 text-xs text-slate-600 border border-slate-300 rounded-md bg-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveDeoEdit(deo.id)}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md disabled:opacity-50"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-sm font-semibold truncate ${
                              isPaused ? 'text-slate-500 line-through' : 'text-slate-900'
                            }`}
                          >
                            {deo.displayName}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-slate-600">
                          {deo.sex} · {deo.office} ·{' '}
                          <span
                            className={
                              isPaused
                                ? 'text-amber-700 font-semibold'
                                : 'text-emerald-700 font-semibold'
                            }
                          >
                            {isPaused ? 'Paused' : 'Active'}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-[#1E3A8A]">
                          {eligibilityText}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{deo.roleTitle}</div>
                        {deo.notes && (
                          <div className="text-[11px] text-slate-400 truncate">{deo.notes}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleDeoActive(deo)}
                          title={isPaused ? 'Resume (Set Active)' : 'Pause DEO (Do not deploy)'}
                          className={`p-1.5 bg-white border rounded-md ${
                            isPaused
                              ? 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                              : 'text-amber-700 border-amber-200 hover:bg-amber-50'
                          }`}
                        >
                          {isPaused ? (
                            <PlayCircle className="w-3.5 h-3.5" />
                          ) : (
                            <PauseCircle className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => startEditDeo(deo)}
                          title="Edit DEO Details"
                          className="p-1.5 text-slate-500 hover:text-[#1E3A8A] bg-white border border-slate-200 rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteDeo(deo)}
                          title="Remove from roster"
                          className="p-1.5 text-slate-500 hover:text-red-700 bg-white border border-slate-200 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. Sidebar Menu Tab Visibility Control */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 max-w-2xl">
            <SlidersHorizontal className="w-4 h-4 text-[#1E3A8A] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Menu Tab Visibility Control
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hide or show sidebar menu tabs across the portal. Changes save immediately and sync
                live for all logged-in users. User Management remains locked visible for Admin.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs font-mono text-slate-600">
              {hiddenNavTabs.length === 0
                ? 'All tabs visible'
                : `${hiddenNavTabs.length} hidden`}
            </span>
            {hiddenNavTabs.length > 0 && (
              <button
                type="button"
                disabled={menuVisBusy}
                onClick={() => void handleShowAllMenuTabs()}
                className="px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors disabled:opacity-50"
              >
                Show All Tabs
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {MENU_TAB_CATALOG.map((tab) => {
            const isLocked = Boolean(tab.lockVisible);
            const isHidden = !isLocked && hiddenNavTabs.includes(tab.id);
            return (
              <div
                key={tab.id}
                className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 transition-colors ${
                  isHidden
                    ? 'border-amber-200 bg-amber-50/40'
                    : 'border-slate-200 bg-slate-50/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-sm font-semibold truncate ${
                        isHidden ? 'text-slate-500 line-through' : 'text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </span>
                    {isLocked && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 shrink-0">
                        <Lock className="w-3 h-3" />
                        Locked
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">{tab.description}</p>
                </div>

                {isLocked ? (
                  <span className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md shrink-0">
                    Always Visible
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={menuVisBusy}
                    onClick={() => void handleToggleMenuTab(tab.id, tab.label)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 disabled:opacity-50 ${
                      isHidden
                        ? 'text-amber-800 bg-white border-amber-300 hover:bg-amber-50'
                        : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    {isHidden ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Hidden · Show
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Visible · Hide
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 7. Active Stakeholder Reporting Unit */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active Stakeholder Reporting Unit
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select the operational unit tag attached when Admin records shift logs or dispatch
              lots.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#1E3A8A]">Current: {activeUnit}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {STAKEHOLDER_UNITS.map((unit) => {
            const active = activeUnit === unit;
            return (
              <button
                key={unit}
                type="button"
                onClick={() => setActiveUnit(unit)}
                className={`text-left p-4 rounded-xl border transition-colors flex flex-col justify-between space-y-2 ${
                  active
                    ? 'border-[#1E3A8A] bg-blue-50/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{unit}</span>
                  {active && <Check className="w-4 h-4 text-[#1E3A8A] shrink-0" />}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{UNIT_DESCRIPTIONS[unit]}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 8. Portal URL Governance */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-[#1E3A8A]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Portal URL Governance
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Copy the canonical portal URL to share with officers and DEOs, or rotate the active
                path reference while keeping all database records intact.
              </p>
            </div>
          </div>
          {portalUrl && (
            <span className="text-xs text-slate-500 font-mono">
              URL Revision #{portalUrl.resetCount}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500">Current Active Portal URL</div>
                <div className="text-xs font-mono font-semibold text-slate-900 break-all mt-0.5">
                  {activeFullUrl || portalUrl?.activePath || '/caa-rgt1-v2/'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyActiveUrl()}
                className="px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'Copied' : 'Copy Active URL'}
              </button>
            </div>

            {portalUrl && portalUrl.retiredPaths.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-amber-700" />
                  Previous URL Paths
                </div>
                <div className="flex flex-wrap gap-2">
                  {portalUrl.retiredPaths.map((oldPath) => (
                    <span
                      key={oldPath}
                      className="text-xs font-mono text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md"
                    >
                      {oldPath === '/' ? '/ (Root Path)' : `${oldPath}/`}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handleResetPortalUrl}
            className="lg:col-span-5 p-4 rounded-lg border border-slate-200 bg-slate-50/50 space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Optional Custom URL Path (leave blank for automatic URL)
              </label>
              <input
                type="text"
                maxLength={40}
                value={customUrlSlug}
                onChange={(e) => setCustomUrlSlug(e.target.value)}
                placeholder="e.g. caa-rgt1-2026"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
            <button
              type="submit"
              disabled={resettingUrl}
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resettingUrl ? 'animate-spin' : ''}`} />
              {resettingUrl ? 'Updating URL...' : 'Update Canonical URL'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
