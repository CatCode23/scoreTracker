import type { PublicEvent, PublicMatch, PublicSession } from '../types';

// "Awaiting score": a game whose time has passed but has no official result yet. Scores can
// take a while to be entered, so these games are greyed out (My Unit, sport pages) or skipped
// (Up next) instead of looking like they are still to come. Times are the viewer's device
// clock, read as local time (everyone is at the event).

/** A head-to-head game is past due this long after its start time. */
export const H2H_GRACE_MINUTES = 60;
/** A ranked event (heats, stations, timed) is never past due sooner than this after it starts. */
export const RANKED_GRACE_MINUTES = 120;

export interface DueContext {
  events: Pick<PublicEvent, 'id' | 'end_date'>[];
  sessions: Pick<PublicSession, 'event_id' | 'session_date' | 'end_time'>[];
}

export type DueMatch = Pick<
  PublicMatch,
  'event_id' | 'match_type' | 'match_date' | 'start_time' | 'public_status' | 'is_official'
>;

const RANKED = new Set(['heat', 'timed_event', 'multi_station']);

/** "2026-12-07" + "13:00:00" -> local timestamp (ms). */
function at(date: string, time = '00:00'): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}

const MINUTE = 60_000;

/**
 * Returns a function giving the time (ms) after which a match counts as past due, or null when
 * it never does (no date, or a head-to-head game with no start time).
 * - Head-to-head: start + 60 minutes.
 * - Ranked: the end of the event's session on its last day (or 2 h after start if later);
 *   with no session, the end of that day. Multi-day events use the event's end date.
 */
export function makeDueAt(ctx: DueContext): (m: DueMatch) => number | null {
  const endDate = new Map(ctx.events.map((e) => [e.id, e.end_date]));
  const sessionEnd = new Map<string, string>();
  for (const s of ctx.sessions) {
    if (!s.session_date || !s.end_time) continue;
    const k = `${s.event_id}|${s.session_date}`;
    const cur = sessionEnd.get(k);
    if (!cur || s.end_time > cur) sessionEnd.set(k, s.end_time);
  }
  return (m) => {
    if (!m.match_date) return null;
    if (!RANKED.has(m.match_type)) {
      return m.start_time ? at(m.match_date, m.start_time) + H2H_GRACE_MINUTES * MINUTE : null;
    }
    const last = endDate.get(m.event_id);
    const day = last && last > m.match_date ? last : m.match_date;
    const end = sessionEnd.get(`${m.event_id}|${day}`);
    const floor = m.start_time ? at(m.match_date, m.start_time) + RANKED_GRACE_MINUTES * MINUTE : 0;
    if (end) return Math.max(at(day, end), floor);
    return Math.max(at(day) + 24 * 60 * MINUTE, floor);
  };
}

/** Scheduled (not started, delayed, live, void or official) and its time has passed. */
export function isAwaiting<M extends DueMatch>(
  m: M,
  now: number,
  dueAt: (m: M) => number | null,
): boolean {
  if (m.is_official || m.public_status !== 'scheduled') return false;
  const due = dueAt(m);
  return due != null && now >= due;
}

/**
 * Up next skips a ranked event that runs over several days once it has started (e.g.
 * Combatives, one "Unit Standings" entry for Mon–Wed). Its start time is long past while it
 * is still running, so it would otherwise sit at the top of Up next for days. It still shows
 * on its sport page and in My Unit.
 */
export function makeStartedMultiDay(ctx: DueContext): (m: DueMatch, now: number) => boolean {
  const endDate = new Map(ctx.events.map((e) => [e.id, e.end_date]));
  return (m, now) => {
    if (!RANKED.has(m.match_type) || !m.match_date) return false;
    const last = endDate.get(m.event_id);
    if (!last || last <= m.match_date) return false;
    return now >= at(m.match_date, m.start_time ?? '00:00');
  };
}

/** Whether Up next should leave a match out: awaiting a score, or a multi-day event underway. */
export function makeUpNextSkip(ctx: DueContext): (m: DueMatch, now: number) => boolean {
  const dueAt = makeDueAt(ctx);
  const started = makeStartedMultiDay(ctx);
  return (m, now) => isAwaiting(m, now, dueAt) || started(m, now);
}
