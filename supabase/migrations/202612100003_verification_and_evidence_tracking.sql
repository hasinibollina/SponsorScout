-- Migration: Sponsor Verification and Evidence Tracking System
-- Adds verification levels, last_checked_at timestamps, and structured evidence tracking
-- without altering follow-up limits, sponsor response status, daily email limits, or ownership logic.

-- 1. Extend public.sponsors with verification and evidence tracking fields
alter table public.sponsors
  add column if not exists verification_level text not null default 'unverified',
  add column if not exists verification_summary text,
  add column if not exists evidence_items jsonb not null default '[]'::jsonb,
  add column if not exists research_sources jsonb not null default '[]'::jsonb,
  add column if not exists last_checked_at timestamptz;

alter table public.sponsors
  drop constraint if exists sponsors_verification_level_check;

alter table public.sponsors
  add constraint sponsors_verification_level_check
  check (verification_level in ('verified', 'partially_verified', 'unverified'));

-- 2. Normalized evidence table for per-claim auditability and source URLs
create table if not exists public.sponsor_evidence (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references public.sponsors(id) on delete cascade,
  claim text not null,
  category text not null
    check (category in ('confirmed_sponsorship', 'general_company_info')),
  activity_type text not null default 'company_profile'
    check (
      activity_type in (
        'previous_sponsorship',
        'partnership',
        'event_support',
        'csr_activity',
        'company_profile'
      )
    ),
  source_url text,
  verification_status text not null default 'unverified'
    check (verification_status in ('verified', 'partially_verified', 'unverified')),
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_sponsor_evidence_sponsor_id
on public.sponsor_evidence (sponsor_id);

-- 3. Enable Row Level Security on sponsor_evidence
alter table public.sponsor_evidence enable row level security;

drop policy if exists "Authenticated users view permitted sponsor evidence" on public.sponsor_evidence;
create policy "Authenticated users view permitted sponsor evidence"
on public.sponsor_evidence for select
using (
  public.is_admin()
  or exists (
    select 1 from public.sponsors s
    where s.id = sponsor_evidence.sponsor_id
      and (
        s.assigned_employee_id = (select auth.uid())
        or s.assigned_employee_id is null
      )
  )
);

drop policy if exists "Admin or employee inserts evidence for permitted sponsor" on public.sponsor_evidence;
create policy "Admin or employee inserts evidence for permitted sponsor"
on public.sponsor_evidence for insert
with check (
  public.is_admin()
  or exists (
    select 1 from public.sponsors s
    where s.id = sponsor_evidence.sponsor_id
      and (
        s.assigned_employee_id = (select auth.uid())
        or s.assigned_employee_id is null
      )
  )
);

drop policy if exists "Admin or assigned employee deletes own sponsor evidence" on public.sponsor_evidence;
create policy "Admin or assigned employee deletes own sponsor evidence"
on public.sponsor_evidence for delete
using (
  public.is_admin()
  or exists (
    select 1 from public.sponsors s
    where s.id = sponsor_evidence.sponsor_id
      and s.assigned_employee_id = (select auth.uid())
  )
);
