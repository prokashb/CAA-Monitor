import { isSupabaseConfigured, supabase } from './supabase';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocumentData = Record<string, any>;

const SERVER_TS_SENTINEL = { __supabaseServerTimestamp: true } as const;

export function serverTimestamp(): unknown {
  return SERVER_TS_SENTINEL;
}

export class Timestamp {
  private readonly iso: string;
  private readonly ms: number;

  constructor(seconds: number, nanoseconds = 0) {
    this.ms = seconds * 1000 + Math.floor(nanoseconds / 1_000_000);
    this.iso = new Date(this.ms).toISOString();
  }

  static now(): Timestamp {
    const ms = Date.now();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1_000_000);
  }

  static fromDate(date: Date): Timestamp {
    const ms = date.getTime();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1_000_000);
  }

  static fromMillis(ms: number): Timestamp {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1_000_000);
  }

  static fromIso(iso: string): Timestamp {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? Timestamp.fromMillis(ms) : Timestamp.now();
  }

  toDate(): Date {
    return new Date(this.ms);
  }

  toMillis(): number {
    return this.ms;
  }

  toISOString(): string {
    return this.iso;
  }

  toJSON(): string {
    return this.iso;
  }
}

export interface SupabaseDbRef {
  __kind: 'db';
}

export const db: SupabaseDbRef = { __kind: 'db' };

export interface DocRef {
  __kind: 'doc';
  segments: string[];
  id: string;
  path: string;
}

export interface CollectionRef {
  __kind: 'collection';
  segments: string[];
  path: string;
}

export type QueryConstraint =
  | { __kind: 'where'; field: string; op: string; value: unknown }
  | { __kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { __kind: 'limit'; count: number };

export interface QueryRef {
  __kind: 'query';
  col: CollectionRef;
  constraints: QueryConstraint[];
}

export interface ExistingDocSnapshot {
  id: string;
  ref: DocRef;
  exists(): this is ExistingDocSnapshot;
  data(): DocumentData;
}

export interface DocSnapshot {
  id: string;
  ref: DocRef;
  exists(): this is ExistingDocSnapshot;
  data(): DocumentData | undefined;
}

export interface QueryDocSnapshot {
  id: string;
  ref: DocRef;
  exists(): true;
  data(): DocumentData;
}

export interface QuerySnapshot {
  docs: QueryDocSnapshot[];
  size: number;
  empty: boolean;
}

export function doc(
  parent: SupabaseDbRef | CollectionRef,
  ...segments: string[]
): DocRef {
  const base = parent.__kind === 'collection' ? parent.segments : [];
  const all = [...base, ...segments].filter(Boolean);
  const id = all[all.length - 1] ?? '';
  return { __kind: 'doc', segments: all, id, path: all.join('/') };
}

export function collection(
  parent: SupabaseDbRef | DocRef,
  ...segments: string[]
): CollectionRef {
  const base = parent.__kind === 'doc' ? parent.segments : [];
  const all = [...base, ...segments].filter(Boolean);
  return { __kind: 'collection', segments: all, path: all.join('/') };
}

export function where(field: string, op: string, value: unknown): QueryConstraint {
  return { __kind: 'where', field, op, value };
}

export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { __kind: 'orderBy', field, dir };
}

export function limit(count: number): QueryConstraint {
  return { __kind: 'limit', count };
}

export function query(col: CollectionRef, ...constraints: QueryConstraint[]): QueryRef {
  return { __kind: 'query', col, constraints };
}

interface TableMeta {
  table: string;
  mode: 'admins' | 'users' | 'desks' | 'singleton_desk' | 'desk_uid' | 'desk_id';
  deskId?: string;
}

const SUBCOLLECTION_TO_TABLE: Record<string, TableMeta['table']> = {
  portalState: 'portal_state',
  portalSettings: 'portal_settings',
  members: 'members',
  memberRequests: 'member_requests',
  deoRoster: 'deo_roster',
  deoSchedules: 'deo_schedules',
  deoAttendance: 'deo_attendance',
  morningSnapshots: 'morning_snapshots',
  dispatchLots: 'dispatch_lots',
  shiftLogs: 'shift_logs',
  handovers: 'handovers',
  excelImports: 'excel_imports',
  caseChunks: 'case_chunks',
  excelRollbackChunks: 'excel_rollback_chunks',
  callingQueueChunks: 'calling_queue_chunks',
  callingLogs: 'calling_logs',
};

function resolveCollectionMeta(segments: string[]): TableMeta {
  if (segments[0] === 'admins') {
    return { table: 'admins', mode: 'admins' };
  }
  if (segments[0] === 'users') {
    return { table: 'users', mode: 'users' };
  }
  if (segments[0] === 'desks' && segments.length === 1) {
    return { table: 'desks', mode: 'desks' };
  }
  if (segments[0] === 'desks' && segments.length >= 3) {
    const deskId = segments[1];
    const sub = segments[2];
    const table = SUBCOLLECTION_TO_TABLE[sub];
    if (!table) {
      throw new Error(`Unsupported collection path: ${segments.join('/')}`);
    }
    if (sub === 'portalState' || sub === 'portalSettings') {
      return { table, mode: 'singleton_desk', deskId };
    }
    if (sub === 'members' || sub === 'memberRequests') {
      return { table, mode: 'desk_uid', deskId };
    }
    return { table, mode: 'desk_id', deskId };
  }
  throw new Error(`Unsupported path: ${segments.join('/')}`);
}

function resolveDocMeta(segments: string[]): TableMeta & { id: string } {
  const colMeta = resolveCollectionMeta(segments.slice(0, -1));
  return { ...colMeta, id: segments[segments.length - 1] ?? '' };
}

function isServerTimestampSentinel(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as { __supabaseServerTimestamp?: boolean }).__supabaseServerTimestamp === true
  );
}

function serializeValue(val: unknown, nowIso: string): unknown {
  if (isServerTimestampSentinel(val)) return nowIso;
  if (val instanceof Timestamp) return val.toISOString();
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map((item) => serializeValue(item, nowIso));
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = serializeValue(v, nowIso);
    }
    return out;
  }
  return val;
}

function buildRowPayload(
  meta: TableMeta & { id: string },
  data: DocumentData,
  nowIso: string
): Record<string, unknown> {
  const clean = serializeValue(data, nowIso) as DocumentData;
  if (meta.mode === 'admins') {
    return {
      uid: meta.id,
      email: typeof clean.email === 'string' ? clean.email : null,
      display_name: typeof clean.displayName === 'string' ? clean.displayName : null,
      updated_at: nowIso,
    };
  }
  if (meta.mode === 'users') {
    return {
      uid: meta.id,
      data: clean,
      updated_at: nowIso,
    };
  }
  if (meta.mode === 'desks') {
    return {
      desk_id: meta.id,
      data: clean,
      updated_at: nowIso,
    };
  }
  if (meta.mode === 'singleton_desk') {
    return {
      desk_id: meta.deskId!,
      data: clean,
      updated_at: nowIso,
    };
  }
  if (meta.mode === 'desk_uid') {
    return {
      desk_id: meta.deskId!,
      uid: meta.id,
      data: clean,
      updated_at: nowIso,
    };
  }
  // desk_id tables
  const row: Record<string, unknown> = {
    id: meta.id,
    desk_id: meta.deskId!,
    data: clean,
    updated_at: nowIso,
  };
  if (meta.table === 'case_chunks') {
    row.ias_officer = typeof clean.iasOfficer === 'string' ? clean.iasOfficer : null;
    row.chunk_index = typeof clean.chunkIndex === 'number' ? Math.trunc(clean.chunkIndex) : 0;
  } else if (meta.table === 'excel_rollback_chunks') {
    row.import_id = typeof clean.importId === 'string' ? clean.importId : null;
  } else if (meta.table === 'calling_queue_chunks') {
    row.chunk_index = typeof clean.chunkIndex === 'number' ? Math.trunc(clean.chunkIndex) : 0;
  } else if (meta.table === 'calling_logs') {
    row.created_at =
      typeof clean.createdAt === 'string' && !Number.isNaN(Date.parse(clean.createdAt))
        ? clean.createdAt
        : nowIso;
  }
  return row;
}

function rowToDocData(meta: TableMeta, row: Record<string, unknown>): { id: string; data: DocumentData } {
  if (meta.mode === 'admins') {
    return {
      id: String(row.uid ?? ''),
      data: {
        uid: row.uid,
        email: row.email ?? '',
        displayName: row.display_name ?? '',
        createdAt: row.created_at ?? null,
        updatedAt: row.updated_at ?? null,
      },
    };
  }
  if (meta.mode === 'users') {
    const data = (row.data && typeof row.data === 'object' ? row.data : {}) as DocumentData;
    return {
      id: String(row.uid ?? ''),
      data: {
        ...data,
        uid: row.uid,
        updatedAt: data.updatedAt ?? row.updated_at ?? null,
      },
    };
  }
  if (meta.mode === 'desks') {
    const data = (row.data && typeof row.data === 'object' ? row.data : {}) as DocumentData;
    return {
      id: String(row.desk_id ?? ''),
      data: {
        ...data,
        deskId: row.desk_id,
        updatedAt: data.updatedAt ?? row.updated_at ?? null,
      },
    };
  }
  if (meta.mode === 'singleton_desk') {
    const data = (row.data && typeof row.data === 'object' ? row.data : {}) as DocumentData;
    return {
      id: meta.table === 'portal_state' ? 'live' : 'config',
      data: {
        ...data,
        updatedAt: data.updatedAt ?? row.updated_at ?? null,
      },
    };
  }
  if (meta.mode === 'desk_uid') {
    const data = (row.data && typeof row.data === 'object' ? row.data : {}) as DocumentData;
    return {
      id: String(row.uid ?? ''),
      data: {
        ...data,
        deskId: row.desk_id ?? meta.deskId,
        uid: row.uid,
        updatedAt: data.updatedAt ?? row.updated_at ?? null,
      },
    };
  }
  const data = (row.data && typeof row.data === 'object' ? row.data : {}) as DocumentData;
  return {
    id: String(row.id ?? ''),
    data: {
      ...data,
      deskId: row.desk_id ?? meta.deskId,
      ...(row.created_at ? { createdAt: data.createdAt ?? row.created_at } : {}),
      updatedAt: data.updatedAt ?? row.updated_at ?? null,
    },
  };
}

function getConflictCols(meta: TableMeta): string {
  if (meta.mode === 'admins' || meta.mode === 'users') return 'uid';
  if (meta.mode === 'desks' || meta.mode === 'singleton_desk') return 'desk_id';
  if (meta.mode === 'desk_uid') return 'desk_id,uid';
  return 'id';
}

function ensureConfigured() {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase is not configured yet. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or NEXT_PUBLIC_* equivalents) to your environment variables.'
    );
  }
}

export async function getDoc(ref: DocRef): Promise<DocSnapshot> {
  ensureConfigured();
  const meta = resolveDocMeta(ref.segments);
  let builder = supabase.from(meta.table).select('*');
  if (meta.mode === 'admins' || meta.mode === 'users') {
    builder = builder.eq('uid', meta.id);
  } else if (meta.mode === 'desks') {
    builder = builder.eq('desk_id', meta.id);
  } else if (meta.mode === 'singleton_desk') {
    builder = builder.eq('desk_id', meta.deskId!);
  } else if (meta.mode === 'desk_uid') {
    builder = builder.eq('desk_id', meta.deskId!).eq('uid', meta.id);
  } else {
    builder = builder.eq('id', meta.id);
  }
  const { data, error } = await builder.maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    return {
      id: ref.id,
      ref,
      exists(): this is ExistingDocSnapshot {
        return false;
      },
      data: () => undefined,
    };
  }
  const parsed = rowToDocData(meta, data as Record<string, unknown>);
  return {
    id: parsed.id || ref.id,
    ref,
    exists(): this is ExistingDocSnapshot {
      return true;
    },
    data: () => parsed.data,
  };
}

export async function getDocs(target: CollectionRef | QueryRef): Promise<QuerySnapshot> {
  ensureConfigured();
  const col = target.__kind === 'query' ? target.col : target;
  const constraints = target.__kind === 'query' ? target.constraints : [];
  const meta = resolveCollectionMeta(col.segments);

  let builder = supabase.from(meta.table).select('*');
  if (meta.deskId) {
    builder = builder.eq('desk_id', meta.deskId);
  }

  let limitVal = 1000;
  for (const c of constraints) {
    if (c.__kind === 'where') {
      if (c.field === 'deskId') continue; // Already filtered by desk_id
      if (meta.table === 'case_chunks' && c.field === 'iasOfficer' && c.op === '==') {
        builder = builder.eq('ias_officer', c.value);
      } else if (meta.table === 'excel_rollback_chunks' && c.field === 'importId' && c.op === '==') {
        builder = builder.eq('import_id', c.value);
      } else if (c.op === '==') {
        builder = builder.eq(`data->>${c.field}`, String(c.value ?? ''));
      }
    } else if (c.__kind === 'orderBy') {
      if (meta.table === 'calling_logs' && c.field === 'createdAt') {
        builder = builder.order('created_at', { ascending: c.dir === 'asc' });
      } else if (c.field === 'chunkIndex') {
        builder = builder.order('chunk_index', { ascending: c.dir === 'asc' });
      } else if (c.field === 'updatedAt') {
        builder = builder.order('updated_at', { ascending: c.dir === 'asc' });
      }
    } else if (c.__kind === 'limit') {
      limitVal = Math.max(1, Math.min(2000, Math.trunc(c.count)));
    }
  }
  builder = builder.limit(limitVal);

  const { data, error } = await builder;
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  const docs: QueryDocSnapshot[] = rows.map((row) => {
    const parsed = rowToDocData(meta, row);
    return {
      id: parsed.id,
      ref: doc(col, parsed.id),
      exists: () => true,
      data: () => parsed.data,
    };
  });
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
  };
}

export async function setDoc(
  ref: DocRef,
  data: DocumentData,
  options?: { merge?: boolean }
): Promise<void> {
  ensureConfigured();
  const meta = resolveDocMeta(ref.segments);
  const nowIso = new Date().toISOString();
  let finalData = serializeValue(data, nowIso) as DocumentData;
  if (options?.merge) {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      finalData = { ...(existing.data() ?? {}), ...finalData };
    }
  }
  const row = buildRowPayload(meta, finalData, nowIso);
  const { error } = await supabase
    .from(meta.table)
    .upsert(row, { onConflict: getConflictCols(meta) });
  if (error) throw new Error(error.message);
}

export async function updateDoc(ref: DocRef, patch: DocumentData): Promise<void> {
  ensureConfigured();
  const meta = resolveDocMeta(ref.segments);
  const existing = await getDoc(ref);
  if (!existing.exists()) {
    throw new Error(`Document not found at ${ref.path}`);
  }
  const nowIso = new Date().toISOString();
  const cleanPatch = serializeValue(patch, nowIso) as DocumentData;
  const merged = { ...(existing.data() ?? {}), ...cleanPatch };
  const row = buildRowPayload(meta, merged, nowIso);

  let builder = supabase.from(meta.table).update(row);
  if (meta.mode === 'admins' || meta.mode === 'users') {
    builder = builder.eq('uid', meta.id);
  } else if (meta.mode === 'desks') {
    builder = builder.eq('desk_id', meta.id);
  } else if (meta.mode === 'singleton_desk') {
    builder = builder.eq('desk_id', meta.deskId!);
  } else if (meta.mode === 'desk_uid') {
    builder = builder.eq('desk_id', meta.deskId!).eq('uid', meta.id);
  } else {
    builder = builder.eq('id', meta.id);
  }
  const { error } = await builder;
  if (error) throw new Error(error.message);
}

export async function deleteDoc(ref: DocRef): Promise<void> {
  ensureConfigured();
  const meta = resolveDocMeta(ref.segments);
  let builder = supabase.from(meta.table).delete();
  if (meta.mode === 'admins' || meta.mode === 'users') {
    builder = builder.eq('uid', meta.id);
  } else if (meta.mode === 'desks') {
    builder = builder.eq('desk_id', meta.id);
  } else if (meta.mode === 'singleton_desk') {
    builder = builder.eq('desk_id', meta.deskId!);
  } else if (meta.mode === 'desk_uid') {
    builder = builder.eq('desk_id', meta.deskId!).eq('uid', meta.id);
  } else {
    builder = builder.eq('id', meta.id);
  }
  const { error } = await builder;
  if (error) throw new Error(error.message);
}

interface BatchOp {
  type: 'set' | 'update' | 'delete';
  ref: DocRef;
  data?: DocumentData;
  merge?: boolean;
}

export interface WriteBatch {
  set(ref: DocRef, data: DocumentData, options?: { merge?: boolean }): WriteBatch;
  update(ref: DocRef, patch: DocumentData): WriteBatch;
  delete(ref: DocRef): WriteBatch;
  commit(): Promise<void>;
}

export function writeBatch(_db: SupabaseDbRef): WriteBatch {
  const ops: BatchOp[] = [];
  const batch: WriteBatch = {
    set(ref, data, options) {
      ops.push({ type: 'set', ref, data, merge: options?.merge });
      return batch;
    },
    update(ref, patch) {
      ops.push({ type: 'update', ref, data: patch });
      return batch;
    },
    delete(ref) {
      ops.push({ type: 'delete', ref });
      return batch;
    },
    async commit() {
      ensureConfigured();
      if (ops.length === 0) return;

      const nowIso = new Date().toISOString();
      // Group pure non-merge sets by table for fast chunked upsert
      const pureUpsertsByTable = new Map<
        string,
        { conflictCols: string; rows: Record<string, unknown>[] }
      >();
      const deletesByTable = new Map<string, { meta: TableMeta; ids: string[] }>();
      const sequentialOps: BatchOp[] = [];

      for (const op of ops) {
        if (op.type === 'set' && !op.merge) {
          const meta = resolveDocMeta(op.ref.segments);
          const row = buildRowPayload(meta, op.data ?? {}, nowIso);
          const existingGroup = pureUpsertsByTable.get(meta.table) ?? {
            conflictCols: getConflictCols(meta),
            rows: [],
          };
          existingGroup.rows.push(row);
          pureUpsertsByTable.set(meta.table, existingGroup);
        } else if (op.type === 'delete') {
          const meta = resolveDocMeta(op.ref.segments);
          if (meta.mode === 'desk_id') {
            const g = deletesByTable.get(meta.table) ?? { meta, ids: [] };
            g.ids.push(meta.id);
            deletesByTable.set(meta.table, g);
          } else {
            sequentialOps.push(op);
          }
        } else {
          sequentialOps.push(op);
        }
      }

      for (const [table, group] of pureUpsertsByTable.entries()) {
        for (let i = 0; i < group.rows.length; i += 40) {
          const slice = group.rows.slice(i, i + 40);
          const { error } = await supabase
            .from(table)
            .upsert(slice, { onConflict: group.conflictCols });
          if (error) throw new Error(error.message);
        }
      }

      for (const op of sequentialOps) {
        if (op.type === 'set') {
          await setDoc(op.ref, op.data ?? {}, { merge: op.merge });
        } else if (op.type === 'update') {
          await updateDoc(op.ref, op.data ?? {});
        } else {
          await deleteDoc(op.ref);
        }
      }

      for (const [table, group] of deletesByTable.entries()) {
        for (let i = 0; i < group.ids.length; i += 100) {
          const slice = group.ids.slice(i, i + 100);
          const { error } = await supabase.from(table).delete().in('id', slice);
          if (error) throw new Error(error.message);
        }
      }
    },
  };
  return batch;
}

let channelCounter = 0;

export function onSnapshot(
  ref: DocRef,
  onNext: (snap: DocSnapshot) => void,
  onError?: (err: Error) => void
): () => void;
export function onSnapshot(
  target: CollectionRef | QueryRef,
  onNext: (snap: QuerySnapshot) => void,
  onError?: (err: Error) => void
): () => void;
export function onSnapshot(
  target: DocRef | CollectionRef | QueryRef,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onNext: (snap: any) => void,
  onError?: (err: Error) => void
): () => void {
  if (!isSupabaseConfigured) {
    if (onError) {
      onError(new Error('Supabase environment variables are not configured yet.'));
    }
    return () => {};
  }

  let disposed = false;
  let refetchTimer: number | null = null;
  let inFlight = false;
  let pendingRefetch = false;

  const meta =
    target.__kind === 'doc'
      ? resolveDocMeta(target.segments)
      : resolveCollectionMeta((target.__kind === 'query' ? target.col : target).segments);

  const runFetch = async () => {
    if (disposed) return;
    if (inFlight) {
      pendingRefetch = true;
      return;
    }
    inFlight = true;
    try {
      if (target.__kind === 'doc') {
        const snap = await getDoc(target);
        if (!disposed) onNext(snap);
      } else {
        const snap = await getDocs(target);
        if (!disposed) onNext(snap);
      }
    } catch (err) {
      if (!disposed && onError) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      inFlight = false;
      if (pendingRefetch && !disposed) {
        pendingRefetch = false;
        scheduleRefetch();
      }
    }
  };

  const scheduleRefetch = () => {
    if (disposed) return;
    if (refetchTimer !== null) return;
    refetchTimer = window.setTimeout(() => {
      refetchTimer = null;
      void runFetch();
    }, 180);
  };

  void runFetch();

  channelCounter += 1;
  const chanName = `rt_${meta.table}_${channelCounter}_${Date.now()}`;
  const filter = meta.deskId ? `desk_id=eq.${meta.deskId}` : undefined;
  const channel = supabase
    .channel(chanName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: meta.table,
        ...(filter ? { filter } : {}),
      },
      () => {
        scheduleRefetch();
      }
    )
    .subscribe();

  return () => {
    disposed = true;
    if (refetchTimer !== null) {
      window.clearTimeout(refetchTimer);
      refetchTimer = null;
    }
    void supabase.removeChannel(channel);
  };
}
