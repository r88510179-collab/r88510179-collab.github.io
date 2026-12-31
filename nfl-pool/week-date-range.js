'use strict';

// Presentation-only calendar range from the already-verified NFL kickoff timestamps, for the head's dates (scene.js).
// Historical publication dates may be UTC calendar dates. Never rewrite them or
// infer a kickoff time from an unverified date; wait for the trusted feed instead.
export function verifiedWeekRange(games) {
  if (!Array.isArray(games) || games.length === 0) return null;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: 'short', day: 'numeric'
  });
  const dates = [];
  for (const game of games) {
    if (typeof game?.kickoff !== 'string' || !game.kickoff.trim()) return null;
    const kickoff = new Date(game.kickoff);
    if (!Number.isFinite(kickoff.getTime())) return null;
    const parts = Object.fromEntries(formatter.formatToParts(kickoff)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value]));
    if (!/^\d{4}$/.test(parts.year) || !/^\d{1,2}$/.test(parts.day)) return null;
    const monthNo = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', month: '2-digit'
    }).format(kickoff);
    const dayNo = parts.day.padStart(2, '0');
    dates.push({ key: parts.year + '-' + monthNo + '-' + dayNo,
      year: parts.year, month: parts.month, day: String(Number(parts.day)) });
  }
  dates.sort((a, b) => a.key.localeCompare(b.key));
  const first = dates[0], last = dates[dates.length - 1];
  const short = date => date.month + ' ' + date.day;
  if (first.key === last.key) return short(first) + ', ' + first.year;
  if (first.year === last.year) return short(first) + '–' + short(last) + ', ' + first.year;
  return short(first) + ', ' + first.year + '–' + short(last) + ', ' + last.year;
}
