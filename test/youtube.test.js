const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseDuration,
  parseRelativeMinutes,
  isHighlight,
  dedupe,
  similarity,
  LEAGUES,
} = require('../lib/youtube');

test('parseDuration converts YouTube length text to seconds', () => {
  assert.equal(parseDuration('3:15'), 195);
  assert.equal(parseDuration('10:03'), 603);
  assert.equal(parseDuration('1:02:03'), 3723);
  assert.equal(parseDuration(''), 0);
  assert.equal(parseDuration('LIVE'), 0);
});

test('parseRelativeMinutes understands English and Spanish relative dates', () => {
  const cases = {
    '8d ago': 11520,
    '8h ago': 480,
    '15 hours ago': 900,
    '42 min ago': 42,
    '2 weeks ago': 20160,
    '1 month ago': 43200,
    'hace 2 días': 2880,
    'Streamed 3 days ago': 4320,
    'Premiered 8 hours ago': 480,
  };
  for (const [text, minutes] of Object.entries(cases)) {
    assert.equal(parseRelativeMinutes(text), minutes, text);
  }
  assert.equal(parseRelativeMinutes(''), Infinity);
});

function video(overrides = {}) {
  return {
    id: 'abc12345678',
    title: 'Arsenal 2-1 Chelsea | Premier League Highlights',
    channel: 'Premier League',
    durationSeconds: 300,
    publishedMinutesAgo: 120,
    official: true,
    ...overrides,
  };
}

test('isHighlight accepts a normal highlights upload', () => {
  assert.equal(isHighlight(video(), 'pl'), true);
});

test('isHighlight rejects non-highlight formats', () => {
  const rejected = [
    'Arsenal v Chelsea | Press Conference',
    'How to watch Arsenal v Chelsea live',
    'Arsenal v Chelsea | Match Preview',
    'Arsenal 2-1 Chelsea | Full Match',
    'Arsenal v Chelsea | Training',
  ];
  for (const title of rejected) {
    assert.equal(isHighlight(video({ title }), 'pl'), false, title);
  }
});

test('isHighlight rejects clips outside a sane duration', () => {
  assert.equal(isHighlight(video({ durationSeconds: 45 }), 'pl'), false);
  assert.equal(isHighlight(video({ durationSeconds: 45 * 60 }), 'pl'), false);
});

test('isHighlight rejects archived seasons and stale uploads', () => {
  assert.equal(isHighlight(video({ title: 'Bayern 5-0 Pilsen | Champions League Highlights 2013' }), 'ucl'), false);
  assert.equal(isHighlight(video({ publishedMinutesAgo: 60 * 24 * 90 }), 'pl'), false);
});

test('isHighlight covers the AFC Asian Cup finals and qualifiers', () => {
  const final = video({
    title: '#AsianCup2023 | Semi-final : Islamic Republic Of Iran 2 - 3 Qatar',
    channel: 'AFC Asian Cup',
    publishedMinutesAgo: 60 * 24 * 700,
  });
  assert.equal(isHighlight(final, 'afc'), true, 'scoreline finals from the AFC channel');
  assert.equal(isHighlight(final, 'pl'), false, 'a scoreline alone is not a Premier League clip');

  const qualifier = video({
    title: 'India 1-2 Singapore | AFC Asian Cup 2027 Qualifiers Final Round Group C | Match Highlights',
    channel: 'Indian Football',
    official: false,
    publishedMinutesAgo: 60 * 24 * 200,
  });
  assert.equal(isHighlight(qualifier, 'afc'), true, 'qualifier highlights');

  // The latest finals stay until the next edition, but not older tournaments.
  assert.equal(
    isHighlight(video({ title: 'AFC Asian Cup 2019 final highlights', channel: 'AFC Asian Cup', publishedMinutesAgo: 60 * 24 * 900 }), 'afc'),
    false
  );
});

test('isHighlight keeps other AFC competitions out of the Asian Cup feed', () => {
  const titles = [
    "JAPAN CLINCH 3RD TITLE | Highlights AFC Women's Asian Cup",
    'U23 CHAMPIONS: JAPAN defend their crown! | China PR - Japan | Highlights | AFC U23 Asian Cup',
    'AFC Futsal Asian Cup 2026 final highlights',
    'JAPAN FIRST to book World Cup spot! | Japan - Bahrain | Highlights #AsianQualifiers - Road To 26',
  ];
  for (const title of titles) {
    assert.equal(isHighlight(video({ title, channel: 'AFC Asian Cup', publishedMinutesAgo: 600 }), 'afc'), false, title);
  }
});

test('isHighlight keeps the 2019 and latest Super Cup finals', () => {
  const year = new Date().getMonth() >= 7 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const keep = (title, channel = 'Liverpool FC', extra = {}) => isHighlight(
    video({ title, channel, publishedMinutesAgo: 60 * 24 * 365 * 6, ...extra }),
    'supercup'
  );

  assert.equal(keep('Super Cup Highlights | Penalty-hero Adrian secures Reds win in Istanbul'), true);
  assert.equal(keep('Liverpool win the UEFA Super Cup on penalties'), true, 'team name, no year');
  assert.equal(keep(`PSG 2-1 Aston Villa | UEFA Super Cup ${year} Highlights`, 'Aston Villa Football Club'), true);
  assert.equal(keep('PSG 2-1 Aston Villa | UEFA Super Cup Highlights'), true, 'latest final, no year');

  // Other editions between 2019 and now.
  assert.equal(keep('PSG 2-2 Spurs (Pens 4-3) | UEFA Super Cup Highlights', 'Tottenham Hotspur'), false);
  assert.equal(keep('Chelsea v Villarreal | Kepa To The Rescue', 'TNT Sports Football'), false);
  assert.equal(keep('Man City v Sevilla | Super Cup Highlights', 'TNT Sports Football'), false);
  assert.equal(keep('UEFA Super Cup 2022 final highlights Real Madrid Frankfurt', 'UEFA'), false);
  // Other competitions, compilations, cartoons and games.
  assert.equal(keep('HIGHLIGHTS | FC BARCELONA 3 vs 2 REAL MADRID | SPANISH SUPER CUP FINAL', 'FC Barcelona'), false);
  assert.equal(keep('Borussia Dortmund - Bayern | Franz-Beckenbauer-Supercup', 'sportstudio'), false);
  assert.equal(keep('UEFA Super Cup All Finals (1998-2024)', 'DNAFootball', { durationSeconds: 1827 }), false);
  assert.equal(keep('LIVERPOOL - SUPER CUP WINNERS! Penalty Shoot-Out vs Chelsea', '442oons'), false);
  assert.equal(keep('Uefa Super Cup 2019 Liverpool vs Chelsea 2-2 All Goals', 'My Funny Games Builder'), false);
});

test('isHighlight keeps leagues apart', () => {
  const laLiga = video({ title: 'Real Madrid 2-1 Barcelona | LaLiga Highlights', channel: 'LALIGA EA SPORTS' });
  assert.equal(isHighlight(laLiga, 'pl'), false);
  assert.equal(isHighlight(laLiga, 'laliga'), true);
  assert.equal(isHighlight(video(), 'laliga'), false);
  assert.match(LEAGUES.ucl.relevance.source, /champions league/i);
});

test('similarity matches the same scoreline across uploaders', () => {
  const a = 'Nottingham Forest 3-2 Chelsea | HIGHLIGHTS - Extended | Premier League';
  const b = 'Nottingham Forest 3-2 Chelsea | Premier League | Extended Highlights';
  assert.ok(similarity(a, b) >= 0.6);
});

test('dedupe merges the same match from two channels, preferring the official one', () => {
  const fan = video({ id: 'fan00000001', title: 'Hull City 1-1 Nottingham Forest | Extended Highlights', channel: 'Fan Channel', official: false });
  const club = video({ id: 'club0000001', title: 'Hull City 1-1 Nottingham Forest | Premier League | Extended Highlights', channel: 'Nottingham Forest FC', official: true });
  const other = video({ id: 'other000001', title: 'Everton 1-1 Liverpool | Premier League Highlights', channel: 'Liverpool FC' });

  const result = dedupe([fan, club, other]);
  assert.equal(result.length, 2);
  assert.equal(result[0].id, 'club0000001');
});

test('dedupe keeps different scorelines even for the same fixture', () => {
  const a = video({ id: 'aaa00000001', title: 'Arsenal 2-1 Chelsea | Premier League Highlights' });
  const b = video({ id: 'bbb00000001', title: 'Arsenal 0-0 Chelsea | Premier League Highlights' });
  assert.equal(dedupe([a, b]).length, 2);
});

test('dedupe keeps a single item with a scoreless title once', () => {
  const single = video({ title: 'Arsenal v Chelsea | Premier League Highlights' });
  assert.equal(dedupe([single]).length, 1);
});

test('isHighlight keeps extended 2026 World Cup highlights only', () => {
  const base = { channel: 'FIFA', durationSeconds: 600, publishedMinutesAgo: 60 * 24 * 30 };
  // Extended cuts of 2026 finals matches.
  assert.equal(isHighlight({ ...base, title: 'Spain v Austria | All Goals & EXTENDED HIGHLIGHTS | 2026 FIFA World Cup' }, 'wc2026'), true);
  assert.equal(isHighlight({ ...base, title: '10 Minutes Of Drama! | Brazil v Japan | 2026 FIFA World Cup Highlights' }, 'wc2026'), true);
  assert.equal(isHighlight({ ...base, title: 'The Greatest World Cup FINAL Ever?', publishedMinutesAgo: 60 * 24 * 180 }, 'wc2026'), true);
  // No year in the title, but uploaded around the tournament.
  assert.equal(isHighlight({ ...base, title: 'World Cup extended highlights' }, 'wc2026'), true);
  // The ~2-minute short highlights of the same matches are not extended cuts.
  assert.equal(isHighlight({ ...base, title: 'Highlights | Spain 4-0 Saudi Arabia | FIFA World Cup 2026', durationSeconds: 132 }, 'wc2026'), false);
  // Other editions, youth tournaments, qualifiers and goal compilations.
  assert.equal(isHighlight({ ...base, title: 'Argentina 3-3 France | Extended Highlights | FIFA World Cup 2022' }, 'wc2026'), false);
  assert.equal(isHighlight({ ...base, title: 'France v Italy | Semi-Final | HIGHLIGHTS | FIFA U-17 World Cup 2026', durationSeconds: 120 }, 'wc2026'), false);
  assert.equal(isHighlight({ ...base, title: '2026 World Cup Qualifiers extended highlights' }, 'wc2026'), false);
  assert.equal(isHighlight({ ...base, title: 'ALL GOALS | Quarter-Finals To Final | FIFA World Cup 2026', durationSeconds: 2041 }, 'wc2026'), false);
  // Regional broadcasters' cuts are geo-blocked elsewhere, so non-FIFA channels are out.
  assert.equal(isHighlight({ ...base, channel: 'sportstudio fußball', title: 'Frankreich – England Highlights | Spiel um Platz 3 | 2026 FIFA World Cup' }, 'wc2026'), false);
  // A no-year upload from long after the tournament is not kept.
  assert.equal(isHighlight({ ...base, title: 'World Cup extended highlights', publishedMinutesAgo: 60 * 24 * 400 }, 'wc2026'), false);
});
