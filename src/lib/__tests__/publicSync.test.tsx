import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { FeedRow } from '../domain/publicSync';

// A fake Supabase client that serves the public_updates feed and records each request.
const feed: FeedRow[] = [];
const requests: string[] = [];
vi.mock('../supabase', () => {
  const builder = () => {
    const state: { gt?: number; desc?: boolean; limit?: number } = {};
    const b = {
      select: () => b,
      gt: (_c: string, v: number) => ((state.gt = v), b),
      order: (_c: string, o?: { ascending?: boolean }) => (
        (state.desc = o?.ascending === false),
        b
      ),
      limit: (n: number) => ((state.limit = n), b),
      then: (resolve: (r: { data: FeedRow[]; error: null }) => void) => {
        requests.push(state.gt === undefined ? 'latest' : `after ${state.gt}`);
        let data = feed.filter((r) => state.gt === undefined || r.id > state.gt);
        data = state.desc ? [...data].reverse() : data;
        resolve({ data: data.slice(0, state.limit), error: null });
      },
    };
    return b;
  };
  return { isConfigured: true, supabase: { from: () => builder() } };
});

import { resetPublicSync, usePublicSync } from '../publicSync';

const row = (id: number, kind: string, event_id: string | null): FeedRow => ({
  id,
  kind,
  event_id,
  created_at: `2026-12-07T10:00:${String(id).padStart(2, '0')}Z`,
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  // Read the fields during render, like a component does (React Query re-renders only for
  // fields that were read).
  const hook = renderHook(
    () => {
      const q = usePublicSync();
      return { isSuccess: q.isSuccess, data: q.data };
    },
    { wrapper },
  );
  return { qc, invalidate, hook };
}

beforeEach(() => {
  feed.length = 0;
  requests.length = 0;
  resetPublicSync();
});

describe('usePublicSync', () => {
  it('first check only learns where the feed is and refreshes nothing', async () => {
    feed.push(row(1, 'matches', 'soc'), row(2, 'result_official', 'soc'));
    const { invalidate, hook } = setup();
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(requests).toEqual(['latest']);
    expect(hook.result.current.data?.lastUpdateAt).toBe('2026-12-07T10:00:02Z');
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('later checks read only new rows and refresh just the changed sport', async () => {
    feed.push(row(1, 'matches', 'soc'));
    const { qc, invalidate, hook } = setup();
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));

    feed.push(row(2, 'result_official', 'bsk'), row(3, 'match_participants', 'bsk'));
    await qc.refetchQueries({ queryKey: ['public-sync'] });
    await waitFor(() =>
      expect(hook.result.current.data?.lastUpdateAt).toBe('2026-12-07T10:00:03Z'),
    );

    expect(requests).toEqual(['latest', 'after 1']);
    const refreshed = invalidate.mock.calls.map((c) => (c[0]?.queryKey ?? []).join('/')).sort();
    expect(refreshed).toEqual(['public/event-detail/bsk', 'public/unit-data', 'public/up-next']);

    // Nothing new: no refresh, and the next check starts after the last row seen.
    invalidate.mockClear();
    await qc.refetchQueries({ queryKey: ['public-sync'] });
    expect(requests).toEqual(['latest', 'after 1', 'after 3']);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('works on an empty feed', async () => {
    const { qc, invalidate, hook } = setup();
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data?.lastUpdateAt).toBeNull();
    feed.push(row(1, 'placement', 'soc'));
    await qc.refetchQueries({ queryKey: ['public-sync'] });
    expect(requests).toEqual(['latest', 'after 0']);
    expect(invalidate.mock.calls.map((c) => (c[0]?.queryKey ?? []).join('/')).sort()).toEqual([
      'public/event-detail/soc',
      'public/leaderboard',
      'public/placements',
      'public/unit-data',
    ]);
  });
});
