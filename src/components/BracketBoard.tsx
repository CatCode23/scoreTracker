import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { groupBracket } from '../lib/domain/bracket';
import { layoutBracket, shortTeamNames } from '../lib/domain/bracketLayout';
import { formatDate, formatSeconds, formatTime, humanize } from '../lib/domain/format';
import type { PublicMatch, PublicMatchParticipant, PublicPoolStanding } from '../lib/types';
import { PublicStatusBadge } from './status';
import { Badge, cx } from './ui';
import { Empty } from './states';
import { BracketTree } from './BracketTree';
import { UnitIcon } from './UnitIcon';

export function valueFor(p: PublicMatchParticipant, m: PublicMatch): string {
  if (!m.is_official) return '';
  if (p.time_seconds != null) {
    const pen = p.penalty_seconds ? ` (+${formatSeconds(p.penalty_seconds)})` : '';
    return `${formatSeconds(p.time_seconds)}${pen}`;
  }
  if (p.score != null) return String(p.score);
  if (p.technical_score != null) return String(p.technical_score);
  if (p.placement != null) return `#${p.placement}`;
  return '';
}

export function MatchCard({
  match,
  participants,
  awaiting = false,
}: {
  match: PublicMatch;
  participants: PublicMatchParticipant[];
  /** Its time has passed with no official result: greyed out, "Awaiting score". */
  awaiting?: boolean;
}) {
  const ps = [...participants].sort((a, b) =>
    match.is_official && a.placement != null && b.placement != null
      ? a.placement - b.placement
      : a.slot.localeCompare(b.slot, undefined, { numeric: true }),
  );
  return (
    <article
      className={cx(
        'rounded-lg border border-slate-300 bg-white p-3 shadow-sm',
        awaiting && 'opacity-50',
      )}
      aria-label={`Match ${match.match_code}`}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-600">
            {match.match_code}
            {match.match_number != null && ` · Match ${match.match_number}`}
          </p>
          <p className="text-xs text-slate-600">
            {[formatDate(match.match_date), formatTime(match.start_time), match.venue_area]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {awaiting ? (
          <Badge className="whitespace-nowrap bg-slate-200 text-slate-700">Awaiting score</Badge>
        ) : (
          <PublicStatusBadge status={match.public_status} />
        )}
      </div>
      {ps.length === 0 ? (
        <p className="text-sm italic text-slate-600">Teams to be determined</p>
      ) : (
        <ul className="space-y-1">
          {ps.map((p) => (
            <li
              key={p.id}
              className={cx(
                'flex min-h-[36px] items-center justify-between gap-2 rounded px-2',
                p.is_winner ? 'bg-green-100 font-bold text-green-950' : 'bg-slate-50',
              )}
            >
              <span className="flex min-w-0 items-center gap-1">
                {p.is_winner && <span className="sr-only">Winner:</span>}
                {p.team_name && <UnitIcon unit={p.unit} size={20} />}
                <span className="truncate">
                  {p.team_name ?? (
                    <span className="italic text-slate-600">
                      {p.source_label ??
                        (p.source_match_code
                          ? `${humanize(p.source_type)} ${p.source_match_code}`
                          : 'TBD')}
                    </span>
                  )}
                </span>
                {p.unit && (
                  <span className="hidden shrink-0 text-xs font-normal text-slate-600 sm:inline">
                    ({p.unit})
                  </span>
                )}
              </span>
              <span className="shrink-0 tabular-nums">{valueFor(p, match)}</span>
            </li>
          ))}
        </ul>
      )}
      {(match.next_winner_match_code || match.next_loser_match_code) && (
        <div className="mt-2 space-y-0.5 text-xs text-slate-700">
          {match.next_winner_match_code && (
            <p className="flex items-center gap-1">
              <ArrowRight className="h-3 w-3" aria-hidden /> Winner to{' '}
              {match.next_winner_match_code}
              {match.next_winner_slot && ` (${match.next_winner_slot})`}
            </p>
          )}
          {match.next_loser_match_code && (
            <p className="flex items-center gap-1">
              <ArrowRight className="h-3 w-3" aria-hidden /> Loser to {match.next_loser_match_code}
              {match.next_loser_slot && ` (${match.next_loser_slot})`}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

type View = 'bracket' | 'list';
const VIEW_KEY = 'wotb.bracketView';
function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'bracket';
  } catch {
    return 'bracket';
  }
}
function saveView(v: View) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    // private browsing etc.: the choice just isn't remembered
  }
}

// Only used to decide whether a stage can be drawn as a bracket.
const PROBE = { boxW: 1, boxH: 1, gapX: 1, rowH: 1, headH: 0, slotAY: 0, slotBY: 1 };

/**
 * Stage -> bracket. Elimination stages with "winner goes to" links are drawn as a printed-
 * style bracket (Bracket view); everything else, and the List view, uses match cards by round.
 */
/** Every game in the pool is Official (or void): the pool is finished. */
const poolDone = (ms: PublicMatch[]) =>
  ms.length > 0 && ms.every((m) => m.is_official || m.public_status === 'void');

export function BracketBoard({
  matches,
  participants,
  standings = [],
}: {
  matches: PublicMatch[];
  participants: PublicMatchParticipant[];
  /** Pool standings: a finished pool is shown as its final table instead of its games. */
  standings?: PublicPoolStanding[];
}) {
  const [view, setView] = useState<View>(readView);
  const [openPools, setOpenPools] = useState<Set<string>>(new Set());
  const grouped = useMemo(() => groupBracket(matches), [matches]);
  // Once every pool is finished, the playoff bracket comes first and pool play moves below.
  const stages = useMemo(() => {
    const pools = grouped.filter((st) => st.stage_type === 'pool');
    const allDone =
      pools.length > 0 &&
      pools.every((st) => st.rounds.every((r) => poolDone(r.matches as PublicMatch[])));
    return allDone ? [...grouped.filter((st) => st.stage_type !== 'pool'), ...pools] : grouped;
  }, [grouped]);
  const drawable = useMemo(
    () =>
      new Set(
        stages
          .filter((st) => st.stage_type !== 'pool')
          .filter((st) =>
            layoutBracket(
              st.rounds.flatMap((r) => r.matches),
              PROBE,
            ),
          )
          .map((st) => st.stage_id),
      ),
    [stages],
  );
  const short = useMemo(() => shortTeamNames(participants.map((p) => p.team_name)), [participants]);
  // Teams already placed into a playoff game count as advanced from their pool.
  const inPlayoffs = useMemo(() => {
    const playoff = new Set(matches.filter((m) => m.stage_type !== 'pool').map((m) => m.id));
    return new Set(
      participants
        .filter((p) => playoff.has(p.match_id) && p.participant_id)
        .map((p) => p.participant_id),
    );
  }, [matches, participants]);
  if (matches.length === 0)
    return <Empty title="No bracket published yet">Check back once matches are scheduled.</Empty>;
  const byMatch = new Map<string, PublicMatchParticipant[]>();
  for (const p of participants) byMatch.set(p.match_id, [...(byMatch.get(p.match_id) ?? []), p]);
  const pick = (v: View) => {
    setView(v);
    saveView(v);
  };
  return (
    <div className="space-y-6">
      {drawable.size > 0 && (
        <div className="flex justify-end">
          <div
            role="radiogroup"
            aria-label="Bracket display"
            className="inline-flex overflow-hidden rounded-lg border-2 border-ink"
          >
            {(['bracket', 'list'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                onClick={() => pick(v)}
                className={cx(
                  'min-h-touch px-4 text-sm font-bold',
                  view === v ? 'bg-ink text-white' : 'bg-white text-ink',
                )}
              >
                {v === 'bracket' ? 'Bracket' : 'List'}
              </button>
            ))}
          </div>
        </div>
      )}
      {stages.map((st) => (
        <section key={st.stage_id} aria-labelledby={`stage-${st.stage_id}`}>
          <h3 id={`stage-${st.stage_id}`} className="mb-2 text-lg font-bold">
            {st.stage_name}{' '}
            <span className="text-sm font-normal text-slate-600">· {humanize(st.stage_type)}</span>
          </h3>
          {view === 'bracket' && drawable.has(st.stage_id) ? (
            <BracketTree
              matches={st.rounds.flatMap((r) => r.matches)}
              participants={participants.filter((p) =>
                st.rounds.some((r) => r.matches.some((m) => m.id === p.match_id)),
              )}
              shortName={short}
            />
          ) : (
            <div className="grid gap-4 md:auto-cols-[minmax(260px,1fr)] md:grid-flow-col md:overflow-x-auto md:pb-2">
              {st.rounds.map((r) => {
                const done = st.stage_type === 'pool' && poolDone(r.matches);
                const open = !done || openPools.has(r.key + st.stage_id);
                const poolId = r.matches[0]?.pool_id;
                const table = standings
                  .filter((x) => x.pool_id === poolId)
                  .sort((a, b) => (a.pool_rank ?? 99) - (b.pool_rank ?? 99));
                const toggle = () =>
                  setOpenPools((prev) => {
                    const next = new Set(prev);
                    const k = r.key + st.stage_id;
                    if (next.has(k)) next.delete(k);
                    else next.add(k);
                    return next;
                  });
                return (
                  <div key={r.key} className="space-y-2">
                    <h4 className="sticky top-14 z-10 flex items-center justify-between rounded bg-slate-200 px-2 py-1 text-sm font-bold uppercase tracking-wide text-slate-800 md:static">
                      {r.round_name}
                      {done && (
                        <span className="rounded bg-field px-1.5 text-xs normal-case tracking-normal text-white">
                          Complete
                        </span>
                      )}
                    </h4>
                    {done && <PoolTable rows={table} advanced={inPlayoffs} />}
                    {done && (
                      <button
                        type="button"
                        onClick={toggle}
                        aria-expanded={open}
                        className="min-h-touch w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {open ? 'Hide games' : `Show ${r.matches.length} games`}
                      </button>
                    )}
                    {open &&
                      r.matches.map((m) => (
                        <MatchCard key={m.id} match={m} participants={byMatch.get(m.id) ?? []} />
                      ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

/** A finished pool's final table: rank, team, W-L, and who advanced. */
function PoolTable({
  rows,
  advanced,
}: {
  rows: PublicPoolStanding[];
  advanced: Set<string | null>;
}) {
  if (rows.length === 0) return null;
  // When every team in the pool goes through (e.g. eSports), the badge says nothing.
  const someOut = rows.some((r) => !(r.advanced || advanced.has(r.participant_id)));
  return (
    <ol className="space-y-1 rounded-lg border border-slate-300 bg-white p-2 shadow-sm">
      {rows.map((r) => {
        const up = someOut && (r.advanced || advanced.has(r.participant_id));
        return (
          <li
            key={r.id}
            className={cx(
              'flex items-center gap-2 rounded px-2 py-1.5',
              up ? 'bg-emerald-50 font-bold' : 'bg-slate-50',
            )}
          >
            <span className="w-5 tabular-nums">{r.pool_rank ?? '–'}</span>
            <UnitIcon unit={r.unit} size={20} />
            <span className="min-w-0 flex-1 truncate">{r.unit}</span>
            {up && (
              <span className="shrink-0 rounded bg-field px-1.5 text-xs font-bold text-white">
                Advanced
              </span>
            )}
            <span className="shrink-0 text-sm font-normal tabular-nums text-slate-700">
              {r.wins}-{r.losses}
              {r.ties ? `-${r.ties}` : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
