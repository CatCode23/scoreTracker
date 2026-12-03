import { describe, expect, it } from 'vitest';
import { parsePoolLink, poolSourceLabel } from '../poolSource';

const name = (id: string) => ({ p1: 'A', p2: 'B' })[id];

describe('poolSourceLabel', () => {
  it('names pool winners and other ranks', () => {
    expect(poolSourceLabel({ source_pool_id: 'p1', source_rank: 1 }, name)).toBe('Pool A winner');
    expect(poolSourceLabel({ source_pool_id: 'p2', source_rank: 2 }, name)).toBe('Pool B #2');
  });
  it('names overall seeds', () => {
    expect(poolSourceLabel({ source_stage_id: 's1', source_rank: 3 }, name)).toBe('#3 seed');
  });
  it('is null for slots not linked to pools', () => {
    expect(poolSourceLabel({}, name)).toBeNull();
    expect(poolSourceLabel({ source_pool_id: 'p1', source_rank: null }, name)).toBeNull();
  });
});

describe('parsePoolLink', () => {
  it('reads pool and stage choices', () => {
    expect(parsePoolLink('pool:x')).toEqual({ source_pool_id: 'x', source_stage_id: null });
    expect(parsePoolLink('stage:y')).toEqual({ source_pool_id: null, source_stage_id: 'y' });
  });
  it('is null when no pool is chosen', () => {
    expect(parsePoolLink('')).toBeNull();
    expect(parsePoolLink(undefined)).toBeNull();
  });
});
