'use strict';

/**
 * Fetches recent highlight videos for the supported competitions by reading
 * YouTube's public search results page and extracting the ytInitialData JSON.
 * No API key is required and no video is downloaded: playback happens through
 * the official embed player in the browser.
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  // Skips the EU consent interstitial for anonymous visitors.
  Cookie: 'CONSENT=YES+cb; SOCS=CAI',
};

const HIGHLIGHT_WORDS =
  /\b(highlights?|extended|recap|resumen|goles|goals?|alle? tore?)\b/i;
const TITLE_BLOCKLIST =
  /\b(press conference|preview|prediction|how to watch|live stream|watchalong|watch along|training|interview|podcast|quiz|fantasy|full match|partido completo)\b/i;

// The UEFA Super Cup is one match each August; before August the previous
// season's edition is still the latest one.
const SUPER_CUP_YEAR = (() => {
  const now = new Date();
  return now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
})();
// Teams of the two finals the feed covers: 2019 (Liverpool v Chelsea, Istanbul)
// and the latest edition. Used only for clips whose title carries no year.
const SUPER_CUP_TEAMS = /liverpool|chelsea|istanbul|paris saint|psg|aston villa/i;

const LEAGUES = {
  pl: {
    id: 'pl',
    name: 'Premier League',
    short: 'PL',
    queries: ['Premier League highlights', 'Premier League extended highlights'],
    relevance: /\bpremier league\b|\bepl\b|matchweek/i,
    official: ['premier league'],
  },
  laliga: {
    id: 'laliga',
    name: 'La Liga',
    short: 'LaLiga',
    queries: ['LaLiga highlights', 'resumen LaLiga'],
    relevance: /laliga|la liga|primera divisi[oó]n/i,
    official: ['laliga', 'laliga ea sports', 'la liga'],
  },
  ucl: {
    id: 'ucl',
    name: 'Champions League',
    short: 'UCL',
    queries: ['Champions League highlights', 'UEFA Champions League highlights'],
    relevance: /champions league|\bucl\b|uefa/i,
    official: ['uefa', 'uefa champions league'],
  },
  afc: {
    id: 'afc',
    name: 'AFC Asian Cup',
    short: 'AFC',
    queries: [
      'AFC Asian Cup highlights',
      'AFC Asian Cup qualifiers highlights',
      'AFC Asian Cup qualification highlights',
    ],
    relevance: /afc asian cup|asian cup/i,
    // Youth, women's, futsal and club versions share the name; the AFC channel
    // also posts World Cup qualifiers under the same name. None belong here.
    exclude: /\b(u-?\d{2}|women'?s?|futsal|beach|youth|club|champions league|world cup)\b|road to \d/i,
    // A cup is only played every few years, so the latest edition stays useful
    // until the next one; qualifiers keep trickling in meanwhile.
    maxAgeDays: 1100,
    minYear: 2023,
    // The AFC titles its tournament uploads by scoreline, without the word "highlights".
    highlightWords: /\b(highlights?|extended|recap|resumen|goles|goals?)\b|\d+\s*[-–]\s*\d+/i,
    official: ['afc', 'the afc', 'afc asian cup', 'afc hub'],
  },
  supercup: {
    id: 'supercup',
    name: 'UEFA Super Cup',
    short: 'Super Cup',
    queries: [
      'UEFA Super Cup 2019 final highlights Liverpool Chelsea',
      'UEFA Super Cup final highlights',
      `UEFA Super Cup ${SUPER_CUP_YEAR} highlights`,
    ],
    relevance: /super ?cup|supercup/i,
    // Other competitions that share the name, and the Super Cup editions
    // between the two the feed covers.
    exclude: /supercopa|spanish|dfl|franz|beckenbauer|all finals|full match|\bshoot-?out only\b|tottenham|spurs|villarreal|sevilla|atalanta|frankfurt|bayern|man city|442oons|cartoon|animation|funny games|gameplay|efootball|\bpes 20/i,
    // Cartoon and video-game channels retitle real results, so their names
    // only show on the channel.
    excludeChannel: /442oons|my funny games|funny games builder/i,
    official: [
      'uefa', 'dazn uefa champions league', 'liverpool fc', 'chelsea football club',
      'paris saint-germain', 'aston villa football club',
    ],
    // Two editions only: the 2019 final and the latest one.
    accept(video) {
      const years = (video.title.match(/\b(19\d{2}|20\d{2})\b/g) || []).map(Number);
      if (years.length) return years.every((year) => year === 2019 || year === SUPER_CUP_YEAR);
      return SUPER_CUP_TEAMS.test(`${video.title} ${video.channel}`);
    },
  },
  wc2026: {
    id: 'wc2026',
    name: 'World Cup 2026',
    short: 'WC 2026',
    // One search only returns about twenty uploads, so the queries walk the
    // tournament stage by stage (and group by group) to cover every match.
    queries: [
      '2026 FIFA World Cup extended highlights',
      'World Cup 2026 EXTENDED HIGHLIGHTS FIFA',
      '2026 World Cup Round of 32 extended highlights',
      '2026 World Cup Round of 16 extended highlights',
      '2026 World Cup quarter-final extended highlights',
      '2026 World Cup semi-final extended highlights',
      '2026 World Cup final extended highlights Spain Argentina',
      '2026 World Cup third place extended highlights',
      ...'ABCDEFGHIJKL'.split('').map((g) => `2026 FIFA World Cup Group ${g} extended highlights`),
    ],
    relevance: /world cup|mundial|fifa wm/i,
    // Youth and women's editions share the name; qualifiers are not the finals
    // tournament. Goal compilations are not single-match highlights either.
    exclude: /\b(u-?\d{2}|women'?s?|futsal|beach|qualif\w*|play-?off)\b|fifa um|club world cup|all round of \d+|quarter-finals to final|every goal of|60 seconds|442oons|cartoon|animation|funny games|gameplay|efootball|\bpes 20/i,
    excludeChannel: /442oons|my funny games|funny games builder/i,
    official: ['fifa', 'fifa world cup'],
    // FIFA's own uploads only: regional broadcasters' extended cuts are
    // usually geo-blocked outside their home country.
    officialOnly: true,
    // 2026 edition only. Titles that carry no year are kept only when they
    // were uploaded around the tournament itself, not years later.
    accept(video) {
      // FIFA titled its final cut "The Greatest World Cup FINAL Ever?" — no
      // "highlights" in it, so a long recent final upload counts too.
      const hasHighlightWord = /\b(highlights?|extended|resumen)\b/i.test(video.title);
      if (!hasHighlightWord && !/\bfinal\b/i.test(video.title)) return false;
      // Extended cuts only: the ~2-minute "Highlights" uploads of the same
      // matches stay out (an untitled-as-extended 10-minute cut still counts).
      if (!/extended/i.test(video.title) && video.durationSeconds < 5 * 60) return false;
      const years = (video.title.match(/\b(19\d{2}|20\d{2})\b/g) || []).map(Number);
      if (years.length) return years.every((year) => year === 2026);
      return Number.isFinite(video.publishedMinutesAgo)
        && video.publishedMinutesAgo <= 300 * 24 * 60;
    },
  },
};

/** Recursively collect every videoRenderer object from ytInitialData. */
function collectVideoRenderers(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectVideoRenderers(child, out);
    return out;
  }
  if (node.videoRenderer) out.push(node.videoRenderer);
  for (const key of Object.keys(node)) collectVideoRenderers(node[key], out);
  return out;
}

/** Extract the ytInitialData object from a YouTube HTML page. */
function parseInitialData(html) {
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!match) throw new Error('ytInitialData not found in page');
  return JSON.parse(match[1]);
}

/** "4:13" / "1:02:33" -> seconds. */
function parseDuration(text) {
  if (!text) return 0;
  const parts = text.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/** "15 hours ago" / "8d ago" / "hace 2 días" -> minutes since publication. */
function parseRelativeMinutes(text) {
  if (!text) return Infinity;
  const t = text.toLowerCase().replace(/^(streamed|premiered|scheduled)\s+/, '');
  const match = t.match(/(\d+)\s*([a-záéíóúñ]+)/);
  if (!match) return Infinity;
  const n = parseInt(match[1], 10);
  const unit = match[2];
  const scales = [
    [/^(s|sec|secs|second|seconds|segundo|segundos)$/, 1 / 60],
    [/^(m|min|mins|minute|minutes|minuto|minutos)$/, 1],
    [/^(h|hr|hrs|hour|hours|hora|horas)$/, 60],
    [/^(d|day|days|día|días|dia|dias)$/, 60 * 24],
    [/^(w|wk|wks|week|weeks|semana|semanas)$/, 60 * 24 * 7],
    [/^(mo|mos|month|months|mes|meses)$/, 60 * 24 * 30],
    [/^(y|yr|yrs|year|years|año|años)$/, 60 * 24 * 365],
  ];
  for (const [pattern, scale] of scales) {
    if (pattern.test(unit)) return n * scale;
  }
  return Infinity;
}

function textOf(obj) {
  if (!obj) return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  return (obj.runs || []).map((r) => r.text).join('');
}

/** Map a raw videoRenderer into the shape the frontend consumes. */
function toVideo(renderer, league) {
  const id = renderer.videoId;
  if (!id) return null;
  const title = textOf(renderer.title);
  const channel = textOf(renderer.ownerText) || textOf(renderer.longBylineText);
  const durationText = textOf(renderer.lengthText);
  const publishedText = textOf(renderer.publishedTimeText);

  return {
    id,
    title,
    channel,
    channelId: (renderer.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint
      ?.browseId) || '',
    duration: durationText,
    durationSeconds: parseDuration(durationText),
    published: publishedText,
    publishedMinutesAgo: (() => {
      const minutes = parseRelativeMinutes(publishedText);
      return Number.isFinite(minutes) ? minutes : null;
    })(),
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${id}`,
    official: LEAGUES[league].official.includes(channel.toLowerCase()),
  };
}

/** Keep only real highlight videos: right title, sane length, not live chatter. */
function isHighlight(video, leagueId) {
  const league = LEAGUES[leagueId] || {};
  const words = league.highlightWords || HIGHLIGHT_WORDS;
  if (TITLE_BLOCKLIST.test(video.title)) return false;
  if (!league.relevance || !league.relevance.test(`${video.title} ${video.channel}`)) return false;
  if (league.exclude && league.exclude.test(video.title)) return false;
  if (league.excludeChannel && league.excludeChannel.test(video.channel)) return false;
  if (league.officialOnly) {
    const isOfficial = video.official
      ?? (league.official || []).includes((video.channel || '').toLowerCase());
    if (!isOfficial) return false;
  }
  // Shorts and previews are under ~90s; full-match dumps run long.
  if (video.durationSeconds < 90 || video.durationSeconds > 30 * 60) return false;
  // One-off final feeds pick their own editions instead of a date window.
  if (typeof league.accept === 'function') return league.accept(video);

  if (!words.test(video.title)) return false;
  // Drop archived uploads from past seasons that surface in search.
  const seasons = video.title.match(/\b(19\d{2}|20\d{2})\b/g) || [];
  const minYear = league.minYear ?? new Date().getFullYear() - 1;
  if (seasons.some((year) => Number(year) < minYear)) return false;
  // Keep the feed current: two months by default, longer for a biennial cup.
  const maxAgeDays = league.maxAgeDays ?? 60;
  if (Number.isFinite(video.publishedMinutesAgo) && video.publishedMinutesAgo > maxAgeDays * 24 * 60) return false;
  return true;
}

function searchUrl(query) {
  // sp=CAI%3D sorts results by upload date.
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(
    query
  )}&sp=CAI%3D&hl=en`;
}

async function fetchSearch(query) {
  const res = await fetch(searchUrl(query), {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`YouTube responded ${res.status} for "${query}"`);
  return res.text();
}

const cache = new Map();

async function fetchLeague(leagueId, { force = false } = {}) {
  const league = LEAGUES[leagueId];
  if (!league) throw new Error(`Unknown league: ${leagueId}`);

  const cached = cache.get(leagueId);
  if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { ...cached.value, cached: true };
  }

  const results = await Promise.allSettled(
    league.queries.map((q) => fetchSearch(q).then(parseInitialData))
  );

  const seen = new Set();
  const items = [];
  const errors = [];

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      errors.push(`${league.queries[index]}: ${result.reason.message}`);
      return;
    }
    for (const renderer of collectVideoRenderers(result.value)) {
      const video = toVideo(renderer, leagueId);
      if (!video || seen.has(video.id)) continue;
      seen.add(video.id);
      if (isHighlight(video, leagueId)) items.push(video);
    }
  });

  const unique = dedupe(items);

  if (!unique.length) {
    if (cached) {
      return {
        items: cached.value.items,
        updatedAt: cached.value.updatedAt,
        stale: true,
        errors,
      };
    }
    throw new Error(errors[0] || `No highlights found for ${league.name}`);
  }

  unique.sort((a, b) => {
    const byAge = a.publishedMinutesAgo - b.publishedMinutesAgo;
    if (byAge !== 0) return byAge;
    return a.official === b.official ? 0 : a.official ? -1 : 1;
  });

  const value = {
    items: unique,
    updatedAt: new Date().toISOString(),
    stale: false,
    errors,
  };
  cache.set(leagueId, { at: Date.now(), value });
  return { ...value, cached: false };
}

const STOPWORDS = new Set([
  'highlights', 'highlight', 'extended', 'recap', 'resumen', 'goals', 'goal',
  'premier', 'league', 'laliga', 'liga', 'ucl', 'uefa', 'champions', 'sport',
  'sports', 'tv', 'hd', 'official', 'vs', 'v', 'the', 'and', 'full', 'match',
  'all', 'every', 'with', 'for', 'from', 'fc', 'cf', 'afc',
]);

function titleTokens(title) {
  return new Set(
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((word) => word && !STOPWORDS.has(word) && !/^20\d{2}$/.test(word))
  );
}

function scoreline(title) {
  const match = title.match(/(?:^|\s)(\d{1,2})\s*[-–:]\s*(\d{1,2})(?=\s|$|\|)/);
  return match ? `${match[1]}-${match[2]}` : null;
}

function similarity(a, b) {
  const left = titleTokens(a);
  const right = titleTokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / (left.size + right.size - shared);
}

/**
 * The same match is often uploaded by both clubs and the broadcaster. Merge
 * titles that share a scoreline and most team words, preferring official
 * league channels and then the longer cut.
 */
function dedupe(items) {
  const kept = [];
  for (const item of items) {
    const line = scoreline(item.title);
    const twinIndex = line
      ? kept.findIndex((other) => scoreline(other.title) === line && similarity(item.title, other.title) >= 0.6)
      : -1;

    if (twinIndex === -1) {
      kept.push(item);
      continue;
    }
    const twin = kept[twinIndex];
    const better =
      (item.official && !twin.official) ||
      (item.official === twin.official && item.durationSeconds > twin.durationSeconds);
    if (better) kept[twinIndex] = item;
  }
  return kept;
}

module.exports = {
  LEAGUES,
  fetchLeague,
  // exported for tests
  collectVideoRenderers,
  parseInitialData,
  parseDuration,
  parseRelativeMinutes,
  toVideo,
  isHighlight,
  dedupe,
  similarity,
  CACHE_TTL_MS,
};
