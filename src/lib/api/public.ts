import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { rows } from './query';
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

/** The next scheduled (not yet Official) matches across all sports, with their teams. */
export function usePublicUpNext(limit = 8) {
  return useQuery({
    queryKey: ['public', 'up-next', limit],
    queryFn: async () => {
      const matches = await rows<PublicMatch>(
        supabase
          .from('public_matches')
          .select('*')
          .in('public_status', ['scheduled', 'in_progress', 'delayed'])
          .order('match_date', { nullsFirst: false })
          .order('start_time', { nullsFirst: false })
          .order('match_code')
          .limit(limit),
      );
      const participants = matches.length ? await fetchParticipants(matches.map((m) => m.id)) : [];
      return { matches, participants };
    },
    ...opts,
  });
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
      const [matches, standings, placements] = await Promise.all([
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
      ]);
      const participants = await fetchParticipants(matches.map((m) => m.id));
      return { matches, participants, standings, placements };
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
      const [events, matches, placements, leaderboard] = await Promise.all([
        rows<PublicEvent>(supabase.from('public_events').select('*').order('display_order')),
        rows<PublicMatch>(supabase.from('public_matches').select('*')),
        rows<PublicPlacement>(supabase.from('public_event_placements').select('*')),
        rows<LeaderboardRow>(supabase.from('public_overall_leaderboard').select('*')),
      ]);
      const participants = await fetchParticipants(matches.map((m) => m.id));
      return { events, matches, participants, placements, leaderboard };
    },
    ...opts,
  });
}
