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
