-- Run in SQL Editor on a disposable project after the migration, with two confirmed Auth users.
-- The synthetic row and role settings are rolled back.
begin;
do $$
declare
  a uuid; b uuid; snapshot uuid;
begin
  select id into a from auth.users where email_confirmed_at is not null order by id limit 1;
  select id into b from auth.users where email_confirmed_at is not null and id <> a order by id limit 1;
  if b is null then raise exception 'Two confirmed test users required'; end if;
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated','is_anonymous',false)::text,true);
  set local role authenticated;
  insert into public.shokunin_snapshots(tag,payload) values ('abcdef012345','U0tWM'||repeat('A',83)) returning id into snapshot;
  if not exists (select 1 from public.shokunin_snapshots where id=snapshot and owner_id=a) then
    raise exception 'Owner read failed';
  end if;
  perform set_config('request.jwt.claims',json_build_object('sub',b,'role','authenticated','is_anonymous',false)::text,true);
  if exists (select 1 from public.shokunin_snapshots where id=snapshot) then
    raise exception 'Cross-account read detected';
  end if;
  reset role;
end $$;
rollback;
