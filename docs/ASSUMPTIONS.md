# Design Assumptions

These assumptions were made where the specification left room for interpretation.

1. **Event codes:**
   - `SOC` Soccer
   - `CMB` Combatives
   - `ESP` E-Sports
   - `DB` Dodgeball (Softball is not played)
   - `BSK` Basketball
   - `FFB` Flag Football
   - `BPT` Brostrom PT
   - `BIG7` Big 7 Competition

   The spec gave `SOC`, `BSK` and `DB`. The others were chosen here.
2. **Tournament year.** It is not in the seed. `load_preliminary_schedule(year)` (also on
   Ops → Settings) creates the Dec 7–9 sessions for the chosen year and stores
   `tournament_year` in `scoring_settings`.
3. **Target team count** is seeded as 20 per event and is editable. Nothing is hard-coded
   around it.
4. **Accounts are created by admins only.** New `auth.users` get an **inactive**
   `read_only` profile. An operations admin activates them and assigns roles. The backup
   email link uses `shouldCreateUser: false`, so it can't create accounts.
5. **Two layers of roles.** `profiles.role` is the primary label and grants global powers
   for `operations_admin` and `read_only`. Scoped powers (scorer, venue lead, sport
   manager) come from `user_assignments`, which allows several events or venues per
   person. An `operations_admin` assignment also counts as admin.
6. **Match venue** is the linked session's venue, or else the event's venue. Venue-scoped
   assignments are compared case-insensitively.
7. **Who can submit.** Venue leads and sport managers may also submit results, not only
   scorers.
8. **`match_results.participant_values` (jsonb)** was added. It holds the scorer's
   per-team values, so scorers never need write access to `match_participants`. The
   values are copied to `match_participants` when the result becomes Official.
9. **`match_results.status_reason`** was added to store the required reason for return,
   dispute or void.
10. **`event_placements.points_override`** was added so that an admin override is explicit
    and is not recalculated. Only operations admins can set it.
11. **`point_adjustments` table** was added for no-show penalties and administrative
    adjustments. Penalties are not stored in placements, so they stay auditable and
    reversible.
12. **Approving a correction:**
    - If the result was Official, it is voided, the public values are cleared, and the
      match reopens for a corrected submission.
    - If it was pending, it is returned.

    Sport managers decide corrections, matching "approve correction requests for assigned
    event(s)".
13. **Who approves placements.** Approval and publication of placements is limited to
    operations admins ("approve final results and publish"). Sport managers record them.
14. **Public match status** maps internal statuses to plain public ones. `submitted`
    shows publicly as "In Progress", so unvalidated results are not hinted at.
15. **Team names and units are public.** They appear on the bracket.
16. **The overall leaderboard is per unit.** Each unit fields teams in the individual
    sports, and a unit's total is the sum of its teams' published placement points plus
    any penalties. If a unit enters **more than one team in the same sport**, all of those
    teams' points count. Tiebreak: total points, then number of 1sts, then 2nds, then
    3rds. Exact ties share a rank.
17. **Pool standings ranking suggestion:** W=2 and T=1 standing points, then point
    differential, then points for. Managers can override the rank and decide advancement.
18. **Teams can be created by sport managers** as well as admins ("authorized
    team-registration users").
19. **The audit log** also covers teams, registrations, assignments, profiles, settings
    and events, beyond the five tables the spec required.
20. **Email + password sign-in (changed from the original magic-link design).** The
    original spec called for magic-link or OAuth sign-in. Supabase's built-in email sender
    allows only a few emails per hour, which locked staff out during setup, so the primary
    sign-in is now email + password through Supabase Auth.
    - Passwords are stored and checked by Supabase (hashed). The app never stores them,
      so the spec's "no password storage in the application" still holds.
    - Admins create accounts with a temporary password (*Create new user*, Auto Confirm),
      and staff change it on the **My Account** page (minimum 10 characters).
      Resets are done by an admin in Supabase.
    - Email link sign-in remains as a backup option. It uses PKCE, which is compatible
      with HashRouter, and also accepts the emailed one-time code; that requires
      `{{ .Token }}` in the email template.
21. **Public updates by polling a change feed (changed from Realtime, for scale).** With
    about 12,000 potential public viewers, one Realtime connection per open page would pass
    the plan's connection limit, and "reload everything after every result" would cause
    request spikes. Public pages instead check the non-sensitive `public_updates` table every
    ~30 s (spread randomly per phone, paused while hidden) and reload only the sport, Up next
    or standings that changed, with a slow ~10-minute full reload as a safety net. Scores
    therefore reach the public within about 30 seconds. Signed-in staff keep Realtime, and a
    live update on a staff phone reloads only event-day data (matches, results, placements),
    not reference lists.
22. **Units are a managed list** (Settings → Units, operations admins only). Teams choose
    their unit from it, so spelling variations can't split a unit's points. Units are not
    seeded; admins enter the real list.
23. **Team captain names are not collected.** The `captain_name` column remains in the
    database (unused, never public) to avoid a destructive migration.
24. **Deletes:**
    - A team can be deleted with its registrations, unless it's already in matches (then
      it can be marked inactive). Only operations admins delete teams.
    - Deleting an event removes everything in it but keeps the teams, and requires typing
      the event code.
25. **No separate validation step (changed from the original spec).** Event
    administrators enter scores themselves, so results they enter (operations admin, sport
    manager, venue lead) are Official immediately. Scorer accounts, if used, still need
    approval, and the Approvals menu item only appears when something is waiting.
26. **Referee confirmation removed.** The checkbox is gone; the `referee_confirmed` column
    stays in the database, unused.
27. **Edit result replaces correction requests.** Operations admins and sport managers fix
    an Official result directly; the old version and the reason are kept in the audit log.
28. **Automatic advancement (changed from the original "manual only" design).** When a
    result becomes Official, the database places the winner/loser into the match's
    configured next slots. It never overwrites a slot holding another team, never adds a
    team to a match that already has a result, and can be turned off per match. Manual
    Advance winner / Route loser remain for anything it skips.
29. **One Teams page.** The separate Roster Review and Event Registration pages were
    removed. Teams handles creating/editing/deleting teams and their events; choosing an
    event in its filter shows that event's seeds, check-in, points eligibility and
    target-count warning.
30. **One Matches page.** Score Entry and Match Management were combined: pick an event,
    tap a match, then enter, approve or edit its result there. Rarely used bracket tools
    (status, manual advance/route, move, eliminate) are under **More** on the match.
    The old /ops/score link redirects to /ops/matches.
31. **Username sign-in.** Supabase identifies accounts by email, so a username account is
    created as `jsmith@wotb.local` (domain configurable with `VITE_USERNAME_DOMAIN`). The
    sign-in box accepts `jsmith` and adds the domain; real email addresses still work. No
    email is ever sent to these addresses. "Confirm email" should be turned off in Supabase.
32. **Placements fill in from placement matches.** A match can be marked "Decides places"
    (winner N, loser N+1; heats/stations: the result's places offset from N). Its Official
    result writes unapproved placements; publishing still needs an operations admin. If a
    filled place or team already had a placement (e.g. entered by hand), it is replaced.
33. **Automatic match numbers and codes.** In Match Setup (and CSV import with a blank
    code), the round order, match number and code are suggested from the stage and round:
    next number in the round; code = event + round abbreviation + number (`SOC-QF3`,
    `SOC-R16-4`, `SOC-F`), made unique with `-2`, `-3`… Anything typed by hand is kept.
34. **Shorter staff menu.** The menu is grouped (Event day, Setup, Admin, Account), and My
    Assignments and Change Password are one **My Account** page. Field staff (scorers and
    venue leads with no setup role) land on Matches after signing in and see only Matches,
    Approvals (when something is waiting) and My Account.
35. **No sessions in the app.** Matches carry their own date, time and court, so the
    separate Sessions tab was removed. The public home page shows **Up next** (the next
    scheduled matches) and each sport's Schedule tab shows the event's dates and venue
    plus its matches. New matches use the event's venue for venue-scoped staff; if a sport
    is ever played at two venues at once, add a per-match venue field. The
    `event_sessions` table is kept unchanged.
36. **No slot boxes in Match Setup.** "Winner goes to" / "Loser goes to" only name the next
    match; the team takes that match's first open slot (an empty slot, else A then B, or
    Lane n for heats). So if QF2 finishes before QF1, QF2's winner is listed as team A.
    "Loser goes to" is hidden behind "Loser plays again (3rd place or consolation)".
    Existing matches with a slot keep it; CSV import still accepts optional slot columns.
37. **Printed-style brackets on the public Bracket Board.** Elimination and consolation
    stages are drawn like a printed tournament bracket: the side feeding the final's slot A on
    the left, slot B on the right, the final in the middle and the 3rd-place game (fed by
    semifinal losers) below it, joined by connector lines. The drawing comes only from the
    "winner goes to" / "loser goes to" links, so every sport gets it with no extra setup;
    columns follow the round order, so a first-round game lines up in the outer column even
    when a play-in sits between. Boxes size themselves to the space: the whole bracket fits on a
    computer, and phones use compact boxes and swipe sideways. Team names drop the sport name
    every team shares ("1-23 IN Basketball" shows as "1-23 IN"). Tapping a game opens its
    details. A **Bracket / List** switch (remembered on the device) keeps the card list; pools
    and single results entries always use the list.
38. **Undo result.** Operations admins and sport managers can take back an Official result
    (Matches → finished match → **Undo result**, reason required). The result is voided and
    kept in the audit log, the match reopens for entry, placements it filled in are removed,
    and the teams it moved on are taken back out of the next matches. If a moved team has
    already played (or is playing) in its next match, undo is refused and names that match,
    so results further down the bracket are never undone silently: undo that one first.
39. **Extra points.** Operations admins can give a team extra points on top of its placement
    points (Placements → event → **Extra points**: team, points, reason). They are stored as
    "administrative" point adjustments, count toward the unit's Commander's Cup total at once
    (shown as "adjustments +N") and can be negative to take points away. To take extra points
    out of the count, an operations admin **removes** the entry (after a confirmation); the
    audit log keeps the removed entry. The no-show penalty card lists only penalties.
40. **No venue leads; assignments are event-wide.** Sport managers do the venue lead's job for
    their whole event, so the Users page offers only Scorer, Sport Manager, Operations Admin and
    Read Only, and no longer asks for a venue: a scorer can score any match of their event,
    wherever it is played. The database still supports venue leads and venue-limited
    assignments (shown as "<venue> only"), so nothing existing breaks.
41. **Unit crests.** Each unit's crest (from the WOTB brief, slides 8 and 10) is shown next to
    its name in the Commander's Cup standings, the brackets, pool standings and final
    placements. Crests live in `public/units/<unit>.png` and are matched by unit name
    (`src/lib/unitIcons.ts`, which also accepts old spellings such as "1163rd SB" and "HHBN");
    a unit without a crest shows just its name. Bracket winners are shown by the green
    highlight alone (no check mark), so names and crests line up.
42. **Brackets fill from pool standings.** A bracket slot can be linked to the pool standings
    ("Pool A winner", "Pool A #2", or "#5 seed" across all pools of a stage) instead of a team.
    Standings recompute whenever a pool game's result becomes Official, is voided or is undone,
    so sport managers only enter and approve scores. A linked slot fills once its pool (for
    seeds: every pool) has all games Official and exactly one team holds that place; ties are
    left empty for a manager. Seeds across pools go by pool finish first (all pool winners,
    then all runners-up...), then standing points (W 2, T 1), point differential and points
    for. A match that has started is never changed. In Match Setup a manager can set a linked
    slot's team by hand (it then stays) and "Use pool result" hands it back.
