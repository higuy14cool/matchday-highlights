'use strict';

/**
 * League tables from Wikipedia's season articles. One request per league per
 * half hour; the parse only needs the first "wikitable" that has points in it.
 */

const STANDINGS_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

const SOURCES = {
  pl: { name: 'Premier League', page: 'Premier League' },
  laliga: { name: 'La Liga', page: 'La Liga' },
  ucl: { name: 'Champions League', page: 'UEFA Champions League league phase' },
};

const cache = new Map();

/** Wikipedia writes seasons as "2026–27"; the split year starts in July. */
function seasonLabel(now = new Date()) {
  const year = now.getUTCFullYear();
  const start = now.getUTCMonth() >= 6 ? year : year - 1;
  return `${start}–${String((start + 1) % 100).padStart(2, '0')}`;
}

function decode(text) {
  return text
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<sup[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#8217;/g, "'")
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const toNumber = (text) => {
  const match = String(text).replace(/[\u2212−]/g, '-').match(/-?\d+/);
  return match ? Number(match[0]) : 0;
};

/** "Real Madrid (X)" -> "Real Madrid"; qualification letters are noise here. */
function teamName(text) {
  return text
    .replace(/\s*\((?:[A-Z]{1,2}|X)\)\s*$/, '')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim();
}

function cellsOf(row) {
  const out = [];
  const re = /<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match;
  while ((match = re.exec(row))) out.push(decode(match[2]));
  return out;
}

/** Find the league table inside a Wikipedia article and turn it into rows. */
function parseStandings(html) {
  const tables = html.match(/<table[^>]*class="[^"]*wikitable[^"]*"[\s\S]*?<\/table>/gi) || [];
  const table = tables.find((t) => /\bPts\b/.test(t) && /\bPld\b/.test(t) && /\bPos\b/.test(t));
  if (!table) return null;

  const rows = (table.match(/<tr\b[\s\S]*?<\/tr>/gi) || []).map(cellsOf).filter((c) => c.length >= 8);
  if (!rows.length) return null;

  const header = rows[0].map((cell) => cell.toLowerCase());
  const index = (label, fallback) => {
    const found = header.findIndex((cell) => cell === label.toLowerCase());
    return found === -1 ? fallback : found;
  };
  const cols = {
    pos: index('Pos', 0),
    team: index('Team', 1),
    played: index('Pld', 2),
    win: index('W', 3),
    draw: index('D', 4),
    loss: index('L', 5),
    goalsFor: index('GF', 6),
    goalsAgainst: index('GA', 7),
    goalDifference: index('GD', 8),
    points: index('Pts', 9),
  };

  const standings = [];
  for (const row of rows.slice(1)) {
    if (!/^\d+$/.test(row[cols.pos])) continue;
    const name = teamName(row[cols.team] || '');
    if (!name) continue;
    standings.push({
      position: toNumber(row[cols.pos]),
      team: name,
      played: toNumber(row[cols.played]),
      win: toNumber(row[cols.win]),
      draw: toNumber(row[cols.draw]),
      loss: toNumber(row[cols.loss]),
      goalsFor: toNumber(row[cols.goalsFor]),
      goalsAgainst: toNumber(row[cols.goalsAgainst]),
      goalDifference: toNumber(row[cols.goalDifference]),
      points: toNumber(row[cols.points]),
    });
  }
  return standings.length ? standings : null;
}

function articleUrl(page, season) {
  const title = `${season} ${page}`;
  const params = new URLSearchParams({
    action: 'parse',
    page: title,
    prop: 'text',
    format: 'json',
    formatversion: '2',
  });
  return `https://en.wikipedia.org/w/api.php?${params}`;
}

async function loadLeague(leagueId) {
  const source = SOURCES[leagueId];
  const season = seasonLabel();
  const res = await fetch(articleUrl(source.page, season), {
    headers: {
      'User-Agent': 'MatchDayHighlights/1.0 (highlights aggregator demo)',
      'Accept-Language': 'en',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Wikipedia responded ${res.status}`);
  const payload = await res.json();
  if (!payload.parse?.text) throw new Error(`No "${season} ${source.page}" article`);

  const table = parseStandings(payload.parse.text);
  if (!table) throw new Error('League table not found in article');
  return {
    league: leagueId,
    name: source.name,
    season,
    source: 'Wikipedia',
    sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(`${season} ${source.page}`.replace(/ /g, '_'))}`,
    items: table,
  };
}

async function fetchStandings(leagueId, { force = false } = {}) {
  const cached = cache.get(leagueId);
  if (!force && cached && Date.now() - cached.at < STANDINGS_TTL_MS) {
    return { ...cached.value, cached: true };
  }
  try {
    const value = await loadLeague(leagueId);
    cache.set(leagueId, { at: Date.now(), value });
    return { ...value, updatedAt: new Date().toISOString(), stale: false, cached: false };
  } catch (err) {
    if (cached) {
      return { ...cached.value, updatedAt: new Date(cached.at).toISOString(), stale: true, error: err.message };
    }
    throw err;
  }
}

module.exports = { STANDINGS_TTL_MS, SOURCES, seasonLabel, parseStandings, fetchStandings };
