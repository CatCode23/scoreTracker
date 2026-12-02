-- Extra points (administrative point adjustments) count toward the unit's total.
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
create or replace function pg_temp.board(p_unit text) returns numeric language sql as $$
  select coalesce((select total_points from public.public_overall_leaderboard where unit = p_unit), 0)
$$;
create or replace function pg_temp.try_add(p_uid uuid, p_points numeric) returns text language plpgsql as $$
begin
  insert into public.point_adjustments (event_id, participant_id, adjustment_type, points, reason, applied_by)
  values ('c0000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001',
          'administrative', p_points, 'Spirit award', p_uid);
  return '';
exception when others then return sqlstate;
end; $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.events (id, event_code, event_name, format_type, venue, public_visible)
values ('c0000000-0000-0000-0000-000000000001', 'XTRA', 'Extra Points Test', 'single_elimination', 'X Field', true);
insert into public.units (name) values ('Bonus Unit') on conflict do nothing;
insert into public.teams (id, team_name, unit) values ('c1000000-0000-0000-0000-000000000001', 'Bonus Team', 'Bonus Unit');
insert into public.event_participants (id, event_id, team_id)
values ('c2000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001');
reset role;
insert into public.user_assignments (profile_id, event_id, venue, assignment_role)
values ('00000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-000000000001', null, 'scorer');

select pg_temp.ok(pg_temp.board('Bonus Unit') = 0, 'unit starts with no points');

-- Operations admin adds +2 (the app records the admin as applied_by)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_add('00000000-0000-0000-0000-00000000000a', 2) = '', 'operations admin can add extra points');
reset role;
select pg_temp.ok(pg_temp.board('Bonus Unit') = 2, 'extra points count in the Commander''s Cup');
select pg_temp.ok((select adjustment_points from public.public_overall_leaderboard where unit = 'Bonus Unit') = 2,
  'shown as adjustment points');

-- Recording someone else as applied_by is refused; a scorer cannot add points
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_add('00000000-0000-0000-0000-00000000000b', 5) <> '', 'applied_by must be the person adding');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok(pg_temp.try_add('00000000-0000-0000-0000-00000000000b', 5) <> '', 'scorer cannot add extra points');
select pg_temp.as_user(null);
select pg_temp.ok(pg_temp.try_add(null, 5) <> '', 'anonymous cannot add extra points');
reset role;
select pg_temp.ok(pg_temp.board('Bonus Unit') = 2, 'refused attempts changed nothing');

-- Negative extra points and deactivation
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_add('00000000-0000-0000-0000-00000000000a', -1) = '', 'points can be taken away too');
reset role;
select pg_temp.ok(pg_temp.board('Bonus Unit') = 1, 'total is +2 -1 = 1');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.point_adjustments set active = false
where event_id = 'c0000000-0000-0000-0000-000000000001' and points = 2;
reset role;
select pg_temp.ok(pg_temp.board('Bonus Unit') = -1, 'deactivated extra points stop counting');

-- Removing extra points: operations admins only; the total drops and the audit log keeps it
reset role;
insert into public.user_assignments (profile_id, event_id, venue, assignment_role)
values ('00000000-0000-0000-0000-00000000000d', 'c0000000-0000-0000-0000-000000000001', null, 'sport_manager');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_add('00000000-0000-0000-0000-00000000000a', 4) = '', 'admin adds +4');
reset role;
select pg_temp.ok(pg_temp.board('Bonus Unit') = 3, 'total is -1 +4 = 3');
create or replace function pg_temp.try_remove(p_points numeric) returns int language plpgsql as $$
declare n int;
begin
  delete from public.point_adjustments
  where event_id = 'c0000000-0000-0000-0000-000000000001' and points = p_points;
  get diagnostics n = row_count;
  return n;
end; $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok(pg_temp.try_remove(4) = 0, 'scorer cannot remove extra points');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok(pg_temp.try_remove(4) = 0, 'sport manager cannot remove extra points');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_remove(4) = 1, 'operations admin removes them');
reset role;
select pg_temp.ok(pg_temp.board('Bonus Unit') = -1, 'removed points no longer count');
select pg_temp.ok(exists (select 1 from public.audit_log where table_name = 'point_adjustments' and action = 'delete' and (old_data ->> 'points')::numeric = 4),
  'audit log records the removal');
