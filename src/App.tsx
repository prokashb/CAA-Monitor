import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Clock,
  FileDown,
  FileSpreadsheet,
  FileText,
  GitBranch,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  DESK_ID,
  DISTRICT_NAME,
  OFFICE_NAME,
  PORTAL_TITLE,
  SHIFTS,
  STAKEHOLDER_UNITS,
  type AccessLevel,
  type IasOfficerKey,
  type NavTabId,
  type ShiftName,
  type StakeholderUnit,
} from './types/caa';
import { useCaaDesk } from './hooks/useCaaDesk';
import { getDmForwardingSummaryFromCache } from './lib/firestoreStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { FirestoreQuotaBanner } from './components/FirestoreQuotaBanner';
import { OverviewDashboard } from './components/OverviewDashboard';
import { DeoSchedulerView } from './components/DeoSchedulerView';
import { DeoAttendanceView } from './components/DeoAttendanceView';
import { PipelineBoard } from './components/PipelineBoard';
import { DispatchLotsView } from './components/DispatchLotsView';
import { ShiftsHandoverView } from './components/ShiftsHandoverView';
import { ExcelMappingStudio } from './components/ExcelMappingStudio';
import { AbsenteeCallingDeskView } from './components/AbsenteeCallingDeskView';
import { AbsenteeCallingReportView } from './components/AbsenteeCallingReportView';
import { SituationReportView } from './components/SituationReportView';
import { DailyIncrementReportView } from './components/DailyIncrementReportView';
import { UserPasswordPanel } from './components/UserPasswordPanel';
import { UserManualView } from './components/UserManualView';
import { exportSituationReportPdf } from './lib/sitrepPdf';

interface NavItem {
  id: NavTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: AccessLevel[];
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Analytics Overview', icon: BarChart3, roles: ['admin', 'full', 'view', 'deo'] },
  { id: 'pipeline', label: '7-Stage Pipeline', icon: GitBranch, roles: ['admin', 'full', 'view'] },
  {
    id: 'deo-schedule',
    label: 'DEO Shift Schedule & Entry',
    icon: CalendarClock,
    roles: ['admin', 'full', 'view', 'deo'],
  },
  { id: 'deo-attendance', label: 'DEO Attendance', icon: UserCheck, roles: ['deo', 'admin', 'full', 'view'] },
  { id: 'dispatch', label: 'Dispatch Lots', icon: Package, roles: ['admin', 'full', 'view'] },
  { id: 'shifts', label: '24×7 Shifts & Handover', icon: Clock, roles: ['admin', 'full', 'view'] },
  { id: 'excel', label: 'Excel Data Mapping', icon: FileSpreadsheet, roles: ['admin', 'full', 'view', 'deo'] },
  {
    id: 'calling-desk',
    label: 'Absentee & Deficiency Calling',
    icon: PhoneCall,
    roles: ['admin', 'full', 'view', 'deo'],
  },
  {
    id: 'calling-report',
    label: 'Absentee Calling Report',
    icon: ClipboardList,
    roles: ['admin', 'full', 'view', 'deo'],
  },
  { id: 'daily-increment', label: 'Daily Increment Report', icon: TrendingUp, roles: ['admin', 'full', 'view', 'deo'] },
  { id: 'sitrep', label: 'Situation Report (SITREP)', icon: FileText, roles: ['admin', 'full', 'view', 'deo'] },
  { id: 'users', label: 'User Management', icon: Users, roles: ['admin'] },
  { id: 'manual', label: 'User Manual', icon: BookOpen, roles: ['admin', 'full', 'view', 'deo'] },
];

function CaaMonitoringPortal() {
  const ctx = useCaaDesk();
  const [activeTab, setActiveTab] = useState<NavTabId>('overview');
  const [registryShortcut, setRegistryShortcut] = useState<{
    stage: 'all' | 'on_hold' | 'pending_forward_dm';
    officer?: 'all' | IasOfficerKey;
    seq: number;
  } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleOpenRegistryFilter = (
    stage: 'on_hold' | 'pending_forward_dm',
    officer: 'all' | IasOfficerKey = 'all'
  ) => {
    setRegistryShortcut((prev) => ({
      stage,
      officer,
      seq: (prev?.seq ?? 0) + 1,
    }));
    setActiveTab('excel');
  };
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('caa_sidebar_collapsed');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('caa_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const visibleNavItems = useMemo(() => {
    if (!ctx.session) return [];
    const role = ctx.session.accessLevel;
    const hiddenSet = new Set<NavTabId>(ctx.hiddenNavTabs);
    const filtered = ALL_NAV_ITEMS.filter((item) => {
      if (item.id === 'users') return ctx.isAdmin;
      if (!item.roles.includes(role)) return false;
      if (hiddenSet.has(item.id)) return false;
      return true;
    });
    // Place unified DEO Shift Schedule & Entry and DEO Attendance first when logged in as DEO
    if (role === 'deo') {
      const priority: NavTabId[] = ['deo-schedule', 'deo-attendance'];
      return [
        ...priority
          .map((id) => filtered.find((i) => i.id === id))
          .filter((i): i is NavItem => Boolean(i)),
        ...filtered.filter((i) => !priority.includes(i.id)),
      ];
    }
    return filtered;
  }, [ctx.session, ctx.isAdmin, ctx.hiddenNavTabs]);

  useEffect(() => {
    if (!ctx.session) return;
    if (ctx.session.accessLevel === 'deo') {
      setActiveTab('deo-schedule');
    } else {
      setActiveTab('overview');
    }
  }, [ctx.session?.accountId, ctx.session?.accessLevel]);

  useEffect(() => {
    if (visibleNavItems.length > 0 && !visibleNavItems.some((item) => item.id === activeTab)) {
      setActiveTab(visibleNavItems[0].id);
    }
  }, [visibleNavItems, activeTab]);

  if (!ctx.token || !ctx.session || ctx.accessGateState !== 'authorized') {
    return (
      <AuthGate
        statusLoading={ctx.statusLoading}
        accessGateState={ctx.accessGateState}
        firebaseUser={ctx.firebaseUser}
        myMemberRequest={ctx.myMemberRequest}
        desk={ctx.desk}
        morningSnapshots={ctx.morningSnapshots}
        publicDataLoaded={ctx.publicDataLoaded}
        callingQueueItems={ctx.callingQueueItems}
        callingLogs={ctx.callingLogs}
        callingDataLoaded={ctx.callingDataLoaded}
        callingDataError={ctx.callingDataError}
        onRetryCallingData={ctx.retryCallingData}
        redirectedFromOldUrl={ctx.redirectedFromOldUrl}
        quotaExceeded={ctx.quotaExceeded}
        onDismissRedirectBanner={ctx.dismissRedirectBanner}
        onSignInWithGoogle={ctx.signInWithGoogle}
        onSubmitMemberRequest={ctx.submitMemberRequest}
        onSignOut={ctx.logout}
      />
    );
  }

  const currentNav =
    visibleNavItems.find((item) => item.id === activeTab) ?? visibleNavItems[0] ?? ALL_NAV_ITEMS[0];
  const openLotCount = ctx.dispatchLots.filter(
    (l) => l.status === 'dispatched' || l.status === 'in_transit'
  ).length;
  const pendingRequestCount = ctx.memberRequests.filter((r) => r.status === 'pending').length;
  const navDmSummary = getDmForwardingSummaryFromCache('all');
  const pipelineAlertCount = navDmSummary.pendingForwardToDm + navDmSummary.onHoldCount;
  const officerDisplayName =
    ctx.session.accessLevel === 'deo' && ctx.session.deoName
      ? `${ctx.session.deoName} (DEO · ${ctx.session.deoShift})`
      : ctx.session.displayName;

  const accessSummary = ctx.isAdmin
    ? 'Super Admin (All Access)'
    : ctx.isFullAccess
    ? 'Operational Editor'
    : ctx.isDeo
    ? 'DEO Entry Only'
    : 'View Only';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden no-print"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation (Minimized 64px icon rail by default on desktop, expandable to 240px) */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-50 h-screen bg-[#0F172A] text-slate-200 flex flex-col justify-between shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-64 lg:w-16' : 'w-64 lg:w-60'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="flex flex-col flex-1 min-h-0">
          {/* Brand Header & Collapse Toggle */}
          <div
            className={`border-b border-slate-800 flex items-center gap-2 ${
              sidebarCollapsed ? 'px-4 py-4 lg:px-0 lg:py-4 lg:justify-center' : 'px-4 py-4 justify-between'
            }`}
          >
            <div className={`min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <div className="text-sm font-bold tracking-tight text-white leading-snug truncate">
                {PORTAL_TITLE}
              </div>
              <div className="text-xs text-slate-400 truncate mt-0.5">
                {OFFICE_NAME}, {DISTRICT_NAME}
              </div>
            </div>
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? 'Expand menu strip' : 'Minimize menu strip'}
              aria-label={sidebarCollapsed ? 'Expand menu strip' : 'Minimize menu strip'}
              className="hidden lg:inline-flex items-center justify-center p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-white ml-auto"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Primary Navigation Links */}
          <nav
            className={`flex-1 overflow-y-auto py-3 space-y-1 ${
              sidebarCollapsed ? 'px-3 lg:px-2' : 'px-3'
            }`}
          >
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = currentNav.id === item.id;
              const badgeCount =
                item.id === 'pipeline'
                  ? pipelineAlertCount
                  : item.id === 'dispatch'
                  ? openLotCount
                  : item.id === 'deo-schedule'
                  ? ctx.deoSchedules.length
                  : item.id === 'calling-report'
                  ? ctx.callingLogs.length
                  : item.id === 'users'
                  ? pendingRequestCount
                  : 0;
              const badgeHighlight =
                item.id === 'pipeline' || item.id === 'dispatch' || item.id === 'users';
              const badgeBlink = item.id === 'pipeline' && pipelineAlertCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`relative w-full flex items-center rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    sidebarCollapsed
                      ? 'justify-between gap-3 px-3 py-2.5 lg:justify-center lg:px-0 lg:py-2.5'
                      : 'justify-between gap-3 px-3 py-2.5'
                  } ${
                    active
                      ? 'bg-[#1E3A8A] text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                      {item.label}
                    </span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`text-xs font-mono ${
                        badgeBlink
                          ? 'text-rose-300 font-semibold reminder-dot-blink'
                          : badgeHighlight
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      } ${sidebarCollapsed ? 'lg:hidden' : ''}`}
                    >
                      {badgeCount}
                    </span>
                  )}
                  {sidebarCollapsed && badgeCount > 0 && badgeHighlight && (
                    <span
                      className={`hidden lg:block absolute top-1.5 right-2 w-2 h-2 rounded-full ${
                        badgeBlink ? 'bg-rose-400 reminder-dot-blink' : 'bg-amber-400'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Officer Profile & Unit / Shift Switcher */}
        <div
          className={`border-t border-slate-800 ${
            sidebarCollapsed ? 'p-4 lg:p-2 lg:flex lg:flex-col lg:items-center' : 'p-4 space-y-3'
          }`}
        >
          <div className={sidebarCollapsed ? 'lg:hidden space-y-3 mb-3' : 'space-y-3'}>
            {ctx.isFullAccess ? (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Active Reporting Unit
                </label>
                <select
                  value={ctx.activeUnit}
                  onChange={(e) => ctx.setActiveUnit(e.target.value as StakeholderUnit)}
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 text-slate-100 rounded-md focus:outline-none focus:border-blue-500"
                >
                  {STAKEHOLDER_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            ) : ctx.isDeo ? (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Active Duty Shift
                </label>
                <select
                  value={ctx.session.deoShift || 'Morning'}
                  onChange={(e) => ctx.setDeoShift(e.target.value as ShiftName)}
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 text-slate-100 rounded-md focus:outline-none focus:border-blue-500"
                >
                  {SHIFTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.shortWindow})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                Access: <span className="text-slate-100 font-medium">{accessSummary}</span>
              </div>
            )}
          </div>

          <div
            className={`flex items-center gap-2 pt-1 ${
              sidebarCollapsed ? 'justify-between lg:justify-center lg:pt-0' : 'justify-between'
            }`}
          >
            <div className={`min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <div className="text-xs font-semibold text-white truncate">{officerDisplayName}</div>
              <div className="text-[11px] text-slate-400 truncate">
                {ctx.session.roleTitle} · <span className="font-mono">{DESK_ID}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={ctx.logout}
              title={`Sign Out (${officerDisplayName})`}
              aria-label="Sign Out"
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on Left, Primary Export Action on Right */}
        <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-5 lg:px-8 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                {PORTAL_TITLE}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">{currentNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
              {officerDisplayName}
            </span>
            <button
              type="button"
              onClick={() =>
                exportSituationReportPdf({
                  desk: ctx.desk,
                  lots: ctx.dispatchLots,
                  shiftLogs: ctx.shiftLogs,
                  handovers: ctx.handovers,
                  deoSchedules: ctx.deoSchedules,
                  generatedBy: officerDisplayName,
                  activeUnit: ctx.activeUnit,
                  excelSummary: ctx.excelSummary,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172E6E] transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              Export SITREP PDF
            </button>
          </div>
        </header>

        {ctx.quotaExceeded && <FirestoreQuotaBanner />}

        {/* Active Section Viewport */}
        <main className="flex-1 p-5 lg:p-8 max-w-[1440px] w-full mx-auto">
          {!ctx.deskLoaded ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse"
                >
                  <div className="h-3 w-28 bg-slate-200 rounded" />
                  <div className="h-6 w-36 bg-slate-200 rounded mt-4" />
                  <div className="h-3 w-40 bg-slate-100 rounded mt-3" />
                </div>
              ))}
            </div>
          ) : (
            <>
              {currentNav.id === 'overview' && (
                <OverviewDashboard
                  token={ctx.token}
                  desk={ctx.desk}
                  dispatchLots={ctx.dispatchLots}
                  shiftLogs={ctx.shiftLogs}
                  handovers={ctx.handovers}
                  deoSchedules={ctx.deoSchedules}
                  excelImports={ctx.excelImports}
                  excelSummary={ctx.excelSummary}
                  caseChunksVersion={ctx.caseChunksVersion}
                  accessLevel={ctx.session.accessLevel}
                  onNavigate={(tab) =>
                    setActiveTab((tab === 'deo-entry' ? 'deo-schedule' : tab) as NavTabId)
                  }
                  onOpenRegistryFilter={handleOpenRegistryFilter}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'deo-attendance' && (
                <DeoAttendanceView
                  token={ctx.token}
                  session={ctx.session}
                  isAdmin={ctx.isAdmin}
                  isDeo={ctx.isDeo}
                  deoAttendance={ctx.deoAttendance}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'deo-schedule' && (
                <DeoSchedulerView
                  token={ctx.token}
                  session={ctx.session}
                  canEdit={ctx.isFullAccess}
                  desk={ctx.desk}
                  deoRoster={ctx.deoRoster}
                  deoSchedules={ctx.deoSchedules}
                  deoAttendance={ctx.deoAttendance}
                  shiftLogs={ctx.shiftLogs}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'pipeline' && !ctx.isDeo && (
                <PipelineBoard
                  token={ctx.token}
                  desk={ctx.desk}
                  activeUnit={ctx.activeUnit}
                  canEdit={ctx.isFullAccess}
                  isAdmin={ctx.isAdmin}
                  excelSummary={ctx.excelSummary}
                  caseChunksVersion={ctx.caseChunksVersion}
                  onOpenRegistryFilter={handleOpenRegistryFilter}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'dispatch' && !ctx.isDeo && (
                <DispatchLotsView
                  token={ctx.token}
                  activeUnit={ctx.activeUnit}
                  canEdit={ctx.isFullAccess}
                  isAdmin={ctx.isAdmin}
                  lots={ctx.dispatchLots}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'shifts' && !ctx.isDeo && (
                <ShiftsHandoverView
                  token={ctx.token}
                  desk={ctx.desk}
                  activeUnit={ctx.activeUnit}
                  canEdit={ctx.isFullAccess}
                  isAdmin={ctx.isAdmin}
                  shiftLogs={ctx.shiftLogs}
                  handovers={ctx.handovers}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'excel' && (
                <ExcelMappingStudio
                  token={ctx.token}
                  desk={ctx.desk}
                  activeUnit={ctx.activeUnit}
                  canEdit={ctx.isFullAccess}
                  canQuickUpdate={ctx.isFullAccess || ctx.isDeo}
                  isDeo={ctx.isDeo}
                  isAdmin={ctx.isAdmin}
                  excelImports={ctx.excelImports}
                  archivedRecordTotal={ctx.archivedRecordTotal}
                  excelSummary={ctx.excelSummary}
                  caseChunksVersion={ctx.caseChunksVersion}
                  initialRegistryFilter={registryShortcut}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'calling-desk' && (
                <AbsenteeCallingDeskView
                  callingQueueItems={ctx.callingQueueItems}
                  callingLogs={ctx.callingLogs}
                  callingDataLoaded={ctx.callingDataLoaded}
                  callingDataError={ctx.callingDataError}
                  onRetryCallingData={ctx.retryCallingData}
                  defaultCallerName={ctx.session.deoName || ctx.session.displayName}
                  canPublishQueue={ctx.isFullAccess || ctx.isDeo}
                  token={ctx.token}
                  hasExcelRecords={ctx.archivedRecordTotal > 0}
                  onOpenReport={() => setActiveTab('calling-report')}
                />
              )}

              {currentNav.id === 'calling-report' && (
                <AbsenteeCallingReportView
                  callingQueueItems={ctx.callingQueueItems}
                  callingLogs={ctx.callingLogs}
                  callingDataLoaded={ctx.callingDataLoaded}
                  token={ctx.token}
                  canSyncDatabase={ctx.isFullAccess || ctx.isDeo}
                  isAdmin={ctx.isAdmin}
                  officerName={officerDisplayName}
                  onOpenCallingDesk={() => setActiveTab('calling-desk')}
                />
              )}

              {currentNav.id === 'daily-increment' && (
                <DailyIncrementReportView
                  token={ctx.token}
                  desk={ctx.desk}
                  morningSnapshots={ctx.morningSnapshots}
                  excelSummary={ctx.excelSummary}
                  canEdit={ctx.isFullAccess}
                  isAdmin={ctx.isAdmin}
                  officerName={officerDisplayName}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'sitrep' && (
                <SituationReportView
                  token={ctx.token}
                  desk={ctx.desk}
                  lots={ctx.dispatchLots}
                  shiftLogs={ctx.shiftLogs}
                  handovers={ctx.handovers}
                  deoSchedules={ctx.deoSchedules}
                  excelSummary={ctx.excelSummary}
                  officerName={officerDisplayName}
                  activeUnit={ctx.activeUnit}
                  canEdit={ctx.isFullAccess}
                  onDataChanged={ctx.refreshDeskState}
                />
              )}

              {currentNav.id === 'users' && ctx.isAdmin && (
                <UserPasswordPanel
                  token={ctx.token}
                  isAdmin={ctx.isAdmin}
                  currentUid={ctx.firebaseUser?.uid ?? ''}
                  activeUnit={ctx.activeUnit}
                  setActiveUnit={ctx.setActiveUnit}
                  portalUrl={ctx.portalUrl}
                  hiddenNavTabs={ctx.hiddenNavTabs}
                  deoRoster={ctx.deoRoster}
                  members={ctx.members}
                  memberRequests={ctx.memberRequests}
                  onMenuVisibilityChanged={(snap) => void ctx.refreshDeskState(snap)}
                  onPortalUrlChanged={(next) => ctx.applyPortalUrlUpdate(next)}
                  onDataChanged={() => void ctx.refreshDeskState()}
                />
              )}

              {currentNav.id === 'manual' && (
                <UserManualView
                  accessLevel={ctx.session.accessLevel}
                  displayName={officerDisplayName}
                  onNavigate={(tab) =>
                    setActiveTab((tab === 'deo-entry' ? 'deo-schedule' : tab) as NavTabId)
                  }
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CaaMonitoringPortal />
    </ErrorBoundary>
  );
}
