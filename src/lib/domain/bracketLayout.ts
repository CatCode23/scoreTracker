/**
 * Lays out an elimination stage as a two-sided bracket (like a printed tournament bracket):
 * the final in the middle, the side feeding its slot A on the left, slot B on the right, and
 * a 3rd-place game (fed by losers) under the final. Built only from the "winner goes to" /
 * "loser goes to" links, so every sport gets it without extra setup. No I/O, no DOM.
 */

export interface LayoutMatch {
  id: string;
  match_code: string;
  round_name: string | null;
  round_order: number;
  match_number: number | null;
  next_winner_match_id: string | null;
  next_winner_slot: string | null;
  next_loser_match_id: string | null;
  next_loser_slot: string | null;
}

export interface LayoutSizes {
  /** Box width and height. */
  boxW: number;
  boxH: number;
  /** Horizontal gap between columns (connector lines run through it). */
  gapX: number;
  /** Vertical distance between neighbouring first-round games. */
  rowH: number;
  /** Space above the boxes for the round headings. */
  headH: number;
  /** Vertical centre of the slot A and slot B team rows, from the top of a box. */
  slotAY: number;
  slotBY: number;
}

export interface PlacedMatch {
  id: string;
  x: number;
  y: number;
  side: 'left' | 'right' | 'center';
  role: 'final' | 'third' | 'game';
}

export interface Connector {
  from: string;
  to: string;
  kind: 'winner' | 'loser';
  /** SVG path ("M x,y H x V y H x"). */
  d: string;
}

export interface ColumnHead {
  x: number;
  label: string;
}

export interface BracketLayout {
  width: number;
  height: number;
  matches: PlacedMatch[];
  connectors: Connector[];
  heads: ColumnHead[];
  /** Games in the stage that are not part of the drawn bracket (shown as a list). */
  unplaced: string[];
  finalId: string;
  thirdId: string | null;
}

const slotRank = (s: string | null) => (s === 'A' ? 0 : s === 'B' ? 1 : 2);

/**
 * Returns null when the stage is not a linked bracket (e.g. a pool, or games with no
 * "winner goes to" links), so the caller can show the plain list instead.
 */
export function layoutBracket(matches: LayoutMatch[], z: LayoutSizes): BracketLayout | null {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const winFeeders = new Map<string, LayoutMatch[]>();
  const loseFeeders = new Map<string, LayoutMatch[]>();
  for (const m of matches) {
    if (m.next_winner_match_id && byId.has(m.next_winner_match_id)) {
      const list = winFeeders.get(m.next_winner_match_id) ?? [];
      list.push(m);
      winFeeders.set(m.next_winner_match_id, list);
    }
    if (m.next_loser_match_id && byId.has(m.next_loser_match_id)) {
      const list = loseFeeders.get(m.next_loser_match_id) ?? [];
      list.push(m);
      loseFeeders.set(m.next_loser_match_id, list);
    }
  }
  if (winFeeders.size === 0) return null;
  const order = (a: LayoutMatch, b: LayoutMatch) =>
    slotRank(a.next_winner_slot) - slotRank(b.next_winner_slot) ||
    (a.match_number ?? 1e9) - (b.match_number ?? 1e9) ||
    a.match_code.localeCompare(b.match_code);
  const kids = (id: string) => [...(winFeeders.get(id) ?? [])].sort(order);

  // The final: the game whose winner goes nowhere and that has the biggest tree under it.
  const treeSize = (id: string, seen = new Set<string>()): number => {
    if (seen.has(id)) return 0; // guard against a loop in bad data
    seen.add(id);
    return 1 + kids(id).reduce((s, k) => s + treeSize(k.id, seen), 0);
  };
  const roots = matches.filter((m) => !m.next_winner_match_id || !byId.has(m.next_winner_match_id));
  let final: LayoutMatch | null = null;
  let best = 1;
  for (const r of roots) {
    const size = treeSize(r.id);
    if (size > best) {
      best = size;
      final = r;
    }
  }
  if (!final) return null;

  // Every game in the final's tree, with its depth below the final.
  const depth = new Map<string, number>([[final.id, 0]]);
  const walk = (id: string) => {
    for (const k of kids(id)) {
      if (depth.has(k.id)) continue;
      depth.set(k.id, (depth.get(id) ?? 0) + 1);
      walk(k.id);
    }
  };
  walk(final.id);

  // 3rd place: a game outside the tree fed only by losers from inside it.
  const third =
    matches.find(
      (m) =>
        !depth.has(m.id) &&
        !winFeeders.has(m.id) &&
        (loseFeeders.get(m.id) ?? []).some((f) => depth.has(f.id)),
    ) ?? null;

  // Sides: what feeds the final's slot A goes left, slot B right.
  const finalKids = kids(final.id);
  const side = new Map<string, 'left' | 'right'>();
  const markSide = (id: string, s: 'left' | 'right') => {
    side.set(id, s);
    for (const k of kids(id)) if (!side.has(k.id)) markSide(k.id, s);
  };
  if (finalKids[0]) markSide(finalKids[0].id, 'left');
  if (finalKids[1]) markSide(finalKids[1].id, 'right');
  for (const extra of finalKids.slice(2)) markSide(extra.id, 'left');

  // Columns: by round when rounds always increase towards the final (so first-round games
  // line up in the outer column even when a play-in sits between), else by depth.
  const tree = matches.filter((m) => depth.has(m.id) && m.id !== final!.id);
  const roundsIncrease = tree.every((m) => {
    const parent = m.next_winner_match_id ? byId.get(m.next_winner_match_id) : undefined;
    return !parent || parent.round_order > m.round_order;
  });
  const colKey = (m: LayoutMatch) => (roundsIncrease ? m.round_order : -(depth.get(m.id) ?? 0));
  const keys = [...new Set(tree.map(colKey))].sort((a, b) => a - b);
  const nCols = keys.length;
  const colOf = (m: LayoutMatch) => keys.indexOf(colKey(m));
  const hasRight = finalKids.length > 1;
  const step = z.boxW + z.gapX;
  const xFor = (m: LayoutMatch, s: 'left' | 'right') =>
    s === 'left' ? colOf(m) * step : (2 * nCols - colOf(m)) * step;

  // Rows: first-round games stack down each side; a game sits level with the games feeding it.
  const placed = new Map<string, PlacedMatch>();
  const nextRow = { left: 0, right: 0 };
  const place = (m: LayoutMatch, s: 'left' | 'right') => {
    const ks = kids(m.id).filter((k) => side.get(k.id) === s && !placed.has(k.id));
    ks.forEach((k) => place(k, s));
    const y = ks.length
      ? ks.reduce((sum, k) => sum + placed.get(k.id)!.y, 0) / ks.length
      : z.headH + nextRow[s]++ * z.rowH;
    placed.set(m.id, { id: m.id, x: xFor(m, s), y, side: s, role: 'game' });
  };
  finalKids.forEach((k, i) => place(k, i === 1 ? 'right' : 'left'));

  const rows = Math.max(nextRow.left, nextRow.right, 1);
  const midY = z.headH + ((rows - 1) * z.rowH) / 2;
  const centerX = nCols * step;
  placed.set(final.id, { id: final.id, x: centerX, y: midY, side: 'center', role: 'final' });
  const thirdY = midY + z.boxH + z.rowH * 0.9;
  if (third) {
    placed.set(third.id, { id: third.id, x: centerX, y: thirdY, side: 'center', role: 'third' });
  }

  // Connectors: an elbow from each game to the team row it feeds.
  const slotY = (to: PlacedMatch, slot: string | null, idx: number) =>
    to.y + (slot === 'A' || (slot !== 'B' && idx === 0) ? z.slotAY : z.slotBY);
  const connectors: Connector[] = [];
  for (const [id, p] of placed) {
    const m = byId.get(id)!;
    if (!m.next_winner_match_id || !placed.has(m.next_winner_match_id) || p.role !== 'game')
      continue;
    const to = placed.get(m.next_winner_match_id)!;
    const idx = kids(to.id).findIndex((k) => k.id === id);
    const y1 = p.y + z.boxH / 2;
    const y2 = slotY(to, m.next_winner_slot, idx);
    const leftToRight = to.x > p.x;
    const x1 = leftToRight ? p.x + z.boxW : p.x;
    const x2 = leftToRight ? to.x : to.x + z.boxW;
    const xm = leftToRight ? x2 - z.gapX / 2 : x2 + z.gapX / 2;
    connectors.push({
      from: id,
      to: to.id,
      kind: 'winner',
      d: `M${x1},${y1} H${xm} V${y2} H${x2}`,
    });
  }
  if (third) {
    const to = placed.get(third.id)!;
    const feeders = (loseFeeders.get(third.id) ?? [])
      .filter((f) => placed.has(f.id))
      .sort((a, b) => slotRank(a.next_loser_slot) - slotRank(b.next_loser_slot));
    feeders.forEach((f, i) => {
      const p = placed.get(f.id)!;
      const y2 = slotY(to, f.next_loser_slot, i);
      const x2 = p.x < to.x ? to.x : to.x + z.boxW;
      connectors.push({
        from: f.id,
        to: third.id,
        kind: 'loser',
        d: `M${p.x + z.boxW / 2},${p.y + z.boxH} V${y2} H${x2}`,
      });
    });
  }

  // Round headings over each column (both sides).
  const heads: ColumnHead[] = [];
  keys.forEach((k, i) => {
    const m = tree.find((t) => colKey(t) === k)!;
    const label = m.round_name || `Round ${i + 1}`;
    heads.push({ x: i * step, label });
    if (hasRight && tree.some((t) => colKey(t) === k && side.get(t.id) === 'right')) {
      heads.push({ x: (2 * nCols - i) * step, label });
    }
  });

  const width = (hasRight ? 2 * nCols + 1 : nCols + 1) * step - z.gapX;
  const height = Math.max(z.headH + rows * z.rowH, (third ? thirdY : midY) + z.boxH + 8);
  return {
    width,
    height,
    matches: [...placed.values()],
    connectors,
    heads,
    unplaced: matches.filter((m) => !placed.has(m.id)).map((m) => m.id),
    finalId: final.id,
    thirdId: third?.id ?? null,
  };
}

/**
 * Shortens team names for small boxes: drops a trailing word shared by every team in the
 * event (e.g. "1-23 IN Basketball" -> "1-23 IN"), keeping names that would become empty.
 */
export function shortTeamNames(names: (string | null)[]): (name: string | null) => string | null {
  const list = names.filter((n): n is string => Boolean(n));
  if (list.length < 2) return (n) => n;
  const words = list.map((n) => n.trim().split(/\s+/));
  let common = 0;
  for (;;) {
    const w = words[0][words[0].length - 1 - common];
    if (!w || !words.every((ws) => ws.length > common + 1 && ws[ws.length - 1 - common] === w))
      break;
    common++;
  }
  if (common === 0) return (n) => n;
  return (n) => {
    if (!n) return n;
    const ws = n.trim().split(/\s+/);
    return ws.length > common ? ws.slice(0, ws.length - common).join(' ') : n;
  };
}

/** Roomy boxes (tablets/computers with space) and compact boxes (phones). */
export const ROOMY_SIZES: LayoutSizes = {
  boxW: 150,
  boxH: 74,
  gapX: 24,
  rowH: 92,
  headH: 26,
  slotAY: 34,
  slotBY: 60,
};
export const COMPACT_SIZES: LayoutSizes = {
  boxW: 106,
  boxH: 58,
  gapX: 14,
  rowH: 70,
  headH: 22,
  slotAY: 27,
  slotBY: 47,
};
const MIN_ROOMY_W = 124;
const MAX_COMPACT_W = 123;

/** How many columns the bracket needs (both sides plus the final). */
export function bracketColumns(matches: LayoutMatch[]): number {
  const probe = layoutBracket(matches, { ...COMPACT_SIZES, boxW: 100, gapX: 0 });
  return probe ? Math.round(probe.width / 100) : 0;
}

/**
 * Box sizes for the space available: as wide as fits (up to roomy size), so the whole
 * bracket shows on tablets and computers; on phones the compact minimum, and the bracket
 * scrolls sideways.
 */
export function pickSizes(columns: number, available: number): { z: LayoutSizes; roomy: boolean } {
  if (columns <= 0 || available <= 0) return { z: ROOMY_SIZES, roomy: true };
  const roomyFit = Math.floor((available + ROOMY_SIZES.gapX) / columns - ROOMY_SIZES.gapX);
  if (roomyFit >= MIN_ROOMY_W) {
    return { z: { ...ROOMY_SIZES, boxW: Math.min(ROOMY_SIZES.boxW, roomyFit) }, roomy: true };
  }
  const compactFit = Math.floor((available + COMPACT_SIZES.gapX) / columns - COMPACT_SIZES.gapX);
  const boxW = Math.max(COMPACT_SIZES.boxW, Math.min(MAX_COMPACT_W, compactFit));
  return { z: { ...COMPACT_SIZES, boxW }, roomy: false };
}
