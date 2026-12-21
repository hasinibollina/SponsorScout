-- Migration: Track Sponsored Date & Sponsorship Tier / Contribution on public.sponsors
-- Reuses existing public.sponsors table, RLS policies, and audit_logs without modifying follow-up or daily email limits.

-- 1. Add period and tier/contribution tracking columns to public.sponsors
alter table public.sponsors
  add column if not exists sponsorship_tier text,
  add column if not exists sponsored_at timestamptz;

create index if not exists idx_sponsors_sponsored_at
on public.sponsors (sponsored_at desc)
where sponsored_at is not null;

-- 2. Auto-set sponsored_at when a sponsor moves into ready_to_sponsor or successfully_closed
create or replace function public.sync_sponsored_at_timestamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('ready_to_sponsor', 'successfully_closed') and new.sponsored_at is null then
    new.sponsored_at := coalesce(new.responded_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_sponsored_at_timestamp on public.sponsors;
create trigger trg_sync_sponsored_at_timestamp
before insert or update on public.sponsors
for each row execute procedure public.sync_sponsored_at_timestamp();

-- Backfill existing closed / ready-to-sponsor records
update public.sponsors
set sponsored_at = coalesce(sponsored_at, responded_at, updated_at, created_at)
where status in ('ready_to_sponsor', 'successfully_closed')
  and sponsored_at is null;

-- 3. Secure RPC for Admin or assigned employee to record sponsorship tier/contribution and date
create or replace function public.update_sponsor_deal_details(
  p_sponsor_id uuid,
  p_sponsorship_tier text default null,
  p_sponsored_at timestamptz default null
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
  v_clean_tier text := nullif(trim(coalesce(p_sponsorship_tier, '')), '');
  v_effective_sponsored_at timestamptz;
begin
  if v_actor_id is null then
    raise exception 'Authentication required.';
  end if;

  select *
  into v_sponsor
  from public.sponsors
  where id = p_sponsor_id
  for update;

  if not found then
    raise exception 'Sponsor not found.';
  end if;

  if not v_is_admin and v_sponsor.assigned_employee_id is distinct from v_actor_id then
    raise exception 'Only the assigned employee or an Admin can update sponsorship details.';
  end if;

  v_effective_sponsored_at := coalesce(
    p_sponsored_at,
    v_sponsor.sponsored_at,
    case
      when v_sponsor.status in ('ready_to_sponsor', 'successfully_closed')
        then coalesce(v_sponsor.responded_at, now())
      else null
    end
  );

  update public.sponsors
  set sponsorship_tier = v_clean_tier,
      sponsored_at = v_effective_sponsored_at,
      updated_at = now()
  where id = p_sponsor_id;

  insert into public.audit_logs (actor_id, sponsor_id, action, details)
  values (
    v_actor_id,
    p_sponsor_id,
    'update_sponsor_deal_details',
    jsonb_build_object(
      'previous_tier', v_sponsor.sponsorship_tier,
      'sponsorship_tier', v_clean_tier,
      'sponsored_at', v_effective_sponsored_at
    )
  );

  return jsonb_build_object(
    'sponsor_id', p_sponsor_id,
    'sponsorship_tier', v_clean_tier,
    'sponsored_at', v_effective_sponsored_at
  );
end;
$$;

grant execute on function public.update_sponsor_deal_details(uuid, text, timestamptz) to authenticated;

notify pgrst, 'reload schema';
