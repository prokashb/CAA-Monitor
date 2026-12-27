-- =========================================================================
-- Ranaghat-I BDO CAA Desk — Complete Supabase Schema, RLS & Realtime Setup
-- Run this entire script in: Supabase Dashboard -> SQL Editor -> New Query
-- Safe to re-run (idempotent).
-- =========================================================================

create extension if not exists pgcrypto;

-- 1. Core Tables
create table if not exists public.admins (
  uid text primary key,
  email text,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.users (
  uid text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.desks (
  desk_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.portal_state (
  desk_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.portal_settings (
  desk_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.members (
  desk_id text not null,
  uid text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (desk_id, uid)
);

create table if not exists public.member_requests (
  desk_id text not null,
  uid text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (desk_id, uid)
);

create table if not exists public.deo_roster (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_deo_roster_desk on public.deo_roster (desk_id);

create table if not exists public.deo_schedules (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_deo_schedules_desk on public.deo_schedules (desk_id);

create table if not exists public.deo_attendance (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_deo_attendance_desk on public.deo_attendance (desk_id);

create table if not exists public.morning_snapshots (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_morning_snapshots_desk on public.morning_snapshots (desk_id);

create table if not exists public.dispatch_lots (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_dispatch_lots_desk on public.dispatch_lots (desk_id);

create table if not exists public.shift_logs (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_shift_logs_desk on public.shift_logs (desk_id);

create table if not exists public.handovers (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_handovers_desk on public.handovers (desk_id);

create table if not exists public.excel_imports (
  id text primary key,
  desk_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_excel_imports_desk on public.excel_imports (desk_id);

create table if not exists public.case_chunks (
  id text primary key,
  desk_id text not null,
  ias_officer text,
  chunk_index integer not null default 0,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_case_chunks_desk_officer on public.case_chunks (desk_id, ias_officer, chunk_index);

create table if not exists public.excel_rollback_chunks (
  id text primary key,
  desk_id text not null,
  import_id text,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_excel_rollback_chunks_desk_import on public.excel_rollback_chunks (desk_id, import_id);

create table if not exists public.calling_queue_chunks (
  id text primary key,
  desk_id text not null,
  chunk_index integer not null default 0,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_calling_queue_chunks_desk on public.calling_queue_chunks (desk_id, chunk_index);

create table if not exists public.calling_logs (
  id text primary key,
  desk_id text not null,
  created_at timestamptz not null default now(),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists idx_calling_logs_desk_created on public.calling_logs (desk_id, created_at desc);

-- =========================================================================
-- 2. Security Helper Functions (SECURITY DEFINER, stable search_path)
-- =========================================================================

create or replace function public.is_verified_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and (
      coalesce(auth.jwt() ->> 'email_verified', '') = 'true'
      or coalesce(auth.jwt() -> 'user_metadata' ->> 'email_verified', '') = 'true'
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') = 'google'
      or coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
    );
$$;

create or replace function public.is_bootstrapped_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_verified_user()
    and lower(coalesce(auth.jwt() ->> 'email', '')) = 'prokashbarman@gmail.com';
$$;

create or replace function public.is_listed_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_verified_user()
    and exists (
      select 1 from public.admins a
      where a.uid = auth.uid()::text
    );
$$;

create or replace function public.is_desk_admin(p_desk_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_bootstrapped_admin()
    or (
      public.is_verified_user()
      and (
        exists (
          select 1 from public.admins a
          where a.uid = auth.uid()::text
        )
        or exists (
          select 1 from public.members m
          where m.desk_id = p_desk_id
            and m.uid = auth.uid()::text
            and m.data ->> 'status' = 'active'
            and m.data ->> 'accessLevel' = 'admin'
        )
      )
    );
$$;

create or replace function public.is_authorized_desk_user(p_desk_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_desk_admin(p_desk_id)
    or (
      public.is_verified_user()
      and exists (
        select 1 from public.members m
        where m.desk_id = p_desk_id
          and m.uid = auth.uid()::text
          and m.data ->> 'status' = 'active'
      )
    );
$$;

create or replace function public.is_desk_editor(p_desk_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_desk_admin(p_desk_id)
    or (
      public.is_verified_user()
      and exists (
        select 1 from public.members m
        where m.desk_id = p_desk_id
          and m.uid = auth.uid()::text
          and m.data ->> 'status' = 'active'
          and m.data ->> 'accessLevel' in ('admin', 'full')
      )
    );
$$;

create or replace function public.is_desk_deo_or_editor(p_desk_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_desk_editor(p_desk_id)
    or (
      public.is_verified_user()
      and exists (
        select 1 from public.members m
        where m.desk_id = p_desk_id
          and m.uid = auth.uid()::text
          and m.data ->> 'status' = 'active'
          and m.data ->> 'accessLevel' in ('admin', 'full', 'deo')
      )
    );
$$;

-- =========================================================================
-- 3. Enable Row Level Security (RLS) on Every Table
-- =========================================================================

alter table public.admins enable row level security;
alter table public.users enable row level security;
alter table public.desks enable row level security;
alter table public.portal_state enable row level security;
alter table public.portal_settings enable row level security;
alter table public.members enable row level security;
alter table public.member_requests enable row level security;
alter table public.deo_roster enable row level security;
alter table public.deo_schedules enable row level security;
alter table public.deo_attendance enable row level security;
alter table public.morning_snapshots enable row level security;
alter table public.dispatch_lots enable row level security;
alter table public.shift_logs enable row level security;
alter table public.handovers enable row level security;
alter table public.excel_imports enable row level security;
alter table public.case_chunks enable row level security;
alter table public.excel_rollback_chunks enable row level security;
alter table public.calling_queue_chunks enable row level security;
alter table public.calling_logs enable row level security;

-- Drop existing policies so script is safely idempotent
do $$
declare
  rec record;
begin
  for rec in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'admins','users','desks','portal_state','portal_settings','members','member_requests',
        'deo_roster','deo_schedules','deo_attendance','morning_snapshots',
        'dispatch_lots','shift_logs','handovers','excel_imports','case_chunks',
        'excel_rollback_chunks','calling_queue_chunks','calling_logs'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', rec.policyname, rec.schemaname, rec.tablename);
  end loop;
end $$;

-- 3.1 admins
create policy admins_select on public.admins
  for select using (
    auth.uid()::text = uid or public.is_bootstrapped_admin() or public.is_listed_admin()
  );
create policy admins_write on public.admins
  for all using (
    public.is_bootstrapped_admin() or public.is_listed_admin()
  )
  with check (
    public.is_bootstrapped_admin() or public.is_listed_admin()
  );

-- 3.1b users (own profile + admin)
create policy users_select on public.users
  for select using (
    auth.uid()::text = uid or public.is_bootstrapped_admin() or public.is_listed_admin()
  );
create policy users_write on public.users
  for all using (
    auth.uid()::text = uid or public.is_bootstrapped_admin() or public.is_listed_admin()
  )
  with check (
    auth.uid()::text = uid or public.is_bootstrapped_admin() or public.is_listed_admin()
  );

-- 3.1c desks (authorized read; DEO/Editor update; Admin/Editor create/delete)
create policy desks_select on public.desks
  for select using (public.is_authorized_desk_user(desk_id));
create policy desks_insert on public.desks
  for insert with check (public.is_desk_editor(desk_id));
create policy desks_update on public.desks
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy desks_delete on public.desks
  for delete using (public.is_desk_admin(desk_id));

-- 3.2 portal_state (public aggregate read for landing page; DEO/Editor/Admin write)
create policy portal_state_select_public on public.portal_state
  for select using (true);
create policy portal_state_insert on public.portal_state
  for insert with check (public.is_desk_editor(desk_id));
create policy portal_state_update on public.portal_state
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy portal_state_delete on public.portal_state
  for delete using (public.is_desk_admin(desk_id));

-- 3.3 portal_settings
create policy portal_settings_select on public.portal_settings
  for select using (public.is_authorized_desk_user(desk_id));
create policy portal_settings_write on public.portal_settings
  for all using (public.is_desk_admin(desk_id))
  with check (public.is_desk_admin(desk_id));

-- 3.4 members
create policy members_select on public.members
  for select using (
    auth.uid()::text = uid or public.is_desk_admin(desk_id)
  );
create policy members_write on public.members
  for all using (public.is_desk_admin(desk_id))
  with check (public.is_desk_admin(desk_id));

-- 3.5 member_requests (self-service pending requests; admin approves/rejects)
create policy member_requests_select on public.member_requests
  for select using (
    auth.uid()::text = uid or public.is_desk_admin(desk_id)
  );
create policy member_requests_insert_self on public.member_requests
  for insert with check (
    public.is_verified_user()
    and auth.uid()::text = uid
    and data ->> 'status' = 'pending'
    and data ->> 'requestedAccessLevel' in ('view', 'full', 'deo')
  );
create policy member_requests_update on public.member_requests
  for update using (
    public.is_desk_admin(desk_id)
    or (public.is_verified_user() and auth.uid()::text = uid)
  )
  with check (
    public.is_desk_admin(desk_id)
    or (
      public.is_verified_user()
      and auth.uid()::text = uid
      and data ->> 'status' = 'pending'
      and data ->> 'requestedAccessLevel' in ('view', 'full', 'deo')
    )
  );
create policy member_requests_delete on public.member_requests
  for delete using (public.is_desk_admin(desk_id));

-- 3.6 deo_roster
create policy deo_roster_select on public.deo_roster
  for select using (public.is_authorized_desk_user(desk_id));
create policy deo_roster_write on public.deo_roster
  for all using (public.is_desk_admin(desk_id))
  with check (public.is_desk_admin(desk_id));

-- 3.7 deo_schedules
create policy deo_schedules_select on public.deo_schedules
  for select using (public.is_authorized_desk_user(desk_id));
create policy deo_schedules_insert on public.deo_schedules
  for insert with check (public.is_desk_editor(desk_id));
create policy deo_schedules_update on public.deo_schedules
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy deo_schedules_delete on public.deo_schedules
  for delete using (public.is_desk_editor(desk_id));

-- 3.8 deo_attendance
create policy deo_attendance_select on public.deo_attendance
  for select using (public.is_authorized_desk_user(desk_id));
create policy deo_attendance_insert on public.deo_attendance
  for insert with check (public.is_desk_deo_or_editor(desk_id));
create policy deo_attendance_update on public.deo_attendance
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy deo_attendance_delete on public.deo_attendance
  for delete using (public.is_desk_admin(desk_id));

-- 3.9 morning_snapshots (public aggregate read for Daily Increment Report)
create policy morning_snapshots_select_public on public.morning_snapshots
  for select using (true);
create policy morning_snapshots_write on public.morning_snapshots
  for all using (public.is_desk_editor(desk_id))
  with check (public.is_desk_editor(desk_id));

-- 3.10 dispatch_lots
create policy dispatch_lots_select on public.dispatch_lots
  for select using (public.is_authorized_desk_user(desk_id));
create policy dispatch_lots_write on public.dispatch_lots
  for all using (public.is_desk_editor(desk_id))
  with check (public.is_desk_editor(desk_id));

-- 3.11 shift_logs
create policy shift_logs_select on public.shift_logs
  for select using (public.is_authorized_desk_user(desk_id));
create policy shift_logs_insert on public.shift_logs
  for insert with check (public.is_desk_deo_or_editor(desk_id));
create policy shift_logs_update on public.shift_logs
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy shift_logs_delete on public.shift_logs
  for delete using (public.is_desk_admin(desk_id));

-- 3.12 handovers
create policy handovers_select on public.handovers
  for select using (public.is_authorized_desk_user(desk_id));
create policy handovers_write on public.handovers
  for all using (public.is_desk_editor(desk_id))
  with check (public.is_desk_editor(desk_id));

-- 3.13 excel_imports
create policy excel_imports_select on public.excel_imports
  for select using (public.is_authorized_desk_user(desk_id));
create policy excel_imports_write on public.excel_imports
  for all using (public.is_desk_editor(desk_id))
  with check (public.is_desk_editor(desk_id));

-- 3.14 case_chunks (authorized read; DEO/Editor update; Editor create/delete)
create policy case_chunks_select on public.case_chunks
  for select using (public.is_authorized_desk_user(desk_id));
create policy case_chunks_insert on public.case_chunks
  for insert with check (public.is_desk_editor(desk_id));
create policy case_chunks_update on public.case_chunks
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy case_chunks_delete on public.case_chunks
  for delete using (public.is_desk_editor(desk_id));

-- 3.15 excel_rollback_chunks
create policy excel_rollback_chunks_select on public.excel_rollback_chunks
  for select using (public.is_authorized_desk_user(desk_id));
create policy excel_rollback_chunks_write on public.excel_rollback_chunks
  for all using (public.is_desk_editor(desk_id))
  with check (public.is_desk_editor(desk_id));

-- 3.16 calling_queue_chunks (open public read for no-login Calling Desk; DEO/Editor manage)
create policy calling_queue_chunks_select_public on public.calling_queue_chunks
  for select using (true);
create policy calling_queue_chunks_write on public.calling_queue_chunks
  for all using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));

-- 3.17 calling_logs (open public read & validated insert for Calling Desk; DEO/Editor update; Admin delete)
create policy calling_logs_select_public on public.calling_logs
  for select using (true);
create policy calling_logs_insert_public on public.calling_logs
  for insert with check (
    length(coalesce(desk_id, '')) between 1 and 64
    and length(coalesce(data ->> 'appId', '')) between 1 and 60
    and length(coalesce(data ->> 'callerName', '')) between 2 and 120
    and data ->> 'iasOfficer' in ('suboor', 'saksham')
    and data ->> 'category' in ('rescheduled_normal', 'deficiency_before_verification', 'deficiency_after_verification')
    and data ->> 'callOutcome' in ('attended', 'not_received', 'will_attend_next_day')
  );
create policy calling_logs_update on public.calling_logs
  for update using (public.is_desk_deo_or_editor(desk_id))
  with check (public.is_desk_deo_or_editor(desk_id));
create policy calling_logs_delete on public.calling_logs
  for delete using (public.is_desk_admin(desk_id));

-- =========================================================================
-- 4. Enable Supabase Realtime Live Sync on All Tables
-- =========================================================================

do $$
declare
  tbl text;
  tbls text[] := array[
    'admins','users','desks','portal_state','portal_settings','members','member_requests',
    'deo_roster','deo_schedules','deo_attendance','morning_snapshots',
    'dispatch_lots','shift_logs','handovers','excel_imports','case_chunks',
    'excel_rollback_chunks','calling_queue_chunks','calling_logs'
  ];
begin
  foreach tbl in array tbls loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
