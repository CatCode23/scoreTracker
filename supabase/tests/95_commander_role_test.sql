-- Commander accounts (migration 16): public data only, unit scope set by admins.
\set ON_ERROR_STOP 1

create or replace function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERTION FAILED: %', label; end if;
  raise notice 'ok - %', label;
end; $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
  if p_uid is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end; $$;
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return '';
exception when others then return sqlstate;
end; $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

reset role;
insert into auth.users (id, email) values ('e9500000-0000-0000-0000-000000000001', 'unit.cmd@example.test');
update public.profiles set role = 'commander', active = true, unit_scope = array['2-1 IN']
where id = 'e9500000-0000-0000-0000-000000000001';

select pg_temp.as_user('e9500000-0000-0000-0000-000000000001');
select pg_temp.ok(not public.is_ops_admin() and not public.has_global_read(),
  'a commander has no staff access');
select pg_temp.ok((select count(*) from public.profiles) = 1, 'a commander sees only its own profile');
select pg_temp.ok((select count(*) from public.match_results) = 0, 'a commander cannot read raw results');
select pg_temp.ok(pg_temp.try('select count(*) from public.public_matches') = '',
  'a commander can read the public views');
select pg_temp.ok(
  pg_temp.try($q$update public.profiles set unit_scope = array['*'] where id = auth.uid()$q$) = '42501',
  'a commander cannot change its own units');
select pg_temp.ok(
  pg_temp.try($q$update public.profiles set role = 'operations_admin' where id = auth.uid()$q$) = '42501',
  'a commander cannot change its own role');
select pg_temp.ok(
  pg_temp.try($q$update public.profiles set display_name = '2-1 IN Command Team' where id = auth.uid()$q$) = '',
  'a commander can still change its display name');
select pg_temp.ok(
  pg_temp.try($q$insert into public.teams (team_name, unit) values ('Sneaky', '2-1 IN')$q$) <> '',
  'a commander cannot create teams');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.profiles set unit_scope = array['1-2 SBCT', '2-3 IN'] where id = 'e9500000-0000-0000-0000-000000000001';
select pg_temp.ok((select unit_scope from public.profiles where id = 'e9500000-0000-0000-0000-000000000001')
  = array['1-2 SBCT', '2-3 IN'], 'an operations admin can set a commander''s units');

reset role;
delete from auth.users where id = 'e9500000-0000-0000-0000-000000000001';
