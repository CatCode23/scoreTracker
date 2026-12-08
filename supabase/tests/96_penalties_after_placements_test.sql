-- No-show penalties count in the Commander's Cup only once the sport's placements are
-- published (migration 17). Extra points still count straight away.
\set ON_ERROR_STOP 1

create or replace function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERTION FAILED: %', label; end if;
  raise notice 'ok - %', label;
end; $$;
create or replace function pg_temp.board(p_unit text) returns numeric language sql as $$
  select (select total_points from public.public_overall_leaderboard where unit = p_unit)
$$;

reset role;
insert into public.events (id, event_code, event_name, format_type, venue, public_visible)
values ('d0000000-0000-0000-0000-000000000001', 'NOSH', 'No Show Test', 'single_elimination', 'N Field', true);
insert into public.units (name) values ('Late Unit'), ('Early Unit') on conflict do nothing;
insert into public.teams (id, team_name, unit) values
  ('d1000000-0000-0000-0000-000000000001', 'Late Team', 'Late Unit'),
  ('d1000000-0000-0000-0000-000000000002', 'Early Team', 'Early Unit');
insert into public.event_participants (id, event_id, team_id) values
  ('d2000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001'),
  ('d2000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002');

insert into public.point_adjustments (event_id, participant_id, adjustment_type, points, reason)
values ('d0000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'no_show_penalty', -6, 'No Show');
select pg_temp.ok(pg_temp.board('Late Unit') is null,
  'a no-show penalty alone does not put the unit on the standings');

insert into public.point_adjustments (event_id, participant_id, adjustment_type, points, reason)
values ('d0000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000002', 'administrative', 2, 'Spirit award');
select pg_temp.ok(pg_temp.board('Early Unit') = 2, 'extra points still count straight away');

-- Placements recorded but not yet published: still held back.
insert into public.event_placements (event_id, participant_id, final_place) values
  ('d0000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000002', 1);
select pg_temp.ok(pg_temp.board('Late Unit') is null, 'unpublished placements do not release the penalty');

-- Published: the penalty counts.
update public.event_placements set approved_at = now(), public_visible = true
where event_id = 'd0000000-0000-0000-0000-000000000001';
select pg_temp.ok(pg_temp.board('Late Unit') = -6, 'the penalty counts once the sport''s placements are published');

delete from public.point_adjustments where event_id = 'd0000000-0000-0000-0000-000000000001';
delete from public.event_placements where event_id = 'd0000000-0000-0000-0000-000000000001';
delete from public.event_participants where event_id = 'd0000000-0000-0000-0000-000000000001';
delete from public.teams where id in ('d1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002');
delete from public.events where id = 'd0000000-0000-0000-0000-000000000001';
