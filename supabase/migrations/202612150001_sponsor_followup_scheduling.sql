-- Add scheduling support for sponsor follow-ups
alter table public.sponsors
add column if not exists next_followup_at timestamptz;

-- Index to efficiently find sponsors with scheduled follow-ups
create index if not exists idx_sponsors_next_followup_at
on public.sponsors (next_followup_at)
where next_followup_at is not null;

comment on column public.sponsors.next_followup_at is
'Date and time when the assigned employee should follow up with this sponsor.';