import { isAwaiting, makeDueAt, makeUpNextSkip } from '../pastDue';
import type { DueMatch } from '../pastDue';

const local = (d: string, t: string) => {
  const [y, mo, day] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, mo - 1, day, h, mi).getTime();
};

const m = (x: Partial<DueMatch>): DueMatch => ({
  event_id: 'e',
  match_type: 'head_to_head',
  match_date: '2026-12-07',
  start_time: '13:00:00',
  public_status: 'scheduled',
  is_official: false,
  ...x,
});

const dueAt = makeDueAt({
  events: [
    { id: 'e', end_date: '2026-12-07' },
    { id: 'cmb', end_date: '2026-12-09' },
    { id: 'big7', end_date: '2026-12-08' },
    { id: 'cg', end_date: '2026-12-08' },
  ],
  sessions: [
    { event_id: 'cmb', session_date: '2026-12-07', end_time: '17:00:00' },
    { event_id: 'cmb', session_date: '2026-12-09', end_time: '17:00:00' },
    { event_id: 'big7', session_date: '2026-12-08', end_time: '14:30:00' },
  ],
});

describe('isAwaiting', () => {
  it('a head-to-head game is past due an hour after it starts', () => {
    expect(isAwaiting(m({}), local('2026-12-07', '13:59'), dueAt)).toBe(false);
    expect(isAwaiting(m({}), local('2026-12-07', '14:00'), dueAt)).toBe(true);
    expect(isAwaiting(m({ match_type: 'pool_game' }), local('2026-12-07', '14:00'), dueAt)).toBe(
      true,
    );
  });

  it('never for games with no time, or that are live, delayed, void or official', () => {
    const late = local('2026-12-10', '12:00');
    expect(isAwaiting(m({ start_time: null }), late, dueAt)).toBe(false);
    expect(isAwaiting(m({ match_date: null }), late, dueAt)).toBe(false);
    for (const s of ['in_progress', 'delayed', 'void', 'official'] as const)
      expect(isAwaiting(m({ public_status: s }), late, dueAt)).toBe(false);
    expect(isAwaiting(m({ is_official: true }), late, dueAt)).toBe(false);
  });

  it('a multi-day ranked event waits for its last session to end', () => {
    const cmb = m({ event_id: 'cmb', match_type: 'multi_station' });
    expect(isAwaiting(cmb, local('2026-12-08', '18:00'), dueAt)).toBe(false);
    expect(isAwaiting(cmb, local('2026-12-09', '16:59'), dueAt)).toBe(false);
    expect(isAwaiting(cmb, local('2026-12-09', '17:00'), dueAt)).toBe(true);
  });

  it('a ranked event is never past due within 2 hours of its start', () => {
    // Big 7 starts 1500, after its listed session ends (1430).
    const big7 = m({
      event_id: 'big7',
      match_type: 'multi_station',
      match_date: '2026-12-08',
      start_time: '15:00:00',
    });
    expect(isAwaiting(big7, local('2026-12-08', '16:59'), dueAt)).toBe(false);
    expect(isAwaiting(big7, local('2026-12-08', '17:00'), dueAt)).toBe(true);
  });

  it('a ranked event with no session waits until the end of the day', () => {
    const cg = m({
      event_id: 'cg',
      match_type: 'multi_station',
      match_date: '2026-12-08',
      start_time: '10:00:00',
    });
    expect(isAwaiting(cg, local('2026-12-08', '23:59'), dueAt)).toBe(false);
    expect(isAwaiting(cg, local('2026-12-09', '00:00'), dueAt)).toBe(true);
  });
});

describe('makeUpNextSkip', () => {
  const skip = makeUpNextSkip({
    events: [
      { id: 'cmb', end_date: '2026-12-09' },
      { id: 'cg', end_date: '2026-12-08' },
      { id: 'e', end_date: '2026-12-07' },
    ],
    sessions: [{ event_id: 'cmb', session_date: '2026-12-09', end_time: '17:00:00' }],
  });

  it('skips a multi-day ranked event once it has started, whatever its status', () => {
    const cmb = m({ event_id: 'cmb', match_type: 'multi_station' });
    expect(skip(cmb, local('2026-12-07', '12:59'))).toBe(false);
    expect(skip(cmb, local('2026-12-07', '13:00'))).toBe(true);
    expect(skip({ ...cmb, public_status: 'in_progress' }, local('2026-12-08', '09:00'))).toBe(true);
  });

  it('keeps single-day ranked events until their time is up, and head-to-head games for an hour', () => {
    const cg = m({
      event_id: 'cg',
      match_type: 'multi_station',
      match_date: '2026-12-08',
      start_time: '10:00:00',
    });
    expect(skip(cg, local('2026-12-08', '12:00'))).toBe(false);
    expect(skip(m({}), local('2026-12-07', '13:30'))).toBe(false);
    expect(skip(m({}), local('2026-12-07', '14:00'))).toBe(true);
  });
});
