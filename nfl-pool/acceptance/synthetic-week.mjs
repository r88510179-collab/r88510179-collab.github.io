// Synthetic Pool Center data for the browser acceptance scripts (gameday-accuracy, field, live-field, mobile-load-compare): one
// published week of 14 games, four tracked entries and a field of stored entries (seeded, so every run sees the same week), the
// score feed in several states, and a function that serves a checkout of the app at the production origin through request
// interception with those answers. Nothing is read from the network and nothing private is used: Neon (the anonymous token and
// the Data API), the score feed and the team logos are all answered here.
import {readFileSync, existsSync, statSync} from 'node:fs';
import {extname, join} from 'node:path';

export const ORIGIN = 'https://r88510179-collab.github.io';
export const WEEK = 13;
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json'};
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const MATCHUPS = [['DEN', 'KC'], ['BUF', 'MIA'], ['SEA', 'SF'], ['LAR', 'ARI'], ['DAL', 'PHI'], ['GB', 'CHI'], ['DET', 'MIN'], ['ATL', 'NO'], ['TB', 'CAR'], ['NYJ', 'NE'], ['NYG', 'WAS'], ['LAC', 'LV'], ['HOU', 'IND'], ['JAX', 'TEN']];

const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export function weekConfig(field = 600) {
  const rand = rng(20261201), pick = g => (rand() < 0.5 ? 2 * g + 1 : 2 * g + 2), picks = () => MATCHUPS.map((_, g) => pick(g));
  return {schemaVersion: 1, season: 2026, week: WEEK, tiebreakGameIndex: 13, fullFieldReady: true, competitionSize: field + 4, fullFieldEntryCount: field,
    games: MATCHUPS.map(([away, home], g) => ({away, home, awayNumber: 2 * g + 1, homeNumber: 2 * g + 2, date: '2026-12-06'})),
    participants: ['D.C.', 'JC', 'DJS', 'Thaddeus'].map((displayName, i) => ({id: ['dc', 'jc', 'djs', 'th'][i], displayName, pickNumbers: picks(), tiebreak: 38 + i * 3})),
    fieldEntries: Array.from({length: field}, (_, i) => ({id: `field-${String(i + 1).padStart(4, '0')}`, pickNumbers: picks(), tiebreak: 30 + Math.floor(rand() * 30)}))};
}

export const event = (g, type, away, home) => ({id: `4014${String(g).padStart(5, '0')}`, season: {year: 2026, type: 2}, week: {number: WEEK}, date: g < 8 ? '2026-12-06T18:00Z' : '2026-12-07T01:20Z',
  status: {type}, competitions: [{competitors: [{homeAway: 'away', team: {abbreviation: MATCHUPS[g][0]}, score: String(away)}, {homeAway: 'home', team: {abbreviation: MATCHUPS[g][1]}, score: String(home)}]}]});
export const T = {pre: {name: 'STATUS_SCHEDULED', state: 'pre', completed: false, shortDetail: '12/6 - 1:00 PM EST', detail: 'Sun, December 6th at 1:00 PM EST'},
  live: {name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, shortDetail: '3rd 7:41', detail: '3rd Quarter'},
  suspended: {name: 'STATUS_SUSPENDED', state: 'in', completed: false, shortDetail: 'Suspended', detail: 'Suspended'},
  postponed: {name: 'STATUS_POSTPONED', state: 'pre', completed: false, shortDetail: 'Postponed', detail: 'Postponed'},
  canceled: {name: 'STATUS_CANCELED', state: 'post', completed: false, shortDetail: 'Canceled', detail: 'Canceled'},
  final: {name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: 'Final', detail: 'Final'}};
const finals = n => g => g < n && event(g, T.final, 24 - g, 17 + g);
// The score feed in each state of a week: nothing started; some games final and none being played; five finals with one game
// being played, one suspended, one postponed and six to come (every state at once); the same week with one live game reported
// twice (a feed fault the page cannot verify); every game final.
export const FEEDS = {
  pre: () => MATCHUPS.map((_, g) => event(g, T.pre, 0, 0)),
  between: () => MATCHUPS.map((_, g) => finals(5)(g) || event(g, T.pre, 0, 0)),
  live: () => MATCHUPS.map((_, g) => finals(5)(g) || (g === 5 ? event(g, T.live, 14, 10) : g === 6 ? event(g, T.suspended, 7, 13) : g === 7 ? event(g, T.postponed, 0, 0) : event(g, T.pre, 0, 0))),
  duplicate: () => { const events = FEEDS.live().map((e, g) => g === 6 ? event(g, T.live, 7, 13) : e); return [...events, events[6]]; },
  final: () => MATCHUPS.map((_, g) => event(g, T.final, 24 - g, 17 + g))
};
const rows = {
  nfl_contests: [{contest_id: 'pool-center-2026-pickem', season: 2026, contest_type: 'pickem', display_name: "Pool Center 2026 Pick'em", starts_at: '2026-09-01T00:00:00+00:00', created_at: '2026-10-08T12:00:00+00:00'}],
  nfl_contest_policies: [{contest_id: 'pool-center-2026-pickem', contest_type: 'pickem', revision: 1, effective_week: 1, halted_game_policy: 'void', public_note: 'Approved policy for this contest.', created_at: '2026-10-08T12:00:00+00:00'}],
  nfl_incident_rulings: []
};
const published = [WEEK - 1, WEEK].map(week => ({season: 2026, week, status: 'locked', revision: 1, published_at: `2026-11-${week + 12}T14:00:00+00:00`}));

// What Neon, the score feed and the logos answer to an address: {status, body, type}, or null for an address that is not theirs.
// The browser scripts serve it through serveSite; the same week is read in Node by acceptance-reads.test.mjs, with no browser.
export function answerTo(address, {events, config, rulings = null}) {
  const url = new URL(address), json = body => ({status: 200, body, type: 'application/json'}), down = {status: 503, body: '', type: 'text/plain'};
  if (url.hostname.includes('neonauth')) return json({token: `x.${Buffer.from(JSON.stringify({exp: Math.floor(Date.now() / 1000) + 3600})).toString('base64url')}.y`});
  if (url.hostname.includes('apirest')) {
    const table = url.pathname.split('/').pop();
    if (table === 'nfl_pool_weeks') {
      const select = url.searchParams.get('select') || '', week = Number((url.searchParams.get('week') || '').replace('eq.', ''));
      const found = week ? published.filter(w => w.week === week) : published;
      return json(found.map(w => select.includes('config') ? {...w, config} : w));
    }
    const recorded = table === 'nfl_incident_rulings' && rulings ? rulings() : rows[table] || [];
    return recorded ? json(recorded) : down;
  }
  if (url.hostname.includes('nflscores2') || url.hostname.includes('espn.com')) {
    const now = events();
    return now ? json({fetchedAt: new Date().toISOString(), events: now}) : down;
  }
  if (url.hostname.includes('espncdn.com')) return {status: 200, body: PIXEL, type: 'image/png'};
  return null;
}

// Serves the app of a checkout (root holds nfl-pool/) at the production origin and answers everything else the page asks for.
//   feed: a key of FEEDS, or a function returning the events (read on every request, so a test can change the week; null: the feed fails)
//   config: the published week, when it is not weekConfig(field)    rulings: a function returning the incident rulings recorded (null: they cannot be read)
//   delay: optional async (bytes) => void, awaited before each answer (a modelled link)    stats: optional counters {requests, bytes, appBytes}
export async function serveSite(context, {root, feed = 'pre', field = 600, config = weekConfig(field), rulings = null, delay = null, stats = null}) {
  const events = typeof feed === 'function' ? feed : FEEDS[feed];
  if (!events) throw new Error(`no such feed: ${feed}`);
  const answer = async (route, body, type, app = false) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    if (stats) { stats.requests++; stats.bytes += buf.length; if (app) stats.appBytes += buf.length; }
    if (delay) await delay(buf.length);
    return route.fulfill({status: 200, contentType: type, body: buf, headers: {'Cache-Control': 'no-cache'}});
  };
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN && url.pathname.startsWith('/nfl-pool/')) {
      let rel = decodeURIComponent(url.pathname.slice('/nfl-pool/'.length)) || 'index.html';
      if (rel.endsWith('/')) rel += 'index.html';
      const file = join(root, 'nfl-pool', rel);
      if (!file.startsWith(join(root, 'nfl-pool')) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({status: 404, body: 'not found'});
      return answer(route, readFileSync(file), TYPES[extname(file)] || 'application/octet-stream', true);
    }
    const found = answerTo(url.href, {events, config, rulings});
    if (found) return found.status === 200 ? answer(route, found.body, found.type) : route.fulfill({status: found.status, body: found.body});
    return route.abort();
  });
}
