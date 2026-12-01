import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase, isConfigured } from './supabase';

const EVENT_DAY = new Set([
  'matches',
  'match-participants',
  'results',
  'pending-approvals',
  'corrections',
  'placements',
  'adjustments',
  'pools',
  'pool-assignments',
]);

/**
 * Operations live updates (RLS-filtered by Supabase Realtime). Only signed-in staff open
 * this connection; public pages use usePublicSync instead.
 */
export function useOpsRealtime(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!isConfigured || !enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Reload only event-day data; reference lists (units, teams, users, settings...) change
    // through this phone's own edits, which refresh them already.
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void qc.invalidateQueries({
          predicate: (q) => q.queryKey[0] === 'ops' && EVENT_DAY.has(String(q.queryKey[1])),
        });
        void qc.invalidateQueries({ queryKey: ['public'] });
      }, 500);
    };
    const channel = supabase
      .channel('ops-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_results' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'corrections' }, refresh)
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [qc, enabled]);
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
