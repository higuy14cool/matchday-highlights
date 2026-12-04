# MatchDay Highlights

One feed for Premier League, La Liga and UEFA Champions League match highlights.

MatchDay collects recent highlights posted on YouTube by the competitions, the
clubs and the broadcasters, then plays them in the official YouTube embed
player. Nothing is downloaded or re-hosted.

## Run it

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # same, restarts on file changes
npm test           # unit + API tests (no network needed)
```

Node 18 or newer (uses the built-in `fetch`). No API key, no configuration.

## What you get

- **Three competitions**: Premier League, La Liga, Champions League, plus an
  "All" tab sorted by recency.
- **Search** by team, competition or channel.
- **Official channels only** toggle to hide fan re-uploads and foreign-language
  broadcaster cuts.
- Click any card to watch in a modal player; "Open on YouTube" is always there.

## How it works

`lib/youtube.js` requests YouTube's public search results page for two queries
per competition and reads the `ytInitialData` JSON embedded in the HTML. It
keeps only entries that look like highlights (title keywords, 90 s – 30 min
duration, published within 60 days, relevant to the league, not a press
conference/preview/full match), merges the same match when several channels
upload it, and caches each league for 10 minutes.

`server.js` exposes a tiny JSON API and serves the static UI in `public/`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Liveness plus supported league ids |
| `GET /api/highlights?league=all\|pl\|laliga\|ucl` | Cached clips per league |
| `GET /api/highlights?...&refresh=1` | Bypass the 10-minute cache |

Each clip: `id`, `title`, `channel`, `channelId`, `duration`,
`durationSeconds`, `published`, `publishedMinutesAgo`, `thumbnail`, `url`,
`official`.

## Good to know

- YouTube's page markup changes from time to time; if a league suddenly returns
  no clips, `collectVideoRenderers` / `parseInitialData` in `lib/youtube.js` are
  the parts to check.
- Scraping public search pages is a grey area under YouTube's Terms of Service.
  For anything beyond personal use, switch to the official YouTube Data API
  (`search.list`) — same data, different plumbing — or ask each rights holder.
- Highlights are geo-restricted by the uploader in some countries, and the
  embed player honours that. Only clips with embedding enabled will play.
- Nothing is stored: no accounts, no database, no analytics. The cache is a `Map`
  in memory and disappears when the server stops.
