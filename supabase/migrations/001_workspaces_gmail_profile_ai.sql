-- ============================================================
-- REVOX — Migration 001
-- Workspaces (multi-business), Gmail two-way email, professional
-- profile, AI email instructions.
--
-- Run in the Supabase SQL Editor AFTER schema.sql (and seed.sql if used).
-- Safe to run more than once (idempotent).
-- ============================================================

-- ---------- WORKSPACES (one per business: Waqily, Biomedical, ...) ----------
create table if not exists workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text default '#1F3A5F',
  industry text,
  description text,
  ai_email_instructions text,      -- per-business instructions for AI-written email
  signature text,                  -- optional per-business email signature
  is_default boolean default false,
  created_at timestamptz default now()
);

-- Exactly one default workspace (used when "All businesses" is selected while creating records)
insert into workspaces (name, is_default, description)
select 'Main Business', true, 'Default workspace. Rename it or add more in Settings → Workspaces.'
where not exists (select 1 from workspaces);

-- ---------- Attach workspace_id to business data ----------
alter table companies         add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table contacts          add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table opportunities     add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table email_threads     add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table tasks             add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table appointments      add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table knowledge_sources add column if not exists workspace_id uuid references workspaces(id) on delete set null;
alter table ai_conversations  add column if not exists workspace_id uuid references workspaces(id) on delete set null;

-- Backfill existing rows into the default workspace
do $$
declare
  ws uuid;
  t text;
begin
  select id into ws from workspaces where is_default order by created_at limit 1;
  for t in select unnest(array['companies','contacts','opportunities','email_threads','tasks','appointments','knowledge_sources','ai_conversations'])
  loop
    execute format('update %I set workspace_id = $1 where workspace_id is null', t) using ws;
  end loop;
end $$;

create index if not exists idx_companies_ws     on companies (workspace_id);
create index if not exists idx_contacts_ws      on contacts (workspace_id);
create index if not exists idx_opps_ws          on opportunities (workspace_id);
create index if not exists idx_threads_ws       on email_threads (workspace_id);
create index if not exists idx_tasks_ws         on tasks (workspace_id);
create index if not exists idx_appts_ws         on appointments (workspace_id);

-- ---------- Contacts: remember where a contact came from, fast lookup by email ----------
alter table contacts add column if not exists source text default 'manual';
create index if not exists idx_contacts_email_lower on contacts (lower(email));

-- ---------- Email: Gmail linkage + richer message fields ----------
alter table email_threads add column if not exists gmail_thread_id text;
alter table email_threads add column if not exists last_direction text check (last_direction in ('inbound','outbound'));
create unique index if not exists uq_threads_gmail_thread on email_threads (gmail_thread_id) where gmail_thread_id is not null;

alter table email_threads drop constraint if exists email_threads_folder_check;
alter table email_threads add constraint email_threads_folder_check
  check (folder in ('inbox','sent','archive','waiting','drafts'));

alter table emails add column if not exists gmail_message_id text;
alter table emails add column if not exists rfc_message_id text;
alter table emails add column if not exists to_email text;
alter table emails add column if not exists to_name text;
alter table emails add column if not exists cc text;
alter table emails add column if not exists subject text;
alter table emails add column if not exists delivery_status text default 'received'
  check (delivery_status in ('draft','sending','sent','failed','received'));
alter table emails add column if not exists error text;
create unique index if not exists uq_emails_gmail_message on emails (gmail_message_id) where gmail_message_id is not null;

-- ---------- Connected mailbox (Gmail via OAuth) ----------
create table if not exists email_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  provider text not null default 'gmail' check (provider in ('gmail')),
  email text not null,
  display_name text,
  refresh_token_enc text not null,          -- AES-256-GCM encrypted by the server; never readable by the browser
  scopes text,
  status text not null default 'active' check (status in ('active','needs_reauth')),
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (user_id, email)
);

alter table email_accounts enable row level security;
drop policy if exists "own email account (read)" on email_accounts;
create policy "own email account (read)" on email_accounts for select using (user_id = auth.uid());

-- The browser/session client may only read non-secret columns.
-- Tokens are read and written exclusively by server code using the service-role key.
revoke all on email_accounts from anon, authenticated;
grant select (id, user_id, provider, email, display_name, status, last_sync_at, last_error, created_at, updated_at)
  on email_accounts to authenticated;

-- ---------- Professional profile (one row per user) ----------
create table if not exists user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  job_title text,
  company_name text,
  work_email text,
  work_phone text,
  mobile_phone text,
  whatsapp text,
  location text,
  timezone text default 'Africa/Dar_es_Salaam',
  languages text,
  bio text,
  expertise text,
  education text,
  linkedin_url text,
  website_url text,
  signature text,
  updated_at timestamptz default now()
);
alter table user_profiles enable row level security;
drop policy if exists "own profile" on user_profiles;
create policy "own profile" on user_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- AI email instructions ----------
create table if not exists ai_email_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  global_instructions text,
  tone text default 'friendly-professional' check (tone in ('formal','friendly-professional','direct')),
  default_language text default 'auto',
  length text default 'standard' check (length in ('short','standard','detailed')),
  greeting_style text,
  signoff_style text,
  always_avoid text,
  always_include text,
  example_emails text,
  updated_at timestamptz default now()
);
alter table ai_email_settings enable row level security;
drop policy if exists "own ai email settings" on ai_email_settings;
create policy "own ai email settings" on ai_email_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists ai_email_presets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workspace_id uuid references workspaces(id) on delete cascade,
  name text not null,
  instructions text not null,
  created_at timestamptz default now()
);
alter table ai_email_presets enable row level security;
drop policy if exists "own ai email presets" on ai_email_presets;
create policy "own ai email presets" on ai_email_presets for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- AI conversations belong to a user ----------
alter table ai_conversations add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
create index if not exists idx_ai_conv_user on ai_conversations (user_id, created_at desc);

-- ---------- RLS for workspaces (same single-owner model as the rest of the app) ----------
alter table workspaces enable row level security;
drop policy if exists "Authenticated full access" on workspaces;
create policy "Authenticated full access" on workspaces for all
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
