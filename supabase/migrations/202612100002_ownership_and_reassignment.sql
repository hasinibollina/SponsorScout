-- Migration: Sponsor Ownership Locks, Rejection Reasons, Admin Reassignment, and Full Audit Trail
-- Preserves existing schema, auth, outreach limits, and communication approval rules.

-- 1. Track pending ownership claim state directly on sponsors so other employees
--    cannot claim a sponsor while another employee's request is pending.
alter table public.sponsors
  add column if not exists has_pending_claim boolean not null default false;

-- Sync any existing pending claims
update public.sponsors s
set has_pending_claim = exists (
  select 1
  from public.approval_requests ar
  where ar.sponsor_id = s.id
    and ar.action_type = 'sponsor_claim'
    and ar.status = 'pending'
);

-- 2. Store rejection reason on approval_requests and assignment history details on sponsor_assignments
alter table public.approval_requests
  add column if not exists rejection_reason text;

alter table public.sponsor_assignments
  add column if not exists previous_employee_id uuid references public.profiles(id),
  add column if not exists reason text;

-- 3. Enforce at most ONE pending sponsor_claim per sponsor at the database level
--    (handles simultaneous ownership requests safely via unique partial index).
--    If duplicate pending claims somehow exist from prior runs, keep only the earliest before indexing.
with ranked_pending as (
  select
    id,
    row_number() over (partition by sponsor_id order by created_at asc, id asc) as rn
  from public.approval_requests
  where action_type = 'sponsor_claim'
    and status = 'pending'
)
update public.approval_requests
set status = 'rejected',
    rejection_reason = 'Superseded by an earlier pending ownership request.'
where id in (
  select id from ranked_pending where rn > 1
);

create unique index if not exists unique_pending_sponsor_claim_per_sponsor
on public.approval_requests (sponsor_id)
where action_type = 'sponsor_claim' and status = 'pending';

-- 4. Update pre-insert trigger on approval_requests to block duplicate/concurrent claims
--    regardless of which employee submitted the existing pending request.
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
    if v_sponsor.assigned_employee_id is not null then
      if v_sponsor.assigned_employee_id = new.requested_by then
        raise exception 'This sponsor is already assigned to you.';
      else
        raise exception 'This sponsor is already allocated to another employee.';
      end if;
    end if;

    select count(*)
    into v_pending_count
    from public.approval_requests
    where sponsor_id = new.sponsor_id
      and action_type = 'sponsor_claim'
      and status = 'pending';

    if v_pending_count > 0 then
      raise exception 'An ownership request for this sponsor is already pending Admin approval.';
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

-- 5. Sync sponsors.has_pending_claim and audit ownership requests automatically
create or replace function public.sync_pending_claim_and_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_has_pending boolean;
begin
  if (tg_op = 'INSERT' and new.action_type = 'sponsor_claim') then
    perform set_config('app.allow_pending_claim_sync', 'true', true);
    update public.sponsors
    set has_pending_claim = (new.status = 'pending'),
        updated_at = now()
    where id = new.sponsor_id;

    insert into public.audit_logs (actor_id, sponsor_id, action, details)
    values (
      new.requested_by,
      new.sponsor_id,
      'ownership_requested',
      jsonb_build_object(
        'approval_id', new.id,
        'requested_by', new.requested_by,
        'status', new.status
      )
    );
  elsif (tg_op = 'UPDATE' and new.action_type = 'sponsor_claim') then
    perform set_config('app.allow_pending_claim_sync', 'true', true);
    select exists (
      select 1
      from public.approval_requests
      where sponsor_id = new.sponsor_id
        and action_type = 'sponsor_claim'
        and status = 'pending'
    )
    into v_has_pending;

    update public.sponsors
    set has_pending_claim = v_has_pending,
        updated_at = now()
    where id = new.sponsor_id;
  elsif (tg_op = 'DELETE' and old.action_type = 'sponsor_claim') then
    perform set_config('app.allow_pending_claim_sync', 'true', true);
    select exists (
      select 1
      from public.approval_requests
      where sponsor_id = old.sponsor_id
        and action_type = 'sponsor_claim'
        and status = 'pending'
    )
    into v_has_pending;

    update public.sponsors
    set has_pending_claim = v_has_pending,
        updated_at = now()
    where id = old.sponsor_id;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_pending_claim_and_audit on public.approval_requests;
create trigger trg_sync_pending_claim_and_audit
after insert or update or delete on public.approval_requests
for each row execute procedure public.sync_pending_claim_and_audit();

-- 6. Prevent employees from directly assigning/reassigning sponsors or bypassing pending locks.
--    Only controlled Admin RPCs (review_sponsor_claim / reassign_sponsor) can alter assigned_employee_id.
create or replace function public.prevent_sponsor_reassignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rpc_authorized boolean := coalesce(
    current_setting('app.allow_ownership_change', true),
    'false'
  ) = 'true';
  v_sync_authorized boolean := coalesce(
    current_setting('app.allow_pending_claim_sync', true),
    'false'
  ) = 'true';
begin
  if new.assigned_employee_id is distinct from old.assigned_employee_id
     and not v_rpc_authorized then
    raise exception 'Sponsor ownership can only be changed by an Admin through approved assignment or reassignment.';
  end if;

  if new.has_pending_claim is distinct from old.has_pending_claim
     and not v_rpc_authorized
     and not v_sync_authorized then
    raise exception 'Pending claim status is system-managed.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_prevent_sponsor_reassignment on public.sponsors;
create trigger trg_prevent_sponsor_reassignment
before update on public.sponsors
for each row execute procedure public.prevent_sponsor_reassignment();

-- 7. Tighten RLS on approval_requests for sponsor_claim so employees cannot submit
--    a claim when has_pending_claim is true or sponsor is already assigned.
drop policy if exists "Employee requests claim or assigned outreach approval" on public.approval_requests;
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
          and has_pending_claim = false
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

-- 8. Safe availability lookup RPC for duplicate company name checks (does not expose owner identity)
create or replace function public.check_sponsor_availability(p_company_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_sponsor public.sponsors%rowtype;
begin
  select *
  into v_sponsor
  from public.sponsors
  where lower(company_name) = lower(trim(p_company_name))
  limit 1;

  if not found then
    return jsonb_build_object(
      'exists', false,
      'available', true
    );
  end if;

  return jsonb_build_object(
    'exists', true,
    'sponsor_id', v_sponsor.id,
    'is_assigned', v_sponsor.assigned_employee_id is not null,
    'is_assigned_to_me', v_sponsor.assigned_employee_id = v_user_id,
    'has_pending_claim', v_sponsor.has_pending_claim,
    'available', v_sponsor.assigned_employee_id is null and not v_sponsor.has_pending_claim
  );
end;
$$;

-- 9. Update review_sponsor_claim to support rejection_reason and full audit trail
-- Drop the old 2-argument signature if present so overloading does not occur
drop function if exists public.review_sponsor_claim(uuid, text);

create or replace function public.review_sponsor_claim(
  p_approval_id uuid,
  p_decision text,
  p_rejection_reason text default null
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
  v_clean_reason text := nullif(trim(coalesce(p_rejection_reason, '')), '');
  v_still_pending boolean;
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

    perform set_config('app.allow_ownership_change', 'true', true);

    update public.sponsors
    set assigned_employee_id = v_approval.requested_by,
        has_pending_claim = false,
        updated_at = now()
    where id = v_sponsor.id;

    insert into public.sponsor_assignments (
      sponsor_id,
      previous_employee_id,
      employee_id,
      assigned_by,
      reason
    )
    values (
      v_sponsor.id,
      v_sponsor.assigned_employee_id,
      v_approval.requested_by,
      v_admin_id,
      'Ownership claim approved by Admin'
    );

    update public.approval_requests
    set status = 'approved',
        reviewed_by = v_admin_id,
        reviewed_at = now(),
        rejection_reason = null
    where id = p_approval_id;

    insert into public.audit_logs (actor_id, sponsor_id, action, details)
    values (
      v_admin_id,
      v_sponsor.id,
      'ownership_approved',
      jsonb_build_object(
        'approval_id', p_approval_id,
        'previous_owner', v_sponsor.assigned_employee_id,
        'new_owner', v_approval.requested_by,
        'requested_by', v_approval.requested_by,
        'reviewed_by', v_admin_id
      )
    );
  else
    update public.approval_requests
    set status = 'rejected',
        reviewed_by = v_admin_id,
        reviewed_at = now(),
        rejection_reason = coalesce(v_clean_reason, 'Rejected by Admin')
    where id = p_approval_id;

    select exists (
      select 1
      from public.approval_requests
      where sponsor_id = v_sponsor.id
        and action_type = 'sponsor_claim'
        and status = 'pending'
    )
    into v_still_pending;

    update public.sponsors
    set has_pending_claim = v_still_pending,
        updated_at = now()
    where id = v_sponsor.id;

    insert into public.audit_logs (actor_id, sponsor_id, action, details)
    values (
      v_admin_id,
      v_sponsor.id,
      'ownership_rejected',
      jsonb_build_object(
        'approval_id', p_approval_id,
        'requested_by', v_approval.requested_by,
        'reviewed_by', v_admin_id,
        'reason', coalesce(v_clean_reason, 'Rejected by Admin'),
        'available_again', not v_still_pending
      )
    );
  end if;
end;
$$;

-- 10. Atomic Admin sponsor reassignment RPC (preserves full assignment history & audit log)
create or replace function public.reassign_sponsor(
  p_sponsor_id uuid,
  p_new_employee_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := (select auth.uid());
  v_sponsor public.sponsors%rowtype;
  v_target_profile public.profiles%rowtype;
  v_clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_previous_owner uuid;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reassign sponsors.';
  end if;

  if v_clean_reason is null then
    raise exception 'A reason is required when reassigning a sponsor.';
  end if;

  select *
  into v_target_profile
  from public.profiles
  where id = p_new_employee_id;

  if not found then
    raise exception 'Target employee profile not found.';
  end if;

  select *
  into v_sponsor
  from public.sponsors
  where id = p_sponsor_id
  for update;

  if not found then
    raise exception 'Sponsor not found.';
  end if;

  if v_sponsor.assigned_employee_id = p_new_employee_id then
    raise exception 'This sponsor is already assigned to the selected employee.';
  end if;

  v_previous_owner := v_sponsor.assigned_employee_id;

  perform set_config('app.allow_ownership_change', 'true', true);

  update public.sponsors
  set assigned_employee_id = p_new_employee_id,
      has_pending_claim = false,
      updated_at = now()
  where id = p_sponsor_id;

  -- Close any pending ownership claim since Admin explicitly assigned the sponsor
  update public.approval_requests
  set status = 'rejected',
      reviewed_by = v_admin_id,
      reviewed_at = now(),
      rejection_reason = 'Sponsor assigned directly by Admin: ' || v_clean_reason
  where sponsor_id = p_sponsor_id
    and action_type = 'sponsor_claim'
    and status = 'pending';

  insert into public.sponsor_assignments (
    sponsor_id,
    previous_employee_id,
    employee_id,
    assigned_by,
    reason
  )
  values (
    p_sponsor_id,
    v_previous_owner,
    p_new_employee_id,
    v_admin_id,
    v_clean_reason
  );

  insert into public.audit_logs (actor_id, sponsor_id, action, details)
  values (
    v_admin_id,
    p_sponsor_id,
    'sponsor_reassigned',
    jsonb_build_object(
      'previous_owner', v_previous_owner,
      'new_owner', p_new_employee_id,
      'reason', v_clean_reason,
      'assigned_by', v_admin_id
    )
  );
end;
$$;
