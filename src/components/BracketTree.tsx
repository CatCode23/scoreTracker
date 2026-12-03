import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  bracketColumns,
  layoutBracket,
  pickSizes,
  shortTeamNames,
} from '../lib/domain/bracketLayout';
import { formatTime } from '../lib/domain/format';
import type { PublicMatch, PublicMatchParticipant } from '../lib/types';
import { cx } from './ui';
import { MatchCard, valueFor } from './BracketBoard';
import { UnitIcon } from './UnitIcon';

function shortDate(d: string | null): string {
  if (!d) return '';
  const [y, mo, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, day)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** "BSK-G9" -> "G9": the sport is already on the page. */
const shortCode = (c: string) => c.replace(/^[A-Z0-9]+-/, '');

const shortArea = (a: string | null) =>
  (a ?? '')
    .replace(/^Court\s+/i, 'Ct ')
    .replace(/^Field\s+/i, 'Fld ')
    .replace(/^Screen\s+/i, 'Scr ');

/** The final's heading: "Championship" for a final, else its own round ("5th Place"). */
const finalLabel = (m: PublicMatch) =>
  !m.round_name || /^(final|championship)$/i.test(m.round_name.trim())
    ? 'Championship'
    : m.round_name;

const STATUS_CHIP: Partial<Record<PublicMatch['public_status'], { label: string; cls: string }>> = {
  official: { label: 'FINAL', cls: 'bg-field text-white' },
  in_progress: { label: 'LIVE', cls: 'bg-brand text-white' },
  delayed: { label: 'DELAYED', cls: 'bg-amber-500 text-ink' },
  void: { label: 'VOID', cls: 'bg-slate-500 text-white' },
};

/**
 * A stage drawn as a printed-style bracket: two sides meeting at the final, 3rd place below.
 * Returns null when the stage has no "winner goes to" links (the caller shows the list).
 */
export function BracketTree({
  matches,
  participants,
  shortName,
}: {
  matches: PublicMatch[];
  participants: PublicMatchParticipant[];
  shortName?: (name: string | null) => string | null;
}) {
  const [open, setOpen] = useState<PublicMatch | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Width available to the bracket; boxes size themselves to fit it.
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setAvail(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const columns = useMemo(() => bracketColumns(matches), [matches]);
  const { z, roomy: wide } = useMemo(() => pickSizes(columns, avail), [columns, avail]);
  const layout = useMemo(() => layoutBracket(matches, z), [matches, z]);
  const overflows = avail > 0 && layout != null && layout.width > avail + 4;

  const byMatch = useMemo(() => {
    const m = new Map<string, PublicMatchParticipant[]>();
    for (const p of participants) m.set(p.match_id, [...(m.get(p.match_id) ?? []), p]);
    return m;
  }, [participants]);
  const short = useMemo(
    () => shortName ?? shortTeamNames(participants.map((p) => p.team_name)),
    [shortName, participants],
  );
  const byId = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  if (!layout) return null;

  /** Placeholder for an empty slot: where its team will come from. */
  const sourceLabel = (m: PublicMatch, slot: 'A' | 'B'): string => {
    const winners = matches.filter((x) => x.next_winner_match_id === m.id);
    const losers = matches.filter((x) => x.next_loser_match_id === m.id);
    const pick = (list: PublicMatch[], slotOf: (x: PublicMatch) => string | null) =>
      list.find((x) => slotOf(x) === slot) ??
      list.filter((x) => !slotOf(x)).sort((a, b) => a.match_code.localeCompare(b.match_code))[
        slot === 'A' ? 0 : 1
      ];
    const w = pick(winners, (x) => x.next_winner_slot);
    if (w) return `Winner ${shortCode(w.match_code)}`;
    const l = pick(losers, (x) => x.next_loser_slot);
    if (l) return `Loser ${shortCode(l.match_code)}`;
    return 'TBD';
  };

  const teamRows = (m: PublicMatch) => {
    const ps = byMatch.get(m.id) ?? [];
    // Head-to-head: slot A on top, slot B below; a slot can be filled by a team arriving in
    // the "first open slot", so fall back to the order of the filled slots.
    const sorted = [...ps].sort((a, b) =>
      a.slot.localeCompare(b.slot, undefined, { numeric: true }),
    );
    const a = ps.find((p) => p.slot === 'A') ?? (sorted[0]?.slot !== 'B' ? sorted[0] : undefined);
    const b = ps.find((p) => p.slot === 'B') ?? sorted.find((p) => p !== a);
    return [
      { slot: 'A' as const, p: a },
      { slot: 'B' as const, p: b },
    ];
  };

  return (
    <div>
      {overflows && (
        <p className="mb-2 text-sm text-slate-700">Swipe sideways to see the whole bracket →</p>
      )}
      <div ref={scroller} className="overflow-x-auto pb-2" data-testid="bracket-scroller">
        <div
          className="relative"
          style={{ width: layout.width, height: layout.height }}
          role="group"
          aria-label="Bracket"
        >
          {layout.heads.map((h, i) => (
            <div
              key={i}
              className={cx(
                'absolute top-0 truncate text-center font-extrabold uppercase tracking-wide text-slate-600',
                wide ? 'text-[11px]' : 'text-[9.5px]',
              )}
              style={{ left: h.x, width: z.boxW }}
              aria-hidden
            >
              {h.label}
            </div>
          ))}
          <svg
            className="absolute left-0 top-0 overflow-visible"
            width={layout.width}
            height={layout.height}
            aria-hidden
          >
            {layout.connectors.map((c, i) => (
              <path
                key={i}
                d={c.d}
                fill="none"
                stroke="#64748b"
                strokeWidth={wide ? 2 : 1.5}
                strokeDasharray={c.kind === 'loser' ? '4 4' : undefined}
              />
            ))}
          </svg>
          {layout.matches.map((pm) => {
            const m = byId.get(pm.id)!;
            const chip = STATUS_CHIP[m.public_status];
            const when = [
              chip || !wide ? '' : shortDate(m.match_date),
              formatTime(m.start_time),
              shortArea(m.venue_area),
            ]
              .filter(Boolean)
              .join(wide ? ' · ' : ' ');
            const rows = teamRows(m);
            const label = rows
              .map((r) =>
                r.p?.team_name
                  ? short(r.p.team_name)
                  : (r.p?.source_label ?? sourceLabel(m, r.slot)),
              )
              .join(' vs ');
            return (
              <div key={pm.id}>
                {pm.role !== 'game' && (
                  <div
                    className={cx(
                      'absolute text-center font-extrabold uppercase',
                      pm.role === 'final' ? 'text-amber-800' : 'text-slate-600',
                      wide ? 'text-[11px]' : 'text-[9.5px]',
                    )}
                    style={{ left: pm.x, top: pm.y - (wide ? 18 : 15), width: z.boxW }}
                    aria-hidden
                  >
                    {pm.role === 'final' ? `★ ${finalLabel(m)}` : (m.round_name ?? '3rd Place')}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(m)}
                  aria-label={`${m.match_code}: ${label}. ${chip?.label ?? 'Scheduled'}. ${[shortDate(m.match_date), formatTime(m.start_time), m.venue_area].filter(Boolean).join(' ')}`}
                  className={cx(
                    'absolute overflow-hidden rounded-md border bg-white text-left shadow-sm hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand',
                    pm.role === 'final'
                      ? 'border-2 border-amber-700 ring-2 ring-amber-200'
                      : 'border-slate-600',
                  )}
                  style={{ left: pm.x, top: pm.y, width: z.boxW, height: z.boxH }}
                >
                  <div
                    className={cx(
                      'flex items-center justify-between gap-1 whitespace-nowrap border-b border-slate-200 bg-slate-100 text-slate-700',
                      wide ? 'h-[21px] px-1.5 text-[10.5px]' : 'h-[17px] px-1 text-[9px]',
                    )}
                  >
                    <span className="flex items-center gap-1">
                      <b className="text-ink">{shortCode(m.match_code)}</b>
                      {chip && (
                        <span className={cx('rounded px-1 font-extrabold leading-tight', chip.cls)}>
                          {chip.label}
                        </span>
                      )}
                    </span>
                    <span className="truncate">{when}</span>
                  </div>
                  {rows.map(({ slot, p }) => {
                    const name = p?.team_name ? short(p.team_name) : null;
                    const score = p ? valueFor(p, m) : '';
                    const lost =
                      m.is_official && p && !p.is_winner && rows.some((r) => r.p?.is_winner);
                    return (
                      <div
                        key={slot}
                        className={cx(
                          'flex items-center justify-between gap-1 border-t border-slate-100 first-of-type:border-t-0',
                          wide ? 'h-[26px] px-1.5 text-[12.5px]' : 'h-[20px] px-1 text-[10.5px]',
                          p?.is_winner && 'bg-green-100 font-extrabold text-green-950',
                          lost && 'text-slate-500',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-0.5">
                          {p?.is_winner && <span className="sr-only">Winner:</span>}
                          {name && <UnitIcon unit={p?.unit} size={wide ? 16 : 13} />}
                          <span className={cx('truncate', !name && 'italic text-slate-500')}>
                            {name ?? p?.source_label ?? sourceLabel(m, slot)}
                          </span>
                        </span>
                        {score && <span className="shrink-0 font-bold tabular-nums">{score}</span>}
                      </div>
                    );
                  })}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {layout.unplaced.length > 0 && (
        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {layout.unplaced.map((id) => {
            const m = byId.get(id)!;
            return <MatchCard key={id} match={m} participants={byMatch.get(id) ?? []} />;
          })}
        </div>
      )}

      {open && (
        <MatchDialog
          match={open}
          participants={byMatch.get(open.id) ?? []}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function MatchDialog({
  match,
  participants,
  onClose,
}: {
  match: PublicMatch;
  participants: PublicMatchParticipant[];
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Match ${match.match_code}`}
        className="w-full max-w-md rounded-t-2xl bg-white p-3 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold">{match.round_name ?? 'Match'}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <MatchCard match={match} participants={participants} />
      </div>
    </div>
  );
}
