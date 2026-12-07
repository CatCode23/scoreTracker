import type {
  LeaderboardRow,
  PublicEvent,
  PublicMatch,
  PublicMatchParticipant,
  PublicPlacement,
} from '../types';
import { formatDate, formatSeconds, formatTime, ordinal } from './format';
import { isHeadToHead } from './validation';
import { isAwaiting, type DueContext } from './pastDue';

// Builds the My Unit page (one unit's games, by day and by sport) from the public views.
// Pure functions so the rules are unit-tested; the page only renders the result.

export interface UnitData {
  events: PublicEvent[];
  matches: PublicMatch[];
  participants: PublicMatchParticipant[];
  placements: PublicPlacement[];
  leaderboard: LeaderboardRow[];
  /** Session end times, for deciding when a ranked event is past due. */
  sessions?: DueContext['sessions'];
}

/** `awaiting`: the game's time has passed but no official result is in yet. */
export type GameState = 'final' | 'live' | 'delayed' | 'void' | 'upcoming' | 'awaiting';

export interface UnitGame {
  /** The unit this game is seen from. */
  unit: string;
  match: PublicMatch;
  event: PublicEvent | undefined;
  state: GameState;
  /** "1300", or null when the time is not set. For ranked events, the unit's own slot time. */
  time: string | null;
  /** Ranked events: the unit's lane / slot, e.g. "Lane 11" or "Left lane". */
  slot: string | null;
  /** Opponent team(s) for head-to-head; empty for ranked events. */
  opponents: { unit: string | null; label: string }[];
  /** "Won 52–47", "Lost 1–2", "Tied 2–2", "3rd · 92.5", or null before a result. */
  result: string | null;
  outcome: 'W' | 'L' | 'T' | 'ranked' | null;
  /** Head-to-head score from this unit's side, "52–47". */
  score: string | null;
  /** "Next: Quarterfinal · Tue, Dec 8 0945 · Court 2", "Eliminated", or null. */
  next: string | null;
  eliminated: boolean;
  /** True when another of this unit's games (other sport) starts within OVERLAP_MINUTES. */
  overlaps: boolean;
}

export type SportStatus = 'alive' | 'out' | 'placed' | 'live' | 'pool' | 'scheduled' | 'done';

export interface UnitSport {
  event: PublicEvent;
  status: SportStatus;
  /** Chip text: "Alive", "Out", "1st place", "Pool B · 1–1", "In progress", "Tue". */
  chip: string;
  /** Last result, e.g. "Won Opening Round 52–47 v 1 MDEB". */
  summary: string;
  /** What's next, e.g. "Next: Quarterfinal · Tue, Dec 8 0945 · Court 2". */
  detail: string;
}

export const OVERLAP_MINUTES = 45;

const VERB = { W: 'Won', L: 'Lost', T: 'Tied' } as const;

/** Two-team games (games, bouts, pool games) vs ranked events (heats, stations). */
export function isHeadToHeadMatch(m: Pick<PublicMatch, 'match_type'>): boolean {
  return isHeadToHead(m.match_type);
}

export function gameState(m: Pick<PublicMatch, 'public_status'>): GameState {
  switch (m.public_status) {
    case 'official':
      return 'final';
    case 'in_progress':
      return 'live';
    case 'delayed':
      return 'delayed';
    case 'void':
      return 'void';
    default:
      return 'upcoming';
  }
}

/** Marks upcoming games whose time has passed (see pastDue.ts) as `awaiting`. */
export function markAwaiting<T extends { match: PublicMatch; state: GameState }>(
  items: T[],
  now: number,
  dueAt: (m: PublicMatch) => number | null,
): T[] {
  return items.map((g) =>
    g.state === 'upcoming' && isAwaiting(g.match, now, dueAt) ? { ...g, state: 'awaiting' } : g,
  );
}

/** "1340" -> 820 minutes after midnight. */
const minutes = (t: string | null) =>
  t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(2, 4)) : null;

const teamLabel = (p: PublicMatchParticipant) => p.unit ?? p.team_name ?? p.source_label ?? 'TBD';

/** "B" -> "Pool B" (pool names are stored bare). */
export function poolLabel(name: string): string {
  return /^pool\b/i.test(name) ? name : `Pool ${name}`;
}

/** "Quarterfinal" / "Pool B", else the stage. */
export function roundLabel(m: PublicMatch): string {
  if (m.round_name) return m.round_name;
  if (m.pool_name) return poolLabel(m.pool_name);
  return m.stage_name;
}

/** Ranked events list each team's slot as "1140 Left" or "Lane 11": its own start time. */
export function slotTime(slot: string): string | null {
  const t = /^(\d{2})(\d{2})\b/.exec(slot);
  return t && Number(t[1]) < 24 && Number(t[2]) < 60 ? `${t[1]}${t[2]}` : null;
}

function whenWhere(m: PublicMatch): string {
  const parts = [roundLabel(m)];
  const when = [formatDate(m.match_date), formatTime(m.start_time)].filter(Boolean).join(' ');
  if (when) parts.push(when);
  if (m.venue_area) parts.push(m.venue_area);
  return parts.join(' · ');
}

/** Score/time/technical value shown for a ranked (multi-team) result. */
function rankedValue(p: PublicMatchParticipant): string | null {
  if (p.time_seconds != null) return formatSeconds(p.time_seconds);
  if (p.technical_score != null) return String(p.technical_score);
  if (p.score != null) return String(p.score);
  return null;
}

/** Every match the unit appears in, with result and "what's next". */
export function unitGames(data: UnitData, unit: string): UnitGame[] {
  const events = new Map(data.events.map((e) => [e.id, e]));
  const byMatch = new Map<string, PublicMatchParticipant[]>();
  for (const p of data.participants) {
    const list = byMatch.get(p.match_id) ?? [];
    list.push(p);
    byMatch.set(p.match_id, list);
  }
  const byCode = new Map(data.matches.map((m) => [`${m.event_id}|${m.match_code}`, m]));

  const games: UnitGame[] = [];
  for (const m of data.matches) {
    const parts = byMatch.get(m.id) ?? [];
    const mine = parts.find((p) => p.unit === unit);
    if (!mine) continue;
    const state = gameState(m);
    const h2h = isHeadToHeadMatch(m);
    const others = parts.filter((p) => p !== mine).sort((a, b) => a.slot.localeCompare(b.slot));
    let result: string | null = null;
    let score: string | null = null;
    let outcome: UnitGame['outcome'] = null;
    let next: string | null = null;
    let eliminated = mine.eliminated;

    if (state === 'final') {
      if (h2h) {
        const opp = others[0];
        score = mine.score != null && opp?.score != null ? `${mine.score}–${opp.score}` : null;
        if (mine.is_winner === true) outcome = 'W';
        else if (opp?.is_winner === true || mine.is_winner === false) outcome = 'L';
        else outcome = 'T';
        result = [VERB[outcome], score].filter(Boolean).join(' ');
        const nextCode =
          outcome === 'W'
            ? m.next_winner_match_code
            : outcome === 'L'
              ? m.next_loser_match_code
              : null;
        const nextMatch = nextCode ? byCode.get(`${m.event_id}|${nextCode}`) : undefined;
        if (nextMatch) next = `Next: ${whenWhere(nextMatch)}`;
        else if (outcome === 'L' && m.stage_type !== 'pool') eliminated = true;
      } else {
        outcome = 'ranked';
        const value = rankedValue(mine);
        result =
          [mine.placement != null ? ordinal(mine.placement) : null, value]
            .filter(Boolean)
            .join(' · ') || 'Result posted';
      }
    }
    if (eliminated) next = 'Eliminated';

    games.push({
      unit,
      match: m,
      event: events.get(m.event_id),
      state,
      time: (!h2h && slotTime(mine.slot)) || (m.start_time ? formatTime(m.start_time) : null),
      slot: h2h ? null : slotLabel(mine.slot),
      opponents: h2h ? others.map((p) => ({ unit: p.unit, label: teamLabel(p) })) : [],
      result,
      outcome,
      score,
      next,
      eliminated,
      overlaps: false,
    });
  }

  // Overlaps: same day, different sport, starts within OVERLAP_MINUTES. Void games skipped.
  for (const g of games) {
    const t = minutes(g.time);
    if (t == null || g.state === 'void') continue;
    g.overlaps = games.some((o) => {
      if (o === g || o.state === 'void' || o.match.event_id === g.match.event_id) return false;
      if (o.match.match_date !== g.match.match_date) return false;
      const ot = minutes(o.time);
      return ot != null && Math.abs(ot - t) < OVERLAP_MINUTES;
    });
  }

  return games.sort(compareGames);
}

/** Date, then timed before untimed, then time, then sport order. */
type Sortable = Pick<UnitGame, 'match' | 'event' | 'time'>;
export function compareGames(a: Sortable, b: Sortable): number {
  const da = a.match.match_date ?? '9999';
  const db = b.match.match_date ?? '9999';
  if (da !== db) return da < db ? -1 : 1;
  const ta = a.time ?? '99';
  const tb = b.time ?? '99';
  if (ta !== tb) return ta < tb ? -1 : 1;
  const oa = a.event?.display_order ?? 0;
  const ob = b.event?.display_order ?? 0;
  if (oa !== ob) return oa - ob;
  return a.match.match_code.localeCompare(b.match.match_code);
}

/** Days with games, in order. null = games without a date. */
export function gameDays(games: Pick<UnitGame, 'match'>[]): (string | null)[] {
  const days = [...new Set(games.map((g) => g.match.match_date))];
  return days.sort((a, b) => (a ?? '9999').localeCompare(b ?? '9999'));
}

/** Today if the unit plays today, else the next day with games, else the last day. */
export function defaultDay(days: (string | null)[], today: string): string | null {
  if (days.includes(today)) return today;
  const later = days.find((d) => d != null && d > today);
  if (later) return later;
  const dated = days.filter((d): d is string => d != null);
  return dated.length ? dated[dated.length - 1] : (days[0] ?? null);
}

/** One status line per sport the unit is in. */
export function unitSports(data: UnitData, unit: string, games: UnitGame[]): UnitSport[] {
  const out: UnitSport[] = [];
  const events = [...data.events].sort((a, b) => a.display_order - b.display_order);
  for (const event of events) {
    const mine = games.filter((g) => g.match.event_id === event.id && g.state !== 'void');
    if (mine.length === 0) continue;
    const placement = data.placements.find((p) => p.event_id === event.id && p.unit === unit);
    const finals = mine.filter((g) => g.state === 'final');
    const last = finals[finals.length - 1];
    const upcoming = mine.filter((g) => g.state !== 'final');
    const nextGame = upcoming[0];
    const lastH2h = [...finals].reverse().find((g) => g.outcome !== 'ranked');

    // A win whose next game exists but hasn't got this unit in it yet still counts as alive.
    const pendingNext =
      !nextGame && lastH2h?.outcome === 'W' && lastH2h.next?.startsWith('Next:')
        ? lastH2h.next
        : null;

    const summary = last
      ? last.outcome === 'ranked' || last.outcome == null
        ? `${roundLabel(last.match)}: ${last.result}`
        : [VERB[last.outcome], roundLabel(last.match), last.score, vs(last)]
            .filter(Boolean)
            .join(' ')
      : nextGame
        ? firstLine(nextGame, event)
        : '';
    const poolNext = upcoming.filter(
      (g) => g.match.pool_id && g.match.pool_id === nextGame?.match.pool_id,
    );
    const nextLine = nextGame
      ? poolNext.length > 1
        ? `Next: ${poolNext
            .slice(0, 3)
            .map((g) => [g.time ?? 'TBD', vs(g)].filter(Boolean).join(' '))
            .join(' · ')}`
        : `Next: ${[whenWhere(nextGame.match), vs(nextGame)].filter(Boolean).join(' ')}`
      : '';
    // First game not played yet: the summary already says when/where, so say what it is.
    const firstDetail = nextGame
      ? [nextGame.slot ?? roundLabel(nextGame.match), vs(nextGame)].filter(Boolean).join(' ')
      : '';

    let status: SportStatus;
    let chip: string;
    let detail: string;
    if (placement) {
      status = 'placed';
      chip = `${ordinal(placement.final_place)} place`;
      detail = placement.overall_points
        ? `${placement.overall_points} Commander's Cup points`
        : 'Final placing';
    } else if (mine.some((g) => g.eliminated)) {
      status = 'out';
      chip = 'Out';
      detail = 'No more games';
    } else if (mine.some((g) => g.state === 'live')) {
      status = 'live';
      chip = 'In progress';
      detail = last ? nextLine || 'Results post once Official' : 'Results post once Official';
    } else if (nextGame?.match.pool_id) {
      const pool = mine.filter((g) => g.match.pool_id === nextGame.match.pool_id);
      const w = pool.filter((g) => g.outcome === 'W').length;
      const l = pool.filter((g) => g.outcome === 'L').length;
      status = 'pool';
      chip = `${poolLabel(nextGame.match.pool_name ?? '')} · ${w}–${l}`;
      detail = last ? nextLine : firstDetail;
    } else if ((nextGame && lastH2h) || pendingNext) {
      status = 'alive';
      chip = 'Alive';
      detail = pendingNext ?? nextLine;
    } else if (nextGame) {
      status = 'scheduled';
      chip = nextGame.match.match_date
        ? formatDate(nextGame.match.match_date).split(',')[0]
        : 'TBD';
      detail = last ? nextLine : firstDetail;
    } else {
      status = 'done';
      chip = 'Done';
      detail = 'Waiting on final placings';
    }
    out.push({ event, status, chip, summary, detail });
  }
  return out.sort((a, b) => SPORT_ORDER[a.status] - SPORT_ORDER[b.status]);
}

/** Sports still being played first, finished ones last (stable within each group). */
const SPORT_ORDER: Record<SportStatus, number> = {
  live: 0,
  alive: 1,
  pool: 1,
  scheduled: 2,
  done: 3,
  placed: 4,
  out: 5,
};

/** "1140 Left" -> "Left lane", "Lane 11" -> "Lane 11", "Unit 07" -> null. */
function slotLabel(slot: string): string | null {
  if (/^unit \d+$/i.test(slot.trim())) return null; // internal numbering, not a lane
  const rest = slotTime(slot) ? slot.slice(4).trim() : slot;
  return /^(left|right)$/i.test(rest) ? `${rest} lane` : rest;
}

const vs = (g: UnitGame) => (g.opponents[0] ? `v ${g.opponents[0].label}` : '');

function firstLine(g: UnitGame, event: PublicEvent): string {
  const when = [formatDate(g.match.match_date), g.time].filter(Boolean).join(' · ') || 'Time TBD';
  return [when, g.match.venue_area ?? event.venue].filter(Boolean).join(' · ');
}

export interface UnitStats {
  /** Commander's Cup rank, or null before any points. */
  rank: number | null;
  wins: number;
  losses: number;
  /** Sports not out and not finished. */
  alive: number;
}

export function unitStats(
  data: UnitData,
  unit: string,
  games: UnitGame[],
  sports: UnitSport[],
): UnitStats {
  const row = data.leaderboard.find((r) => r.unit === unit);
  return {
    rank: row && row.total_points > 0 ? row.rank : null,
    wins: games.filter((g) => g.outcome === 'W').length,
    losses: games.filter((g) => g.outcome === 'L').length,
    alive: sports.filter((s) => !['out', 'placed', 'done'].includes(s.status)).length,
  };
}

/** Units on the picker: the scope, or every unit with a team (scope null). */
export function pickableUnits(data: UnitData, scope: string[] | null): string[] {
  if (scope) return scope;
  const units = new Set<string>();
  for (const p of data.participants) if (p.unit) units.add(p.unit);
  for (const r of data.leaderboard) units.add(r.unit);
  return [...units].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

// ---- "All units": every game of every unit in the account's scope -------------------------

/** One game in the All units view, with the scope's units in it (each from its own side). */
export interface ScopeGame {
  match: PublicMatch;
  event: PublicEvent | undefined;
  state: GameState;
  /** Game time; for ranked events the match start (each unit's own time is on its entry). */
  time: string | null;
  h2h: boolean;
  /** The scope's units in this game. Two when two of its own units play each other. */
  entries: UnitGame[];
}

/** Every game of the given units, one row per match (shared games are not repeated). */
export function scopeGames(data: UnitData, units: string[]): ScopeGame[] {
  const byMatch = new Map<string, ScopeGame>();
  for (const unit of units) {
    for (const g of unitGames(data, unit)) {
      const row = byMatch.get(g.match.id);
      if (row) {
        row.entries.push(g);
        continue;
      }
      const h2h = isHeadToHeadMatch(g.match);
      byMatch.set(g.match.id, {
        match: g.match,
        event: g.event,
        state: g.state,
        time: h2h ? g.time : g.match.start_time ? formatTime(g.match.start_time) : g.time,
        h2h,
        entries: [g],
      });
    }
  }
  const rows = [...byMatch.values()];
  for (const r of rows) {
    if (r.h2h) {
      // Winner first when two of the scope's units met.
      r.entries.sort((a, b) => Number(b.outcome === 'W') - Number(a.outcome === 'W'));
    } else {
      r.entries.sort(compareGames);
      if (!r.match.start_time) r.time = r.entries[0]?.time ?? null;
    }
  }
  return rows.sort(compareGames);
}

/** Per sport: each of the scope's units in it, with its status. Units still playing first. */
export function scopeSports(
  data: UnitData,
  units: string[],
): { event: PublicEvent; units: (UnitSport & { unit: string })[] }[] {
  const perUnit = units.flatMap((unit) =>
    unitSports(data, unit, unitGames(data, unit)).map((s) => ({ ...s, unit })),
  );
  return [...data.events]
    .sort((a, b) => a.display_order - b.display_order)
    .map((event) => ({
      event,
      units: perUnit
        .filter((s) => s.event.id === event.id)
        .sort((a, b) => SPORT_ORDER[a.status] - SPORT_ORDER[b.status]),
    }))
    .filter((s) => s.units.length > 0);
}

export interface ScopeStats {
  /** Best Commander's Cup rank among the units, and whose it is. */
  bestRank: { rank: number; unit: string } | null;
  wins: number;
  losses: number;
  /** Games (rows) on the given day. */
  gamesToday: number;
}

export function scopeStats(
  data: UnitData,
  units: string[],
  rows: ScopeGame[],
  today: string,
): ScopeStats {
  const ranked = data.leaderboard
    .filter((r) => units.includes(r.unit) && r.total_points > 0)
    .sort((a, b) => a.rank - b.rank)[0];
  // A game between two of the scope's units counts once for each side.
  const entries = rows.flatMap((r) => r.entries);
  return {
    bestRank: ranked ? { rank: ranked.rank, unit: ranked.unit } : null,
    wins: entries.filter((g) => g.outcome === 'W').length,
    losses: entries.filter((g) => g.outcome === 'L').length,
    gamesToday: rows.filter((r) => r.match.match_date === today).length,
  };
}
