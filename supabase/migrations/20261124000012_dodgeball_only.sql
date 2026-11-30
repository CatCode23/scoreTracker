-- WOTB Tournament Tracker: Softball is not an event
--
-- The DB event was seeded as "Softball / Dodgeball". Softball will not be played, so the
-- event is just Dodgeball. Only renames it if the name was never changed by hand.
-- Safe to run more than once.

update public.events
set event_name = 'Dodgeball'
where event_code = 'DB' and event_name = 'Softball / Dodgeball';
