-- WOTB Tournament Tracker: stop streaming public_updates through Realtime
--
-- Since public pages poll the public_updates feed (every ~30 s) instead of subscribing,
-- nothing listens for its Realtime changes, yet Realtime still decodes every insert from
-- the database change log. Removing it from the supabase_realtime publication saves that
-- work. Public pages are unaffected: they read the table through the normal API.
-- Staff live updates (matches, match_results, corrections) are unchanged.
-- Safe to run more than once.

do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'public_updates') then
    alter publication supabase_realtime drop table public.public_updates;
  end if;
end;
$$;
