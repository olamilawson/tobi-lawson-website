-- Optional server-only archive. Never use the site's browser key for ingestion.
begin;
create table if not exists public.debt_snapshots (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz not null default now(),
  snapshot jsonb not null
);
alter table public.debt_snapshots enable row level security;
revoke all on public.debt_snapshots from public, anon, authenticated;
grant select, insert on public.debt_snapshots to service_role;
commit;
