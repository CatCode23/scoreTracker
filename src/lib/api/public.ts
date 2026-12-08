import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { rows } from './query';
import { makeUpNextSkip, type DueContext } from '../domain/pastDue';
import { useNow } from '../useNow';
import type {
  LeaderboardRow,
  PublicEvent,
  PublicMatch,
  PublicMatchParticipant,
  PublicPlacement,
  PublicPoolStanding,
} from '../types';

// Public pages read ONLY the public_* views. They are refreshed by usePublicSync (which
// checks the change feed every ~30 s and reloads only what changed), so these queries do not
// poll on their own; a slow, randomly spread full reload is only a safety net.
const opts = {
  staleTime: 5 * 60_000,
  refetchInterval: () => Math.round(10 * 60_000 * (0.8 + Math.random() * 0.4)),
};

export function usePublicEvents() {
  return useQuery({
    queryKey: ['public', 'events'],
    queryFn: () =>
      rows<PublicEvent>(supabase.from('public_events').select('*').order('display_order')),
    ...opts,
  });
}

/** What decides when a game counts as past due: event end dates and session end times. */
export function usePublicDueContext() {
  return useQuery({
    queryKey: ['public', 'up-next', 'due'],
    queryFn: async (): Promise<DueContext> => {
      const [events, sessions] = await Promise.all([
        rows<DueContext['events'][number]>(supabase.from('public_events').select('id,end_date')),
        rows<DueContext['sessions'][number]>(
          supabase.from('public_event_sessions').select('event_id,session_date,end_time'),
        ),
      ]);
      return { events, sessions };
    },
    ...opts,
  });
}

/**
 * The next scheduled (not yet Official) matches across all sports, with their teams. Games
 * whose time has passed without a score ("awaiting score") and multi-day events already
 * underway are skipped.
 */
export function usePublicUpNext(limit = 8) {
  const now = useNow();
  const due = usePublicDueContext();
  const open = useQuery({
    queryKey: ['public', 'up-next', 'open'],
    queryFn: () =>
      rows<PublicMatch>(
        supabase
          .from('public_matches')
          .select('*')
          .in('public_status', ['scheduled', 'in_progress', 'delayed'])
          .order('match_date', { nullsFirst: false })
          .order('start_time', { nullsFirst: false })
          .order('match_code'),
      ),
    ...opts,
  });
  const matches = useMemo(() => {
    if (!open.data || !due.data) return undefined;
    const skip = makeUpNextSkip(due.data);
    return open.data.filter((m) => !skip(m, now)).slice(0, limit);
  }, [open.data, due.data, now, limit]);
  const ids = matches?.map((m) => m.id) ?? [];
  const parts = useQuery({
    queryKey: ['public', 'up-next', 'parts', ids],
    enabled: ids.length > 0,
    queryFn: () => fetchParticipants(ids),
    placeholderData: keepPreviousData,
    ...opts,
  });
  const error = open.error ?? due.error ?? parts.error;
  return {
    isLoading: open.isLoading || due.isLoading || (ids.length > 0 && parts.isLoading),
    error,
    data: matches ? { matches, participants: parts.data ?? [] } : undefined,
  };
}

export function usePublicLeaderboard() {
  return useQuery({
    queryKey: ['public', 'leaderboard'],
    queryFn: () =>
      rows<LeaderboardRow>(
        supabase.from('public_overall_leaderboard').select('*').order('rank').order('unit'),
      ),
    ...opts,
  });
}

export function usePublicEventDetail(eventId?: string) {
  return useQuery({
    queryKey: ['public', 'event-detail', eventId],
    enabled: Boolean(eventId),
    queryFn: async () => {
      const [matches, standings, placements, sessions] = await Promise.all([
        rows<PublicMatch>(supabase.from('public_matches').select('*').eq('event_id', eventId!)),
        rows<PublicPoolStanding>(
          supabase
            .from('public_pool_standings')
            .select('*')
            .eq('event_id', eventId!)
            .order('pool_name')
            .order('pool_rank'),
        ),
        rows<PublicPlacement>(
          supabase
            .from('public_event_placements')
            .select('*')
            .eq('event_id', eventId!)
            .order('final_place'),
        ),
        rows<DueContext['sessions'][number]>(
          supabase
            .from('public_event_sessions')
            .select('event_id,session_date,end_time')
            .eq('event_id', eventId!),
        ),
      ]);
      const participants = await fetchParticipants(matches.map((m) => m.id));
      return { matches, participants, standings, placements, sessions };
    },
    ...opts,
  });
}

/** Fetch participants for many matches, chunked to keep URLs short. */
async function fetchParticipants(matchIds: string[]): Promise<PublicMatchParticipant[]> {
  const out: PublicMatchParticipant[] = [];
  for (let i = 0; i < matchIds.length; i += 60) {
    const chunk = matchIds.slice(i, i + 60);
    out.push(
      ...(await rows<PublicMatchParticipant>(
        supabase.from('public_match_participants').select('*').in('match_id', chunk),
      )),
    );
  }
  return out;
}

export function usePublicAllPlacements() {
  return useQuery({
    queryKey: ['public', 'placements'],
    queryFn: () =>
      rows<PublicPlacement>(
        supabase.from('public_event_placements').select('*').order('final_place'),
      ),
    ...opts,
  });
}

/** Everything My Unit needs: all public matches with teams, placings and the Cup table. */
export function usePublicUnitData(enabled = true) {
  return useQuery({
    queryKey: ['public', 'unit-data'],
    enabled,
    queryFn: async () => {
      const [events, matches, placements, leaderboard, sessions] = await Promise.all([
        rows<PublicEvent>(supabase.from('public_events').select('*').order('display_order')),
        rows<PublicMatch>(supabase.from('public_matches').select('*')),
        rows<PublicPlacement>(supabase.from('public_event_placements').select('*')),
        rows<LeaderboardRow>(supabase.from('public_overall_leaderboard').select('*')),
        rows<DueContext['sessions'][number]>(
          supabase.from('public_event_sessions').select('event_id,session_date,end_time'),
        ),
      ]);
      const participants = await fetchParticipants(matches.map((m) => m.id));
      return { events, matches, participants, placements, leaderboard, sessions };
    },
    ...opts,
  });
}
