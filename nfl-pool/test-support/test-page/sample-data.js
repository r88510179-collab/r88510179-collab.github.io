// Sample data for the test page of Pool Center's new look. The app's own scripts run unchanged; this file loads before them and answers
// every read they make (the published weeks, the rules, the scores) from a made-up season. Nothing is sent anywhere.
// All names and picks are made up, except the four labels the app itself needs for the tracked group.
(() => {
  'use strict';
  const SEASON = 2026, WEEK = 13, FIELD = 260, STATES = ['pre', 'sunday', 'final', 'live', 'auto', 'blind'];
  // The chosen moment and view outlast a reload: in the browser's storage, and in the frame's own name where storage is closed.
  const named = () => { try { const saved = JSON.parse(window.name); return saved && typeof saved === 'object' ? saved : {}; } catch { return {}; } };
  const keep = {
    get: k => { try { const saved = sessionStorage.getItem('sample.' + k); if (saved) return saved; } catch {} return named()[k] ?? null; },
    set: (k, v) => { try { sessionStorage.setItem('sample.' + k, v); } catch {} try { window.name = JSON.stringify({...named(), [k]: v}); } catch {} }
  };
  const tell = message => { try { parent.postMessage({sample: message}, '*'); } catch {} };

  // ---- the made-up season: 13 weeks of 14 games, the same on every visit ----
  const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const TEAMS = 'ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LV LAC LAR MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS'.split(' ');
  const LAST = 'DEN KC BUF MIA SEA SF LAR ARI DAL PHI GB CHI DET MIN ATL NO TB CAR NYJ NE NYG WAS LAC LV HOU IND JAX TEN'.split(' ');
  const pairs = list => list.reduce((out, team, i) => (i % 2 ? out.at(-1).push(team) : out.push([team]), out), []);
  const KICK = [[-3, '20:15'], ...Array(7).fill([0, '13:00']), [0, '16:05'], [0, '16:25'], [0, '16:25'], [0, '20:20'], [1, '19:15'], [1, '20:15']];
  const POINTS = [10, 13, 16, 17, 20, 23, 24, 27, 30, 31, 34];
  const seasonWeeks = {};
  function madeWeek(week) {
    if (seasonWeeks[week]) return seasonWeeks[week];
    const roll = random(9100 + week), sunday = Date.UTC(SEASON, 8, 13 + 7 * (week - 1)), teams = [...TEAMS];
    for (let i = teams.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [teams[i], teams[j]] = [teams[j], teams[i]]; }
    const games = pairs(week === WEEK ? LAST : teams.slice(0, 28)).map(([away, home], g) => {
      const day = new Date(sunday + KICK[g][0] * 864e5).toISOString().slice(0, 10), offset = day < '2026-11-01' ? '-04:00' : '-05:00';
      const a = POINTS[Math.floor(roll() * POINTS.length)]; let h = POINTS[Math.floor(roll() * POINTS.length)]; if (h === a) h += 3;
      return {away, home, day, kickoff: new Date(`${day}T${KICK[g][1]}:00${offset}`).toISOString().replace(':00.000Z', 'Z'), score: [a, h]};
    });
    if (week === WEEK) { games[12].score = [27, 31]; games[13].score = [24, 27]; }
    return seasonWeeks[week] = {week, games, winners: games.map(g => g.score[0] > g.score[1] ? 'away' : 'home')};
  }
  const flip = side => side === 'away' ? 'home' : 'away';
  // right: how many of the first `from` games the entry has right; tail: its picks in the games after them.
  function picksWith(roll, winners, right, tail) {
    const from = winners.length - tail.length, order = Array.from({length: from}, (_, g) => [roll(), g]).sort((a, b) => a[0] - b[0]).map(x => x[1]), hit = new Set(order.slice(0, right));
    return [...winners.slice(0, from).map((side, g) => hit.has(g) ? side : flip(side)), ...tail];
  }
  const GROUP = [['dc', 'D.C.'], ['jc', 'JC'], ['djs', 'DJS'], ['thaddeus', 'Thaddeus']];
  const configs = {};
  function config(week) {
    if (configs[week]) return configs[week];
    const {games, winners} = madeWeek(week), roll = random(4200 + week), side = p => roll() < p ? 'away' : 'home', open = week === WEEK ? 2 : 0, from = 14 - open;
    const number = (g, s) => 2 * g + (s === 'away' ? 1 : 2), guess = () => 34 + Math.floor(roll() * 26);
    const usual = (low, high) => low + Math.floor((roll() + roll()) / 2 * (high - low + 1));
    const entry = (right, tail, tiebreak) => ({pickNumbers: picksWith(roll, winners, right, tail).map((s, g) => number(g, s)), tiebreak});
    const any = (low, high) => entry(usual(low, high), open ? [side(.52), side(.47)] : [], guess());
    const participants = GROUP.map(([id, displayName]) => ({id, displayName, ...any(6, from - 2)}));
    const fieldEntries = Array.from({length: FIELD}, (_, i) => ({id: 'field-' + String(i + 1).padStart(4, '0'), ...any(3, from - 2)}));
    if (open) {
      // While HOU and TEN lead, two entries of the field are in front; when IND and JAX go ahead, DJS and D.C. are.
      Object.assign(fieldEntries[146], entry(11, ['away', 'home'], 47)); Object.assign(fieldEntries[31], entry(11, ['away', 'home'], 60));
      Object.assign(participants[2], entry(11, ['home', 'away'], 45)); Object.assign(participants[0], entry(11, ['home', 'away'], 66));
      Object.assign(participants[1], entry(9, ['away', 'away'], 51)); Object.assign(participants[3], entry(8, ['home', 'home'], 41));
      for (const i of [88, 203]) Object.assign(fieldEntries[i], {pickNumbers: Array(14).fill(0), tiebreak: null});
    }
    // The last week's sheet was corrected once, as an organizer does it: two picks of one numbered entry and its tiebreak guess.
    const now = fieldEntries[111], was = now.pickNumbers.map((n, g) => g === 4 || g === 13 ? (n === number(g, 'away') ? number(g, 'home') : number(g, 'away')) : n);
    const corrected = open ? {organizerCorrections: [{entryId: now.id, sourceType: 'sample', noticeSubject: 'sample', sourceWeek: week, priorRevision: 1, priorPickNumbers: was, correctedPickNumbers: now.pickNumbers.slice(),
      priorTiebreak: now.tiebreak - 3, correctedTiebreak: now.tiebreak, recordedAt: '2026-12-03T14:40:00.000Z'}]} : {};
    // Week 1 was published with the four alone, as the real one was: their picks and guesses, and no one else's.
    const field = week === 1 ? {} : {fullFieldReady: true, fullFieldValidationVersion: 3, competitionSize: FIELD + 4, fullFieldEntryCount: FIELD, fieldEntries};
    return configs[week] = {...corrected, schemaVersion: 1, season: SEASON, week, tiebreakGameIndex: 13, ...field,
      games: games.map((g, i) => ({away: g.away, home: g.home, awayNumber: number(i, 'away'), homeNumber: number(i, 'home'), date: g.day})), participants};
  }

  // ---- the scores of the last week: before kickoff, two games being played (also with no rulings to read), or all final ----
  // One play a step, as in a real game: one score changes, both clocks run on. The last two teams of the slate are the
  // tiebreak game. After the last play the page starts the two games again.
  const STEPS = [
    ['3rd', '9:12', 14, 10, '3rd', '9:12', 20, 24], ['3rd', '6:48', 14, 17, '3rd', '7:30', 20, 24], ['3rd', '5:20', 14, 17, '3rd', '4:05', 27, 24],
    ['3rd', '1:11', 21, 17, '3rd', '2:19', 27, 24], ['4th', '13:40', 21, 17, '4th', '12:52', 27, 31], ['4th', '10:26', 21, 20, '4th', '11:03', 27, 31],
    ['4th', '8:15', 21, 20, '4th', '7:31', 34, 31], ['4th', '5:02', 21, 27, '4th', '5:40', 34, 31], ['4th', '3:18', 28, 27, '4th', '3:44', 34, 31],
    ['4th', '2:00', 28, 27, '4th', '1:05', 34, 38], ['4th', '0:21', 28, 30, '4th', '0:48', 34, 38], ['4th', '0:08', 28, 30, '4th', '0:03', 41, 38]];
  // Sunday afternoon: Thursday's game is over, seven games are being played and six are still to come. Each play is one score:
  // which game, whose (0 away, 1 home) and how many points. Every clock runs on 45 seconds with each.
  const SUNDAY = [[3, 250, 13, 17], [2, 120, 10, 7], [3, 570, 14, 21], [3, 115, 20, 13], [2, 38, 6, 10], [3, 404, 17, 17], [3, 680, 24, 10]];
  const PLAYS = [[0, 0, 7], [5, 1, 7], [4, 0, 7], [2, 0, 7], [1, 1, 7], [3, 1, 7], [2, 0, 3], [4, 1, 7], [6, 1, 7], [3, 1, 3], [1, 0, 7], [0, 1, 7], [6, 1, 7], [5, 0, 7], [0, 0, 7], [6, 0, 3]];
  const sundayGame = n => {
    const [quarter, left, ...points] = SUNDAY[n], on = (4 - quarter) * 900 + left - step * 45, clock = `${Math.floor(on % 900 / 60)}:${String(on % 900 % 60).padStart(2, '0')}`;
    for (const [game, side, more] of PLAYS.slice(0, step)) if (game === n) points[side] += more;
    return [['4th', '3rd', '2nd'][Math.floor(on / 900)], clock, ...points];
  };
  let state = STATES.includes(keep.get('moment')) ? keep.get('moment') : 'auto', step = 0, stepped = Date.now();
  const moving = () => state === 'auto' || state === 'sunday';
  const FINAL = {name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: 'Final', detail: 'Final'};
  function events(week) {
    return madeWeek(week).games.map((g, i) => {
      let type = FINAL, score = g.score;
      const current = week === WEEK, sunday = current && state === 'sunday', playing = current && i > 11 && ['live', 'auto', 'blind'].includes(state);
      if (week > WEEK || current && state === 'pre' || sunday && i > 7) {
        const when = new Date(g.kickoff).toLocaleString('en-US', {timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit'});
        type = {name: 'STATUS_SCHEDULED', state: 'pre', completed: false, shortDetail: when.replace(',', ' -') + ' ET', detail: when + ' ET'}; score = [0, 0];
      } else if (sunday && i > 0) {
        const P = sundayGame(i - 1);
        type = {name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, shortDetail: `${P[0]} ${P[1]}`, detail: `${P[1]} - ${P[0]} Quarter`}; score = [P[2], P[3]];
      } else if (playing) {
        const [quarter, clock, ...score2] = STEPS[step].slice((i - 12) * 4, (i - 11) * 4); score = score2;
        type = {name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, shortDetail: `${quarter} ${clock}`, detail: `${clock} - ${quarter} Quarter`};
      }
      return {id: `9${String(week).padStart(2, '0')}${String(i).padStart(4, '0')}`, season: {year: SEASON, type: 2}, week: {number: week}, date: g.kickoff, status: {type},
        competitions: [{competitors: ['away', 'home'].map((homeAway, k) => ({homeAway, team: {abbreviation: g[homeAway]}, score: String(score[k])}))}]};
    });
  }

  // ---- the Survivor archive: weeks 6 to 9; everyone is out once a team they picked loses ----
  const survivors = {};
  function survivor(week) {
    if (survivors[week]) return survivors[week];
    const run = (seed, outIn) => {
      const roll = random(seed), used = new Set(), picks = [];
      for (let w = 1; w <= week; w++) {
        if (picks.length && picks.at(-1) === null || outIn < w) { picks.push(null); continue; }
        const {games, winners} = madeWeek(w), lose = outIn === w || outIn === undefined && roll() < .24;
        const choice = games.map((g, i) => g[lose ? flip(winners[i]) : winners[i]]).filter(team => !used.has(team));
        const team = choice[Math.floor(roll() * choice.length)] ?? null; used.add(team); picks.push(team);
        if (lose) outIn = w;
      }
      return picks;
    };
    const trackedEntries = [['dc', 'D.C.', 5], ['djs', 'DJS', 9], ['thaddeus', 'Thaddeus', 7]].map(([id, displayName, out], i) => ({id, displayName, picks: run(700 + i, out)}));
    const fieldEntries = Array.from({length: 120}, (_, i) => ({id: 'field-' + String(i + 1).padStart(4, '0'), picks: run(8000 + i)}));
    return survivors[week] = {schemaVersion: 1, season: SEASON, week, competitionSize: 123, currentWeekEntryCount: [...trackedEntries, ...fieldEntries].filter(e => e.picks[week - 1]).length, trackedEntries, fieldEntries};
  }

  // ---- the answers ----
  const row = (week, make) => ({season: SEASON, week, status: 'locked', revision: week === WEEK && make !== survivor ? 2 : 1, published_at: new Date(Date.UTC(SEASON, 8, 10 + 7 * (week - 1), 14, week === WEEK ? 41 : 0)).toISOString(), ...(make ? {config: make(week)} : {})});
  const contest = type => ({contest_id: `pool-center-${SEASON}-${type}`, season: SEASON, contest_type: type, display_name: `Sample ${type === 'pickem' ? "Pick'em" : 'Survivor'}`, starts_at: '2026-09-01T00:00:00+00:00', created_at: '2026-09-01T00:00:00+00:00'});
  const policy = type => ({contest_id: `pool-center-${SEASON}-${type}`, contest_type: type, revision: 1, effective_week: 1, halted_game_policy: type === 'pickem' ? 'void' : 'advance_team_used', public_note: 'Sample policy for this test page.', created_at: '2026-09-01T00:00:00+00:00'});
  function table(url) {
    const name = url.pathname.split('/').pop(), ask = key => (url.searchParams.get(key) || '').replace(/^eq\./, ''), type = ask('contest_id').split('-').pop();
    if (name === 'nfl_pool_weeks' || name === 'nfl_survivor_weeks') {
      const pool = name === 'nfl_pool_weeks', weeks = pool ? Array.from({length: WEEK}, (_, i) => i + 1) : [6, 7, 8, 9], full = /config/.test(ask('select'));
      return weeks.filter(w => !ask('week') || w === Number(ask('week'))).map(w => row(w, full && (pool ? config : survivor)));
    }
    if (type !== 'pickem' && type !== 'survivor') return [];
    return name === 'nfl_contests' ? [contest(type)] : name === 'nfl_contest_policies' ? [policy(type)] : [];
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const answer = async (body, ms) => { await wait(ms); return new Response(JSON.stringify(body), {status: 200, headers: {'Content-Type': 'application/json'}}); };
  const token = () => `sample.${btoa(JSON.stringify({exp: Math.floor(Date.now() / 1000) + 86400})).replace(/=+$/, '')}.sample`;
  const own = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin === location.origin || url.protocol === 'data:' || url.protocol === 'blob:') return own(input, init);
    if (url.hostname.includes('neonauth')) return answer({token: token()}, 60);
    // Two games being played while the pool's rulings cannot be read.
    if (state === 'blind' && url.pathname.endsWith('/nfl_incident_rulings')) return wait(150).then(() => new Response('', {status: 503}));
    if (url.hostname.includes('apirest')) return answer(table(url), 150);
    if (url.hostname.includes('nflscores2') || url.hostname === 'site.api.espn.com') {
      const week = Number(url.searchParams.get('week'));
      // By itself: one play about every 40 seconds, on the first check the app makes after 32, so that the field gets round
      // to everybody in between. The first comes sooner.
      if (week === WEEK && moving() && Date.now() - stepped > 32000 - (step ? 0 : 14000)) advance();
      return answer({fetchedAt: new Date().toISOString(), season: {year: SEASON, type: 2}, week: {number: week}, events: events(week)}, 250);
    }
    return Promise.reject(new TypeError('This test page has no network.'));
  };

  // ---- what a test page can't do: alerts, Admin, installing, sharing to other apps ----
  const define = (target, name, value) => { try { Object.defineProperty(target, name, {value, configurable: true}); } catch {} };
  define(navigator, 'serviceWorker', {register: () => new Promise(() => {}), ready: new Promise(() => {}), addEventListener() {}, removeEventListener() {}, controller: null, getRegistration: async () => undefined});
  define(navigator, 'share', undefined); define(navigator, 'canShare', undefined);
  for (const name of ['pushState', 'replaceState']) { const real = history[name].bind(history); history[name] = (...args) => { try { real(...args); } catch {} }; }
  if (keep.get('address') && !location.search) history.replaceState(null, '', keep.get('address'));
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]'); if (!link) return;
    if (link.hasAttribute('download')) { event.preventDefault(); fetch(link.href).then(r => r.blob()).then(blob => parent.postMessage({sample: 'save', name: link.download, blob}, '*'), () => {}); return; }
    const url = new URL(link.href, location.href);
    if (/\/admin\/$/.test(url.pathname)) { event.preventDefault(); tell('admin'); return; }
    // A link that names the app's folder opens a week: here the page starts again on that address. The app handles its own view links.
    if (!link.dataset.viewTarget && url.origin === location.origin && url.pathname.endsWith('/') && url.search) { event.preventDefault(); keep.set('address', url.search); tell('again'); }
  }, true);
  // Team logos come from another site, which a test page can't reach: the app then shows the team's letters.
  addEventListener('error', event => {
    const node = event.target;
    if (node?.tagName === 'IMG') { if (/espncdn/.test(node.src)) node.hidden = true; return; }
    parent.postMessage({sample: 'problem', text: node?.src || node?.href || event.message || 'unknown'}, '*');
  }, true);
  addEventListener('unhandledrejection', event => parent.postMessage({sample: 'problem', text: String(event.reason?.message ?? event.reason)}, '*'));

  // ---- the two controls above the app ----
  function refresh(tries = 40) {
    const button = document.getElementById('refresh');
    if (button && !button.disabled) button.click(); else if (tries) setTimeout(() => refresh(tries - 1), 100);
  }
  const advance = () => { stepped = Date.now(); if (step === (state === 'sunday' ? PLAYS.length : STEPS.length - 1)) tell('again'); else step++; };
  const play = () => { advance(); refresh(); };
  if (moving()) setTimeout(() => { if (!document.hidden) refresh(); }, 9000);
  addEventListener('message', event => {
    if (event.source !== parent) return;
    if (event.data?.sampleDo === 'lead') play();
    if (STATES.includes(event.data?.sampleState)) { keep.set('moment', event.data.sampleState); keep.set('address', '?view=' + (document.body.dataset.view || 'home')); parent.postMessage({sample: 'again'}, '*'); }
  });
  addEventListener('DOMContentLoaded', () => {
    parent.postMessage({sample: 'open', state}, '*');
    new MutationObserver((_, watch) => { if (document.body.dataset.poolState !== 'loading') { watch.disconnect(); tell(document.body.dataset.poolState === 'ready' ? 'ready' : 'failed'); } }).observe(document.body, {attributes: true, attributeFilter: ['data-pool-state']});
  });
})();
