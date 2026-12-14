-- Migration: Sponsor Meeting Calendar
-- Creates public.meetings (if not already present) with strict database-level eligibility
-- (only sponsors with status = 'interested'), ownership enforcement, declined-sponsor review flagging,
-- and RLS policies for Admin and assigned employees.

-- 1. Create meetings table
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references public.sponsors(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  scheduled_at timestamptz not null,
  meeting_type text not null
    check (meeting_type in ('online', 'in_person')),
  meeting_location_or_link text not null,
  agenda text not null,
  agreed_factors text,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'completed', 'cancelled')),
  discussion_notes text,
  outcome text,
  needs_review boolean not null default false,
  review_reason text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.meetings
  add column if not exists agreed_factors text;

create index if not exists idx_meetings_scheduled_at
on public.meetings (scheduled_at asc);

create index if not exists idx_meetings_sponsor_id
on public.meetings (sponsor_id);

create index if not exists idx_meetings_employee_id
on public.meetings (employee_id);

-- 2. Enable RLS & table grants (no DELETE grant: meetings are cancelled/flagged, not silently deleted)
alter table public.meetings enable row level security;

revoke all on public.meetings from anon;
grant select, insert, update on public.meetings to authenticated;

drop policy if exists "Admin views all meetings or assigned employee views own sponsor meetings" on public.meetings;
create policy "Admin views all meetings or assigned employee views own sponsor meetings"
on public.meetings for select
using (
  public.is_admin()
  or exists (
    select 1 from public.sponsors s
    where s.id = meetings.sponsor_id
      and s.assigned_employee_id = (select auth.uid())
  )
);

drop policy if exists "Admin or assigned employee schedules meeting for interested sponsor" on public.meetings;
create policy "Admin or assigned employee schedules meeting for interested sponsor"
on public.meetings for insert
with check (
  exists (
    select 1 from public.sponsors s
    where s.id = meetings.sponsor_id
      and lower(trim(coalesce(s.status, ''))) = 'interested'
      and s.assigned_employee_id is not null
      and s.assigned_employee_id = meetings.employee_id
      and (
        public.is_admin()
        or s.assigned_employee_id = (select auth.uid())
      )
  )
);

drop policy if exists "Admin or assigned employee updates own sponsor meetings" on public.meetings;
create policy "Admin or assigned employee updates own sponsor meetings"
on public.meetings for update
using (
  public.is_admin()
  or exists (
    select 1 from public.sponsors s
    where s.id = meetings.sponsor_id
      and s.assigned_employee_id = (select auth.uid())
  )
)
with check (
  public.is_admin()
  or exists (
    select 1 from public.sponsors s
    where s.id = meetings.sponsor_id
      and s.assigned_employee_id = (select auth.uid())
  )
);

-- 3. Enforce strict meeting eligibility & ownership in BEFORE INSERT/UPDATE trigger
create or replace function public.enforce_meeting_eligibility_and_ownership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_is_admin boolean := public.is_admin();
  v_sponsor public.sponsors%rowtype;
begin
  select *
  into v_sponsor
  from public.sponsors
  where id = new.sponsor_id
  for update;

  if not found then
    raise exception 'Sponsor not found.';
  end if;

  if tg_op = 'INSERT' then
    if v_sponsor.assigned_employee_id is null then
      raise exception 'Sponsor must be assigned to an employee before scheduling a meeting.';
    end if;

    if not v_is_admin and v_sponsor.assigned_employee_id is distinct from v_actor_id then
      raise exception 'Only the assigned employee or an Admin can schedule meetings for this sponsor.';
    end if;

    if new.employee_id is distinct from v_sponsor.assigned_employee_id then
      raise exception 'Meeting employee must match the sponsor''s assigned employee.';
    end if;

    -- Core eligibility rule: ONLY 'interested' sponsors can be scheduled
    if lower(trim(coalesce(v_sponsor.status, ''))) is distinct from 'interested' then
      raise exception 'Meetings can only be scheduled when the sponsor status is interested (current status: %).', v_sponsor.status;
    end if;

    if nullif(trim(coalesce(new.meeting_location_or_link, '')), '') is null then
      raise exception 'Meeting link or physical location is required.';
    end if;

    if nullif(trim(coalesce(new.agenda, '')), '') is null then
      raise exception 'Meeting agenda is required.';
    end if;

    new.created_by := coalesce(new.created_by, v_actor_id);
  elsif tg_op = 'UPDATE' then
    if new.sponsor_id is distinct from old.sponsor_id then
      raise exception 'Cannot move a meeting to a different sponsor.';
    end if;

    if not v_is_admin and v_sponsor.assigned_employee_id is distinct from v_actor_id then
      raise exception 'Only the assigned employee or an Admin can manage meetings for this sponsor.';
    end if;

    -- Prevent rescheduling an active meeting if sponsor declined (must review or cancel instead)
    if new.scheduled_at is distinct from old.scheduled_at
       and new.status = 'upcoming'
       and v_sponsor.status = 'declined' then
      raise exception 'Cannot reschedule an upcoming meeting for a declined sponsor. Cancel or review the meeting instead.';
    end if;

    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_meeting_eligibility_and_ownership on public.meetings;
create trigger trg_enforce_meeting_eligibility_and_ownership
before insert or update on public.meetings
for each row execute procedure public.enforce_meeting_eligibility_and_ownership();

-- 4. Flag scheduled meetings for review (do NOT silently delete) when sponsor becomes declined
create or replace function public.flag_meetings_on_sponsor_decline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_flagged_count integer;
begin
  if new.status = 'declined' and old.status is distinct from 'declined' then
    update public.meetings
    set needs_review = true,
        review_reason = 'Sponsor status changed from ' || replace(old.status, '_', ' ') || ' to declined after meeting was scheduled.',
        updated_at = now()
    where sponsor_id = new.id
      and status = 'upcoming';

    get diagnostics v_flagged_count = row_count;

    if v_flagged_count > 0 then
      insert into public.audit_logs (actor_id, sponsor_id, action, details)
      values (
        (select auth.uid()),
        new.id,
        'meetings_flagged_for_review',
        jsonb_build_object(
          'flagged_count', v_flagged_count,
          'previous_status', old.status,
          'new_status', new.status
        )
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_flag_meetings_on_sponsor_decline on public.sponsors;
create trigger trg_flag_meetings_on_sponsor_decline
after update on public.sponsors
for each row execute procedure public.flag_meetings_on_sponsor_decline();

-- 5. Audit & notification integration on meeting changes
create or replace function public.audit_and_notify_meetings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_name text;
  v_factors_note text;
  v_admin record;
  v_has_notif_fn boolean := to_regprocedure('public.create_notification_safe(uuid,text,text,text,uuid,uuid,text,text)') is not null;
begin
  select company_name
  into v_company_name
  from public.sponsors
  where id = new.sponsor_id;

  v_company_name := coalesce(v_company_name, 'Sponsor');
  v_factors_note := nullif(trim(coalesce(new.agreed_factors, '')), '');

  if tg_op = 'INSERT' then
    insert into public.audit_logs (actor_id, sponsor_id, action, details)
    values (
      coalesce(new.created_by, (select auth.uid())),
      new.sponsor_id,
      'meeting_scheduled',
      jsonb_build_object(
        'meeting_id', new.id,
        'scheduled_at', new.scheduled_at,
        'meeting_type', new.meeting_type,
        'agenda', new.agenda,
        'agreed_factors', new.agreed_factors
      )
    );

    if v_has_notif_fn then
      perform public.create_notification_safe(
        new.employee_id,
        'Meeting Reminder: ' || v_company_name,
        'Meeting arranged for ' || to_char(new.scheduled_at, 'YYYY-MM-DD HH24:MI TZ') || '.' ||
          case when v_factors_note is not null then ' Agreed factors: ' || left(v_factors_note, 140) else '' end,
        'upcoming_meeting',
        new.sponsor_id,
        null,
        '/calendar',
        'mtg_sched:' || new.id::text || ':' || new.employee_id::text
      );

      for v_admin in
        select id from public.profiles where role = 'admin'
      loop
        perform public.create_notification_safe(
          v_admin.id,
          'Meeting Reminder: ' || v_company_name,
          'Meeting arranged for ' || to_char(new.scheduled_at, 'YYYY-MM-DD HH24:MI TZ') || '.' ||
            case when v_factors_note is not null then ' Agreed factors: ' || left(v_factors_note, 140) else '' end,
          'upcoming_meeting',
          new.sponsor_id,
          null,
          '/calendar',
          'mtg_sched_adm:' || new.id::text || ':' || v_admin.id::text
        );
      end loop;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      insert into public.audit_logs (actor_id, sponsor_id, action, details)
      values (
        (select auth.uid()),
        new.sponsor_id,
        'meeting_' || new.status,
        jsonb_build_object(
          'meeting_id', new.id,
          'previous_status', old.status,
          'new_status', new.status,
          'outcome', new.outcome,
          'agreed_factors', new.agreed_factors
        )
      );
    elsif new.scheduled_at is distinct from old.scheduled_at then
      insert into public.audit_logs (actor_id, sponsor_id, action, details)
      values (
        (select auth.uid()),
        new.sponsor_id,
        'meeting_rescheduled',
        jsonb_build_object(
          'meeting_id', new.id,
          'previous_scheduled_at', old.scheduled_at,
          'new_scheduled_at', new.scheduled_at,
          'agreed_factors', new.agreed_factors
        )
      );

      if v_has_notif_fn and new.status = 'upcoming' then
        perform public.create_notification_safe(
          new.employee_id,
          'Meeting Reminder (Rescheduled): ' || v_company_name,
          'Meeting moved to ' || to_char(new.scheduled_at, 'YYYY-MM-DD HH24:MI TZ') || '.',
          'upcoming_meeting',
          new.sponsor_id,
          null,
          '/calendar',
          'mtg_resched:' || new.id::text || ':' || to_char(new.scheduled_at, 'YYYYMMDDHH24MI') || ':' || new.employee_id::text
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_audit_and_notify_meetings on public.meetings;
create trigger trg_audit_and_notify_meetings
after insert or update on public.meetings
for each row execute procedure public.audit_and_notify_meetings();

-- 6. Sync 48-hour upcoming meeting reminders for the signed-in user (deduplicated)
create or replace function public.sync_upcoming_meeting_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_is_admin boolean := public.is_admin();
  v_has_notif_fn boolean := to_regprocedure('public.create_notification_safe(uuid,text,text,text,uuid,uuid,text,text)') is not null;
  v_rec record;
  v_count integer := 0;
begin
  if v_user_id is null or not v_has_notif_fn then
    return 0;
  end if;

  for v_rec in
    select
      m.id as meeting_id,
      m.sponsor_id,
      m.scheduled_at,
      m.meeting_type,
      m.agreed_factors,
      s.company_name
    from public.meetings m
    join public.sponsors s on s.id = m.sponsor_id
    where m.status = 'upcoming'
      and m.scheduled_at >= now() - interval '1 hour'
      and m.scheduled_at <= now() + interval '48 hours'
      and (
        v_is_admin
        or s.assigned_employee_id = v_user_id
        or m.employee_id = v_user_id
      )
  loop
    perform public.create_notification_safe(
      v_user_id,
      'Upcoming Meeting Reminder: ' || coalesce(v_rec.company_name, 'Sponsor'),
      'Scheduled for ' || to_char(v_rec.scheduled_at, 'YYYY-MM-DD HH24:MI TZ') ||
        case
          when nullif(trim(coalesce(v_rec.agreed_factors, '')), '') is not null
            then '. Agreed factors: ' || left(trim(v_rec.agreed_factors), 120)
          else '.'
        end,
      'upcoming_meeting',
      v_rec.sponsor_id,
      null,
      '/calendar',
      'mtg_rem_48h:' || v_rec.meeting_id::text || ':' || to_char(v_rec.scheduled_at, 'YYYYMMDDHH24MI') || ':' || v_user_id::text
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.sync_upcoming_meeting_reminders() to authenticated;

-- 7. Force PostgREST schema cache reload so public.meetings is recognized immediately
notify pgrst, 'reload schema';
