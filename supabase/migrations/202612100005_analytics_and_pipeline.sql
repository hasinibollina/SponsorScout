-- Migration: Sponsor Pipeline Stages & Validated Stage Transitions
-- Reuses existing sponsors, sponsor_assignments, approval_requests, profiles, and audit_logs tables.
-- Preserves teammate follow-up limits, daily email limits, and existing claim/reassignment workflows.

-- 1. Extend sponsors.status check constraint to support full pipeline stages
alter table public.sponsors
  drop constraint if exists sponsors_status_check;

alter table public.sponsors
  add constraint sponsors_status_check
  check (
    status in (
      'not_contacted',
      'shortlisted',
      'contacted',
      'follow_up',
      'interested',
      'meeting_scheduled',
      'negotiation',
      'ready_to_sponsor',
      'successfully_closed',
      'declined'
    )
  );

-- 2. Atomic, RLS-safe RPC for updating sponsor pipeline stages with strict
--    ownership checks, transition validation, and audit_logs recording.
create or replace function public.update_sponsor_pipeline_stage(
  p_sponsor_id uuid,
  p_new_status text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_is_admin boolean := public.is_admin();
  v_sponsor public.sponsors%rowtype;
  v_old_status text;
  v_clean_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_allowed boolean := false;
begin
  if v_actor_id is null then
    raise exception 'Authentication required.';
  end if;

  if p_new_status not in (
    'not_contacted',
    'shortlisted',
    'contacted',
    'follow_up',
    'interested',
    'meeting_scheduled',
    'negotiation',
    'ready_to_sponsor',
    'successfully_closed',
    'declined'
  ) then
    raise exception 'Invalid pipeline stage: %', p_new_status;
  end if;

  select *
  into v_sponsor
  from public.sponsors
  where id = p_sponsor_id
  for update;

  if not found then
    raise exception 'Sponsor not found.';
  end if;

  -- Enforce ownership rules: only Admin or the assigned employee can move this sponsor.
  if not v_is_admin and v_sponsor.assigned_employee_id is distinct from v_actor_id then
    raise exception 'Only the assigned employee or an Admin can update this sponsor pipeline stage.';
  end if;

  -- Prevent advancing unassigned sponsors into outreach/deal stages
  if v_sponsor.assigned_employee_id is null
     and p_new_status not in ('not_contacted', 'shortlisted') then
    raise exception 'Sponsor must be approved and assigned to an employee before advancing to %.', p_new_status;
  end if;

  v_old_status := v_sponsor.status;

  if v_old_status = p_new_status then
    raise exception 'Sponsor is already in stage %.', p_new_status;
  end if;

  -- Enforce valid stage transitions
  case v_old_status
    when 'not_contacted' then
      v_allowed := p_new_status in ('shortlisted', 'contacted', 'declined');
    when 'shortlisted' then
      v_allowed := p_new_status in ('not_contacted', 'contacted', 'declined');
    when 'contacted' then
      v_allowed := p_new_status in ('follow_up', 'interested', 'meeting_scheduled', 'declined');
    when 'follow_up' then
      v_allowed := p_new_status in ('contacted', 'interested', 'meeting_scheduled', 'declined');
    when 'interested' then
      v_allowed := p_new_status in ('contacted', 'meeting_scheduled', 'negotiation', 'ready_to_sponsor', 'successfully_closed', 'declined');
    when 'meeting_scheduled' then
      v_allowed := p_new_status in ('interested', 'negotiation', 'ready_to_sponsor', 'successfully_closed', 'declined');
    when 'negotiation' then
      v_allowed := p_new_status in ('meeting_scheduled', 'ready_to_sponsor', 'successfully_closed', 'declined');
    when 'ready_to_sponsor' then
      v_allowed := p_new_status in ('negotiation', 'successfully_closed', 'declined');
    when 'successfully_closed' then
      -- Only Admin can reopen a closed deal
      v_allowed := v_is_admin and p_new_status in ('negotiation', 'interested');
    when 'declined' then
      -- Only Admin can reopen a declined sponsor
      v_allowed := v_is_admin and p_new_status in ('contacted', 'interested', 'not_contacted');
    else
      v_allowed := false;
  end case;

  if not v_allowed then
    raise exception 'Invalid stage transition from % to %.', v_old_status, p_new_status;
  end if;

  update public.sponsors
  set status = p_new_status,
      response_notes = coalesce(v_clean_notes, response_notes),
      responded_at = case
        when p_new_status in ('interested', 'meeting_scheduled', 'negotiation', 'ready_to_sponsor', 'successfully_closed', 'declined')
          then now()
        else responded_at
      end,
      last_contacted_at = case
        when p_new_status in ('contacted', 'follow_up')
          then now()
        else last_contacted_at
      end,
      updated_at = now()
  where id = p_sponsor_id;

  insert into public.audit_logs (actor_id, sponsor_id, action, details)
  values (
    v_actor_id,
    p_sponsor_id,
    'pipeline_stage_updated',
    jsonb_build_object(
      'previous_stage', v_old_status,
      'new_stage', p_new_status,
      'notes', v_clean_notes,
      'assigned_employee_id', v_sponsor.assigned_employee_id
    )
  );

  return jsonb_build_object(
    'sponsor_id', p_sponsor_id,
    'previous_stage', v_old_status,
    'new_stage', p_new_status
  );
end;
$$;

grant execute on function public.update_sponsor_pipeline_stage(uuid, text, text) to authenticated;
