/** Bracket slots that take their team from the pool standings (migration 15). */

export interface PoolSourced {
  source_pool_id?: string | null;
  source_stage_id?: string | null;
  source_rank?: number | null;
}

/**
 * Where a pool-linked slot's team comes from: "Pool A winner", "Pool A #2" or "#3 seed".
 * Null for slots not linked to pool standings.
 */
export function poolSourceLabel(
  s: PoolSourced,
  poolName: (poolId: string) => string | undefined,
): string | null {
  if (!s.source_rank) return null;
  if (s.source_pool_id) {
    const name = poolName(s.source_pool_id) ?? '?';
    return s.source_rank === 1 ? `Pool ${name} winner` : `Pool ${name} #${s.source_rank}`;
  }
  if (s.source_stage_id) return `#${s.source_rank} seed`;
  return null;
}

/** Parse the Match Setup "From pool standings" choice: "pool:<id>" or "stage:<id>". */
export function parsePoolLink(
  link: string | undefined,
): { source_pool_id: string | null; source_stage_id: string | null } | null {
  const m = /^(pool|stage):(.+)$/.exec(link ?? '');
  if (!m) return null;
  return m[1] === 'pool'
    ? { source_pool_id: m[2], source_stage_id: null }
    : { source_pool_id: null, source_stage_id: m[2] };
}
