-- WOTB Tournament Tracker: undo a match result
--
-- New RPC undo_match_result(match, reason): an operations admin or the event's sport
-- manager takes back a match's Official result, e.g. one entered by mistake.
--   * The result is voided with the reason (kept in the audit log). The existing result
--     trigger clears the scores, removes placements it filled in, and reopens the match.
--   * Teams the result moved on (winner to the next match, loser to a consolation or
--     3rd-place match) are taken back out, and those matches go back to "planned" when
--     they no longer have two teams.
--   * Refused if a moved team has already played (or is playing) in that next match: undo
--     that match first, so nothing further down the bracket is changed silently.
-- Safe to run more than once.

-- SAFE BECAUSE: SECURITY INVOKER (the caller's RLS applies to every change), checks the
-- caller is an operations admin or the event's sport manager, and requires a reason.
create or replace function public.undo_match_result(p_match_id uuid, p_reason text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.match_results;
  v_blocking text;
  v_removed jsonb;
  v_dest uuid[];
begin
  if not public.has_match_role(p_match_id, array['sport_manager']) then
    raise exception 'Only an operations admin or the event''s sport manager can undo results'
      using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required to undo a result' using errcode = '23514';
  end if;

  select * into r from public.match_results
  where match_id = p_match_id and status = 'official'
  order by created_at desc limit 1;
  if not found then
    raise exception 'This match has no Official result to undo' using errcode = 'P0002';
  end if;

  -- A team this result moved on has already played (or is playing) its next match?
  select string_agg(distinct m2.match_code, ', ') into v_blocking
  from public.match_participants mp
  join public.matches m2 on m2.id = mp.match_id
  where mp.source_match_id = p_match_id
    and mp.source_type in ('winner_of_match', 'loser_of_match')
    and mp.participant_id in (r.winner_participant_id, r.loser_participant_id)
    and (m2.status in ('in_progress', 'submitted', 'official', 'complete')
         or exists (select 1 from public.match_results x
                    where x.match_id = m2.id and x.status <> 'void'));
  if v_blocking is not null then
    raise exception 'A team from this match has already played in %. Undo that result first.', v_blocking
      using errcode = '23514';
  end if;

  perform set_config('app.audit_reason', 'Undone: ' || trim(p_reason), true);

  -- Void the result; apply_match_result() clears values, removes its placements and
  -- reopens the match.
  update public.match_results
  set status = 'void', status_reason = 'Undone: ' || trim(p_reason)
  where id = r.id;

  -- Take the teams it moved on back out.
  with gone as (
    delete from public.match_participants mp
    using public.matches m2
    where m2.id = mp.match_id
      and mp.source_match_id = p_match_id
      and mp.source_type in ('winner_of_match', 'loser_of_match')
      and mp.participant_id in (r.winner_participant_id, r.loser_participant_id)
    returning m2.id as match_id, m2.match_code, mp.slot, mp.participant_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('match_code', match_code, 'slot', slot,
                                               'participant_id', participant_id)), '[]'::jsonb),
         array_agg(distinct match_id)
  into v_removed, v_dest
  from gone;

  update public.match_participants set advanced = false, eliminated = false
  where match_id = p_match_id and (advanced or eliminated);

  -- Next matches left with fewer than two teams are no longer ready to play.
  update public.matches m set status = 'planned'
  where m.id = any (coalesce(v_dest, '{}'::uuid[]))
    and m.status = 'ready'
    and m.match_type in ('head_to_head', 'bout', 'pool_game')
    and (select count(*) from public.match_participants mp
         where mp.match_id = m.id and mp.participant_id is not null) < 2;

  return jsonb_build_object('result_id', r.id, 'removed', v_removed);
end;
$$;
revoke execute on function public.undo_match_result(uuid, text) from public, anon;
grant execute on function public.undo_match_result(uuid, text) to authenticated;
