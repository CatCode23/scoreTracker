-- Fill brackets from pool standings (migration 15).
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
create or replace function pg_temp.p(n int) returns uuid language sql as $$
  select ('e2900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create or replace function pg_temp.m(p_code text) returns uuid language sql as $$
  select id from public.matches where match_code = p_code
$$;
-- Official result: team w beats team l, sw - sl.
create or replace function pg_temp.win(p_code text, w int, l int, sw int default 3, sl int default 1)
returns uuid language sql as $$
  insert into public.match_results (match_id, submitted_by, status, result_method, winner_participant_id,
                                    loser_participant_id, participant_values)
  select id, auth.uid(), 'official', 'score', pg_temp.p(w), pg_temp.p(l),
         jsonb_build_array(jsonb_build_object('participant_id', pg_temp.p(w), 'score', sw),
                           jsonb_build_object('participant_id', pg_temp.p(l), 'score', sl))
  from public.matches where match_code = p_code
  returning id;
$$;
-- Team number in a slot (0 = empty).
create or replace function pg_temp.slot(p_code text, p_slot text) returns int language sql as $$
  select coalesce((select right(participant_id::text, 2)::int from public.match_participants
                   where match_id = pg_temp.m(p_code) and slot = p_slot), 0)
$$;
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return '';
exception when others then
  return sqlstate;
end; $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Setup: pools P (teams 1-3) and Q (teams 4-6), round robin. PS-SF takes the two pool
-- winners; PS-X takes the #1 and #5 seeds across both pools.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.events (id, event_code, event_name, format_type, venue)
values ('e0900000-0000-0000-0000-000000000001', 'PST', 'Pool Seed Test', 'pool_then_playoff', 'P Court');
insert into public.units (name) values ('Pool Unit') on conflict do nothing;
insert into public.teams (id, team_name, unit)
select ('e1900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Pool ' || n, 'Pool Unit'
from generate_series(1, 6) n;
insert into public.event_participants (id, event_id, team_id)
select pg_temp.p(n), 'e0900000-0000-0000-0000-000000000001',
       ('e1900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 6) n;
insert into public.stages (id, event_id, stage_name, stage_order, stage_type) values
  ('e3900000-0000-0000-0000-000000000001', 'e0900000-0000-0000-0000-000000000001', 'Pools', 1, 'pool'),
  ('e3900000-0000-0000-0000-000000000002', 'e0900000-0000-0000-0000-000000000001', 'Bracket', 2, 'elimination');
insert into public.pools (id, stage_id, pool_name) values
  ('e4900000-0000-0000-0000-000000000001', 'e3900000-0000-0000-0000-000000000001', 'P'),
  ('e4900000-0000-0000-0000-000000000002', 'e3900000-0000-0000-0000-000000000001', 'Q');
insert into public.pool_assignments (pool_id, participant_id)
select case when n <= 3 then 'e4900000-0000-0000-0000-000000000001'::uuid
            else 'e4900000-0000-0000-0000-000000000002'::uuid end, pg_temp.p(n)
from generate_series(1, 6) n;
insert into public.matches (event_id, stage_id, pool_id, match_code, match_type, status)
select 'e0900000-0000-0000-0000-000000000001', 'e3900000-0000-0000-0000-000000000001',
       case when g.code like 'P%' then 'e4900000-0000-0000-0000-000000000001'::uuid
            else 'e4900000-0000-0000-0000-000000000002'::uuid end,
       'PS-' || g.code, 'pool_game', 'ready'
from (values ('P1'), ('P2'), ('P3'), ('Q1'), ('Q2'), ('Q3')) g(code);
insert into public.match_participants (match_id, participant_id, slot)
select pg_temp.m('PS-' || v.code), pg_temp.p(v.n), v.slot
from (values ('P1', 1, 'A'), ('P1', 2, 'B'), ('P2', 1, 'A'), ('P2', 3, 'B'), ('P3', 2, 'A'), ('P3', 3, 'B'),
             ('Q1', 4, 'A'), ('Q1', 5, 'B'), ('Q2', 4, 'A'), ('Q2', 6, 'B'), ('Q3', 5, 'A'), ('Q3', 6, 'B'))
     v(code, n, slot);
insert into public.matches (event_id, stage_id, match_code, match_type, status) values
  ('e0900000-0000-0000-0000-000000000001', 'e3900000-0000-0000-0000-000000000002', 'PS-SF', 'head_to_head', 'planned'),
  ('e0900000-0000-0000-0000-000000000001', 'e3900000-0000-0000-0000-000000000002', 'PS-X', 'head_to_head', 'planned');
insert into public.match_participants (match_id, slot, source_type, source_pool_id, source_stage_id, source_rank, auto_fill)
values (pg_temp.m('PS-SF'), 'A', 'pool_rank', 'e4900000-0000-0000-0000-000000000001', null, 1, true),
       (pg_temp.m('PS-SF'), 'B', 'pool_rank', 'e4900000-0000-0000-0000-000000000002', null, 1, true),
       (pg_temp.m('PS-X'), 'A', 'pool_rank', null, 'e3900000-0000-0000-0000-000000000001', 1, true),
       (pg_temp.m('PS-X'), 'B', 'pool_rank', null, 'e3900000-0000-0000-0000-000000000001', 5, true);
reset role;
insert into public.user_assignments (profile_id, event_id, venue, assignment_role) values
  ('00000000-0000-0000-0000-00000000000b', 'e0900000-0000-0000-0000-000000000001', null, 'scorer'),
  ('00000000-0000-0000-0000-00000000000d', 'e0900000-0000-0000-0000-000000000001', null, 'sport_manager');

select pg_temp.ok(pg_temp.try($$insert into public.match_participants (match_id, slot, source_type, source_rank)
  values (pg_temp.m('PS-X'), 'C', 'pool_rank', 2)$$) = '23514', 'a rank needs a pool or a stage');

-- The sport manager enters pool games as Official. Pool P is not finished after two games.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.win('PS-P1', 1, 2);
select pg_temp.win('PS-P2', 1, 3);
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'A') = 0, 'pool P not finished: slot stays empty');
select pg_temp.ok((select wins from public.pool_assignments where participant_id = pg_temp.p(1)) = 2,
  'standings update with each Official result');

-- Last game of pool P: its winner moves into PS-SF.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.win('PS-P3', 2, 3);
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'A') = 1, 'pool P finished: winner placed in PS-SF A');
select pg_temp.ok((select status from public.matches where match_code = 'PS-SF') = 'planned', 'PS-SF still planned (one team)');
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 0, 'seeds wait for every pool');

-- Pool Q ends in a three-way tie (each 3-1 win): no winner is placed.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.win('PS-Q1', 4, 5);
select pg_temp.win('PS-Q2', 6, 4);
select pg_temp.win('PS-Q3', 5, 6);
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'B') = 0, 'tied pool: slot left for a manager');
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 1 and pg_temp.slot('PS-X', 'B') = 2,
  'seeds: pool winners first (team 1 is #1), then runners-up (team 2 is #5)');
select pg_temp.ok((select status from public.matches where match_code = 'PS-X') = 'ready', 'PS-X ready with two teams');
select pg_temp.ok((select source_label from public.public_match_participants
                   where match_id = pg_temp.m('PS-SF') and slot = 'B') = 'Pool Q winner', 'public label: Pool Q winner');
select pg_temp.ok((select source_label from public.public_match_participants
                   where match_id = pg_temp.m('PS-X') and slot = 'B') = '#5 seed', 'public label: #5 seed');

-- Correct Q3 (undo, then re-enter 10-0): the tie breaks on point differential.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.undo_match_result(pg_temp.m('PS-Q3'), 'wrong score');
reset role;
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 0 and pg_temp.slot('PS-X', 'B') = 0,
  'undo reopens pool Q: seeds taken back out');
select pg_temp.ok((select status from public.matches where match_code = 'PS-X') = 'planned', 'PS-X back to planned');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.win('PS-Q3', 5, 6, 10, 0);
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'B') = 5, 'tie broken on point differential: team 5 placed');
select pg_temp.ok((select status from public.matches where match_code = 'PS-SF') = 'ready', 'PS-SF ready');
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 1 and pg_temp.slot('PS-X', 'B') = 6, 'seeds refilled (#5 is now team 6: 2 and 4 tie at #3)');

-- A scorer can't touch the slots; a manager can set one by hand and it stays.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok(pg_temp.try($$select public.use_pool_result((select id from public.match_participants
  where match_id = pg_temp.m('PS-SF') and slot = 'A'))$$) = '42501', 'scorer cannot use_pool_result');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
update public.match_participants set participant_id = pg_temp.p(2)
where match_id = pg_temp.m('PS-SF') and slot = 'A';
reset role;
select pg_temp.ok(not (select auto_fill from public.match_participants where match_id = pg_temp.m('PS-SF') and slot = 'A'),
  'hand-set slot is no longer automatic');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.undo_match_result(pg_temp.m('PS-P3'), 'recheck');
select pg_temp.win('PS-P3', 2, 3);
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'A') = 2, 'pool changes leave the hand-set team');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.use_pool_result((select id from public.match_participants where match_id = pg_temp.m('PS-SF') and slot = 'A'));
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'A') = 1, 'Use pool result puts the pool winner back');

-- A match that has started is never changed.
update public.matches set status = 'in_progress' where match_code = 'PS-SF';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.undo_match_result(pg_temp.m('PS-P3'), 'late fix');
reset role;
select pg_temp.ok(pg_temp.slot('PS-SF', 'A') = 1 and pg_temp.slot('PS-SF', 'B') = 5, 'started match keeps its teams');
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 0, 'matches not started are still refreshed');

-- Recompute standings (Match Setup button) refills too.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.win('PS-P3', 2, 3);
reset role;
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 1, 'pool P finished again: seeds refilled');
-- Empty the slot behind the app's back, then recompute.
select set_config('app.pool_fill', 'on', false);
update public.match_participants set participant_id = null where match_id = pg_temp.m('PS-X') and slot = 'A';
select set_config('app.pool_fill', '', false);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.recompute_pool_standings('e4900000-0000-0000-0000-000000000001');
reset role;
select pg_temp.ok(pg_temp.slot('PS-X', 'A') = 1, 'recompute refreshes the slots');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok(pg_temp.try($$select public.recompute_pool_standings('e4900000-0000-0000-0000-000000000001')$$) = '42501',
  'scorer cannot recompute');
reset role;
