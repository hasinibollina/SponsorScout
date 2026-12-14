-- Migration: Fix Admin Analytics permissions on public.audit_logs and core analytics tables
-- Preserves strict Row Level Security:
--   - Anonymous users have zero access
--   - Employees cannot read audit_logs
--   - Authenticated Admins can read audit_logs via public.is_admin()
--   - Direct client writes to audit_logs remain disallowed (SECURITY DEFINER functions/triggers write logs)

-- 1. Ensure public.is_admin() can be executed by authenticated users during RLS checks
grant execute on function public.is_admin() to authenticated;

-- 2. audit_logs: keep RLS enabled, revoke anon, grant SELECT only to authenticated, enforce Admin-only SELECT policy
alter table public.audit_logs enable row level security;

revoke all on public.audit_logs from anon;
revoke insert, update, delete on public.audit_logs from authenticated;
grant select on public.audit_logs to authenticated;

drop policy if exists "Admin views audit logs" on public.audit_logs;
create policy "Admin views audit logs"
on public.audit_logs for select
to authenticated
using (public.is_admin());

-- 3. Ensure core initial-schema tables queried by Admin Analytics & Workspace have explicit grants
--    for authenticated users while keeping anon revoked and existing RLS policies enforced.
alter table public.profiles enable row level security;
revoke all on public.profiles from anon;
grant select, update on public.profiles to authenticated;

alter table public.sponsors enable row level security;
revoke all on public.sponsors from anon;
grant select, insert, update on public.sponsors to authenticated;

alter table public.approval_requests enable row level security;
revoke all on public.approval_requests from anon;
grant select, insert, update on public.approval_requests to authenticated;

alter table public.sponsor_assignments enable row level security;
revoke all on public.sponsor_assignments from anon;
grant select on public.sponsor_assignments to authenticated;

-- 4. Reload PostgREST schema & privilege cache
notify pgrst, 'reload schema';
