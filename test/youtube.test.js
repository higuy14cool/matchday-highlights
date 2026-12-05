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

test('isHighlight keeps 1977 World Youth archive footage', () => {
  const resumen = video({
    title: 'Resumen copa mundial sub 20 Tunez 1977',
    channel: 'Rafita Hmix Ball',
    official: false,
    publishedMinutesAgo: 60 * 24 * 365 * 6,
  });
  assert.equal(isHighlight(resumen, 'wyc77'), true, 'fan resumen from 1977');
  assert.equal(isHighlight(resumen, 'pl'), false, 'the archive does not leak into other feeds');

  const parts = video({
    title: '1977 (July 10) USSR 2 -Mexico 2 (Under 20 World Cup) (Part 1)',
    channel: 'sp1873',
    durationSeconds: 278,
    publishedMinutesAgo: 60 * 24 * 365 * 13,
  });
  assert.equal(isHighlight(parts, 'wyc77'), true);

  // Live leagues still refuse anything this old.
  assert.equal(isHighlight(resumen, 'laliga'), false);
});

test('isHighlight drops noise from the 1977 archive', () => {
  const noise = [
    'FIFA U-20 World Cup ALL FINAL Matches Result (1977-2025)',
    'FIFA World Cup U-20 1977 in Countryballs',
    'ESTADIOS del MUNDIAL SUB-20 de TUNEZ 1977',
    '1977 Yugoslavia - USSR 0-2 International youth football tournament',
    '1977 FIFA World Youth Championship Soviet Union v. Mexico (Final)',
    '1977 Friendly - East Germany v. Soviet Union (highlights)',
  ];
  const durations = [131, 166, 81, 610, 5986, 312];
  noise.forEach((title, i) => {
    assert.equal(
      isHighlight(video({ title, channel: 'sp1873', durationSeconds: durations[i], publishedMinutesAgo: 60 * 24 * 365 * 8 }), 'wyc77'),
      false,
      title
    );
  });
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
