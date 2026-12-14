-- Migration: Enforce exclusive sponsor allocation, max 2 follow-ups,
-- 20-40 daily outgoing email limits, and sponsor response tracking.

-- 1. Extend sponsors table for follow-up & response tracking
alter table public.sponsors
  add column if not exists followup_count integer not null default 0,
  add column if not exists initial_email_sent_at timestamptz,
  add column if not exists last_contacted_at timestamptz,
  add column if not exists response_notes text,
  add column if not exists responded_at timestamptz,
  add column if not exists unverified_flags jsonb not null default '[]'::jsonb;

alter table public.sponsors
  drop constraint if exists sponsors_followup_count_check;

alter table public.sponsors
  add constraint sponsors_followup_count_check
  check (followup_count >= 0 and followup_count <= 2);

alter table public.sponsors
  drop constraint if exists sponsors_status_check;

alter table public.sponsors
  add constraint sponsors_status_check
  check (
    status in (
      'not_contacted',
      'contacted',
      'follow_up',
      'interested',
      'ready_to_sponsor',
      'declined'
    )
  );

-- 2. Extend approval_requests to store follow-up sequence & unverified flags
alter table public.approval_requests
  add column if not exists followup_number integer,
  add column if not exists unverified_flags jsonb not null default '[]'::jsonb;

-- 3. Prevent an employee from claiming or being assigned a sponsor already dealt with by another employee
create or replace function public.enforce_sponsor_exclusivity_and_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sponsor public.sponsors%rowtype;
  v_pending_count integer;
begin
  select *
  into v_sponsor
  from public.sponsors
  where id = new.sponsor_id
  for update;

  if not found then
    raise exception 'Sponsor not found.';
  end if;

  if new.action_type = 'sponsor_claim' then
    if v_sponsor.assigned_employee_id is not null
       and v_sponsor.assigned_employee_id <> new.requested_by then
      raise exception 'This sponsor is already allocated to another employee.';
    end if;

    select count(*)
    into v_pending_count
    from public.approval_requests
    where sponsor_id = new.sponsor_id
      and action_type = 'sponsor_claim'
      and requested_by = new.requested_by
      and status = 'pending';

    if v_pending_count > 0 then
      raise exception 'You already have a pending ownership request for this sponsor.';
    end if;
  end if;

  if new.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
    if v_sponsor.assigned_employee_id is distinct from new.requested_by then
      raise exception 'Only the assigned employee can request outreach for this sponsor.';
    end if;

    select count(*)
    into v_pending_count
    from public.approval_requests
    where sponsor_id = new.sponsor_id
      and action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2')
      and status = 'pending';

    if v_pending_count > 0 then
      raise exception 'There is already an outreach draft pending Admin approval for this sponsor.';
    end if;

    if new.action_type = 'initial_email' and v_sponsor.initial_email_sent_at is not null then
      raise exception 'Initial email has already been sent for this sponsor. Use a follow-up instead.';
    end if;

    if new.action_type in ('follow_up', 'follow_up_1', 'follow_up_2') then
      if v_sponsor.initial_email_sent_at is null then
        raise exception 'Initial outreach email must be approved and sent before sending a follow-up.';
      end if;

      if v_sponsor.followup_count >= 2 then
        raise exception 'Maximum of 2 follow-ups reached for this sponsor.';
      end if;

      if v_sponsor.status = 'declined' then
        raise exception 'Cannot send follow-ups to a sponsor who has declined.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_sponsor_exclusivity_and_limits on public.approval_requests;
create trigger trg_enforce_sponsor_exclusivity_and_limits
before insert on public.approval_requests
for each row execute procedure public.enforce_sponsor_exclusivity_and_limits();

-- Prevent direct reassignment of an already-allocated sponsor
create or replace function public.prevent_sponsor_reassignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.assigned_employee_id is not null
     and new.assigned_employee_id is distinct from old.assigned_employee_id then
    raise exception 'A sponsor allocated to one employee cannot be reassigned to another employee.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_sponsor_reassignment on public.sponsors;
create trigger trg_prevent_sponsor_reassignment
before update on public.sponsors
for each row execute procedure public.prevent_sponsor_reassignment();

-- 4. Update RLS policies so employees can view unassigned sponsors for claiming
--    and claim unassigned sponsors safely without modifying someone else's sponsor
drop policy if exists "Admin or assigned employee views sponsor" on public.sponsors;
create policy "Authenticated users view sponsors for allocation checks"
on public.sponsors for select
using (
  public.is_admin()
  or assigned_employee_id = (select auth.uid())
  or assigned_employee_id is null
);

drop policy if exists "Admin or employee creates own sponsor" on public.sponsors;
create policy "Admin or authenticated employee creates sponsor"
on public.sponsors for insert
with check (
  public.is_admin()
  or assigned_employee_id is null
  or assigned_employee_id = (select auth.uid())
);

drop policy if exists "Assigned employee requests approval" on public.approval_requests;
create policy "Employee requests claim or assigned outreach approval"
on public.approval_requests for insert
with check (
  requested_by = (select auth.uid())
  and (
    (
      action_type = 'sponsor_claim'
      and exists (
        select 1 from public.sponsors
        where id = sponsor_id
        and assigned_employee_id is null
      )
    )
    or (
      action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2')
      and exists (
        select 1 from public.sponsors
        where id = sponsor_id
        and assigned_employee_id = (select auth.uid())
      )
    )
  )
);

-- 5. Exclusive sponsor claim approval RPC
create or replace function public.review_sponsor_claim(
  p_approval_id uuid,
  p_decision text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := (select auth.uid());
  v_approval public.approval_requests%rowtype;
  v_sponsor public.sponsors%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only admins can review sponsor claims.';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.';
  end if;

  select *
  into v_approval
  from public.approval_requests
  where id = p_approval_id
    and action_type = 'sponsor_claim'
    and status = 'pending'
  for update;

  if not found then
    raise exception 'Pending sponsor claim request not found.';
  end if;

  select *
  into v_sponsor
  from public.sponsors
  where id = v_approval.sponsor_id
  for update;

  if p_decision = 'approved' then
    if v_sponsor.assigned_employee_id is not null
       and v_sponsor.assigned_employee_id <> v_approval.requested_by then
      raise exception 'This sponsor is already allocated to another employee.';
    end if;

    update public.sponsors
    set assigned_employee_id = v_approval.requested_by,
        updated_at = now()
    where id = v_sponsor.id;

    insert into public.sponsor_assignments (sponsor_id, employee_id, assigned_by)
    values (v_sponsor.id, v_approval.requested_by, v_admin_id);

    -- Reject competing pending claims for the same sponsor
    update public.approval_requests
    set status = 'rejected',
        reviewed_by = v_admin_id,
        reviewed_at = now()
    where sponsor_id = v_sponsor.id
      and action_type = 'sponsor_claim'
      and status = 'pending'
      and id <> p_approval_id;
  end if;

  update public.approval_requests
  set status = p_decision,
      reviewed_by = v_admin_id,
      reviewed_at = now()
  where id = p_approval_id;

  insert into public.audit_logs (actor_id, sponsor_id, action, details)
  values (
    v_admin_id,
    v_sponsor.id,
    'review_sponsor_claim',
    jsonb_build_object(
      'decision', p_decision,
      'requested_by', v_approval.requested_by
    )
  );
end;
$$;

-- 6. Daily outgoing email usage helper (handles 20-40/day volume, hard cap 40/day)
create or replace function public.get_daily_outgoing_email_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  v_sent_today integer;
  v_daily_min integer := 20;
  v_daily_max integer := 40;
begin
  select count(*)
  into v_sent_today
  from public.email_history
  where direction = 'sent'
    and sent_at >= date_trunc('day', now());

  return jsonb_build_object(
    'sent_today', v_sent_today,
    'daily_min_target', v_daily_min,
    'daily_max_limit', v_daily_max,
    'remaining_today', greatest(v_daily_max - v_sent_today, 0)
  );
end;
$$;

-- 7. Atomic email approval & dispatch recording RPC (enforces 40/day max & max 2 follow-ups)
create or replace function public.review_outreach_email(
  p_approval_id uuid,
  p_decision text,
  p_daily_limit integer default 40
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := (select auth.uid());
  v_approval public.approval_requests%rowtype;
  v_sponsor public.sponsors%rowtype;
  v_sent_today integer;
  v_is_followup boolean;
  v_next_status text;
begin
  if not public.is_admin() then
    raise exception 'Only admins can review outreach drafts.';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.';
  end if;

  select *
  into v_approval
  from public.approval_requests
  where id = p_approval_id
    and action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2')
    and status = 'pending'
  for update;

  if not found then
    raise exception 'Pending outreach email request not found.';
  end if;

  select *
  into v_sponsor
  from public.sponsors
  where id = v_approval.sponsor_id
  for update;

  if p_decision = 'rejected' then
    update public.approval_requests
    set status = 'rejected',
        reviewed_by = v_admin_id,
        reviewed_at = now()
    where id = p_approval_id;

    insert into public.audit_logs (actor_id, sponsor_id, action, details)
    values (
      v_admin_id,
      v_sponsor.id,
      'reject_outreach_email',
      jsonb_build_object('approval_id', p_approval_id, 'action_type', v_approval.action_type)
    );

    return jsonb_build_object('decision', 'rejected');
  end if;

  -- Enforce daily outgoing limit (20-40/day capacity, max 40/day)
  select count(*)
  into v_sent_today
  from public.email_history
  where direction = 'sent'
    and sent_at >= date_trunc('day', now());

  if v_sent_today >= p_daily_limit then
    raise exception 'Daily outgoing email limit (% emails/day) reached. Please approve remaining drafts tomorrow.', p_daily_limit;
  end if;

  v_is_followup := v_approval.action_type in ('follow_up', 'follow_up_1', 'follow_up_2');

  if not v_is_followup and v_sponsor.initial_email_sent_at is not null then
    raise exception 'Initial email has already been sent for this sponsor.';
  end if;

  if v_is_followup and v_sponsor.followup_count >= 2 then
    raise exception 'Maximum of 2 follow-ups reached for this sponsor.';
  end if;

  update public.approval_requests
  set status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = now()
  where id = p_approval_id;

  insert into public.email_history (
    sponsor_id,
    approval_id,
    sender_id,
    recipient_email,
    subject,
    message,
    direction,
    sent_at
  )
  values (
    v_sponsor.id,
    v_approval.id,
    v_approval.requested_by,
    v_approval.recipient_email,
    v_approval.subject,
    v_approval.message,
    'sent',
    now()
  );

  v_next_status := case
    when v_sponsor.status in ('interested', 'ready_to_sponsor', 'declined') then v_sponsor.status
    when v_is_followup then 'follow_up'
    else 'contacted'
  end;

  update public.sponsors
  set followup_count = case when v_is_followup then followup_count + 1 else followup_count end,
      initial_email_sent_at = coalesce(initial_email_sent_at, case when not v_is_followup then now() else initial_email_sent_at end),
      last_contacted_at = now(),
      status = v_next_status,
      updated_at = now()
  where id = v_sponsor.id;

  insert into public.audit_logs (actor_id, sponsor_id, action, details)
  values (
    v_admin_id,
    v_sponsor.id,
    'approve_and_send_outreach_email',
    jsonb_build_object(
      'approval_id', p_approval_id,
      'action_type', v_approval.action_type,
      'recipient_email', v_approval.recipient_email,
      'sent_today', v_sent_today + 1
    )
  );

  return jsonb_build_object(
    'decision', 'approved',
    'sent_today', v_sent_today + 1,
    'daily_limit', p_daily_limit,
    'followup_count', case when v_is_followup then v_sponsor.followup_count + 1 else v_sponsor.followup_count end
  );
end;
$$;

-- 8. Record sponsor response (interested, ready_to_sponsor, declined, follow_up, etc.)
create or replace function public.record_sponsor_response(
  p_sponsor_id uuid,
  p_response_status text,
  p_response_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_sponsor public.sponsors%rowtype;
begin
  if p_response_status not in (
    'not_contacted',
    'contacted',
    'follow_up',
    'interested',
    'ready_to_sponsor',
    'declined'
  ) then
    raise exception 'Invalid sponsor response status: %', p_response_status;
  end if;

  select *
  into v_sponsor
  from public.sponsors
  where id = p_sponsor_id
  for update;

  if not found then
    raise exception 'Sponsor not found.';
  end if;

  if not public.is_admin() and v_sponsor.assigned_employee_id is distinct from v_actor_id then
    raise exception 'Only the assigned employee or an admin can update sponsor response.';
  end if;

  update public.sponsors
  set status = p_response_status,
      response_notes = nullif(trim(coalesce(p_response_notes, '')), ''),
      responded_at = now(),
      updated_at = now()
  where id = p_sponsor_id;

  if nullif(trim(coalesce(p_response_notes, '')), '') is not null then
    insert into public.email_history (
      sponsor_id,
      sender_id,
      recipient_email,
      subject,
      message,
      direction,
      sent_at
    )
    values (
      p_sponsor_id,
      v_actor_id,
      v_sponsor.contact_email,
      'Sponsor Response: ' || replace(p_response_status, '_', ' '),
      trim(p_response_notes),
      'received',
      now()
    );
  end if;

  insert into public.audit_logs (actor_id, sponsor_id, action, details)
  values (
    v_actor_id,
    p_sponsor_id,
    'record_sponsor_response',
    jsonb_build_object(
      'status', p_response_status,
      'notes', p_response_notes
    )
  );
end;
$$;

-- 9. Allow Admins to record outgoing email history directly and backfill already-approved outreach drafts
grant select, insert on public.email_history to authenticated;

drop policy if exists "Admin inserts email history" on public.email_history;
create policy "Admin inserts email history"
on public.email_history for insert
with check (public.is_admin());

insert into public.email_history (
  sponsor_id,
  approval_id,
  sender_id,
  recipient_email,
  subject,
  message,
  direction,
  sent_at
)
select
  ar.sponsor_id,
  ar.id,
  ar.requested_by,
  ar.recipient_email,
  ar.subject,
  ar.message,
  'sent',
  coalesce(ar.reviewed_at, ar.created_at, now())
from public.approval_requests ar
where ar.status = 'approved'
  and ar.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2')
  and not exists (
    select 1 from public.email_history eh where eh.approval_id = ar.id
  );

notify pgrst, 'reload schema';
