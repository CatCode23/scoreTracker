-- WOTB Tournament Tracker: no-show penalties wait for the sport's published placements
--
-- A no-show penalty used to count in the Commander's Cup the moment it was applied. Before
-- any sport had published placements, a penalised unit then appeared alone on the public
-- standings (e.g. "1st, -6 pts"), which looked like a result had been published early.
-- Now a no-show penalty counts only once at least one placement for that sport is approved
-- and public. Extra points (administrative adjustments, operations admins only) still count
-- straight away. Same columns as before. Safe to run more than once.

create or replace view public.public_overall_leaderboard with (security_invoker = false) as
with enabled as (
  select coalesce((select s.enabled and coalesce(s.text_value, 'true') <> 'false'
                   from public.scoring_settings s where s.setting_key = 'overall_scoring_enabled'),
                  true) as on_
),
placement_pts as (
  select t.unit, sum(pl.overall_points) as pts, count(*) as events_placed,
         count(*) filter (where pl.final_place = 1) as firsts,
         count(*) filter (where pl.final_place = 2) as seconds,
         count(*) filter (where pl.final_place = 3) as thirds
  from public.event_placements pl
  join public.events e on e.id = pl.event_id and e.counts_toward_overall and e.public_visible
  join public.event_participants ep on ep.id = pl.participant_id and ep.eligible_for_points
  join public.teams t on t.id = ep.team_id
  where pl.public_visible and pl.approved_at is not null
  group by t.unit
),
penalty_pts as (
  select t.unit, sum(pa.points) as pts
  from public.point_adjustments pa
  join public.events e on e.id = pa.event_id and e.counts_toward_overall and e.public_visible
  join public.event_participants ep on ep.id = pa.participant_id
  join public.teams t on t.id = ep.team_id
  where pa.active and pa.public_visible
    and (pa.adjustment_type <> 'no_show_penalty'
         or exists (select 1 from public.event_placements pl
                    where pl.event_id = pa.event_id
                      and pl.public_visible and pl.approved_at is not null))
  group by t.unit
),
totals as (
  select coalesce(pp.unit, pen.unit) as unit,
         coalesce(pp.pts, 0) as placement_points,
         coalesce(pen.pts, 0) as adjustment_points,
         coalesce(pp.pts, 0) + coalesce(pen.pts, 0) as total_points,
         coalesce(pp.events_placed, 0)::integer as events_placed,
         coalesce(pp.firsts, 0)::integer as firsts,
         coalesce(pp.seconds, 0)::integer as seconds,
         coalesce(pp.thirds, 0)::integer as thirds
  from placement_pts pp
  full join penalty_pts pen on pen.unit = pp.unit
)
select rank() over (order by total_points desc, firsts desc, seconds desc, thirds desc)::integer as rank,
       totals.*
from totals, enabled
where enabled.on_;

revoke all on public.public_overall_leaderboard from anon, authenticated;
grant select on public.public_overall_leaderboard to anon, authenticated;
