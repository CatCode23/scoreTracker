-- Undo a match result (migration 13).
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
  select ('b2000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create or replace function pg_temp.m(p_code text) returns uuid language sql as $$
  select id from public.matches where match_code = p_code
$$;
create or replace function pg_temp.win(p_code text, p_w uuid, p_l uuid) returns uuid language sql as $$
  insert into public.match_results (match_id, submitted_by, status, result_method, winner_participant_id,
                                    loser_participant_id, participant_values)
  select id, auth.uid(), 'official', 'score', p_w, p_l,
         jsonb_build_array(jsonb_build_object('participant_id', p_w, 'score', 3),
                           jsonb_build_object('participant_id', p_l, 'score', 1))
  from public.matches where match_code = p_code
  returning id;
$$;
-- Is team n in match code (any slot)?
create or replace function pg_temp.has(p_code text, n int) returns boolean language sql as $$
  select exists (select 1 from public.match_participants
                 where match_id = pg_temp.m(p_code) and participant_id = pg_temp.p(n))
$$;
-- Run undo as the current user; return the error code ('' if it worked).
create or replace function pg_temp.try_undo(p_code text, p_reason text) returns text language plpgsql as $$
begin
  perform public.undo_match_result(pg_temp.m(p_code), p_reason);
  return '';
exception when others then
  return sqlstate;
end; $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Setup: U-1 and U-2 feed U-SF (winners) and U-CON (losers). U-SF decides 1st/2nd.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.events (id, event_code, event_name, format_type, venue)
values ('b0000000-0000-0000-0000-000000000001', 'UND', 'Undo Test', 'single_elimination', 'U Court');
insert into public.units (name) values ('Undo Unit') on conflict do nothing;
insert into public.teams (id, team_name, unit)
select ('b1000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Undo ' || n, 'Undo Unit'
from generate_series(1, 4) n;
insert into public.event_participants (id, event_id, team_id)
select pg_temp.p(n), 'b0000000-0000-0000-0000-000000000001',
       ('b1000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 4) n;
insert into public.stages (id, event_id, stage_name, stage_order, stage_type)
values ('b3000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Bracket', 1, 'elimination');
insert into public.matches (event_id, stage_id, match_code, match_type, status, decides_place)
values ('b0000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001', 'U-SF', 'head_to_head', 'planned', 1),
       ('b0000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001', 'U-CON', 'head_to_head', 'planned', null),
       ('b0000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001', 'U-1', 'head_to_head', 'ready', null),
       ('b0000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001', 'U-2', 'head_to_head', 'ready', null);
update public.matches set next_winner_match_id = pg_temp.m('U-SF'), next_winner_slot = 'A',
       next_loser_match_id = pg_temp.m('U-CON'), next_loser_slot = 'A' where match_code = 'U-1';
update public.matches set next_winner_match_id = pg_temp.m('U-SF'), next_winner_slot = 'B',
       next_loser_match_id = pg_temp.m('U-CON'), next_loser_slot = 'B' where match_code = 'U-2';
insert into public.match_participants (match_id, participant_id, slot)
select pg_temp.m(v.code), pg_temp.p(v.n), v.slot
from (values ('U-1', 1, 'A'), ('U-1', 2, 'B'), ('U-2', 3, 'A'), ('U-2', 4, 'B')) v(code, n, slot);
reset role;
insert into public.user_assignments (profile_id, event_id, venue, assignment_role) values
  ('00000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000001', null, 'scorer'),
  ('00000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-000000000001', null, 'venue_lead'),
  ('00000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-000000000001', null, 'sport_manager');

-- Nothing to undo yet
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops') = 'P0002', 'no Official result: refused');
-- Admin enters U-1: team 1 wins, team 2 loses
select pg_temp.win('U-1', pg_temp.p(1), pg_temp.p(2));
reset role;
select pg_temp.ok(pg_temp.has('U-SF', 1) and pg_temp.has('U-CON', 2), 'U-1 result moved winner and loser on');

-- Who may undo
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops') = '42501', 'scorer cannot undo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops') = '42501', 'venue lead cannot undo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops') = '42501', 'stranger cannot undo');
select pg_temp.as_user(null);
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops') = '42501', 'anonymous cannot undo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok(pg_temp.try_undo('U-1', '   ') = '23514', 'a reason is required');

-- Sport manager undoes U-1
select pg_temp.ok(pg_temp.try_undo('U-1', 'entered on the wrong game') = '', 'sport manager can undo');
reset role;
select pg_temp.ok((select status from public.matches where match_code = 'U-1') = 'ready', 'match reopens (ready)');
select pg_temp.ok((select count(*) from public.match_results where match_id = pg_temp.m('U-1') and status = 'official') = 0,
  'no Official result left');
select pg_temp.ok((select status_reason from public.match_results where match_id = pg_temp.m('U-1')) = 'Undone: entered on the wrong game',
  'voided result keeps the reason');
select pg_temp.ok((select count(*) from public.match_participants where match_id = pg_temp.m('U-1') and (score is not null or advanced)) = 0,
  'scores and advanced flags cleared');
select pg_temp.ok(not pg_temp.has('U-SF', 1) and not pg_temp.has('U-CON', 2), 'winner and loser taken back out');
select pg_temp.ok(pg_temp.has('U-1', 1) and pg_temp.has('U-1', 2), 'both teams still in the undone match');
select pg_temp.ok(exists (select 1 from public.audit_log where reason = 'Undone: entered on the wrong game'),
  'audit log records the undo');

-- Re-enter after an undo: works and moves teams on again
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.win('U-1', pg_temp.p(2), pg_temp.p(1));
select pg_temp.win('U-2', pg_temp.p(3), pg_temp.p(4));
reset role;
select pg_temp.ok(pg_temp.has('U-SF', 2) and pg_temp.has('U-CON', 1), 'corrected result moved the right teams');

-- U-SF played (decides 1st/2nd): undoing U-1 is refused until U-SF is undone
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.win('U-SF', pg_temp.p(2), pg_temp.p(3));
reset role;
select pg_temp.ok((select count(*) from public.event_placements where event_id = 'b0000000-0000-0000-0000-000000000001') = 2,
  'U-SF filled two placements');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops') = '23514', 'undo refused while the next match has a result');
reset role;
select pg_temp.ok(pg_temp.has('U-SF', 2), 'refused undo changed nothing');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_undo('U-SF', 'wrong winner') = '', 'undo the later match first');
reset role;
select pg_temp.ok((select count(*) from public.event_placements where event_id = 'b0000000-0000-0000-0000-000000000001') = 0,
  'its placements are removed');
select pg_temp.ok((select status from public.matches where match_code = 'U-SF') = 'ready', 'U-SF reopens with both teams');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_undo('U-1', 'oops again') = '', 'now U-1 can be undone');
reset role;
select pg_temp.ok(not pg_temp.has('U-SF', 2) and pg_temp.has('U-SF', 3), 'only U-1''s winner left U-SF');
select pg_temp.ok((select status from public.matches where match_code = 'U-SF') = 'planned',
  'U-SF back to planned with one team');

-- A match that is in progress with a moved team also blocks
update public.matches set status = 'in_progress' where match_code = 'U-CON';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.try_undo('U-2', 'oops') = '23514', 'undo refused while the next match is in progress');
reset role;
