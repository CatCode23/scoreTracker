import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, isConfigured } from './supabase';
import { rows } from './api/query';
import { FEED_PAGE, keysToRefresh, nextSyncDelay, type FeedRow } from './domain/publicSync';

// Shared across the app: one public page is open at a time, and every component that shows
// the sync state reads the same query.
let lastSeenId: number | null = null;
let lastUpdateAt: string | null = null;

/** For tests. */
export function resetPublicSync() {
  lastSeenId = null;
  lastUpdateAt = null;
}

export interface PublicSyncState {
  /** Time of the newest official/public change, if any. */
  lastUpdateAt: string | null;
  /** When this page last checked for changes. */
  checkedAt: number;
}

const COLUMNS = 'id, event_id, kind, created_at';

/**
 * Checks the public change feed every ~30 s (randomly spread per phone) and refreshes only
 * the public data that changed. Pauses while the page is hidden and checks again as soon as
 * it is shown. No websocket, so it scales to thousands of viewers.
 */
export function usePublicSync() {
  const qc = useQueryClient();
  return useQuery<PublicSyncState>({
    // Deliberately NOT under ['public'], so refreshing public data never re-runs the check.
    queryKey: ['public-sync'],
    enabled: isConfigured,
    staleTime: 15_000,
    refetchInterval: () => nextSyncDelay(),
    queryFn: async () => {
      if (lastSeenId === null) {
        // First check: just learn where the feed is; the page loads fresh data anyway.
        const top = await rows<FeedRow>(
          supabase
            .from('public_updates')
            .select(COLUMNS)
            .order('id', { ascending: false })
            .limit(1),
        );
        lastSeenId = top[0]?.id ?? 0;
        lastUpdateAt = top[0]?.created_at ?? null;
        return { lastUpdateAt, checkedAt: Date.now() };
      }
      const fresh = await rows<FeedRow>(
        supabase
          .from('public_updates')
          .select(COLUMNS)
          .gt('id', lastSeenId)
          .order('id')
          .limit(FEED_PAGE),
      );
      if (fresh.length > 0) {
        lastSeenId = fresh[fresh.length - 1].id;
        lastUpdateAt = fresh[fresh.length - 1].created_at;
        for (const queryKey of keysToRefresh(fresh)) {
          void qc.invalidateQueries({ queryKey });
        }
      }
      return { lastUpdateAt, checkedAt: Date.now() };
    },
  });
}
