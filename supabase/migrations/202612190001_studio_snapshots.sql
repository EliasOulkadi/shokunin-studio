-- Initial migration. Fail on any existing table instead of changing an unknown schema.
create table public.shokunin_snapshots (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    tag text not null check (tag ~ '^[0-9a-f]{12}$'),
    payload text not null check (octet_length(payload) between 68 and 5592408
                               and left(payload, 5) = 'U0tWM'),
    bytes integer generated always as (octet_length(payload)) stored
);
create index shokunin_snapshots_owner_time on public.shokunin_snapshots(owner_id, created_at desc, id desc);
alter table public.shokunin_snapshots enable row level security;
revoke all on table public.shokunin_snapshots from public, anon, authenticated;
grant select, insert (tag, payload) on table public.shokunin_snapshots to authenticated;
create policy studio_read_own on public.shokunin_snapshots for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') = 'false');
create policy studio_insert_own on public.shokunin_snapshots for insert to authenticated
  with check ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') = 'false');
