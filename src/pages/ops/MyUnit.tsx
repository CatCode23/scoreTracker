import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { myUnitScope } from '../../lib/domain/permissions';
import { usePublicUnitData } from '../../lib/api/public';
import { usePublicSync } from '../../lib/publicSync';
import { makeDueAt } from '../../lib/domain/pastDue';
import { useNow } from '../../lib/useNow';
import {
  defaultDay,
  gameDays,
  pickableUnits,
  roundLabel,
  scopeGames,
  scopeSports,
  scopeStats,
  type ScopeGame,
  unitGames,
  markAwaiting,
  unitSports,
  unitStats,
  type GameState,
  type SportStatus,
  type UnitGame,
} from '../../lib/domain/myUnit';
import { formatDate } from '../../lib/domain/format';
import { unitIconUrl } from '../../lib/unitIcons';
import { Card, PageHeader, Select, cx } from '../../components/ui';
import { Empty, ErrorState, Loading } from '../../components/states';

const STORE_KEY = 'wotb.myUnit';

// One accent per sport, by event code prefix (falls back to slate).
const SPORT_COLOR: Record<string, string> = {
  BSK: '#ea580c',
  CG: '#7c3aed',
  ESP: '#2563eb',
  FFB: '#16a34a',
  SOC: '#0d9488',
  DB: '#dc2626',
  CMB: '#b45309',
  TOW: '#0f172a',
};
const colorFor = (code: string | undefined) => SPORT_COLOR[code ?? ''] ?? '#475569';

const CHIP: Record<GameState, { label: string; cls: string }> = {
  final: { label: 'Final', cls: 'bg-slate-200 text-slate-900' },
  live: { label: 'In progress', cls: 'bg-amber-100 text-amber-900' },
  delayed: { label: 'Delayed', cls: 'bg-orange-100 text-orange-900' },
  void: { label: 'Void', cls: 'bg-slate-100 text-slate-500 line-through' },
  upcoming: { label: 'Upcoming', cls: 'bg-blue-100 text-blue-900' },
  awaiting: { label: 'Awaiting score', cls: 'bg-slate-200 text-slate-700' },
};
/** Past-due games stay in place but are greyed out. */
const FADE = 'opacity-50';
const SPORT_CHIP: Record<SportStatus, string> = {
  alive: 'bg-blue-100 text-blue-900',
  pool: 'bg-blue-100 text-blue-900',
  live: 'bg-amber-100 text-amber-900',
  placed: 'bg-emerald-100 text-emerald-900',
  out: 'bg-slate-200 text-slate-900',
  scheduled: 'bg-slate-100 text-slate-800',
  done: 'bg-slate-100 text-slate-800',
};

function Crest({ unit, size = 18 }: { unit: string | null; size?: number }) {
  const src = unitIconUrl(unit);
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className="inline-block shrink-0 align-[-4px]"
      style={{ width: size, height: size }}
    />
  );
}

const readStore = () => {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
};
const writeStore = (v: string) => {
  try {
    localStorage.setItem(STORE_KEY, v);
  } catch {
    /* private mode: just don't remember */
  }
};

/** Local date as YYYY-MM-DD. */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const ALL = '__all__';

export function MyUnit() {
  const auth = useAuth();
  usePublicSync();
  const scope = myUnitScope(auth);
  const q = usePublicUnitData();
  const units = useMemo(() => (q.data ? pickableUnits(q.data, scope) : []), [q.data, scope]);
  const multi = units.length > 1;
  // Selected unit, or ALL (every unit in scope). Multi-unit accounts start on ALL.
  const [pick, setPick] = useState<string | null>(null);
  const [view, setView] = useState<'day' | 'sport' | 'table'>('day');
  const [day, setDay] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (pick && (units.includes(pick) || (pick === ALL && multi))) return;
    const saved = readStore();
    const ok = saved && (units.includes(saved) || (saved === ALL && multi));
    setPick(ok ? saved : multi ? ALL : (units[0] ?? null));
  }, [units, pick, multi]);

  const all = pick === ALL;
  const unit = all ? null : pick;
  const today = todayIso();
  const now = useNow();
  const dueAt = useMemo(
    () => (q.data ? makeDueAt({ events: q.data.events, sessions: q.data.sessions ?? [] }) : null),
    [q.data],
  );
  const games = useMemo(
    () => (q.data && unit && dueAt ? markAwaiting(unitGames(q.data, unit), now, dueAt) : []),
    [q.data, unit, now, dueAt],
  );
  const rows = useMemo(
    () => (q.data && all && dueAt ? markAwaiting(scopeGames(q.data, units), now, dueAt) : []),
    [q.data, all, units, now, dueAt],
  );
  const sports = useMemo(
    () => (q.data && unit ? unitSports(q.data, unit, games) : []),
    [q.data, unit, games],
  );
  const allSports = useMemo(
    () => (q.data && all ? scopeSports(q.data, units) : []),
    [q.data, all, units],
  );
  const listed: { match: UnitGame['match'] }[] = all ? rows : games;
  const days = useMemo(() => gameDays(listed), [listed]);
  useEffect(() => setDay(undefined), [pick]);
  const shownDay = day !== undefined && days.includes(day) ? day : defaultDay(days, today);

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (scope && scope.length === 0)
    return (
      <Empty title="No unit set for this account">
        Ask an operations admin to set the units this account follows.
      </Empty>
    );

  const stats = q.data && unit ? unitStats(q.data, unit, games, sports) : null;
  const sStats = q.data && all ? scopeStats(q.data, units, rows, today) : null;

  return (
    <div className="lg:grid lg:grid-cols-[320px_1fr] lg:items-start lg:gap-5">
      <div>
        <PageHeader
          title="My Unit"
          subtitle={
            multi
              ? "Every event your units are in. Scores appear once they're Official."
              : "Every event your unit is in. Scores appear once they're Official."
          }
        />
        <Card className="p-3">
          <div className="flex items-center gap-3">
            {unit && <Crest unit={unit} size={44} />}
            {multi ? (
              <Select
                aria-label="Unit"
                value={pick ?? ''}
                onChange={(e) => {
                  setPick(e.target.value);
                  writeStore(e.target.value);
                }}
                className="text-lg font-bold"
              >
                <option value={ALL}>All units ({units.length})</option>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            ) : (
              <p className="text-xl font-extrabold">{unit}</p>
            )}
          </div>
          {stats && (
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <Stat label="Commander's Cup" value={stats.rank ? `#${stats.rank}` : '—'} />
              <Stat label="Won–lost" value={`${stats.wins}–${stats.losses}`} />
              <Stat label="Sports still alive" value={String(stats.alive)} />
            </dl>
          )}
          {sStats && (
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <Stat
                label={
                  sStats.bestRank ? `Best Cup rank (${sStats.bestRank.unit})` : 'Best Cup rank'
                }
                value={sStats.bestRank ? `#${sStats.bestRank.rank}` : '—'}
              />
              <Stat label="Won–lost, all units" value={`${sStats.wins}–${sStats.losses}`} />
              <Stat label="Games today" value={String(sStats.gamesToday)} />
            </dl>
          )}
        </Card>
        <div
          role="tablist"
          aria-label="View"
          className="mt-3 inline-flex overflow-hidden rounded-full border border-slate-400 bg-white text-sm font-bold"
        >
          {(
            [
              ['day', 'By day'],
              ['sport', 'By sport'],
              ['table', 'Table'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              onClick={() => setView(id)}
              className={cx(
                'min-h-touch px-5',
                view === id ? 'bg-ink text-white' : 'hover:bg-slate-100',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className={cx('mt-4 lg:mt-0', view === 'table' && 'lg:col-span-2 lg:mt-4')}>
        {listed.length === 0 ? (
          <Empty title={`No games for ${unit ?? 'these units'} yet`}>
            Games show here once a unit is placed in a bracket or pool.
          </Empty>
        ) : view === 'table' ? (
          <GameTable
            games={all ? rows.flatMap((r) => r.entries) : games}
            showUnit={all}
            today={today}
          />
        ) : view === 'day' ? (
          <>
            <div role="tablist" aria-label="Day" className="mb-3 flex gap-2 overflow-x-auto pb-1">
              {days.map((d) => {
                const n = listed.filter((g) => g.match.match_date === d).length;
                const [wd, md] = d ? formatDate(d).split(', ') : ['TBD', 'No date'];
                return (
                  <button
                    key={d ?? 'tbd'}
                    type="button"
                    role="tab"
                    aria-selected={d === shownDay}
                    onClick={() => setDay(d)}
                    className={cx(
                      'min-h-touch min-w-[4.5rem] flex-1 rounded-xl border-2 px-2 py-1 text-xs text-slate-600',
                      d === shownDay ? 'border-brand bg-red-50' : 'border-slate-300 bg-white',
                    )}
                  >
                    <b className="block text-base text-slate-900">
                      {wd}
                      {d === today && <span className="sr-only"> (today)</span>}
                    </b>
                    {md} · {n}
                  </button>
                );
              })}
            </div>
            <Card className="p-3">
              <ul className="divide-y divide-slate-200">
                {all
                  ? rows
                      .filter((r) => r.match.match_date === shownDay)
                      .map((r) => <ScopeRow key={r.match.id} row={r} />)
                  : games
                      .filter((g) => g.match.match_date === shownDay)
                      .map((g) => <GameRow key={g.match.id} game={g} unit={unit!} />)}
              </ul>
            </Card>
            <p className="mt-2 text-xs text-slate-600">
              Games without a set time are listed last. Tap a game for the full bracket.
            </p>
          </>
        ) : all ? (
          <ul className="grid gap-2">
            {allSports.map((s) => (
              <li key={s.event.id}>
                <Link
                  to={`/sport/${s.event.event_code.toLowerCase()}`}
                  className="block rounded-xl border border-l-[6px] border-slate-300 bg-white p-3 hover:bg-slate-50"
                  style={{ borderLeftColor: colorFor(s.event.event_code) }}
                >
                  <b style={{ color: colorFor(s.event.event_code) }}>{s.event.event_name}</b>
                  <ul className="mt-1 divide-y divide-slate-100">
                    {s.units.map((u) => (
                      <li key={u.unit} className="flex items-start gap-2 py-1.5">
                        <Crest unit={u.unit} size={20} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <b className="text-sm">{u.unit}</b>
                            <SportChip status={u.status} text={u.chip} />
                          </span>
                          <span className="block text-xs text-slate-600">
                            {[u.summary, u.detail].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="grid gap-2">
            {sports.map((s) => (
              <li key={s.event.id}>
                <Link
                  to={`/sport/${s.event.event_code.toLowerCase()}`}
                  className="block rounded-xl border border-l-[6px] border-slate-300 bg-white p-3 hover:bg-slate-50"
                  style={{ borderLeftColor: colorFor(s.event.event_code) }}
                >
                  <span className="flex items-center justify-between gap-2">
                    <b style={{ color: colorFor(s.event.event_code) }}>{s.event.event_name}</b>
                    <SportChip status={s.status} text={s.chip} />
                  </span>
                  {s.summary && (
                    <span className="mt-1 block text-sm text-slate-800">{s.summary}</span>
                  )}
                  {s.detail && <span className="block text-sm text-slate-600">{s.detail}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Table view: one row per unit per game, every day, like a spreadsheet. */
function GameTable({
  games,
  showUnit,
  today,
}: {
  games: UnitGame[];
  showUnit: boolean;
  today: string;
}) {
  const [dayFilter, setDayFilter] = useState('');
  const [sportFilter, setSportFilter] = useState('');
  const days = gameDays(games);
  const sports = [...new Map(games.map((g) => [g.match.event_id, g.event])).values()]
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .sort((a, b) => a.display_order - b.display_order);
  const shown = games.filter(
    (g) =>
      (!dayFilter || (g.match.match_date ?? 'tbd') === dayFilter) &&
      (!sportFilter || g.match.event_id === sportFilter),
  );
  const th =
    'sticky top-0 bg-ink px-2 py-2 text-left text-xs font-bold text-white whitespace-nowrap';
  const td = 'px-2 py-1.5 align-top whitespace-nowrap';
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:flex sm:max-w-xl">
        <Select aria-label="Day" value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}>
          <option value="">All days</option>
          {days.map((d) => (
            <option key={d ?? 'tbd'} value={d ?? 'tbd'}>
              {d ? formatDate(d) : 'No date'}
              {d === today ? ' (today)' : ''}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Sport"
          value={sportFilter}
          onChange={(e) => setSportFilter(e.target.value)}
        >
          <option value="">All sports</option>
          {sports.map((e) => (
            <option key={e.id} value={e.id}>
              {e.event_name}
            </option>
          ))}
        </Select>
      </div>
      <div className="max-h-[75vh] overflow-auto rounded-xl border border-slate-300 bg-white">
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className={cx(th, 'left-0 z-10')}>{showUnit ? 'When / Unit' : 'When'}</th>
              <th className={th}>Sport</th>
              <th className={th}>Round</th>
              <th className={th}>Venue</th>
              <th className={th}>Opponent</th>
              <th className={th}>Status</th>
              <th className={th}>Result</th>
              <th className={th}>Next</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {shown.map((g, i) => {
              const chip = CHIP[g.state];
              const opp = g.opponents[0];
              const where = [...new Set([g.event?.venue, g.match.venue_area].filter(Boolean))];
              return (
                <tr
                  key={`${g.unit}|${g.match.id}`}
                  className={cx(i % 2 ? 'bg-white' : 'bg-slate-50', g.state === 'awaiting' && FADE)}
                >
                  <td
                    className={cx(
                      td,
                      'sticky left-0 border-r border-slate-200 font-bold tabular-nums',
                      i % 2 ? 'bg-white' : 'bg-slate-50',
                    )}
                  >
                    {g.match.match_date ? formatDate(g.match.match_date).split(',')[0] : 'TBD'}{' '}
                    {g.time ?? 'TBD'}
                    {showUnit && (
                      <span className="mt-0.5 flex items-center gap-1 text-xs">
                        <Crest unit={g.unit} size={14} /> {g.unit}
                      </span>
                    )}
                  </td>
                  <td className={td}>
                    <Link
                      to={`/sport/${(g.event?.event_code ?? '').toLowerCase()}`}
                      className="font-semibold hover:underline"
                      style={{ color: colorFor(g.event?.event_code) }}
                    >
                      {g.event?.event_name}
                    </Link>
                  </td>
                  <td className={td}>{roundLabel(g.match)}</td>
                  <td className={cx(td, 'max-w-[14rem] truncate')} title={where.join(' · ')}>
                    {where.join(' · ')}
                  </td>
                  <td className={td}>
                    {opp ? (
                      <span className="inline-flex items-center gap-1">
                        <Crest unit={opp.unit} size={16} /> {opp.label}
                      </span>
                    ) : (
                      <span className="text-slate-500">{g.slot ?? 'Ranked event'}</span>
                    )}
                  </td>
                  <td className={td}>
                    <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', chip.cls)}>
                      {chip.label}
                    </span>
                  </td>
                  <td
                    className={cx(
                      td,
                      'font-bold tabular-nums',
                      g.outcome === 'W' && 'text-green-700',
                      g.outcome === 'L' && 'text-red-700',
                    )}
                  >
                    {g.result ?? ''}
                  </td>
                  <td
                    className={cx(
                      td,
                      'min-w-[13rem] whitespace-normal',
                      g.eliminated && 'font-bold',
                    )}
                  >
                    {g.next ?? ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="p-4 text-sm text-slate-600">No games match.</p>}
      </div>
      <p className="mt-2 text-xs text-slate-600">
        {shown.length} {shown.length === 1 ? 'row' : 'rows'}. Scroll sideways for more columns.
      </p>
    </>
  );
}

function SportChip({ status, text }: { status: SportStatus; text: string }) {
  return (
    <span
      className={cx(
        'whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold',
        SPORT_CHIP[status],
      )}
    >
      {text}
    </span>
  );
}

/** All units view: one game, with each of the account's units in it. */
function ScopeRow({ row: r }: { row: ScopeGame }) {
  const color = colorFor(r.event?.event_code);
  const chip = CHIP[r.state];
  const where = [...new Set([r.event?.venue, r.match.venue_area].filter(Boolean))].join(' · ');
  const [first, second] = r.entries;
  return (
    <li className={cx('flex gap-3 py-2.5 first:pt-0 last:pb-0', r.state === 'awaiting' && FADE)}>
      <span className="w-12 shrink-0 pt-1 text-base font-extrabold tabular-nums">
        {r.time ?? 'TBD'}
      </span>
      <Link
        to={`/sport/${(r.event?.event_code ?? '').toLowerCase()}`}
        className="block min-w-0 flex-1 rounded-lg border-l-4 bg-slate-50 px-3 py-2 hover:bg-slate-100"
        style={{ borderLeftColor: color }}
      >
        <span className="flex flex-wrap items-start justify-between gap-x-2 text-xs font-extrabold">
          <span style={{ color }}>
            {r.event?.event_name} · {roundLabel(r.match)}
          </span>
          <span className={cx('whitespace-nowrap rounded-full px-2 py-0.5', chip.cls)}>
            {chip.label}
          </span>
        </span>
        {where && <span className="block text-xs text-slate-600">{where}</span>}
        {r.h2h ? (
          <>
            <span className="mt-1 flex flex-wrap items-center gap-1 text-[15px]">
              <span className="inline-flex items-center gap-1 font-bold">
                <Crest unit={first.unit} /> {first.unit}
              </span>
              <span className="text-slate-500">vs</span>
              {first.opponents.map((o, i) => (
                <span
                  key={i}
                  className={cx('inline-flex items-center gap-1', second && 'font-bold')}
                >
                  <Crest unit={o.unit} /> {o.label}
                </span>
              ))}
            </span>
            {first.result && (
              <span
                className={cx(
                  'mt-1 block text-[15px] font-extrabold',
                  !second && first.outcome === 'W' && 'text-green-700',
                  !second && first.outcome === 'L' && 'text-red-700',
                )}
              >
                {second
                  ? first.outcome === 'T'
                    ? `Tied ${first.score ?? ''}`
                    : `${first.unit} won ${first.score ?? ''}`
                  : first.result}
              </span>
            )}
            {r.entries.map(
              (e) =>
                e.next && (
                  <span
                    key={e.unit}
                    className={cx(
                      'mt-0.5 block text-xs text-slate-700',
                      e.eliminated && 'font-bold',
                    )}
                  >
                    {second ? `${e.unit}: ` : ''}
                    {e.next}
                  </span>
                ),
            )}
          </>
        ) : (
          <ul className="mt-1 space-y-0.5">
            {r.entries.map((e) => (
              <li key={e.unit} className="flex flex-wrap items-center gap-x-1.5 text-sm">
                <Crest unit={e.unit} />
                <b>{e.unit}</b>
                {[e.time !== r.time ? e.time : null, e.slot].filter(Boolean).length > 0 && (
                  <span className="text-slate-600">
                    · {[e.time !== r.time ? e.time : null, e.slot].filter(Boolean).join(' · ')}
                  </span>
                )}
                {e.result && <span className="font-extrabold">· {e.result}</span>}
              </li>
            ))}
          </ul>
        )}
      </Link>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
      <dd className="text-xl font-extrabold">{value}</dd>
      <dt className="text-[11px] leading-tight text-slate-600">{label}</dt>
    </div>
  );
}

function GameRow({ game: g, unit }: { game: UnitGame; unit: string }) {
  const color = colorFor(g.event?.event_code);
  const chip = CHIP[g.state];
  const where = [...new Set([g.event?.venue, g.match.venue_area].filter(Boolean))].join(' · ');
  return (
    <li className={cx('flex gap-3 py-2.5 first:pt-0 last:pb-0', g.state === 'awaiting' && FADE)}>
      <span className="w-12 shrink-0 pt-1 text-base font-extrabold tabular-nums">
        {g.time ?? 'TBD'}
      </span>
      <Link
        to={`/sport/${(g.event?.event_code ?? '').toLowerCase()}`}
        className="block min-w-0 flex-1 rounded-lg border-l-4 bg-slate-50 px-3 py-2 hover:bg-slate-100"
        style={{ borderLeftColor: color }}
      >
        <span className="flex flex-wrap items-start justify-between gap-x-2 text-xs font-extrabold">
          <span style={{ color }}>
            {g.event?.event_name} · {roundLabel(g.match)}
          </span>
          <span className={cx('whitespace-nowrap rounded-full px-2 py-0.5', chip.cls)}>
            {chip.label}
          </span>
        </span>
        {where && <span className="block text-xs text-slate-600">{where}</span>}
        {g.opponents.length > 0 && (
          <span className="mt-1 flex flex-wrap items-center gap-1 text-[15px]">
            vs{' '}
            {g.opponents.map((o, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                <Crest unit={o.unit} /> {o.label}
              </span>
            ))}
          </span>
        )}
        {g.slot && <span className="mt-1 block text-sm text-slate-800">{g.slot}</span>}
        {g.result && (
          <span
            className={cx(
              'mt-1 block text-[15px] font-extrabold',
              g.outcome === 'W' && 'text-green-700',
              g.outcome === 'L' && 'text-red-700',
            )}
          >
            {g.result}
          </span>
        )}
        {g.next && (
          <span className={cx('mt-0.5 block text-xs text-slate-700', g.eliminated && 'font-bold')}>
            {g.next}
          </span>
        )}
        {g.overlaps && (g.state === 'upcoming' || g.state === 'delayed') && (
          <span className="mt-0.5 block text-xs font-bold text-amber-700">
            ⚠ Overlaps another {unit} event
          </span>
        )}
      </Link>
    </li>
  );
}
