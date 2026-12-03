-- WOTB Tournament Tracker: fill brackets from pool standings automatically
--
-- A bracket slot can be linked to the pool standings instead of a team:
--   * "Pool A winner" / "Pool A #2": the team ranked N in one pool
--     (match_participants.source_pool_id + source_rank), e.g. Dodgeball's Final Four;
--   * "#5 seed": the team seeded N across all pools of a pool stage
--     (source_stage_id + source_rank), e.g. E-Sports' 1-18 playoff seeding. Seeds go by
--     pool finish first (every pool winner before any runner-up), then standing points,
--     point differential and points for.
-- When a pool game's result becomes Official (or is voided / undone), that pool's standings
-- are recomputed and every linked slot is refreshed:
--   * a slot is filled only once its pool (or, for seeds, every pool of the stage) has all
--     its games Official, and only when exactly one team holds that rank (a tie is left
--     empty for a manager to decide in Match Setup);
--   * a match that has started or has a result is never changed.
-- A team set by hand in Match Setup stays put (auto_fill becomes false) until a manager
-- chooses "Use pool result" again.
-- Standing points stay W = 2, T = 1 as before.
-- Safe to run more than once.

alter table public.match_participants
  add column if not exists source_pool_id uuid references public.pools (id) on delete set null,
  add column if not exists source_stage_id uuid references public.stages (id) on delete set null,
  add column if not exists source_rank integer,
  add column if not exists auto_fill boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'match_participants_pool_source_check') then
    alter table public.match_participants add constraint match_participants_pool_source_check check (
      (source_rank is null or source_rank >= 1)
      and not (source_pool_id is not null and source_stage_id is not null)
      and ((source_pool_id is null and source_stage_id is null) = (source_rank is null)));
  end if;
end;
$$;

-- A slot changed by hand (anything other than the automatic fill below) keeps its team.
create or replace function public.keep_manual_pool_slot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.participant_id is distinct from old.participant_id
     and new.auto_fill and old.auto_fill
     and coalesce(current_setting('app.pool_fill', true), '') <> 'on' then
    new.auto_fill := false;
  end if;
  return new;
end;
$$;
drop trigger if exists keep_manual_pool_slot on public.match_participants;
create trigger keep_manual_pool_slot before update on public.match_participants
  for each row execute function public.keep_manual_pool_slot();

-- Recompute one pool's standings from its Official results. Wins and losses come from the
-- result's winner (so forfeits count); a result with no winner is a tie.
-- SAFE BECAUSE: only recomputes derived columns from Official results; not callable by
-- clients (recompute_pool_standings below checks the caller's role first).
create or replace function public.refresh_pool_standings(p_pool_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  with games as (
    select mp.participant_id,
           coalesce(mp.score, 0) as pf,
           coalesce((select max(o.score) from public.match_participants o
                     where o.match_id = mp.match_id and o.id <> mp.id), 0) as pa,
           r.winner_participant_id as winner
    from public.matches m
    join public.match_participants mp on mp.match_id = m.id
    join public.match_results r on r.match_id = m.id and r.status = 'official'
    where m.pool_id = p_pool_id and m.status in ('official', 'complete')
      and mp.participant_id is not null
  ), agg as (
    select participant_id,
           count(*) filter (where winner = participant_id) as w,
           count(*) filter (where winner is not null and winner <> participant_id) as l,
           count(*) filter (where winner is null) as t,
           sum(pf) as pf, sum(pa) as pa
    from games group by participant_id
  )
  update public.pool_assignments pa set
    wins = coalesce(a.w, 0), losses = coalesce(a.l, 0), ties = coalesce(a.t, 0),
    points_for = coalesce(a.pf, 0), points_against = coalesce(a.pa, 0),
    point_differential = coalesce(a.pf, 0) - coalesce(a.pa, 0)
  from public.pool_assignments pa2
  left join agg a on a.participant_id = pa2.participant_id
  where pa.id = pa2.id and pa2.pool_id = p_pool_id;

  with ranked as (
    select id, rank() over (order by (wins * 2 + ties) desc, point_differential desc,
                                     points_for desc) as r
    from public.pool_assignments where pool_id = p_pool_id
  )
  update public.pool_assignments pa set pool_rank = ranked.r
  from ranked where ranked.id = pa.id;
end;
$$;
revoke execute on function public.refresh_pool_standings(uuid) from public, anon, authenticated;

-- A pool is finished when it has games and every one is Official (void games don't count).
create or replace function public.pool_is_finished(p_pool_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.matches where pool_id = p_pool_id and status <> 'void')
     and not exists (select 1 from public.matches
                     where pool_id = p_pool_id and status not in ('official', 'complete', 'void'));
$$;
revoke execute on function public.pool_is_finished(uuid) from public, anon, authenticated;

-- The team holding a rank (in one pool) or a seed (across a pool stage), or null when the
-- pool(s) aren't finished or the rank is tied.
-- SAFE BECAUSE: read-only; not callable by clients.
create or replace function public.pool_slot_team(p_pool uuid, p_stage uuid, p_rank integer)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_ids uuid[];
begin
  if p_pool is not null then
    if not public.pool_is_finished(p_pool) then return null; end if;
    select array_agg(participant_id) into v_ids
    from public.pool_assignments where pool_id = p_pool and pool_rank = p_rank;
  elsif p_stage is not null then
    if not exists (select 1 from public.pools where stage_id = p_stage)
       or exists (select 1 from public.pools p where p.stage_id = p_stage
                  and not public.pool_is_finished(p.id)) then
      return null;
    end if;
    select array_agg(participant_id) into v_ids
    from (select pa.participant_id,
                 rank() over (order by pa.pool_rank, (pa.wins * 2 + pa.ties) desc,
                                       pa.point_differential desc, pa.points_for desc) as seed
          from public.pool_assignments pa join public.pools p on p.id = pa.pool_id
          where p.stage_id = p_stage) s
    where s.seed = p_rank;
  else
    return null;
  end if;
  return case when cardinality(v_ids) = 1 then v_ids[1] end;
end;
$$;
revoke execute on function public.pool_slot_team(uuid, uuid, integer) from public, anon, authenticated;

-- Refresh every automatic slot fed by a pool stage. Returns how many slots changed.
-- SAFE BECAUSE: only changes slots marked auto_fill that point at this stage's pools, and
-- never touches a match that has started or has a result. Not callable by clients.
create or replace function public.fill_pool_slots(p_stage uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_ids uuid[] := '{}';
  v_teams uuid[] := '{}';
  v_matches uuid[] := '{}';
  v_team uuid;
  i int;
begin
  for r in
    select mp.id, mp.match_id, mp.participant_id,
           public.pool_slot_team(mp.source_pool_id, mp.source_stage_id, mp.source_rank) as want
    from public.match_participants mp
    join public.matches m on m.id = mp.match_id
    left join public.pools sp on sp.id = mp.source_pool_id
    where mp.auto_fill
      and (sp.stage_id = p_stage or mp.source_stage_id = p_stage)
      and m.status in ('planned', 'ready', 'delayed')
      and not exists (select 1 from public.match_results x
                      where x.match_id = m.id and x.status <> 'void')
  loop
    if r.want is distinct from r.participant_id then
      v_ids := v_ids || r.id;
      v_teams := v_teams || r.want;
      v_matches := v_matches || r.match_id;
    end if;
  end loop;
  if cardinality(v_ids) = 0 then
    return 0;
  end if;

  perform set_config('app.pool_fill', 'on', true);
  perform set_config('app.audit_reason', 'Filled from pool standings', true);
  -- Empty the changing slots first so teams can swap places without a clash.
  update public.match_participants set participant_id = null where id = any (v_ids);
  for i in 1 .. cardinality(v_ids) loop
    v_team := v_teams[i];
    if v_team is not null and not exists (
        select 1 from public.match_participants
        where match_id = v_matches[i] and participant_id = v_team) then
      update public.match_participants set participant_id = v_team where id = v_ids[i];
    end if;
  end loop;
  perform set_config('app.pool_fill', '', true);

  update public.matches m
  set status = case when (select count(*) from public.match_participants mp
                          where mp.match_id = m.id and mp.participant_id is not null) >= 2
                    then 'ready' else 'planned' end
  where m.id = any (v_matches)
    and m.status in ('planned', 'ready')
    and m.match_type in ('head_to_head', 'bout', 'pool_game');

  perform public.bump_public_update((select event_id from public.stages where id = p_stage), 'bracket');
  return cardinality(v_ids);
end;
$$;
revoke execute on function public.fill_pool_slots(uuid) from public, anon, authenticated;

-- "Recompute standings" in Match Setup: also refreshes the bracket slots the pool feeds.
-- SAFE BECAUSE: checks the caller is the event's sport manager or an operations admin.
drop function if exists public.recompute_pool_standings(uuid);
create function public.recompute_pool_standings(p_pool_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_event uuid; v_stage uuid;
begin
  select s.event_id, s.id into v_event, v_stage
  from public.pools p join public.stages s on s.id = p.stage_id where p.id = p_pool_id;
  if not public.has_event_role(v_event, array['sport_manager']) then
    raise exception 'Only a sport manager can recompute standings' using errcode = '42501';
  end if;
  perform public.refresh_pool_standings(p_pool_id);
  perform public.fill_pool_slots(v_stage);
  perform public.bump_public_update(v_event, 'pool_assignments');
end;
$$;
revoke execute on function public.recompute_pool_standings(uuid) from public, anon;
grant execute on function public.recompute_pool_standings(uuid) to authenticated;

-- "Use pool result" in Match Setup: hand a slot back to the pool standings.
-- SAFE BECAUSE: checks the caller is the event's sport manager or an operations admin, and
-- only changes the one slot (plus the automatic refresh of its stage).
create or replace function public.use_pool_result(p_slot_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  select mp.id, mp.match_id, coalesce(sp.stage_id, mp.source_stage_id) as stage_id
  into r
  from public.match_participants mp left join public.pools sp on sp.id = mp.source_pool_id
  where mp.id = p_slot_id;
  if not found or r.stage_id is null then
    raise exception 'This slot is not linked to pool standings' using errcode = 'P0002';
  end if;
  if not public.has_match_role(r.match_id, array['sport_manager']) then
    raise exception 'Only a sport manager or operations admin can change bracket slots'
      using errcode = '42501';
  end if;
  update public.match_participants set auto_fill = true where id = p_slot_id;
  perform public.fill_pool_slots(r.stage_id);
end;
$$;
revoke execute on function public.use_pool_result(uuid) from public, anon;
grant execute on function public.use_pool_result(uuid) to authenticated;

-- Result trigger: as in migration 10, plus the pool refresh for pool games.
create or replace function public.apply_match_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_event uuid;
  v_pool uuid;
  v_stage uuid;
  v_old_status text := case when tg_op = 'INSERT' then null else old.status end;
begin
  select m.event_id, m.pool_id, m.stage_id into v_event, v_pool, v_stage
  from public.matches m where m.id = new.match_id;

  if new.status is not distinct from v_old_status or new.status = 'draft' then
    return new;
  end if;

  if new.status = 'submitted' then
    update public.matches set status = 'submitted'
    where id = new.match_id and status not in ('official', 'complete', 'void');

  elsif new.status = 'official' then
    -- Copy entered values onto the match participants
    for v_item in select * from jsonb_array_elements(new.participant_values) loop
      update public.match_participants mp set
        score = (v_item ->> 'score')::numeric,
        time_seconds = (v_item ->> 'time_seconds')::numeric,
        penalty_seconds = coalesce((v_item ->> 'penalty_seconds')::numeric, 0),
        technical_score = (v_item ->> 'technical_score')::numeric,
        placement = (v_item ->> 'placement')::integer
      where mp.match_id = new.match_id
        and mp.participant_id = (v_item ->> 'participant_id')::uuid;
    end loop;
    update public.matches set status = 'official' where id = new.match_id;
    perform public.auto_advance_from(new.match_id, new.winner_participant_id, new.loser_participant_id);
    perform public.auto_fill_placements(new.match_id, new.id);
    if v_pool is not null then
      perform public.refresh_pool_standings(v_pool);
      perform public.fill_pool_slots(v_stage);
    end if;
    perform public.bump_public_update(v_event, 'result_official');

  elsif new.status in ('returned', 'void', 'disputed') then
    if v_old_status = 'official' then
      -- Remove placements that were filled in from this result.
      delete from public.event_placements where source_match_id = new.match_id;
      -- An Official result was voided (correction). Clear the published values.
      update public.match_participants set
        score = null, time_seconds = null, penalty_seconds = 0,
        technical_score = null, placement = null
      where match_id = new.match_id;
      perform public.bump_public_update(v_event, 'result_voided');
    end if;
    -- Reopen the match unless another result is still pending / official
    if not exists (select 1 from public.match_results r
                   where r.match_id = new.match_id and r.id <> new.id
                     and r.status in ('submitted', 'disputed', 'official')) then
      update public.matches
      set status = case when new.status = 'disputed' then 'submitted' else 'ready' end
      where id = new.match_id and status <> 'void';
    end if;
    if v_old_status = 'official' and v_pool is not null then
      perform public.refresh_pool_standings(v_pool);
      perform public.fill_pool_slots(v_stage);
    end if;
  end if;

  return new;
end;
$$;

-- Public bracket: say where an empty slot's team will come from ("Pool A winner", "#3 seed").
create or replace view public.public_match_participants with (security_invoker = false) as
select mp.id, mp.match_id, mp.slot, mp.participant_id, t.team_name, t.unit, ep.seed,
       mp.source_type, sm.match_code as source_match_code,
       case when off.is_official then mp.score end as score,
       case when off.is_official then mp.time_seconds end as time_seconds,
       case when off.is_official then mp.penalty_seconds end as penalty_seconds,
       case when off.is_official then mp.technical_score end as technical_score,
       case when off.is_official then mp.placement end as placement,
       mp.advanced, mp.eliminated,
       (off.is_official and r.winner_participant_id = mp.participant_id) as is_winner,
       case
         when sp.id is not null then
           'Pool ' || sp.pool_name || case when mp.source_rank = 1 then ' winner'
                                           else ' #' || mp.source_rank end
         when mp.source_stage_id is not null then '#' || mp.source_rank || ' seed'
       end as source_label
from public.match_participants mp
join public.matches m on m.id = mp.match_id and m.public_visible
join public.events e on e.id = m.event_id and e.public_visible
left join public.event_participants ep on ep.id = mp.participant_id
left join public.teams t on t.id = ep.team_id
left join public.matches sm on sm.id = mp.source_match_id and sm.public_visible
left join public.match_results r on r.match_id = m.id and r.status = 'official'
left join public.pools sp on sp.id = mp.source_pool_id
cross join lateral (select m.status in ('official', 'complete') as is_official) off;
grant select on public.public_match_participants to anon, authenticated;
