/**
 * Public pages do not hold live (websocket) connections, so the site scales to thousands of
 * viewers. Instead each open page checks the small `public_updates` change feed every ~30 s
 * and reloads only what a change affects. This file decides what to reload; it has no I/O.
 */

/** One row of the public_updates feed: which event changed and what kind of change. */
export interface FeedRow {
  id: number;
  event_id: string | null;
  kind: string;
  created_at: string;
}

/** Most feed rows read per check. A full page means a bulk change: reload everything. */
export const FEED_PAGE = 200;

/** Changes that can move the Commander's Cup standings. */
const STANDINGS_KINDS = new Set([
  'placement',
  'point_adjustments',
  'points_matrix',
  'units',
  'events',
]);
/** Changes that only affect standings, never the schedule / Up next. */
const STANDINGS_ONLY = new Set(['placement', 'point_adjustments', 'points_matrix']);

export type QueryKey = readonly unknown[];

/**
 * The public query keys to refresh for a batch of new feed rows (oldest first).
 * - A sport's change reloads that sport's page data (`event-detail`, by event id).
 * - Placements / penalties / points reload the leaderboard and placements.
 * - Schedule and result changes reload Up next.
 * - Event changes (name, venue, visibility) reload the sports list.
 * - Any change reloads My Unit (it shows every sport at once).
 * - A change with no event (points matrix) reloads every sport page.
 * - A full page (bulk change, e.g. a data load) reloads all public data.
 */
export function keysToRefresh(rows: FeedRow[], pageFull = rows.length >= FEED_PAGE): QueryKey[] {
  if (rows.length === 0) return [];
  if (pageFull) return [['public']];
  const keys = new Map<string, QueryKey>();
  const add = (k: QueryKey) => keys.set(JSON.stringify(k), k);
  for (const r of rows) {
    add(r.event_id ? ['public', 'event-detail', r.event_id] : ['public', 'event-detail']);
    if (STANDINGS_KINDS.has(r.kind)) {
      add(['public', 'leaderboard']);
      add(['public', 'placements']);
    }
    if (!STANDINGS_ONLY.has(r.kind)) add(['public', 'up-next']);
    if (r.kind === 'events' || r.kind === 'units') add(['public', 'events']);
    add(['public', 'unit-data']);
  }
  return [...keys.values()];
}

/** Base interval between checks, and the random spread so phones don't check in step. */
export const SYNC_INTERVAL_MS = 30_000;
export function nextSyncDelay(rand: () => number = Math.random): number {
  return Math.round(SYNC_INTERVAL_MS * (0.8 + rand() * 0.4)); // 24-36 s
}
