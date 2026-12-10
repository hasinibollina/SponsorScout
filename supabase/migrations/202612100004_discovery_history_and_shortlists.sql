-- Migration: Discovery History and Saved Shortlists
-- Safely creates or upgrades discovery_searches and discovery_shortlists with strict RLS policies.

-- 1. Discovery Searches table
create table if not exists public.discovery_searches (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  event_details jsonb not null default '{}'::jsonb,
  sponsor_results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.discovery_searches
  add column if not exists employee_id uuid references public.profiles(id) on delete cascade,
  add column if not exists event_details jsonb not null default '{}'::jsonb,
  add column if not exists sponsor_results jsonb not null default '[]'::jsonb,
  add column if not exists created_at timestamptz not null default now();

create index if not exists idx_discovery_searches_employee_created
on public.discovery_searches (employee_id, created_at desc);

-- 2. Saved Shortlists table
create table if not exists public.discovery_shortlists (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  discovery_id uuid not null references public.discovery_searches(id) on delete cascade,
  company_name text not null,
  sponsor_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.discovery_shortlists
  add column if not exists employee_id uuid references public.profiles(id) on delete cascade,
  add column if not exists discovery_id uuid references public.discovery_searches(id) on delete cascade,
  add column if not exists company_name text,
  add column if not exists sponsor_data jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz not null default now();

create index if not exists idx_discovery_shortlists_employee_created
on public.discovery_shortlists (employee_id, created_at desc);

create index if not exists idx_discovery_shortlists_discovery_id
on public.discovery_shortlists (discovery_id);

-- Prevent duplicate shortlist entries for the same employee, discovery, and sponsor
create unique index if not exists unique_discovery_shortlist_entry
on public.discovery_shortlists (employee_id, discovery_id, lower(company_name));

-- 3. Enable Row Level Security
alter table public.discovery_searches enable row level security;
alter table public.discovery_shortlists enable row level security;

-- Ensure authenticated role has table privileges (RLS enforces row ownership)
grant select, insert, delete on public.discovery_searches to authenticated;
grant select, insert, delete on public.discovery_shortlists to authenticated;

-- 4. RLS Policies for discovery_searches
drop policy if exists "Employee views own discovery searches or admin views all" on public.discovery_searches;
create policy "Employee views own discovery searches or admin views all"
on public.discovery_searches for select
using (
  employee_id = (select auth.uid())
  or public.is_admin()
);

drop policy if exists "Employee creates own discovery search" on public.discovery_searches;
create policy "Employee creates own discovery search"
on public.discovery_searches for insert
with check (
  employee_id = (select auth.uid())
);

drop policy if exists "Employee deletes own discovery search or admin deletes" on public.discovery_searches;
create policy "Employee deletes own discovery search or admin deletes"
on public.discovery_searches for delete
using (
  employee_id = (select auth.uid())
  or public.is_admin()
);

-- 5. RLS Policies for discovery_shortlists
drop policy if exists "Employee views own shortlists or admin views all" on public.discovery_shortlists;
create policy "Employee views own shortlists or admin views all"
on public.discovery_shortlists for select
using (
  employee_id = (select auth.uid())
  or public.is_admin()
);

drop policy if exists "Employee saves shortlist for own discovery search" on public.discovery_shortlists;
create policy "Employee saves shortlist for own discovery search"
on public.discovery_shortlists for insert
with check (
  employee_id = (select auth.uid())
  and exists (
    select 1
    from public.discovery_searches ds
    where ds.id = discovery_id
      and (ds.employee_id = (select auth.uid()) or public.is_admin())
  )
);

drop policy if exists "Employee deletes own shortlist or admin deletes" on public.discovery_shortlists;
create policy "Employee deletes own shortlist or admin deletes"
on public.discovery_shortlists for delete
using (
  employee_id = (select auth.uid())
  or public.is_admin()
);
