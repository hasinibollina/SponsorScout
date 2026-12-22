-- Allow follow-up reminder notifications
alter table public.notifications
drop constraint if exists notifications_notification_type_check;

alter table public.notifications
add constraint notifications_notification_type_check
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
    'upcoming_meeting',
    'follow_up_reminder'
  )
);
-- Generate notifications for due follow-ups
create or replace function public.sync_follow_up_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_is_admin boolean := public.is_admin();
  v_rec record;
  v_count integer := 0;
begin
  if v_user_id is null then
    return 0;
  end if;

  for v_rec in
    select
      s.id,
      s.company_name,
      s.next_followup_at
    from public.sponsors s
    where s.next_followup_at is not null
      and s.next_followup_at <= now()
      and (
        v_is_admin
        or s.assigned_employee_id = v_user_id
      )
  loop
    perform public.create_notification_safe(
      v_user_id,
      'Follow-up Due: ' || coalesce(v_rec.company_name, 'Sponsor'),
      'Your scheduled follow-up is due. Please contact ' ||
        coalesce(v_rec.company_name, 'this sponsor') || '.',
      'follow_up_reminder',
      v_rec.id,
      null,
      '/pipeline',
      'follow_up_due:' || v_rec.id::text || ':' ||
        to_char(v_rec.next_followup_at, 'YYYYMMDDHH24MISS') || ':' ||
        v_user_id::text
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.sync_follow_up_reminders() to authenticated;

notify pgrst, 'reload schema';