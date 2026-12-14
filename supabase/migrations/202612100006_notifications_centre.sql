-- Migration: In-App Notifications Centre
-- Stores persistent notifications generated from real database events with strict RLS and deduplication.
-- Preserves existing follow-up limits, daily email cap, response workflow, ownership, and approvals.

-- 1. Create notifications table
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  notification_type text not null
    check (
      notification_type in (
        'sponsor_claim_requested',
        'sponsor_claim_approved',
        'sponsor_claim_rejected',
        'sponsor_reassigned',
        'sponsor_ownership_changed',
        'communication_requested',
        'communication_approved',
        'communication_rejected',
        'sponsor_status_changed',
        'upcoming_meeting'
      )
    ),
  related_sponsor_id uuid references public.sponsors(id) on delete cascade,
  related_approval_id uuid references public.approval_requests(id) on delete cascade,
  target_url text,
  event_key text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient_created
on public.notifications (recipient_user_id, created_at desc);

create index if not exists idx_notifications_recipient_unread
on public.notifications (recipient_user_id, is_read)
where is_read = false;

-- Deduplication index: prevents duplicate notifications for the same recipient and event_key
create unique index if not exists unique_notification_recipient_event
on public.notifications (recipient_user_id, event_key)
where event_key is not null;

-- 2. Enable Row Level Security & safe privileges
alter table public.notifications enable row level security;

-- Clients can read and mark read only; inserts come strictly from SECURITY DEFINER triggers
revoke all on public.notifications from anon;
grant select, update on public.notifications to authenticated;

drop policy if exists "Users view only their own notifications" on public.notifications;
create policy "Users view only their own notifications"
on public.notifications for select
using (
  recipient_user_id = (select auth.uid())
  and (
    notification_type not in ('sponsor_claim_requested', 'communication_requested')
    or public.is_admin()
  )
);

drop policy if exists "Users mark only their own notifications as read" on public.notifications;
create policy "Users mark only their own notifications as read"
on public.notifications for update
using (recipient_user_id = (select auth.uid()))
with check (recipient_user_id = (select auth.uid()));

-- Protect immutable notification fields on client update (only is_read and read_at may change)
create or replace function public.protect_notification_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.recipient_user_id is distinct from old.recipient_user_id
     or new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.notification_type is distinct from old.notification_type
     or new.related_sponsor_id is distinct from old.related_sponsor_id
     or new.related_approval_id is distinct from old.related_approval_id
     or new.target_url is distinct from old.target_url
     or new.event_key is distinct from old.event_key
     or new.created_at is distinct from old.created_at then
    raise exception 'Only notification read status may be updated.';
  end if;

  if new.is_read = true and old.is_read = false and new.read_at is null then
    new.read_at := now();
  elsif new.is_read = false then
    new.read_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_notification_immutable_fields on public.notifications;
create trigger trg_protect_notification_immutable_fields
before update on public.notifications
for each row execute procedure public.protect_notification_immutable_fields();

-- 3. Internal helper to insert deduplicated notifications
create or replace function public.create_notification_safe(
  p_recipient_user_id uuid,
  p_title text,
  p_description text,
  p_notification_type text,
  p_related_sponsor_id uuid default null,
  p_related_approval_id uuid default null,
  p_target_url text default null,
  p_event_key text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_recipient_user_id is null then
    return;
  end if;

  insert into public.notifications (
    recipient_user_id,
    title,
    description,
    notification_type,
    related_sponsor_id,
    related_approval_id,
    target_url,
    event_key
  )
  values (
    p_recipient_user_id,
    p_title,
    p_description,
    p_notification_type,
    p_related_sponsor_id,
    p_related_approval_id,
    p_target_url,
    p_event_key
  )
  on conflict (recipient_user_id, event_key) where event_key is not null do nothing;
end;
$$;

-- Prevent clients/users from calling create_notification_safe directly for arbitrary recipients;
-- only internal database triggers execute this helper.
revoke all on function public.create_notification_safe(
  uuid,
  text,
  text,
  text,
  uuid,
  uuid,
  text,
  text
) from public, anon, authenticated;

-- Ensure referenced columns exist before creating triggers (safe if earlier migrations were skipped)
alter table public.approval_requests
  add column if not exists rejection_reason text;

alter table public.sponsors
  add column if not exists followup_count integer not null default 0,
  add column if not exists response_notes text;

-- 4. Trigger on approval_requests for claims and communication approvals
create or replace function public.notify_on_approval_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_name text;
  v_requester_name text;
  v_admin record;
  v_reason_text text;
begin
  select company_name
  into v_company_name
  from public.sponsors
  where id = new.sponsor_id;

  v_company_name := coalesce(v_company_name, 'Sponsor');

  select coalesce(nullif(trim(full_name), ''), 'An employee')
  into v_requester_name
  from public.profiles
  where id = new.requested_by;

  if tg_op = 'INSERT' and new.status = 'pending' then
    if new.action_type = 'sponsor_claim' then
      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          'New Sponsor Claim Request',
          v_requester_name || ' requested ownership of ' || v_company_name || '.',
          'sponsor_claim_requested',
          new.sponsor_id,
          new.id,
          '/admin/approvals',
          'claim_req:' || new.id::text || ':' || v_admin.id::text
        );
      end loop;
    elsif new.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          'New Communication Draft Pending',
          v_requester_name || ' submitted an outreach draft for ' || v_company_name || '.',
          'communication_requested',
          new.sponsor_id,
          new.id,
          '/admin/approvals',
          'comm_req:' || new.id::text || ':' || v_admin.id::text
        );
      end loop;
    end if;
  elsif tg_op = 'UPDATE'
        and old.status = 'pending'
        and new.status in ('approved', 'rejected') then
    if new.action_type = 'sponsor_claim' then
      if new.status = 'approved' then
        perform public.create_notification_safe(
          new.requested_by,
          'Sponsor Claim Approved',
          'Your ownership request for ' || v_company_name || ' has been approved.',
          'sponsor_claim_approved',
          new.sponsor_id,
          new.id,
          '/employee/sponsors',
          'claim_rev:' || new.id::text || ':approved'
        );
      else
        v_reason_text := nullif(trim(coalesce(new.rejection_reason, '')), '');
        perform public.create_notification_safe(
          new.requested_by,
          'Sponsor Claim Rejected',
          'Your ownership request for ' || v_company_name || ' was rejected.' ||
            case when v_reason_text is not null then ' Reason: ' || v_reason_text else '' end,
          'sponsor_claim_rejected',
          new.sponsor_id,
          new.id,
          '/employee/sponsors',
          'claim_rev:' || new.id::text || ':rejected'
        );
      end if;
    elsif new.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
      if new.status = 'approved' then
        perform public.create_notification_safe(
          new.requested_by,
          'Communication Approved',
          'Your outreach draft for ' || v_company_name || ' ("' || coalesce(new.subject, 'Outreach') || '") was approved.',
          'communication_approved',
          new.sponsor_id,
          new.id,
          '/employee/submit?sponsorId=' || new.sponsor_id::text,
          'comm_rev:' || new.id::text || ':approved'
        );
      else
        perform public.create_notification_safe(
          new.requested_by,
          'Communication Rejected',
          'Your outreach draft for ' || v_company_name || ' ("' || coalesce(new.subject, 'Outreach') || '") was rejected.',
          'communication_rejected',
          new.sponsor_id,
          new.id,
          '/employee/submit?sponsorId=' || new.sponsor_id::text,
          'comm_rev:' || new.id::text || ':rejected'
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_approval_requests on public.approval_requests;
create trigger trg_notify_on_approval_requests
after insert or update on public.approval_requests
for each row execute procedure public.notify_on_approval_requests();

-- 5. Trigger on sponsors for new sponsors, ownership changes, reassignment, outreach/response statuses, and meetings
create or replace function public.notify_on_sponsor_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev_owner_name text;
  v_new_owner_name text;
  v_admin record;
  v_has_recent_claim_approval boolean;
  v_txid text := txid_current()::text;
  v_initial_status text;
  v_old_status_label text;
  v_new_status_label text;
  v_status_title text;
  v_status_desc text;
  v_target_url text;
  v_notes_snippet text;
begin
  -- 0. New sponsor added / discovered
  if tg_op = 'INSERT' then
    v_initial_status := replace(coalesce(new.status, 'not_contacted'), '_', ' ');

    if new.assigned_employee_id is not null then
      perform public.create_notification_safe(
        new.assigned_employee_id,
        'New Sponsor Added: ' || new.company_name,
        new.company_name || ' was added (' || coalesce(new.category, 'General') || ') with status "' || v_initial_status || '".',
        'sponsor_status_changed',
        new.id,
        null,
        '/employee/sponsors',
        'new_sp_emp:' || new.id::text || ':' || v_txid || ':' || new.assigned_employee_id::text
      );
    end if;

    for v_admin in
      select id from public.profiles where role = 'admin'
    loop
      perform public.create_notification_safe(
        v_admin.id,
        'New Sponsor Added: ' || new.company_name,
        'New sponsor ' || new.company_name || ' (' || coalesce(new.category, 'General') || ') added with status "' || v_initial_status || '".',
        'sponsor_status_changed',
        new.id,
        null,
        '/pipeline',
        'new_sp_adm:' || new.id::text || ':' || v_txid || ':' || v_admin.id::text
      );
    end loop;

    return new;
  end if;

  -- A. Ownership & reassignment notifications
  if new.assigned_employee_id is distinct from old.assigned_employee_id then
    if old.assigned_employee_id is not null then
      select coalesce(nullif(trim(full_name), ''), 'previous employee')
      into v_prev_owner_name
      from public.profiles
      where id = old.assigned_employee_id;
    end if;

    if new.assigned_employee_id is not null then
      select coalesce(nullif(trim(full_name), ''), 'new employee')
      into v_new_owner_name
      from public.profiles
      where id = new.assigned_employee_id;
    end if;

    if old.assigned_employee_id is not null and new.assigned_employee_id is not null then
      -- Reassignment between employees
      perform public.create_notification_safe(
        old.assigned_employee_id,
        'Sponsor Reassigned',
        new.company_name || ' has been reassigned from you to ' || v_new_owner_name || '.',
        'sponsor_reassigned',
        new.id,
        null,
        '/employee/sponsors',
        'reassign_prev:' || new.id::text || ':' || v_txid || ':' || old.assigned_employee_id::text
      );

      perform public.create_notification_safe(
        new.assigned_employee_id,
        'Sponsor Reassigned to You',
        new.company_name || ' has been reassigned to you from ' || v_prev_owner_name || '.',
        'sponsor_reassigned',
        new.id,
        null,
        '/employee/sponsors',
        'reassign_new:' || new.id::text || ':' || v_txid || ':' || new.assigned_employee_id::text
      );

      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          'Sponsor Ownership Reassigned',
          new.company_name || ' was reassigned from ' || v_prev_owner_name || ' to ' || v_new_owner_name || '.',
          'sponsor_reassigned',
          new.id,
          null,
          '/pipeline',
          'reassign_adm:' || new.id::text || ':' || v_txid || ':' || v_admin.id::text
        );
      end loop;
    elsif old.assigned_employee_id is null and new.assigned_employee_id is not null then
      -- Check whether this assignment came from an approved claim (to avoid duplicating employee's claim_approved notice)
      select exists (
        select 1
        from public.approval_requests
        where sponsor_id = new.id
          and action_type = 'sponsor_claim'
          and requested_by = new.assigned_employee_id
          and status = 'approved'
          and reviewed_at >= now() - interval '5 seconds'
      )
      into v_has_recent_claim_approval;

      if not v_has_recent_claim_approval then
        perform public.create_notification_safe(
          new.assigned_employee_id,
          'Sponsor Ownership Assigned',
          new.company_name || ' has been assigned to you by Admin.',
          'sponsor_ownership_changed',
          new.id,
          null,
          '/employee/sponsors',
          'owner_assign:' || new.id::text || ':' || v_txid || ':' || new.assigned_employee_id::text
        );
      end if;

      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          'Sponsor Ownership Updated',
          new.company_name || ' is now owned by ' || v_new_owner_name || '.',
          'sponsor_ownership_changed',
          new.id,
          null,
          '/admin/analytics',
          'owner_adm:' || new.id::text || ':' || v_txid || ':' || v_admin.id::text
        );
      end loop;
    end if;
  end if;

  -- B. Sponsor outreach, follow-up, response status & upcoming meeting notifications
  if new.status is distinct from old.status
     or coalesce(new.followup_count, 0) is distinct from coalesce(old.followup_count, 0) then
    if new.status = 'meeting_scheduled' and new.status is distinct from old.status then
      if new.assigned_employee_id is not null then
        perform public.create_notification_safe(
          new.assigned_employee_id,
          'Upcoming Meeting Scheduled',
          'Meeting scheduled for ' || new.company_name || '.',
          'upcoming_meeting',
          new.id,
          null,
          '/calendar',
          'meeting:' || new.id::text || ':' || v_txid || ':' || new.assigned_employee_id::text
        );
      end if;

      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          'Upcoming Sponsor Meeting Scheduled',
          new.company_name || ' moved to Meeting Scheduled.',
          'upcoming_meeting',
          new.id,
          null,
          '/calendar',
          'meeting_adm:' || new.id::text || ':' || v_txid || ':' || v_admin.id::text
        );
      end loop;
    else
      v_old_status_label := replace(coalesce(old.status, 'not_contacted'), '_', ' ');
      v_new_status_label := replace(coalesce(new.status, 'not_contacted'), '_', ' ');
      v_notes_snippet := nullif(trim(coalesce(new.response_notes, '')), '');
      v_target_url := '/pipeline';

      if new.status = 'interested' then
        v_status_title := 'Sponsor Interested: ' || new.company_name;
        v_status_desc := new.company_name || ' is now Interested (previous status: "' || v_old_status_label || '", follow-ups sent: ' || coalesce(new.followup_count, 0)::text || '/2). Schedule a meeting on the Calendar.';
        v_target_url := '/calendar?sponsorId=' || new.id::text;
      elsif new.status = 'declined' then
        v_status_title := 'Sponsor Declined: ' || new.company_name;
        v_status_desc := new.company_name || ' declined (previous status: "' || v_old_status_label || '", follow-ups sent: ' || coalesce(new.followup_count, 0)::text || '/2).';
      elsif new.status = 'contacted' then
        v_status_title := 'Sponsor Contacted: ' || new.company_name;
        v_status_desc := new.company_name || ' was contacted (previous status: "' || v_old_status_label || '").';
      elsif new.status = 'follow_up'
            or coalesce(new.followup_count, 0) is distinct from coalesce(old.followup_count, 0) then
        v_status_title := 'Follow-up #' || greatest(coalesce(new.followup_count, 1), 1)::text || ': ' || new.company_name;
        v_status_desc := new.company_name || ' status is "' || v_new_status_label || '" (was "' || v_old_status_label || '", follow-ups sent: ' || coalesce(new.followup_count, 0)::text || '/2).';
      else
        v_status_title := 'Sponsor Status Updated: ' || new.company_name;
        v_status_desc := new.company_name || ' status changed from "' || v_old_status_label || '" to "' || v_new_status_label || '".';
      end if;

      if v_notes_snippet is not null then
        v_status_desc := v_status_desc || ' Notes: ' || left(v_notes_snippet, 100);
      end if;

      if new.assigned_employee_id is not null then
        perform public.create_notification_safe(
          new.assigned_employee_id,
          v_status_title,
          v_status_desc,
          'sponsor_status_changed',
          new.id,
          null,
          v_target_url,
          'status_emp:' || new.id::text || ':' || new.status || ':' || coalesce(new.followup_count, 0)::text || ':' || v_txid || ':' || new.assigned_employee_id::text
        );
      end if;

      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          v_status_title,
          v_status_desc,
          'sponsor_status_changed',
          new.id,
          null,
          v_target_url,
          'status_adm:' || new.id::text || ':' || new.status || ':' || coalesce(new.followup_count, 0)::text || ':' || v_txid || ':' || v_admin.id::text
        );
      end loop;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_sponsor_changes on public.sponsors;
create trigger trg_notify_on_sponsor_changes
after insert or update on public.sponsors
for each row execute procedure public.notify_on_sponsor_changes();

-- 6. RPC helper to mark all unread notifications for the current user as read
create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_updated_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;

  update public.notifications
  set is_read = true,
      read_at = now()
  where recipient_user_id = v_user_id
    and is_read = false;

  get diagnostics v_updated_count = row_count;
  return v_updated_count;
end;
$$;

grant execute on function public.mark_all_notifications_read() to authenticated;

-- 7. Sync & backfill notifications for existing sponsors, claims, and outreach approvals
create or replace function public.sync_activity_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_is_admin boolean := public.is_admin();
  v_req record;
  v_sp record;
  v_count integer := 0;
begin
  if v_user_id is null then
    return 0;
  end if;

  -- A. Admin view: pending claims & outreach requests + sponsor statuses
  if v_is_admin then
    for v_req in
      select
        ar.id,
        ar.sponsor_id,
        ar.action_type,
        ar.subject,
        s.company_name,
        coalesce(nullif(trim(p.full_name), ''), 'An employee') as requester_name
      from public.approval_requests ar
      join public.sponsors s on s.id = ar.sponsor_id
      left join public.profiles p on p.id = ar.requested_by
      where ar.status = 'pending'
    loop
      if v_req.action_type = 'sponsor_claim' then
        perform public.create_notification_safe(
          v_user_id,
          'New Sponsor Claim Request',
          v_req.requester_name || ' requested ownership of ' || coalesce(v_req.company_name, 'Sponsor') || '.',
          'sponsor_claim_requested',
          v_req.sponsor_id,
          v_req.id,
          '/admin/approvals',
          'claim_req:' || v_req.id::text || ':' || v_user_id::text
        );
      elsif v_req.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
        perform public.create_notification_safe(
          v_user_id,
          'New Communication Draft Pending',
          v_req.requester_name || ' submitted an outreach draft for ' || coalesce(v_req.company_name, 'Sponsor') || '.',
          'communication_requested',
          v_req.sponsor_id,
          v_req.id,
          '/admin/approvals',
          'comm_req:' || v_req.id::text || ':' || v_user_id::text
        );
      end if;
      v_count := v_count + 1;
    end loop;

    for v_sp in
      select id, company_name, category, status, followup_count
      from public.sponsors
      order by updated_at desc
      limit 50
    loop
      perform public.create_notification_safe(
        v_user_id,
        case
          when v_sp.status = 'interested' then 'Sponsor Interested: ' || v_sp.company_name
          when v_sp.status = 'declined' then 'Sponsor Declined: ' || v_sp.company_name
          when v_sp.status = 'contacted' then 'Sponsor Contacted: ' || v_sp.company_name
          when v_sp.status = 'follow_up' then 'Follow-up Active: ' || v_sp.company_name
          else 'Sponsor in Pipeline: ' || v_sp.company_name
        end,
        v_sp.company_name || ' (' || coalesce(v_sp.category, 'General') || ') current status: "' || replace(coalesce(v_sp.status, 'not_contacted'), '_', ' ') || '".',
        'sponsor_status_changed',
        v_sp.id,
        null,
        case when v_sp.status = 'interested' then '/calendar?sponsorId=' || v_sp.id::text else '/pipeline' end,
        'sync_sp_adm:' || v_sp.id::text || ':' || coalesce(v_sp.status, 'not_contacted') || ':' || v_user_id::text
      );
      v_count := v_count + 1;
    end loop;
  end if;

  -- B. Employee/User view: decisions on own requests & own assigned sponsors
  for v_req in
    select
      ar.id,
      ar.sponsor_id,
      ar.action_type,
      ar.status,
      ar.subject,
      ar.rejection_reason,
      s.company_name
    from public.approval_requests ar
    join public.sponsors s on s.id = ar.sponsor_id
    where ar.requested_by = v_user_id
      and ar.status in ('approved', 'rejected')
  loop
    if v_req.action_type = 'sponsor_claim' then
      perform public.create_notification_safe(
        v_user_id,
        case when v_req.status = 'approved' then 'Sponsor Claim Approved' else 'Sponsor Claim Rejected' end,
        'Your ownership request for ' || coalesce(v_req.company_name, 'Sponsor') || ' was ' || v_req.status || '.',
        case when v_req.status = 'approved' then 'sponsor_claim_approved' else 'sponsor_claim_rejected' end,
        v_req.sponsor_id,
        v_req.id,
        '/employee/sponsors',
        'claim_rev:' || v_req.id::text || ':' || v_req.status
      );
    elsif v_req.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
      perform public.create_notification_safe(
        v_user_id,
        case when v_req.status = 'approved' then 'Communication Approved' else 'Communication Rejected' end,
        'Your outreach draft for ' || coalesce(v_req.company_name, 'Sponsor') || ' was ' || v_req.status || '.',
        case when v_req.status = 'approved' then 'communication_approved' else 'communication_rejected' end,
        v_req.sponsor_id,
        v_req.id,
        '/employee/submit?sponsorId=' || v_req.sponsor_id::text,
        'comm_rev:' || v_req.id::text || ':' || v_req.status
      );
    end if;
    v_count := v_count + 1;
  end loop;

  for v_sp in
    select id, company_name, category, status
    from public.sponsors
    where assigned_employee_id = v_user_id
    order by updated_at desc
    limit 50
  loop
    perform public.create_notification_safe(
      v_user_id,
      case
        when v_sp.status = 'interested' then 'Sponsor Interested: ' || v_sp.company_name
        when v_sp.status = 'declined' then 'Sponsor Declined: ' || v_sp.company_name
        when v_sp.status = 'contacted' then 'Sponsor Contacted: ' || v_sp.company_name
        else 'Assigned Sponsor: ' || v_sp.company_name
      end,
      v_sp.company_name || ' current status: "' || replace(coalesce(v_sp.status, 'not_contacted'), '_', ' ') || '".',
      'sponsor_status_changed',
      v_sp.id,
      null,
      case when v_sp.status = 'interested' then '/calendar?sponsorId=' || v_sp.id::text else '/employee/sponsors' end,
      'sync_sp_emp:' || v_sp.id::text || ':' || coalesce(v_sp.status, 'not_contacted') || ':' || v_user_id::text
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.sync_activity_notifications() to authenticated;

-- 8. One-time idempotent backfill for pre-existing database rows when migration runs
do $$
declare
  v_admin record;
  v_req record;
  v_sp record;
begin
  for v_req in
    select
      ar.id,
      ar.sponsor_id,
      ar.requested_by,
      ar.action_type,
      ar.status,
      s.company_name,
      coalesce(nullif(trim(p.full_name), ''), 'An employee') as requester_name
    from public.approval_requests ar
    join public.sponsors s on s.id = ar.sponsor_id
    left join public.profiles p on p.id = ar.requested_by
  loop
    if v_req.status = 'pending' then
      for v_admin in select id from public.profiles where role = 'admin' loop
        if v_req.action_type = 'sponsor_claim' then
          perform public.create_notification_safe(
            v_admin.id,
            'New Sponsor Claim Request',
            v_req.requester_name || ' requested ownership of ' || coalesce(v_req.company_name, 'Sponsor') || '.',
            'sponsor_claim_requested',
            v_req.sponsor_id,
            v_req.id,
            '/admin/approvals',
            'claim_req:' || v_req.id::text || ':' || v_admin.id::text
          );
        elsif v_req.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
          perform public.create_notification_safe(
            v_admin.id,
            'New Communication Draft Pending',
            v_req.requester_name || ' submitted an outreach draft for ' || coalesce(v_req.company_name, 'Sponsor') || '.',
            'communication_requested',
            v_req.sponsor_id,
            v_req.id,
            '/admin/approvals',
            'comm_req:' || v_req.id::text || ':' || v_admin.id::text
          );
        end if;
      end loop;
    elsif v_req.status in ('approved', 'rejected') then
      if v_req.action_type = 'sponsor_claim' then
        perform public.create_notification_safe(
          v_req.requested_by,
          case when v_req.status = 'approved' then 'Sponsor Claim Approved' else 'Sponsor Claim Rejected' end,
          'Your ownership request for ' || coalesce(v_req.company_name, 'Sponsor') || ' was ' || v_req.status || '.',
          case when v_req.status = 'approved' then 'sponsor_claim_approved' else 'sponsor_claim_rejected' end,
          v_req.sponsor_id,
          v_req.id,
          '/employee/sponsors',
          'claim_rev:' || v_req.id::text || ':' || v_req.status
        );
      elsif v_req.action_type in ('initial_email', 'follow_up', 'follow_up_1', 'follow_up_2') then
        perform public.create_notification_safe(
          v_req.requested_by,
          case when v_req.status = 'approved' then 'Communication Approved' else 'Communication Rejected' end,
          'Your outreach draft for ' || coalesce(v_req.company_name, 'Sponsor') || ' was ' || v_req.status || '.',
          case when v_req.status = 'approved' then 'communication_approved' else 'communication_rejected' end,
          v_req.sponsor_id,
          v_req.id,
          '/employee/submit?sponsorId=' || v_req.sponsor_id::text,
          'comm_rev:' || v_req.id::text || ':' || v_req.status
        );
      end if;
    end if;
  end loop;

  for v_sp in
    select id, company_name, category, status, assigned_employee_id
    from public.sponsors
    order by updated_at desc
    limit 50
  loop
    for v_admin in select id from public.profiles where role = 'admin' loop
      perform public.create_notification_safe(
        v_admin.id,
        case
          when v_sp.status = 'interested' then 'Sponsor Interested: ' || v_sp.company_name
          when v_sp.status = 'declined' then 'Sponsor Declined: ' || v_sp.company_name
          when v_sp.status = 'contacted' then 'Sponsor Contacted: ' || v_sp.company_name
          else 'Sponsor in Pipeline: ' || v_sp.company_name
        end,
        v_sp.company_name || ' (' || coalesce(v_sp.category, 'General') || ') current status: "' || replace(coalesce(v_sp.status, 'not_contacted'), '_', ' ') || '".',
        'sponsor_status_changed',
        v_sp.id,
        null,
        case when v_sp.status = 'interested' then '/calendar?sponsorId=' || v_sp.id::text else '/pipeline' end,
        'sync_sp_adm:' || v_sp.id::text || ':' || coalesce(v_sp.status, 'not_contacted') || ':' || v_admin.id::text
      );
    end loop;

    if v_sp.assigned_employee_id is not null then
      perform public.create_notification_safe(
        v_sp.assigned_employee_id,
        'Assigned Sponsor: ' || v_sp.company_name,
        v_sp.company_name || ' current status: "' || replace(coalesce(v_sp.status, 'not_contacted'), '_', ' ') || '".',
        'sponsor_status_changed',
        v_sp.id,
        null,
        case when v_sp.status = 'interested' then '/calendar?sponsorId=' || v_sp.id::text else '/employee/sponsors' end,
        'sync_sp_emp:' || v_sp.id::text || ':' || coalesce(v_sp.status, 'not_contacted') || ':' || v_sp.assigned_employee_id::text
      );
    end if;
  end loop;
end $$;

-- 9. Reload PostgREST schema cache so public.notifications is immediately available
notify pgrst, 'reload schema';
