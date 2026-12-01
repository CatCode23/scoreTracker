import {
  bracketColumns,
  COMPACT_SIZES,
  layoutBracket,
  pickSizes,
  ROOMY_SIZES,
  shortTeamNames,
  type LayoutMatch,
  type LayoutSizes,
} from '../bracketLayout';

const Z: LayoutSizes = {
  boxW: 100,
  boxH: 60,
  gapX: 20,
  rowH: 80,
  headH: 20,
  slotAY: 25,
  slotBY: 45,
};
const STEP = Z.boxW + Z.gapX;

const g = (
  code: string,
  round: string,
  order: number,
  next: string | null,
  slot: string | null,
  loser: string | null = null,
  loserSlot: string | null = null,
): LayoutMatch => ({
  id: code,
  match_code: code,
  round_name: round,
  round_order: order,
  match_number: Number(code.replace(/\D/g, '')) || null,
  next_winner_match_id: next,
  next_winner_slot: slot,
  next_loser_match_id: loser,
  next_loser_slot: loserSlot,
});

// The Basketball bracket as loaded: G9/G10 play-ins wait for the G1/G2 winners.
const basketball: LayoutMatch[] = [
  g('G1', 'Opening Round', 1, 'G9', 'B'),
  g('G2', 'Opening Round', 1, 'G10', 'B'),
  g('G3', 'Opening Round', 1, 'G11', 'B'),
  g('G4', 'Opening Round', 1, 'G12', 'B'),
  g('G5', 'Opening Round', 1, 'G13', 'A'),
  g('G6', 'Opening Round', 1, 'G14', 'A'),
  g('G7', 'Opening Round', 1, 'G13', 'B'),
  g('G8', 'Opening Round', 1, 'G14', 'B'),
  g('G9', 'Play-in', 2, 'G11', 'A'),
  g('G10', 'Play-in', 2, 'G12', 'A'),
  g('G11', 'Quarterfinal', 3, 'G15', 'A'),
  g('G12', 'Quarterfinal', 3, 'G16', 'A'),
  g('G13', 'Quarterfinal', 3, 'G15', 'B'),
  g('G14', 'Quarterfinal', 3, 'G16', 'B'),
  g('G15', 'Semifinal', 4, 'G18', 'A', 'G17', 'A'),
  g('G16', 'Semifinal', 4, 'G18', 'B', 'G17', 'B'),
  g('G17', '3rd Place', 5, null, null),
  g('G18', 'Final', 5, null, null),
];

const at = (l: NonNullable<ReturnType<typeof layoutBracket>>, id: string) =>
  l.matches.find((m) => m.id === id)!;

describe('layoutBracket', () => {
  const l = layoutBracket(basketball, Z)!;

  it('finds the final and the 3rd place game', () => {
    expect(l.finalId).toBe('G18');
    expect(l.thirdId).toBe('G17');
    expect(at(l, 'G18').role).toBe('final');
    expect(at(l, 'G17').role).toBe('third');
    expect(l.unplaced).toEqual([]);
  });

  it('puts the slot-A side on the left and the slot-B side on the right', () => {
    for (const id of ['G1', 'G3', 'G5', 'G7', 'G9', 'G11', 'G13', 'G15'])
      expect(at(l, id).side).toBe('left');
    for (const id of ['G2', 'G4', 'G6', 'G8', 'G10', 'G12', 'G14', 'G16'])
      expect(at(l, id).side).toBe('right');
  });

  it('lines columns up by round, mirrored, with the final in the middle', () => {
    // 4 rounds per side: Opening (0), Play-in (1), Quarterfinal (2), Semifinal (3), final (4)
    expect(at(l, 'G1').x).toBe(0);
    expect(at(l, 'G3').x).toBe(0); // first-round game in the outer column, not the play-in one
    expect(at(l, 'G9').x).toBe(STEP);
    expect(at(l, 'G11').x).toBe(2 * STEP);
    expect(at(l, 'G15').x).toBe(3 * STEP);
    expect(at(l, 'G18').x).toBe(4 * STEP);
    expect(at(l, 'G16').x).toBe(5 * STEP);
    expect(at(l, 'G2').x).toBe(8 * STEP);
    expect(l.width).toBe(9 * STEP - Z.gapX);
  });

  it('centres each game on the games feeding it', () => {
    expect(at(l, 'G9').y).toBe(at(l, 'G1').y);
    expect(at(l, 'G11').y).toBe((at(l, 'G9').y + at(l, 'G3').y) / 2);
    expect(at(l, 'G15').y).toBe((at(l, 'G11').y + at(l, 'G13').y) / 2);
    expect(at(l, 'G17').y).toBeGreaterThan(at(l, 'G18').y + Z.boxH);
  });

  it('draws a line from every game to the slot it feeds, and dashed lines to 3rd place', () => {
    expect(l.connectors.filter((c) => c.kind === 'winner')).toHaveLength(16);
    const losers = l.connectors.filter((c) => c.kind === 'loser');
    expect(losers.map((c) => c.from).sort()).toEqual(['G15', 'G16']);
    // G1 feeds G9 slot B: the line ends at G9's lower team row, on G9's left edge
    const g1 = l.connectors.find((c) => c.from === 'G1')!;
    expect(g1.d.endsWith(`V${at(l, 'G9').y + Z.slotBY} H${at(l, 'G9').x}`)).toBe(true);
    // right side lines end on the next game's right edge
    const g2 = l.connectors.find((c) => c.from === 'G2')!;
    expect(g2.d.endsWith(`H${at(l, 'G10').x + Z.boxW}`)).toBe(true);
  });

  it('labels each column with its round, on both sides', () => {
    expect(l.heads.map((h) => h.label)).toEqual([
      'Opening Round',
      'Opening Round',
      'Play-in',
      'Play-in',
      'Quarterfinal',
      'Quarterfinal',
      'Semifinal',
      'Semifinal',
    ]);
  });

  it('handles the uneven E-Sports playoff (seeds 1 and 2 start in Round 2)', () => {
    const side = (s: 'L' | 'R', sf: string) => [
      g(`${s}-R1-1`, 'Round 1', 1, `${s}-R2-1`, 'A'),
      g(`${s}-R1-2`, 'Round 1', 1, `${s}-R2-1`, 'B'),
      g(`${s}-R1-3`, 'Round 1', 1, `${s}-R3-1`, 'A'),
      g(`${s}-R1-4`, 'Round 1', 1, `${s}-R2-2`, 'A'),
      g(`${s}-R2-1`, 'Round 2', 2, sf, 'A'),
      g(`${s}-R2-2`, 'Round 2', 2, `${s}-R3-1`, 'B'),
      g(`${s}-R3-1`, 'Round 3', 3, sf, 'B'),
    ];
    const esp = [
      ...side('L', 'L-SF'),
      ...side('R', 'R-SF'),
      g('L-SF', 'Semifinal', 4, 'F', 'A', '3RD', 'A'),
      g('R-SF', 'Semifinal', 4, 'F', 'B', '3RD', 'B'),
      g('3RD', '3rd Place', 5, null, null),
      g('F', 'Final', 5, null, null),
    ];
    const e = layoutBracket(esp, Z)!;
    expect(e.finalId).toBe('F');
    expect(e.thirdId).toBe('3RD');
    expect(e.unplaced).toEqual([]);
    expect(at(e, 'L-R1-3').x).toBe(0); // Round 1 game feeding Round 3 stays in the Round 1 column
    expect(at(e, 'L-R3-1').x).toBe(2 * STEP);
    expect(at(e, 'R-R1-1').side).toBe('right');
  });

  it('works when "winner goes to" has no slot (first open slot)', () => {
    const l2 = layoutBracket(
      [
        g('SF1', 'Semifinal', 1, 'F', null),
        g('SF2', 'Semifinal', 1, 'F', null),
        g('F', 'Final', 2, null, null),
      ],
      Z,
    )!;
    expect(at(l2, 'SF1').side).toBe('left');
    expect(at(l2, 'SF2').side).toBe('right');
  });

  it('returns null for games with no links (pools, single results entries)', () => {
    expect(
      layoutBracket([g('A1', 'Pool A', 1, null, null), g('A2', 'Pool A', 1, null, null)], Z),
    ).toBeNull();
    expect(layoutBracket([], Z)).toBeNull();
  });

  it('lists games outside the bracket instead of dropping them', () => {
    const l3 = layoutBracket([...basketball, g('X1', 'Exhibition', 1, null, null)], Z)!;
    expect(l3.unplaced).toEqual(['X1']);
  });

  it('survives a loop in bad data', () => {
    const loop = [
      g('A', 'R1', 1, 'B', 'A'),
      g('B', 'R2', 2, 'A', 'A'),
      g('C', 'R1', 1, 'D', 'A'),
      g('D', 'F', 2, null, null),
    ];
    expect(() => layoutBracket(loop, Z)).not.toThrow();
  });
});

describe('shortTeamNames', () => {
  it('drops the sport name every team shares', () => {
    const s = shortTeamNames([
      '1-23 IN Basketball',
      'MDC-PAC HHBN Basketball',
      '16 CAB Basketball',
    ]);
    expect(s('1-23 IN Basketball')).toBe('1-23 IN');
    expect(s('MDC-PAC HHBN Basketball')).toBe('MDC-PAC HHBN');
    expect(s(null)).toBeNull();
  });
  it('drops multi-word sport names', () => {
    const s = shortTeamNames(['2-3 IN Flag Football', '4 MDTF Flag Football']);
    expect(s('4 MDTF Flag Football')).toBe('4 MDTF');
  });
  it('keeps names when there is nothing shared', () => {
    const s = shortTeamNames(['Raptors', 'Lancers']);
    expect(s('Raptors')).toBe('Raptors');
  });
});

describe('box sizes', () => {
  it('counts the columns: 4 per side plus the final for Basketball', () => {
    expect(bracketColumns(basketball)).toBe(9);
  });

  it('uses full-size boxes when there is plenty of room', () => {
    expect(pickSizes(9, 1600)).toEqual({ z: ROOMY_SIZES, roomy: true });
  });

  it('shrinks boxes so the whole bracket fits on a computer screen', () => {
    const { z } = pickSizes(9, 1120); // the app's page width on a computer
    expect(9 * (z.boxW + z.gapX) - z.gapX).toBeLessThanOrEqual(1120);
  });

  it('uses the compact minimum on phones (the bracket then scrolls sideways)', () => {
    expect(pickSizes(9, 360)).toEqual({ z: COMPACT_SIZES, roomy: false });
  });

  it('falls back to full size before the width is known', () => {
    expect(pickSizes(9, 0).roomy).toBe(true);
  });
});
