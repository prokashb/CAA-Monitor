import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  isSupabaseConfigured,
  mapSupabaseUser,
  setCurrentAuthUser,
  signInWithGoogleSupabase,
  signOutSupabase,
  supabase,
  type AppAuthUser as User,
} from '../lib/supabase';
import { collection, db, doc, limit, onSnapshot, orderBy, query, where } from '../lib/supabaseDb';
import {
  handleFirestoreError,
  isFirestoreQuotaExceeded,
  isQuotaExceededError,
  markFirestoreQuotaExceeded,
  OperationType,
  subscribeFirestoreQuotaState,
} from '../lib/firestoreErrors';
import {
  DEFAULT_PORTAL_ACTIVE_PATH,
  applyExcelHearingReconciliationToDesk,
  buildSnapshotFromCache,
  computeExcelSummaryFromChunks,
  defaultDeskState,
  defaultPortalUrl,
  ensureDeskBootstrappedForAdmin,
  getLiveExcelReconciliationSummary,
  isBootstrappedAdminUser,
  parseCallingLogDoc,
  parseCallingQueueChunkDoc,
  parseCaseChunkDoc,
  parseDeoAttendanceDoc,
  parseDeoScheduleDoc,
  parseDeskMemberDoc,
  parseDeskStateDoc,
  parseDispatchLotDoc,
  parseExcelImportDoc,
  parseHandoverDoc,
  parseMemberRequestDoc,
  parseMorningSnapshotDoc,
  parseShiftLogDoc,
  setLiveSession,
  submitAccessRequest,
  tsToIso,
  updateLiveCacheSlice,
  type DeskMemberRecord,
  type MemberRequestRecord,
} from '../lib/firestoreStore';
import {
  DESK_ID,
  getCurrentShiftByClock,
  type AuthSession,
  type CallingLogRecord,
  type CallingQueueItem,
  type DeoAttendanceRecord,
  type DeoRosterEntry,
  type DeoSchedule,
  type DeskSnapshotPayload,
  type DeskState,
  type DispatchLot,
  type ExcelImportRecord,
  type ExcelReconciliationSummary,
  type MorningSnapshot,
  type NavTabId,
  type PortalUrlConfig,
  type ShiftHandover,
  type ShiftLog,
  type ShiftName,
  type StakeholderUnit,
} from '../types/caa';

export type AccessGateState =
  | 'loading'
  | 'signed_out'
  | 'needs_request'
  | 'pending_approval'
  | 'revoked'
  | 'authorized';

export interface CaaDeskContextData {
  statusLoading: boolean;
  authReady: boolean;
  firebaseUser: User | null;
  accessGateState: AccessGateState;
  myMemberRequest: MemberRequestRecord | null;
  token: string | null;
  session: AuthSession | null;
  isAdmin: boolean;
  isFullAccess: boolean;
  isDeo: boolean;
  isViewOnly: boolean;
  activeUnit: StakeholderUnit;
  setActiveUnit: (unit: StakeholderUnit) => void;
  setDeoShift: (shift: ShiftName) => void;
  desk: DeskState;
  deskLoaded: boolean;
  publicDataLoaded: boolean;
  dispatchLots: DispatchLot[];
  shiftLogs: ShiftLog[];
  handovers: ShiftHandover[];
  deoSchedules: DeoSchedule[];
  deoAttendance: DeoAttendanceRecord[];
  morningSnapshots: MorningSnapshot[];
  excelImports: ExcelImportRecord[];
  archivedRecordTotal: number;
  excelSummary: ExcelReconciliationSummary;
  caseChunksVersion: number;
  callingQueueItems: CallingQueueItem[];
  callingLogs: CallingLogRecord[];
  callingDataLoaded: boolean;
  callingDataError: string | null;
  retryCallingData: () => void;
  portalUrl: PortalUrlConfig | null;
  deoRoster: DeoRosterEntry[];
  hiddenNavTabs: NavTabId[];
  members: DeskMemberRecord[];
  memberRequests: MemberRequestRecord[];
  redirectedFromOldUrl: boolean;
  quotaExceeded: boolean;
  dismissRedirectBanner: () => void;
  refreshDeskState: (immediateSnapshot?: DeskSnapshotPayload) => Promise<void>;
  applyPortalUrlUpdate: (next: PortalUrlConfig) => void;
  signInWithGoogle: () => Promise<void>;
  submitMemberRequest: (input: {
    displayName: string;
    designation: string;
    requestedUnit: StakeholderUnit;
    requestedAccessLevel: 'view' | 'full' | 'deo';
    note: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

export function useCaaDesk(): CaaDeskContextData {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [memberChecked, setMemberChecked] = useState(false);
  const [myMember, setMyMember] = useState<DeskMemberRecord | null>(null);
  const [myAdminDocExists, setMyAdminDocExists] = useState(false);
  const [myMemberRequest, setMyMemberRequest] = useState<MemberRequestRecord | null>(null);
  const [deoShiftOverride, setDeoShiftOverride] = useState<ShiftName>(getCurrentShiftByClock());

  const [activeUnit, setActiveUnit] = useState<StakeholderUnit>('BDO Desk');
  const [desk, setDesk] = useState<DeskState>(() => defaultDeskState());
  const [deskLoaded, setDeskLoaded] = useState(false);
  const [publicDataLoaded, setPublicDataLoaded] = useState(false);
  const [dispatchLots, setDispatchLots] = useState<DispatchLot[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [handovers, setHandovers] = useState<ShiftHandover[]>([]);
  const [deoSchedules, setDeoSchedules] = useState<DeoSchedule[]>([]);
  const [deoAttendance, setDeoAttendance] = useState<DeoAttendanceRecord[]>([]);
  const [morningSnapshots, setMorningSnapshots] = useState<MorningSnapshot[]>([]);
  const [excelImports, setExcelImports] = useState<ExcelImportRecord[]>([]);
  const [archivedRecordTotal, setArchivedRecordTotal] = useState(0);
  const [excelSummary, setExcelSummary] = useState<ExcelReconciliationSummary>(() =>
    getLiveExcelReconciliationSummary()
  );
  const [caseChunksVersion, setCaseChunksVersion] = useState(0);
  const [callingQueueItems, setCallingQueueItems] = useState<CallingQueueItem[]>([]);
  const [callingLogs, setCallingLogs] = useState<CallingLogRecord[]>([]);
  const [callingDataLoaded, setCallingDataLoaded] = useState(false);
  const [callingDataError, setCallingDataError] = useState<string | null>(null);
  const [callingSubNonce, setCallingSubNonce] = useState(0);
  const [portalUrl, setPortalUrl] = useState<PortalUrlConfig | null>(() => defaultPortalUrl());
  const [deoRoster, setDeoRoster] = useState<DeoRosterEntry[]>([]);
  const [hiddenNavTabs, setHiddenNavTabs] = useState<NavTabId[]>([]);
  const [members, setMembers] = useState<DeskMemberRecord[]>([]);
  const [memberRequests, setMemberRequests] = useState<MemberRequestRecord[]>([]);

  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(() => isFirestoreQuotaExceeded());
  const [redirectedFromOldUrl, setRedirectedFromOldUrl] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('redirected') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => subscribeFirestoreQuotaState(setQuotaExceeded), []);

  const handleListenerError = useCallback(
    (err: unknown, operation: OperationType, path: string) => {
      if (isQuotaExceededError(err)) {
        markFirestoreQuotaExceeded();
        return;
      }
      handleFirestoreError(err, operation, path);
    },
    []
  );

  // 1. Supabase Auth state listener — automatically persists across browser refreshes & OAuth redirects
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setCurrentAuthUser(null);
      setFirebaseUser(null);
      setAuthReady(true);
      setPublicDataLoaded(true);
      setCallingDataLoaded(true);
      return;
    }

    let active = true;
    const applyAuthUser = (nextUser: User | null) => {
      if (!active) return;
      setCurrentAuthUser(nextUser);
      setFirebaseUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setMemberChecked(false);
        setMyMember(null);
        setMyAdminDocExists(false);
        setMyMemberRequest(null);
        setDeskLoaded(false);
        setExcelSummary(computeExcelSummaryFromChunks([]));
        setArchivedRecordTotal(0);
        updateLiveCacheSlice('caseChunks', []);
        setLiveSession(null);
      }
    };

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.warn('Supabase session restore warning:', error.message);
      }
      applyAuthUser(mapSupabaseUser(data?.session?.user));
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applyAuthUser(mapSupabaseUser(nextSession?.user));
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const uid = firebaseUser?.uid ?? null;
  const isBootstrappedAdmin = isBootstrappedAdminUser(firebaseUser);

  // 2. Listen to caller's own membership, admin status, and pending access request
  useEffect(() => {
    if (!authReady || !uid || !firebaseUser?.emailVerified) return;

    let adminDone = false;
    let memberDone = false;
    const markReady = () => {
      if (adminDone && memberDone) setMemberChecked(true);
    };

    // Bootstrap desk collections non-destructively when Super Admin signs in
    if (isBootstrappedAdmin && !isFirestoreQuotaExceeded()) {
      void ensureDeskBootstrappedForAdmin(firebaseUser).catch((err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      });
    }

    const adminPath = `admins/${uid}`;
    const unsubAdmin = onSnapshot(
      doc(db, 'admins', uid),
      (snap) => {
        setMyAdminDocExists(snap.exists());
        adminDone = true;
        markReady();
      },
      (err) => {
        adminDone = true;
        markReady();
        if (isQuotaExceededError(err)) {
          markFirestoreQuotaExceeded();
          return;
        }
        if (!isBootstrappedAdmin) {
          console.error('Admin status check error:', err);
        }
      }
    );

    const memberPath = `desks/${DESK_ID}/members/${uid}`;
    const unsubMember = onSnapshot(
      doc(db, 'desks', DESK_ID, 'members', uid),
      (snap) => {
        if (snap.exists()) {
          const parsed = parseDeskMemberDoc(snap.id, snap.data());
          setMyMember(parsed);
          setActiveUnit(parsed.unit);
        } else {
          setMyMember(null);
        }
        memberDone = true;
        markReady();
      },
      (err) => {
        memberDone = true;
        markReady();
        handleListenerError(err, OperationType.GET, memberPath);
      }
    );

    const reqPath = `desks/${DESK_ID}/memberRequests/${uid}`;
    const unsubReq = onSnapshot(
      doc(db, 'desks', DESK_ID, 'memberRequests', uid),
      (snap) => {
        if (snap.exists()) {
          setMyMemberRequest(parseMemberRequestDoc(snap.id, snap.data()));
        } else {
          setMyMemberRequest(null);
        }
      },
      (err) => {
        handleListenerError(err, OperationType.GET, reqPath);
      }
    );

    return () => {
      unsubAdmin();
      unsubMember();
      unsubReq();
    };
  }, [authReady, uid, firebaseUser, isBootstrappedAdmin, handleListenerError]);

  // Ensure non-bootstrapped admin (granted via /admins/{uid}) also bootstraps if needed
  useEffect(() => {
    if (firebaseUser && myAdminDocExists && !isBootstrappedAdmin && !quotaExceeded) {
      void ensureDeskBootstrappedForAdmin(firebaseUser).catch((err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
      });
    }
  }, [firebaseUser, myAdminDocExists, isBootstrappedAdmin, quotaExceeded]);

  const isEffectiveAdmin = isBootstrappedAdmin || myAdminDocExists || (myMember?.status === 'active' && myMember.accessLevel === 'admin');
  const isActiveMember = myMember?.status === 'active';
  const isAuthorized = Boolean(firebaseUser?.emailVerified && (isEffectiveAdmin || isActiveMember));

  const accessGateState: AccessGateState = !authReady
    ? 'loading'
    : !firebaseUser
    ? 'signed_out'
    : !memberChecked && !isBootstrappedAdmin
    ? 'loading'
    : isAuthorized
    ? 'authorized'
    : myMember?.status === 'revoked'
    ? 'revoked'
    : myMemberRequest?.status === 'pending'
    ? 'pending_approval'
    : 'needs_request';

  // Compute canonical AuthSession
  const session: AuthSession | null =
    isAuthorized && firebaseUser
      ? isEffectiveAdmin
        ? {
            accountId: 'prokash_admin',
            displayName: myMember?.displayName || (isBootstrappedAdmin ? 'Prokash Barman, Admin' : firebaseUser.displayName || 'System Administrator'),
            roleTitle: myMember?.designation || 'System Administrator',
            accessLevel: 'admin',
            unit: myMember?.unit || 'BDO Desk',
          }
        : {
            accountId: firebaseUser.uid,
            displayName: myMember!.displayName,
            roleTitle: myMember!.designation || 'Stakeholder Officer',
            accessLevel: myMember!.accessLevel,
            unit: myMember!.unit,
            ...(myMember!.accessLevel === 'deo'
              ? {
                  deoName: myMember!.deoName || myMember!.displayName,
                  deoShift: deoShiftOverride,
                }
              : {}),
          }
      : null;

  useEffect(() => {
    setLiveSession(session);
  }, [session]);

  // 2b. Public read-only subscriptions for login screen overview & no-login Daily Increment Report PDF
  // Reads strictly non-PII aggregate portalState/live and morningSnapshots when not authorized.
  useEffect(() => {
    if (isAuthorized) {
      return;
    }

    let liveDone = false;
    let snapsDone = false;
    const markPublicDone = () => {
      if (liveDone && snapsDone) setPublicDataLoaded(true);
    };

    const unsubLive = onSnapshot(
      doc(db, 'desks', DESK_ID, 'portalState', 'live'),
      (snap) => {
        if (snap.exists()) {
          const parsed = parseDeskStateDoc(snap.data());
          setDesk(parsed);
          updateLiveCacheSlice('desk', parsed);
        }
        liveDone = true;
        markPublicDone();
      },
      (err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
        console.warn('Public live summary read unavailable:', err?.message || err);
        liveDone = true;
        markPublicDone();
      }
    );

    const unsubSnaps = onSnapshot(
      query(collection(db, 'desks', DESK_ID, 'morningSnapshots'), where('deskId', '==', DESK_ID), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => parseMorningSnapshotDoc(d.id, d.data()))
          .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
        setMorningSnapshots(list);
        updateLiveCacheSlice('morningSnapshots', list);
        snapsDone = true;
        markPublicDone();
      },
      (err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
        console.warn('Public morning snapshots read unavailable:', err?.message || err);
        snapsDone = true;
        markPublicDone();
      }
    );

    return () => {
      unsubLive();
      unsubSnaps();
    };
  }, [isAuthorized]);

  // 2c. Open-Access Calling Queue & Calling Logs subscriptions (active in BOTH public & signed-in modes)
  // Exposes strictly Category, Applicant Name, Contact No, and Calling Outcomes/Remarks.
  useEffect(() => {
    let queueDone = false;
    let logsDone = false;
    let queueErr: string | null = null;
    let logsErr: string | null = null;
    setCallingDataError(null);
    const markCallingDone = () => {
      if (queueDone && logsDone) {
        setCallingDataLoaded(true);
        setCallingDataError(queueErr || logsErr);
      }
    };

    const unsubQueue = onSnapshot(
      query(
        collection(db, 'desks', DESK_ID, 'callingQueueChunks'),
        where('deskId', '==', DESK_ID),
        limit(500)
      ),
      (snap) => {
        const chunks = snap.docs
          .map((d) => parseCallingQueueChunkDoc(d.id, d.data()))
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
        updateLiveCacheSlice('callingQueueChunks', chunks);
        setCallingQueueItems(chunks.flatMap((c) => c.items));
        queueErr = null;
        queueDone = true;
        markCallingDone();
      },
      (err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
        const msg = err?.message || 'Unable to load calling queue.';
        console.warn('Calling queue subscription unavailable:', msg);
        queueErr = isQuotaExceededError(err)
          ? 'Daily Firestore free-tier quota reached. Please try again after midnight Pacific time.'
          : msg;
        queueDone = true;
        markCallingDone();
      }
    );

    const unsubLogs = onSnapshot(
      query(
        collection(db, 'desks', DESK_ID, 'callingLogs'),
        where('deskId', '==', DESK_ID),
        orderBy('createdAt', 'desc'),
        limit(1000)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => parseCallingLogDoc(d.id, d.data()))
          .sort((a, b) => b.calledAtIso.localeCompare(a.calledAtIso));
        updateLiveCacheSlice('callingLogs', list);
        setCallingLogs(list);
        logsErr = null;
        logsDone = true;
        markCallingDone();
      },
      (err) => {
        if (isQuotaExceededError(err)) markFirestoreQuotaExceeded();
        const msg = err?.message || 'Unable to load calling logs.';
        console.warn('Calling logs subscription unavailable:', msg);
        logsErr = isQuotaExceededError(err)
          ? 'Daily Firestore free-tier quota reached. Please try again after midnight Pacific time.'
          : msg;
        logsDone = true;
        markCallingDone();
      }
    );

    return () => {
      unsubQueue();
      unsubLogs();
    };
  }, [callingSubNonce]);

  const retryCallingData = useCallback(() => {
    setCallingDataLoaded(false);
    setCallingDataError(null);
    setCallingSubNonce((n) => n + 1);
  }, []);

  // 3. Real-time Firestore subscriptions across ALL operational tables once authorized
  useEffect(() => {
    if (!authReady || !uid || !isAuthorized) {
      setDeskLoaded(false);
      return;
    }

    const unsubs: Array<() => void> = [];

    // 3a. Live DeskState (Single Source of Truth for all reports & charts)
    const livePath = `desks/${DESK_ID}/portalState/live`;
    unsubs.push(
      onSnapshot(
        doc(db, 'desks', DESK_ID, 'portalState', 'live'),
        (snap) => {
          const parsed = snap.exists() ? parseDeskStateDoc(snap.data()) : defaultDeskState();
          setDesk(parsed);
          updateLiveCacheSlice('desk', parsed);
          setDeskLoaded(true);
        },
        (err) => handleListenerError(err, OperationType.GET, livePath)
      )
    );

    // 3b. Portal Settings (Hidden Menu Tabs & Portal URL)
    const settingsPath = `desks/${DESK_ID}/portalSettings/config`;
    unsubs.push(
      onSnapshot(
        doc(db, 'desks', DESK_ID, 'portalSettings', 'config'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            const tabs = Array.isArray(d.hiddenNavTabs) ? (d.hiddenNavTabs as NavTabId[]) : [];
            setHiddenNavTabs(tabs);
            updateLiveCacheSlice('hiddenNavTabs', tabs);
            const urlCfg: PortalUrlConfig = {
              activePath: typeof d.activePath === 'string' ? d.activePath : DEFAULT_PORTAL_ACTIVE_PATH,
              retiredPaths: Array.isArray(d.retiredPaths) ? (d.retiredPaths as string[]) : ['/'],
              resetCount: typeof d.resetCount === 'number' ? d.resetCount : 1,
              updatedAtIso: tsToIso(d.updatedAt),
              updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : 'Prokash Barman, Admin',
            };
            setPortalUrl(urlCfg);
            updateLiveCacheSlice('portalUrl', urlCfg);
          }
        },
        (err) => handleListenerError(err, OperationType.GET, settingsPath)
      )
    );

    // 3c. DEO Roster Directory
    const rosterPath = `desks/${DESK_ID}/deoRoster`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'deoRoster'), where('deskId', '==', DESK_ID), limit(200)),
        (snap) => {
          const list: DeoRosterEntry[] = snap.docs
            .map((d) => {
              const data = d.data();
              const sex: DeoRosterEntry['sex'] = data.sex === 'Female' ? 'Female' : 'Male';
              const office: DeoRosterEntry['office'] =
                data.office === 'VLE' || data.office === 'BDO Office' ? data.office : 'BSK';
              return {
                id: d.id,
                displayName: String(data.displayName ?? ''),
                roleTitle: String(data.roleTitle ?? 'Data Entry Operator'),
                sex,
                office,
                isActive: data.isActive !== false,
                requiresPassword: false,
                notes: String(data.notes ?? ''),
              };
            })
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
          setDeoRoster(list);
          updateLiveCacheSlice('deoRoster', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, rosterPath)
      )
    );

    // 3d. DEO Shift Schedules
    const schedPath = `desks/${DESK_ID}/deoSchedules`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'deoSchedules'), where('deskId', '==', DESK_ID), limit(300)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseDeoScheduleDoc(d.id, d.data()))
            .sort((a, b) => b.scheduleDate.localeCompare(a.scheduleDate) || b.updatedAtIso.localeCompare(a.updatedAtIso));
          setDeoSchedules(list);
          updateLiveCacheSlice('deoSchedules', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, schedPath)
      )
    );

    // 3e. DEO Attendance Ledger
    const attPath = `desks/${DESK_ID}/deoAttendance`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'deoAttendance'), where('deskId', '==', DESK_ID), limit(400)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseDeoAttendanceDoc(d.id, d.data()))
            .sort((a, b) => b.checkInAtIso.localeCompare(a.checkInAtIso));
          setDeoAttendance(list);
          updateLiveCacheSlice('deoAttendance', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, attPath)
      )
    );

    // 3f. Morning Snapshots (Daily Increment Report Ledger)
    const msnapPath = `desks/${DESK_ID}/morningSnapshots`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'morningSnapshots'), where('deskId', '==', DESK_ID), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseMorningSnapshotDoc(d.id, d.data()))
            .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
          setMorningSnapshots(list);
          updateLiveCacheSlice('morningSnapshots', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, msnapPath)
      )
    );

    // 3g. Dispatch Lots
    const lotsPath = `desks/${DESK_ID}/dispatchLots`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'dispatchLots'), where('deskId', '==', DESK_ID), limit(300)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseDispatchLotDoc(d.id, d.data()))
            .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
          setDispatchLots(list);
          updateLiveCacheSlice('dispatchLots', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, lotsPath)
      )
    );

    // 3h. 24x7 Shift Logs
    const logsPath = `desks/${DESK_ID}/shiftLogs`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'shiftLogs'), where('deskId', '==', DESK_ID), limit(400)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseShiftLogDoc(d.id, d.data()))
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
          setShiftLogs(list);
          updateLiveCacheSlice('shiftLogs', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, logsPath)
      )
    );

    // 3i. Shift Handovers
    const handoversPath = `desks/${DESK_ID}/handovers`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'handovers'), where('deskId', '==', DESK_ID), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseHandoverDoc(d.id, d.data()))
            .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
          setHandovers(list);
          updateLiveCacheSlice('handovers', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, handoversPath)
      )
    );

    // 3j. Excel Imports Audit
    const excelPath = `desks/${DESK_ID}/excelImports`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'excelImports'), where('deskId', '==', DESK_ID), limit(100)),
        (snap) => {
          const list = snap.docs
            .map((d) => parseExcelImportDoc(d.id, d.data()))
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
          setExcelImports(list);
          updateLiveCacheSlice('excelImports', list);
        },
        (err) => handleListenerError(err, OperationType.LIST, excelPath)
      )
    );

    // 3k. Chunked Searchable Case Registry (supports 50,000 cases across 500 chunks)
    const chunksPath = `desks/${DESK_ID}/caseChunks`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'desks', DESK_ID, 'caseChunks'), where('deskId', '==', DESK_ID), limit(500)),
        (snap) => {
          const chunks = snap.docs
            .map((d) => parseCaseChunkDoc(d.id, d.data()))
            .sort((a, b) => a.iasOfficer.localeCompare(b.iasOfficer) || a.chunkIndex - b.chunkIndex);
          updateLiveCacheSlice('caseChunks', chunks);
          const summary = computeExcelSummaryFromChunks(chunks);
          setExcelSummary(summary);
          setArchivedRecordTotal(summary.combinedTotal);
          setCaseChunksVersion((v) => v + 1);
        },
        (err) => handleListenerError(err, OperationType.LIST, chunksPath)
      )
    );

    // 3l. Admin-only subscriptions for Member Roster & Pending Access Requests
    if (isEffectiveAdmin) {
      const membersPath = `desks/${DESK_ID}/members`;
      unsubs.push(
        onSnapshot(
          query(collection(db, 'desks', DESK_ID, 'members'), where('deskId', '==', DESK_ID), limit(200)),
          (snap) => {
            const list = snap.docs
              .map((d) => parseDeskMemberDoc(d.id, d.data()))
              .sort((a, b) => a.displayName.localeCompare(b.displayName));
            setMembers(list);
          },
          (err) => handleListenerError(err, OperationType.LIST, membersPath)
        )
      );

      const requestsPath = `desks/${DESK_ID}/memberRequests`;
      unsubs.push(
        onSnapshot(
          query(collection(db, 'desks', DESK_ID, 'memberRequests'), where('deskId', '==', DESK_ID), limit(200)),
          (snap) => {
            const list = snap.docs
              .map((d) => parseMemberRequestDoc(d.id, d.data()))
              .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
            setMemberRequests(list);
          },
          (err) => handleListenerError(err, OperationType.LIST, requestsPath)
        )
      );
    }

    return () => {
      for (const fn of unsubs) fn();
    };
  }, [authReady, uid, isAuthorized, isEffectiveAdmin, handleListenerError]);

  const applyImmediateSnapshot = useCallback((snap?: DeskSnapshotPayload) => {
    if (!snap) return;
    setDesk(snap.desk);
    if (Array.isArray(snap.hiddenNavTabs)) setHiddenNavTabs(snap.hiddenNavTabs);
    if (snap.portalUrl) setPortalUrl(snap.portalUrl);
    const liveSummary = getLiveExcelReconciliationSummary();
    setExcelSummary(liveSummary);
    setArchivedRecordTotal(liveSummary.combinedTotal);
  }, []);

  const refreshDeskState = useCallback(
    async (immediateSnapshot?: DeskSnapshotPayload) => {
      if (immediateSnapshot) {
        applyImmediateSnapshot(immediateSnapshot);
        return;
      }
      applyImmediateSnapshot(buildSnapshotFromCache());
    },
    [applyImmediateSnapshot]
  );

  const handleSignInWithGoogle = useCallback(async () => {
    await signInWithGoogleSupabase();
  }, []);

  const handleSubmitMemberRequest = useCallback(
    async (input: {
      displayName: string;
      designation: string;
      requestedUnit: StakeholderUnit;
      requestedAccessLevel: 'view' | 'full' | 'deo';
      note: string;
    }) => {
      if (!firebaseUser) {
        throw new Error('Sign in with Google first.');
      }
      await submitAccessRequest(firebaseUser, input);
    },
    [firebaseUser]
  );

  const logout = useCallback(async () => {
    await signOutSupabase();
  }, []);

  const dismissRedirectBanner = useCallback(() => {
    setRedirectedFromOldUrl(false);
  }, []);

  const isAdmin = Boolean(session && session.accessLevel === 'admin');
  const isFullAccess = Boolean(session && (session.accessLevel === 'admin' || session.accessLevel === 'full'));

  // Always reconcile Total Hearing, Attended & Pending Hearing live in memory from stored Excel records
  // while keeping current Scanning, Uploading, and Forwarding reports completely untouched.
  // Persistence happens strictly on explicit user actions (Excel upload, case update, or manual sync buttons)
  // so opening/reloading the portal never triggers unsolicited Firestore write storms.
  const reconciledDesk = useMemo(
    () => applyExcelHearingReconciliationToDesk(desk, excelSummary),
    [desk, excelSummary]
  );

  return {
    statusLoading: !authReady || (Boolean(firebaseUser) && !memberChecked && !isBootstrappedAdmin),
    authReady,
    firebaseUser,
    accessGateState,
    myMemberRequest,
    token: isAuthorized && firebaseUser ? firebaseUser.uid : null,
    session,
    isAdmin,
    isFullAccess,
    isDeo: session?.accessLevel === 'deo',
    isViewOnly: session?.accessLevel === 'view',
    activeUnit,
    setActiveUnit,
    setDeoShift: setDeoShiftOverride,
    desk: reconciledDesk,
    deskLoaded,
    publicDataLoaded,
    dispatchLots,
    shiftLogs,
    handovers,
    deoSchedules,
    deoAttendance,
    morningSnapshots,
    excelImports,
    archivedRecordTotal,
    excelSummary,
    caseChunksVersion,
    callingQueueItems,
    callingLogs,
    callingDataLoaded,
    callingDataError,
    retryCallingData,
    portalUrl,
    deoRoster,
    hiddenNavTabs,
    members,
    memberRequests,
    redirectedFromOldUrl,
    quotaExceeded,
    dismissRedirectBanner,
    refreshDeskState,
    applyPortalUrlUpdate: setPortalUrl,
    signInWithGoogle: handleSignInWithGoogle,
    submitMemberRequest: handleSubmitMemberRequest,
    logout,
  };
}
