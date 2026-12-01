import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BracketBoard } from '../BracketBoard';
import type { PublicMatch, PublicMatchParticipant } from '../../lib/types';

const m = (
  code: string,
  round: string,
  order: number,
  next: string | null,
  slot: string | null,
  extra: Partial<PublicMatch> = {},
): PublicMatch => ({
  id: code,
  event_id: 'e-bsk',
  event_code: 'BSK',
  stage_id: 's1',
  stage_name: 'Championship Bracket',
  stage_order: 1,
  stage_type: 'elimination',
  pool_id: null,
  pool_name: null,
  match_code: `BSK-${code}`,
  round_name: round,
  round_order: order,
  match_number: Number(code.replace(/\D/g, '')),
  match_date: '2026-12-07',
  start_time: '09:00:00',
  venue_area: 'Court 1',
  match_type: 'head_to_head',
  public_status: 'scheduled',
  is_official: false,
  next_winner_match_id: next,
  next_winner_match_code: next ? `BSK-${next}` : null,
  next_winner_slot: slot,
  next_loser_match_id: null,
  next_loser_match_code: null,
  next_loser_slot: null,
  ...extra,
});
const p = (
  id: string,
  match_id: string,
  slot: string,
  unit: string,
  extra: Partial<PublicMatchParticipant> = {},
): PublicMatchParticipant => ({
  id,
  match_id,
  slot,
  participant_id: `p-${unit}`,
  team_name: `${unit} Basketball`,
  unit,
  seed: null,
  source_type: 'seed',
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

const loser = { next_loser_match_id: 'G7', next_loser_match_code: 'BSK-G7' };
const matches = [
  m('G1', 'Opening Round', 1, 'G3', 'B', { public_status: 'official', is_official: true }),
  m('G2', 'Opening Round', 1, 'G4', 'A'),
  m('G3', 'Play-in', 2, 'G5', 'A'),
  m('G4', 'Play-in', 2, 'G6', 'A'),
  m('G5', 'Semifinal', 3, 'G8', 'A', { ...loser, next_loser_slot: 'A' }),
  m('G6', 'Semifinal', 3, 'G8', 'B', { ...loser, next_loser_slot: 'B' }),
  m('G7', '3rd Place', 4, null, null),
  m('G8', 'Final', 4, null, null),
];
const participants = [
  p('a', 'G1', 'A', '1-23 IN', { score: 41, is_winner: true }),
  p('b', 'G1', 'B', '2-3 IN', { score: 38, is_winner: false }),
  p('c', 'G3', 'A', '16 CAB'),
  p('d', 'G3', 'B', '1-23 IN', { source_type: 'winner_of_match', source_match_code: 'BSK-G1' }),
  p('e', 'G2', 'A', '1-17 IN'),
  p('f', 'G2', 'B', '4-23 IN'),
];

beforeEach(() => localStorage.clear());

describe('BracketBoard bracket view', () => {
  it('draws the bracket with short team names, scores and placeholders', () => {
    render(<BracketBoard matches={matches} participants={participants} />);
    expect(screen.getByRole('radio', { name: 'Bracket' })).toHaveAttribute('aria-checked', 'true');
    const bracket = screen.getByRole('group', { name: 'Bracket' });
    const g1 = within(bracket).getByRole('button', { name: /^BSK-G1: 1-23 IN vs 2-3 IN\. FINAL/ });
    expect(within(g1).getByText('41')).toBeInTheDocument();
    expect(within(g1).getByText('FINAL')).toBeInTheDocument();
    within(bracket).getByRole('button', { name: /^BSK-G3: 16 CAB vs 1-23 IN/ });
    // Empty slots say where the team comes from
    within(bracket).getByRole('button', { name: /^BSK-G8: Winner G5 vs Winner G6/ });
    within(bracket).getByRole('button', { name: /^BSK-G7: Loser G5 vs Loser G6/ });
    expect(within(bracket).getByText('★ Championship')).toBeInTheDocument();
    expect(within(bracket).getByText('3rd Place')).toBeInTheDocument();
  });

  it('opens the game details when a game is tapped, and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<BracketBoard matches={matches} participants={participants} />);
    await user.click(screen.getByRole('button', { name: /^BSK-G1:/ }));
    const dialog = screen.getByRole('dialog', { name: 'Match BSK-G1' });
    expect(within(dialog).getByText(/1-23 IN Basketball/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('switches to the list and remembers the choice', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<BracketBoard matches={matches} participants={participants} />);
    await user.click(screen.getByRole('radio', { name: 'List' }));
    expect(screen.queryByRole('group', { name: 'Bracket' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Opening Round' })).toBeInTheDocument();
    unmount();
    render(<BracketBoard matches={matches} participants={participants} />);
    expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true');
  });

  it('labels a consolation flight by its own rounds, not "Championship"', () => {
    const c = (
      code: string,
      round: string,
      order: number,
      next: string | null,
      slot: string | null,
      extra: Partial<PublicMatch> = {},
    ) =>
      m(code, round, order, next, slot, {
        stage_id: 's2',
        stage_name: 'Consolation',
        stage_type: 'consolation',
        ...extra,
      });
    const toSeventh = { next_loser_match_id: 'L7', next_loser_match_code: 'BSK-L7' };
    render(
      <BracketBoard
        matches={[
          c('L1', 'Consolation Round 1', 1, 'L5', 'A'),
          c('L2', 'Consolation Round 1', 1, 'L5', 'B'),
          c('L3', 'Consolation Round 1', 1, 'L6', 'A'),
          c('L4', 'Consolation Round 1', 1, 'L6', 'B'),
          c('L5', 'Consolation Semifinal', 2, 'L8', 'A', { ...toSeventh, next_loser_slot: 'A' }),
          c('L6', 'Consolation Semifinal', 2, 'L8', 'B', { ...toSeventh, next_loser_slot: 'B' }),
          c('L7', '7th Place', 3, null, null),
          c('L8', '5th Place', 3, null, null),
        ]}
        participants={[]}
      />,
    );
    const bracket = screen.getByRole('group', { name: 'Bracket' });
    expect(within(bracket).getByText('★ 5th Place')).toBeInTheDocument();
    expect(within(bracket).getByText('7th Place')).toBeInTheDocument();
    expect(within(bracket).queryByText(/Championship/)).not.toBeInTheDocument();
  });

  it('keeps pools as a list with no switch', () => {
    const pool = [
      m('A1', 'Pool A', 1, null, null, { stage_type: 'pool', stage_name: 'Pool Play' }),
      m('A2', 'Pool A', 1, null, null, { stage_type: 'pool', stage_name: 'Pool Play' }),
    ];
    render(<BracketBoard matches={pool} participants={[]} />);
    expect(screen.queryByRole('radio', { name: 'Bracket' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pool A' })).toBeInTheDocument();
  });
});
