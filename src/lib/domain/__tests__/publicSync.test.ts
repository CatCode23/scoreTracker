import { FEED_PAGE, keysToRefresh, nextSyncDelay, type FeedRow } from '../publicSync';

const row = (id: number, kind: string, event_id: string | null = 'soc'): FeedRow => ({
  id,
  kind,
  event_id,
  created_at: '2026-12-07T10:00:00Z',
});
const keys = (rows: FeedRow[]) =>
  keysToRefresh(rows)
    .map((k) => k.join('/'))
    .sort();

describe('keysToRefresh', () => {
  it('does nothing when there are no changes', () => {
    expect(keysToRefresh([])).toEqual([]);
  });

  it('a result reloads only that sport and Up next, not the standings', () => {
    expect(
      keys([row(1, 'result_official'), row(2, 'match_participants'), row(3, 'matches')]),
    ).toEqual(['public/event-detail/soc', 'public/unit-data', 'public/up-next']);
  });

  it('a published placement reloads the sport, standings and placements, not Up next', () => {
    expect(keys([row(1, 'placement')])).toEqual([
      'public/event-detail/soc',
      'public/leaderboard',
      'public/placements',
      'public/unit-data',
    ]);
  });

  it('changes in two sports reload both sports once each', () => {
    expect(
      keys([row(1, 'matches', 'soc'), row(2, 'matches', 'bsk'), row(3, 'result_official', 'soc')]),
    ).toEqual([
      'public/event-detail/bsk',
      'public/event-detail/soc',
      'public/unit-data',
      'public/up-next',
    ]);
  });

  it('any change reloads My Unit', () => {
    expect(keys([row(1, 'teams')])).toContain('public/unit-data');
  });

  it('an event change also reloads the sports list', () => {
    expect(keys([row(1, 'events')])).toContain('public/events');
  });

  it('a points-matrix change (no event) reloads every sport page and the standings', () => {
    expect(keys([row(1, 'points_matrix', null)])).toEqual([
      'public/event-detail',
      'public/leaderboard',
      'public/placements',
      'public/unit-data',
    ]);
  });

  it('a full page (bulk change) reloads all public data', () => {
    const many = Array.from({ length: FEED_PAGE }, (_, i) => row(i + 1, 'matches'));
    expect(keysToRefresh(many)).toEqual([['public']]);
  });
});

describe('nextSyncDelay', () => {
  it('spreads checks between 24 and 36 seconds', () => {
    expect(nextSyncDelay(() => 0)).toBe(24_000);
    expect(nextSyncDelay(() => 0.5)).toBe(30_000);
    expect(nextSyncDelay(() => 0.999999)).toBe(36_000);
  });
});
