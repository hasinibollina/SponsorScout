-- 1. USER PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role text not null default 'employee'
    check (role in ('admin', 'employee')),
  created_at timestamptz default now()
);

-- Automatically create an employee profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    new.raw_user_meta_data ->> 'full_name',
    'employee'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();


-- 2. SPONSORS
create table public.sponsors (
  id uuid primary key default gen_random_uuid(),
  company_name text not null,
  category text,
  website text,
  contact_name text,
  contact_email text,
  status text not null default 'not_contacted'
    check (status in (
      'not_contacted', 'contacted', 'follow_up',
      'interested', 'declined'
    )),
  assigned_employee_id uuid references public.profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create unique index unique_sponsor_company
on public.sponsors (lower(company_name));


-- 3. SPONSOR ASSIGNMENT HISTORY
create table public.sponsor_assignments (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid references public.sponsors(id) on delete cascade,
  employee_id uuid references public.profiles(id),
  assigned_by uuid references public.profiles(id),
  assigned_at timestamptz default now()
);


-- 4. APPROVAL REQUESTS
create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid references public.sponsors(id) on delete cascade,
  requested_by uuid references public.profiles(id),
  action_type text not null,
  subject text,
  message text,
  recipient_email text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz default now()
);


-- 5. EMAIL HISTORY
create table public.email_history (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid references public.sponsors(id) on delete cascade,
  approval_id uuid references public.approval_requests(id),
  sender_id uuid references public.profiles(id),
  recipient_email text,
  subject text,
  message text,
  direction text not null check (direction in ('sent', 'received')),
  sent_at timestamptz default now()
);


-- 6. AUDIT LOGS
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  sponsor_id uuid references public.sponsors(id),
  action text not null,
  details jsonb,
  created_at timestamptz default now()
);


-- 7. ENABLE ROW LEVEL SECURITY
alter table public.profiles enable row level security;
alter table public.sponsors enable row level security;
alter table public.sponsor_assignments enable row level security;
alter table public.approval_requests enable row level security;
alter table public.email_history enable row level security;
alter table public.audit_logs enable row level security;


-- 8. ADMIN CHECK FUNCTION
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
    and role = 'admin'
  );
$$;


-- 9. PROFILE POLICIES
create policy "Users view own profile or admin views all"
on public.profiles for select
using (id = (select auth.uid()) or public.is_admin());

create policy "Admin updates profiles"
on public.profiles for update
using (public.is_admin())
with check (public.is_admin());


-- 10. SPONSOR POLICIES
create policy "Admin or assigned employee views sponsor"
on public.sponsors for select
using (
  public.is_admin()
  or assigned_employee_id = (select auth.uid())
);

create policy "Admin or employee creates own sponsor"
on public.sponsors for insert
with check (
  public.is_admin()
  or assigned_employee_id = (select auth.uid())
);

create policy "Admin or assigned employee updates sponsor"
on public.sponsors for update
using (
  public.is_admin()
  or assigned_employee_id = (select auth.uid())
)
with check (
  public.is_admin()
  or assigned_employee_id = (select auth.uid())
);


-- 11. ASSIGNMENT HISTORY POLICIES
create policy "Admin and involved employee view assignments"
on public.sponsor_assignments for select
using (
  public.is_admin()
  or employee_id = (select auth.uid())
);


-- 12. APPROVAL POLICIES
create policy "Employee or admin views approvals"
on public.approval_requests for select
using (
  public.is_admin()
  or requested_by = (select auth.uid())
);

create policy "Assigned employee requests approval"
on public.approval_requests for insert
with check (
  requested_by = (select auth.uid())
  and exists (
    select 1 from public.sponsors
    where id = sponsor_id
    and assigned_employee_id = (select auth.uid())
  )
);

create policy "Only admin reviews approvals"
on public.approval_requests for update
using (public.is_admin())
with check (public.is_admin());


-- 13. EMAIL HISTORY POLICIES
create policy "Admin or sponsor owner views email history"
on public.email_history for select
using (
  public.is_admin()
  or exists (
    select 1 from public.sponsors
    where sponsors.id = email_history.sponsor_id
    and sponsors.assigned_employee_id = (select auth.uid())
  )
);


-- 14. AUDIT LOG POLICIES
create policy "Admin views audit logs"
on public.audit_logs for select
using (public.is_admin());