'use strict';

const state = {
  data: null,
  league: 'all',
  query: '',
  officialOnly: false,
  loading: false,
};

const el = {
  tabs: document.getElementById('tabs'),
  grid: document.getElementById('grid'),
  status: document.getElementById('status'),
  empty: document.getElementById('empty'),
  emptyText: document.getElementById('emptyText'),
  count: document.getElementById('count'),
  search: document.getElementById('search'),
  officialOnly: document.getElementById('officialOnly'),
  refresh: document.getElementById('refresh'),
  updated: document.getElementById('updated'),
  player: document.getElementById('player'),
  frame: document.getElementById('playerFrame'),
  playerTitle: document.getElementById('playerTitle'),
  playerSub: document.getElementById('playerSub'),
  playerLink: document.getElementById('playerLink'),
  playerClose: document.getElementById('playerClose'),
};

const LEAGUE_ORDER = ['pl', 'laliga', 'ucl'];

const normalize = (text) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function relativeTime(minutes) {
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / (60 * 24))}d ago`;
}

function skeletons(n = 8) {
  return Array.from({ length: n }, () =>
    '<div class="skeleton"><div class="sk-thumb"></div><div class="sk-line"></div><div class="sk-line short"></div></div>'
  ).join('');
}

function visibleItems() {
  if (!state.data) return [];
  const leagues = state.league === 'all' ? LEAGUE_ORDER : [state.league];
  const out = [];
  const seen = new Set();

  for (const id of leagues) {
    const group = state.data.leagues[id];
    if (!group) continue;
    for (const video of group.items) {
      if (seen.has(video.id)) continue;
      seen.add(video.id);
      out.push({ ...video, leagueId: id, leagueShort: group.short });
    }
  }

  const age = (video) =>
    Number.isFinite(video.publishedMinutesAgo) ? video.publishedMinutesAgo : Number.POSITIVE_INFINITY;

  if (state.league === 'all') {
    out.sort((a, b) => age(a) - age(b));
  }

  const query = normalize(state.query.trim());
  return out.filter((video) => {
    if (state.officialOnly && !video.official) return false;
    if (!query) return true;
    return normalize(`${video.title} ${video.channel}`).includes(query);
  });
}

function card(video) {
  const official = video.official
    ? '<span class="badge-official">Official</span>'
    : '';
  const duration = video.duration
    ? `<span class="badge-duration">${video.duration}</span>`
    : '';

  const node = document.createElement('article');
  node.className = 'card';
  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  node.setAttribute('aria-label', `Play highlight: ${video.title}`);
  node.innerHTML = `
    <div class="thumb">
      <img src="${video.thumbnail}" alt="" loading="lazy" decoding="async" />
      ${official}
      ${duration}
      <span class="play" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>
      </span>
    </div>
    <div class="card-body">
      <h3 class="card-title"></h3>
      <div class="card-meta">
        <span class="league-pill league-${video.leagueId}">${video.leagueShort}</span>
        <span class="card-channel"></span>
        <span class="sep">·</span>
        <span>${relativeTime(video.publishedMinutesAgo) || video.published || ''}</span>
      </div>
    </div>`;

  node.querySelector('.card-title').textContent = video.title;
  node.querySelector('.card-channel').textContent = video.channel || 'YouTube';
  const img = node.querySelector('img');
  img.addEventListener('error', () => {
    img.src = `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`;
  }, { once: true });

  const open = () => openPlayer(video);
  node.addEventListener('click', open);
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });
  return node;
}

function render() {
  const items = visibleItems();
  el.grid.replaceChildren(...items.map(card));
  el.empty.hidden = items.length > 0;
  el.count.textContent = items.length ? `${items.length} clips` : '';

  const group = state.data?.leagues?.[state.league];
  if (state.league !== 'all' && group?.error && !items.length) {
    el.emptyText.textContent = `Could not load ${group.name} right now: ${group.error}`;
  } else if (state.query) {
    el.emptyText.textContent = `Nothing matches “${state.query}” in ${state.league === 'all' ? 'these competitions' : group?.name}.`;
  } else if (state.officialOnly) {
    el.emptyText.textContent = 'No official-channel clips found. Turn off the filter to see all sources.';
  } else {
    el.emptyText.textContent = 'No highlights published yet. Check back after the next matchday.';
  }
}

function setStatus(text, isError = false) {
  el.status.textContent = text || '';
  el.status.classList.toggle('error', Boolean(isError));
}

function setUpdated() {
  if (!state.data) return;
  const stamps = LEAGUE_ORDER
    .map((id) => state.data.leagues[id]?.updatedAt)
    .filter(Boolean)
    .map((iso) => new Date(iso).getTime());
  if (!stamps.length) return;
  const minutes = (Date.now() - Math.max(...stamps)) / 60000;
  const stale = LEAGUE_ORDER.some((id) => state.data.leagues[id]?.stale);
  el.updated.textContent = `Updated ${relativeTime(Math.max(minutes, 0.2))}${stale ? ' · showing saved results' : ''}`;
}

async function load({ force = false, silent = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  el.refresh.disabled = true;
  el.refresh.classList.add('spinning');

  if (!silent && !state.data) {
    el.grid.innerHTML = skeletons(8);
    setStatus('Loading the latest highlights…');
  } else if (force) {
    setStatus('Checking YouTube for new clips…');
  }

  try {
    const res = await fetch(`/api/highlights?league=all${force ? '&refresh=1' : ''}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Server responded ${res.status}`);
    const payload = await res.json();
    state.data = payload;
    setStatus('');
    render();
    setUpdated();
  } catch (err) {
    setStatus(`Could not reach the highlights service (${err.message}).`, true);
    if (!state.data) {
      el.grid.replaceChildren();
      el.empty.hidden = false;
      el.emptyText.textContent = 'The service is unavailable. Try Refresh in a moment.';
    }
  } finally {
    state.loading = false;
    el.refresh.disabled = false;
    el.refresh.classList.remove('spinning');
  }
}

function openPlayer(video) {
  const params = new URLSearchParams({ autoplay: '1', rel: '0', modestbranding: '1' });
  el.frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?${params}`;
  el.playerTitle.textContent = video.title;
  el.playerSub.textContent = `${video.channel} · ${relativeTime(video.publishedMinutesAgo) || video.published || ''}`;
  el.playerLink.href = video.url;
  if (!el.player.open) el.player.showModal();
  document.body.style.overflow = 'hidden';
}

function closePlayer() {
  el.player.close();
}

el.player.addEventListener('close', () => {
  el.frame.src = 'about:blank';
  document.body.style.overflow = '';
});
el.playerClose.addEventListener('click', closePlayer);
el.player.addEventListener('click', (event) => {
  if (event.target === el.player) closePlayer();
});

el.tabs.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;
  state.league = tab.dataset.league;
  for (const t of el.tabs.querySelectorAll('.tab')) {
    t.classList.toggle('is-active', t === tab);
  }
  render();
});

el.search.addEventListener('input', () => {
  state.query = el.search.value;
  render();
});

el.officialOnly.addEventListener('change', () => {
  state.officialOnly = el.officialOnly.checked;
  render();
});

el.refresh.addEventListener('click', () => load({ force: true }));

load();
