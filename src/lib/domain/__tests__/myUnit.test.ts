import {
  defaultDay,
  markAwaiting,
  gameDays,
  pickableUnits,
  scopeGames,
  scopeSports,
  scopeStats,
  unitGames,
  unitSports,
  unitStats,
  type UnitData,
} from '../myUnit';
import type { PublicEvent, PublicMatch, PublicMatchParticipant } from '../../types';
import { makeDueAt } from '../pastDue';

const event = (id: string, code: string, order: number): PublicEvent => ({
  id,
  event_code: code,
  event_name: code === 'BSK' ? 'Basketball' : code === 'DB' ? 'Dodgeball' : 'Color Guard',
  format_type: 'single_elimination',
  venue: `${code} venue`,
  responsible_unit: null,
  start_date: null,
  end_date: null,
  status: 'planning',
  counts_toward_overall: true,
  display_order: order,
  target_team_count: null,
  participant_count: 0,
  updated_at: '',
});

const match = (
  m: Partial<PublicMatch> & Pick<PublicMatch, 'id' | 'event_id' | 'match_code'>,
): PublicMatch =>
  ({
    event_code: '',
    stage_id: 's',
    stage_name: 'Playoffs',
    stage_order: 1,
    stage_type: 'elimination',
    pool_id: null,
    pool_name: null,
    round_name: null,
    round_order: 1,
    match_number: null,
    match_date: '2026-12-07',
    start_time: null,
    venue_area: null,
    match_type: 'head_to_head',
    public_status: 'scheduled',
    is_official: false,
    next_winner_match_id: null,
    next_winner_match_code: null,
    next_winner_slot: null,
    next_loser_match_id: null,
    next_loser_match_code: null,
    next_loser_slot: null,
    ...m,
  }) as PublicMatch;

const part = (
  match_id: string,
  slot: string,
  unit: string | null,
  extra: Partial<PublicMatchParticipant> = {},
): PublicMatchParticipant => ({
  id: `${match_id}-${slot}`,
  match_id,
  slot,
  participant_id: unit ? `p-${unit}` : null,
  team_name: unit ? `${unit} team` : null,
  unit,
  seed: null,
  source_type: null,
  source_match_code: null,
  score: null,
  time_seconds: null,
  penalty_seconds: null,
  technical_score: null,
  placement: null,
  advanced: false,
  eliminated: false,
  is_winner: null,
  ...extra,
});

const U = '2-1 IN';

function data(): UnitData {
  return {
    events: [event('bsk', 'BSK', 1), event('db', 'DB', 2), event('cg', 'CG', 3)],
    matches: [
      // Basketball: won the opening round, quarterfinal on Tuesday.
      match({
        id: 'b1',
        event_id: 'bsk',
        match_code: 'G1',
        round_name: 'Opening Round',
        start_time: '09:45:00',
        venue_area: 'Court 2',
        public_status: 'official',
        is_official: true,
        next_winner_match_code: 'G5',
      }),
      match({
        id: 'b5',
        event_id: 'bsk',
        match_code: 'G5',
        round_name: 'Quarterfinal',
        match_date: '2026-12-08',
        start_time: '09:45:00',
        venue_area: 'Court 2',
      }),
      // Dodgeball pool: one loss, one game to go at 1000 (overlaps the 0945 basketball game).
      match({
        id: 'd1',
        event_id: 'db',
        match_code: 'P1',
        pool_id: 'pb',
        pool_name: 'Pool B',
        stage_type: 'pool',
        match_type: 'pool_game',
        start_time: '13:00:00',
        public_status: 'official',
        is_official: true,
      }),
      match({
        id: 'd2',
        event_id: 'db',
        match_code: 'P2',
        pool_id: 'pb',
        pool_name: 'Pool B',
        stage_type: 'pool',
        match_type: 'pool_game',
        start_time: '10:00:00',
      }),
      // Color guard: ranked, scored 92.5, 3rd.
      match({
        id: 'c1',
        event_id: 'cg',
        match_code: 'CG',
        round_name: 'Overall Results',
        match_type: 'multi_station',
        start_time: '11:40:00',
        public_status: 'official',
        is_official: true,
      }),
      // Someone else's game.
      match({ id: 'x', event_id: 'bsk', match_code: 'G2', start_time: '10:00:00' }),
    ],
    participants: [
      part('b1', 'A', U, { score: 52, is_winner: true, advanced: true }),
      part('b1', 'B', '1 MDEB', { score: 47, is_winner: false }),
      part('b5', 'A', U),
      part('b5', 'B', null, { source_label: 'Winner G2' }),
      part('d1', 'A', U, { score: 1, is_winner: false }),
      part('d1', 'B', '5-3 FA', { score: 2, is_winner: true }),
      part('d2', 'A', U),
      part('d2', 'B', '1163 SB'),
      part('c1', 'A', U, { technical_score: 92.5, placement: 3 }),
      part('c1', 'B', '14 BEB', { technical_score: 95, placement: 1 }),
      part('x', 'A', '1-17 IN'),
      part('x', 'B', '4-23 IN'),
    ],
    placements: [],
    leaderboard: [
      { rank: 4, unit: U, total_points: 10 } as UnitData['leaderboard'][number],
      { rank: 9, unit: '5-3 FA', total_points: 0 } as UnitData['leaderboard'][number],
    ],
  };
}

describe('unitGames', () => {
  it('lists only the unit’s games, by date then time, with results from its side', () => {
    const games = unitGames(data(), U);
    expect(games.map((g) => g.match.id)).toEqual(['b1', 'd2', 'c1', 'd1', 'b5']);
    const [b1, d2, c1, d1, b5] = games;
    expect(b1.result).toBe('Won 52–47');
    expect(b1.outcome).toBe('W');
    expect(b1.next).toBe('Next: Quarterfinal · Tue, Dec 8 0945 · Court 2');
    expect(b1.opponents).toEqual([{ unit: '1 MDEB', label: '1 MDEB' }]);
    expect(d1.result).toBe('Lost 1–2');
    expect(d1.next).toBeNull(); // pool loss is not elimination
    expect(c1.result).toBe('3rd · 92.5');
    expect(c1.opponents).toEqual([]);
    expect(d2.state).toBe('upcoming');
    expect(b5.opponents[0].label).toBe('Winner G2');
  });

  it('a knockout loss with no consolation game is Eliminated', () => {
    const d = data();
    d.participants = d.participants.map((p) =>
      p.match_id === 'b1' ? { ...p, is_winner: p.unit !== U } : p,
    );
    const b1 = unitGames(d, U).find((g) => g.match.id === 'b1')!;
    expect(b1.result).toBe('Lost 52–47');
    expect(b1.next).toBe('Eliminated');
    expect(b1.eliminated).toBe(true);
  });

  it('flags games in other sports that start within 45 minutes', () => {
    const games = unitGames(data(), U);
    const by = (id: string) => games.find((g) => g.match.id === id)!;
    expect(by('b1').overlaps).toBe(true); // 0945 basketball vs 1000 dodgeball
    expect(by('d2').overlaps).toBe(true);
    expect(by('c1').overlaps).toBe(false);
    expect(by('d1').overlaps).toBe(false);
  });
});

describe('days', () => {
  it('lists days in order and opens on today, else the next day, else the last', () => {
    const days = gameDays(unitGames(data(), U));
    expect(days).toEqual(['2026-12-07', '2026-12-08']);
    expect(defaultDay(days, '2026-12-08')).toBe('2026-12-08');
    expect(defaultDay(days, '2026-12-01')).toBe('2026-12-07');
    expect(defaultDay(days, '2026-12-20')).toBe('2026-12-08');
    expect(defaultDay([null], '2026-12-07')).toBeNull();
  });
});

describe('unitSports and unitStats', () => {
  it('gives one status per sport', () => {
    const d = data();
    const games = unitGames(d, U);
    const sports = unitSports(d, U, games);
    expect(sports.map((s) => [s.event.event_code, s.status, s.chip])).toEqual([
      ['BSK', 'alive', 'Alive'],
      ['DB', 'pool', 'Pool B · 0–1'],
      ['CG', 'done', 'Done'],
    ]);
    expect(sports[0].summary).toBe('Won Opening Round 52–47 v 1 MDEB');
    expect(sports[0].detail).toBe('Next: Quarterfinal · Tue, Dec 8 0945 · Court 2 v Winner G2');
    expect(sports[2].summary).toBe('Overall Results: 3rd · 92.5');

    expect(unitStats(d, U, games, sports)).toEqual({ rank: 4, wins: 1, losses: 1, alive: 2 });
  });

  it('a win stays Alive before the unit is moved into its next game', () => {
    const d = data();
    d.participants = d.participants.filter((p) => !(p.match_id === 'b5' && p.unit === U));
    const bsk = unitSports(d, U, unitGames(d, U)).find((s) => s.event.event_code === 'BSK')!;
    expect(bsk.chip).toBe('Alive');
    expect(bsk.detail).toBe('Next: Quarterfinal · Tue, Dec 8 0945 · Court 2');
  });

  it('a ranked event uses the unit’s own slot time and lane', () => {
    const d = data();
    d.matches.find((m) => m.id === 'c1')!.public_status = 'scheduled';
    d.participants = d.participants.map((p) =>
      p.match_id === 'c1' && p.unit === U ? { ...p, slot: '1140 Left' } : p,
    );
    const c1 = unitGames(d, U).find((g) => g.match.id === 'c1')!;
    expect(c1.time).toBe('1140');
    expect(c1.slot).toBe('Left lane');
    const cg = unitSports(d, U, unitGames(d, U)).find((s) => s.event.event_code === 'CG')!;
    expect(cg.summary).toBe('Mon, Dec 7 · 1140 · CG venue');
    expect(cg.detail).toBe('Left lane');
  });

  it('shows the final place once placings are published', () => {
    const d = data();
    d.placements = [
      {
        event_id: 'cg',
        unit: U,
        final_place: 3,
        overall_points: 6,
      } as UnitData['placements'][number],
    ];
    const games = unitGames(d, U);
    const cg = unitSports(d, U, games).find((s) => s.event.event_code === 'CG')!;
    expect(cg.chip).toBe('3rd place');
    expect(cg.detail).toBe("6 Commander's Cup points");
  });

  it('shows no Cup rank before the unit has points', () => {
    const d = data();
    expect(unitStats(d, '5-3 FA', [], []).rank).toBeNull();
  });
});

describe('pickableUnits', () => {
  it('uses the scope, or every unit when the scope is null', () => {
    expect(pickableUnits(data(), ['2-2 SBCT', U])).toEqual(['2-2 SBCT', U]);
    expect(pickableUnits(data(), null)).toEqual([
      '1 MDEB',
      '1-17 IN',
      '2-1 IN',
      '4-23 IN',
      '5-3 FA',
      '14 BEB',
      '1163 SB',
    ]);
  });
});

describe('All units (brigade / division view)', () => {
  const scope = [U, '1 MDEB', '14 BEB'];

  it('lists each game once, with every scoped unit in it', () => {
    const rows = scopeGames(data(), scope);
    expect(rows.map((r) => r.match.id)).toEqual(['b1', 'd2', 'c1', 'd1', 'b5']);
    const b1 = rows[0];
    // Two of the scope's units met: one row, winner first.
    expect(b1.entries.map((e) => e.unit)).toEqual([U, '1 MDEB']);
    expect(b1.entries[1].result).toBe('Lost 47–52');
    // Ranked event: one row, each scoped unit with its own result, in slot-time order.
    const c1 = rows[2];
    expect(c1.h2h).toBe(false);
    expect(c1.entries.map((e) => [e.unit, e.result])).toEqual([
      [U, '3rd · 92.5'],
      ['14 BEB', '1st · 95'],
    ]);
  });

  it('groups the sport list by unit, still-playing units first', () => {
    const sports = scopeSports(data(), scope);
    const bsk = sports.find((s) => s.event.event_code === 'BSK')!;
    expect(bsk.units.map((u) => [u.unit, u.chip])).toEqual([
      [U, 'Alive'],
      ['1 MDEB', 'Out'],
    ]);
  });

  it('totals the scope', () => {
    const d = data();
    const rows = scopeGames(d, scope);
    expect(scopeStats(d, scope, rows, '2026-12-07')).toEqual({
      bestRank: { rank: 4, unit: U },
      wins: 1,
      losses: 2,
      gamesToday: 4,
    });
  });
});

describe('markAwaiting', () => {
  it('greys out upcoming games whose time has passed, leaving the rest alone', () => {
    const games = unitGames(data(), U);
    const dueAt = makeDueAt({ events: data().events, sessions: [] });
    const marked = markAwaiting(games, new Date(2026, 11, 7, 11, 5).getTime(), dueAt);
    expect(marked.map((g) => [g.match.id, g.state])).toEqual([
      ['b1', 'final'],
      ['d2', 'awaiting'], // 1000 pool game, past 1100
      ['c1', 'final'],
      ['d1', 'final'],
      ['b5', 'upcoming'], // tomorrow
    ]);
  });
});
