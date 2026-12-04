'use strict';

const path = require('node:path');
const express = require('express');
const { LEAGUES, fetchLeague } = require('./lib/youtube');
const { fetchStandings } = require('./lib/standings');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

const VALID = new Set(Object.keys(LEAGUES));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, leagues: [...VALID] });
});

app.get('/api/highlights', async (req, res) => {
  const requested = String(req.query.league || 'all');
  const force = req.query.refresh === '1';
  const ids = requested === 'all' ? [...VALID] : [requested];

  if (ids.some((id) => !VALID.has(id))) {
    return res.status(400).json({
      error: 'unknown_league',
      message: `league must be one of: all, ${[...VALID].join(', ')}`,
    });
  }

  const entries = await Promise.all(
    ids.map(async (id) => {
      try {
        const result = await fetchLeague(id, { force });
        return [id, {
          name: LEAGUES[id].name,
          short: LEAGUES[id].short,
          ...result,
          errors: result.errors || [],
        }];
      } catch (err) {
        return [id, {
          name: LEAGUES[id].name,
          short: LEAGUES[id].short,
          items: [],
          updatedAt: null,
          stale: false,
          error: err.message,
        }];
      }
    })
  );

  res.set('Cache-Control', 'no-store');
  res.json({ leagues: Object.fromEntries(entries) });
});


app.get('/api/standings', async (req, res) => {
  const requested = String(req.query.league || 'all');
  const force = req.query.refresh === '1';
  const ids = requested === 'all' ? [...VALID] : [requested];

  if (ids.some((id) => !VALID.has(id))) {
    return res.status(400).json({
      error: 'unknown_league',
      message: `league must be one of: all, ${[...VALID].join(', ')}`,
    });
  }

  const entries = await Promise.all(
    ids.map(async (id) => {
      try {
        return [id, await fetchStandings(id, { force })];
      } catch (err) {
        return [id, { league: id, name: LEAGUES[id].name, items: [], error: err.message }];
      }
    })
  );

  res.set('Cache-Control', 'no-store');
  res.json({ standings: Object.fromEntries(entries) });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'not_found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'server_error' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`MatchDay Highlights running at http://localhost:${PORT}`);
  });
}

module.exports = app;
