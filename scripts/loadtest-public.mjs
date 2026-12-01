#!/usr/bin/env node
// WOTB: public-site load test. READ-ONLY: it never writes to the database.
//
// Simulates many people with the public site open on their phones, the way the app behaves:
//   * each viewer loads the home page data once, then checks the change feed every 24-36 s;
//   * every CHANGE_EVERY_SEC a result "goes Official" in a random sport, and each viewer that
//     is looking at that sport (or the home page) reloads it at its next check.
//
// Usage (Node 18+; the URL and anon key are the same public values the website uses):
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<anon key> \
//     VIEWERS=2000 DURATION_SEC=300 node scripts/loadtest-public.mjs
//
// Options (environment variables):
//   VIEWERS           simulated open phones            (default 200)
//   DURATION_SEC      how long to run                  (default 120)
//   RAMP_SEC          spread viewer start over         (default 30)
//   CHANGE_EVERY_SEC  a simulated result every N sec   (default 20)
//
// Every request is real traffic and counts toward the project's usage. Run it once you have
// upgraded the plan / database size for the event, and watch the Supabase dashboard while
// it runs. Start small (VIEWERS=200), then 1000, then 2000.

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_ANON_KEY || '';
const VIEWERS = Number(process.env.VIEWERS || 200);
const DURATION = Number(process.env.DURATION_SEC || 120) * 1000;
const RAMP = Number(process.env.RAMP_SEC || 30) * 1000;
const CHANGE_EVERY = Number(process.env.CHANGE_EVERY_SEC || 20) * 1000;

if (!URL_ || !KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_ANON_KEY (see the top of this file).');
  process.exit(1);
}

const stats = { requests: 0, errors: 0, bytes: 0, codes: {}, latencies: [], byTable: {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (base) => Math.round(base * (0.8 + Math.random() * 0.4));

async function get(table, query) {
  const t0 = performance.now();
  let status = 'network-error';
  try {
    const res = await fetch(`${URL_}/rest/v1/${table}?${query}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
    status = res.status;
    const body = await res.text();
    stats.bytes += body.length;
    if (!res.ok) throw new Error(String(res.status));
    return JSON.parse(body);
  } catch {
    stats.errors++;
    return null;
  } finally {
    stats.requests++;
    stats.codes[status] = (stats.codes[status] || 0) + 1;
    stats.byTable[table] = (stats.byTable[table] || 0) + 1;
    stats.latencies.push(performance.now() - t0);
  }
}

// What the public pages load (same queries as src/lib/api/public.ts).
const loadHome = () =>
  Promise.all([
    get('public_events', 'select=*&order=display_order'),
    get('public_overall_leaderboard', 'select=*&order=rank,unit'),
    get(
      'public_matches',
      'select=*&public_status=in.(scheduled,in_progress,delayed)&order=match_date.asc.nullslast,start_time.asc.nullslast,match_code&limit=8',
    ).then((m) =>
      m && m.length
        ? get('public_match_participants', `select=*&match_id=in.(${m.map((x) => x.id)})`)
        : null,
    ),
  ]);

async function loadSport(eventId) {
  const [matches] = await Promise.all([
    get('public_matches', `select=*&event_id=eq.${eventId}`),
    get('public_pool_standings', `select=*&event_id=eq.${eventId}&order=pool_name,pool_rank`),
    get('public_event_placements', `select=*&event_id=eq.${eventId}&order=final_place`),
  ]);
  const ids = (matches || []).map((m) => m.id);
  for (let i = 0; i < ids.length; i += 60) {
    await get('public_match_participants', `select=*&match_id=in.(${ids.slice(i, i + 60)})`);
  }
}

const checkFeed = (lastId) =>
  get('public_updates', `select=id,event_id,kind,created_at&id=gt.${lastId}&order=id&limit=200`);

// ---------------------------------------------------------------------------
const events = (await get('public_events', 'select=id,event_code&order=display_order')) || [];
if (!events.length) {
  console.error('Could not read public_events. Check the URL and anon key.');
  process.exit(1);
}
const start = Date.now();
const until = start + DURATION;
let changeCounter = 0; // simulated changes so far; each has a random sport
const changes = [];
const changer = setInterval(() => {
  changes.push(events[Math.floor(Math.random() * events.length)].id);
  changeCounter++;
}, CHANGE_EVERY);

async function viewer(n) {
  await sleep((RAMP * n) / VIEWERS);
  // About half look at the home page, half at a sport page.
  const sport = Math.random() < 0.5 ? null : events[n % events.length].id;
  if (sport)
    await Promise.all([get('public_events', 'select=*&order=display_order'), loadSport(sport)]);
  else await loadHome();
  await checkFeed(0);
  let seen = changeCounter;
  while (Date.now() < until) {
    const wait = jitter(30_000);
    if (Date.now() + wait >= until) break; // the run ends before this viewer's next check
    await sleep(wait);
    await checkFeed(Number.MAX_SAFE_INTEGER); // same cost as a real "nothing new" check
    const fresh = changes.slice(seen);
    seen = changeCounter;
    if (!fresh.length) continue;
    if (sport) {
      if (fresh.includes(sport)) await loadSport(sport);
    } else {
      await get(
        'public_matches',
        'select=*&public_status=in.(scheduled,in_progress,delayed)&order=match_date.asc.nullslast,start_time.asc.nullslast,match_code&limit=8',
      );
    }
  }
}

const progress = setInterval(() => {
  const s = Math.round((Date.now() - start) / 1000);
  console.log(`${s}s  requests ${stats.requests}  errors ${stats.errors}`);
}, 15_000);

console.log(
  `Simulating ${VIEWERS} viewers for ${DURATION / 1000}s (ramp ${RAMP / 1000}s, a result every ${CHANGE_EVERY / 1000}s)...`,
);
await Promise.all(Array.from({ length: VIEWERS }, (_, i) => viewer(i)));
clearInterval(changer);
clearInterval(progress);

const secs = (Date.now() - start) / 1000;
const lat = stats.latencies.sort((a, b) => a - b);
const pct = (p) =>
  Math.round(lat[Math.min(lat.length - 1, Math.floor((lat.length * p) / 100))] || 0);
console.log('\n=== Result ===');
console.log(`Viewers ${VIEWERS}, ${Math.round(secs)}s, simulated results ${changeCounter}`);
console.log(
  `Requests ${stats.requests} (${(stats.requests / secs).toFixed(1)}/s), errors ${stats.errors}`,
);
console.log(`Status codes ${JSON.stringify(stats.codes)}`);
console.log(`Latency ms: median ${pct(50)}, 95% ${pct(95)}, 99% ${pct(99)}, max ${pct(100)}`);
console.log(`Data received ${(stats.bytes / 1e6).toFixed(1)} MB`);
console.log(`By table ${JSON.stringify(stats.byTable)}`);
console.log(
  stats.errors === 0 && pct(95) < 1000
    ? 'Looks healthy: no errors and 95% of requests under 1 second.'
    : 'Check the Supabase dashboard: errors or slow requests (95% over 1 second) appeared.',
);
