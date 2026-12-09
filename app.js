// Gumheads SOTY 2026. Reads manifest.json (built from rounds/ by build.mjs),
// then each pool's JSON as it is opened. Routes look like #/round-1/12.
const LABEL = { tidal: 'Tidal', spotify: 'Spotify' };
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const service = () => document.body.dataset.service;
const href = (round, pool) => `#/${round.slug}/${pool.pool}`;
let manifest;

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

function setService(name) {
  document.body.dataset.service = name;
  document.querySelectorAll('#service button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.service === name));
  try { localStorage.setItem('gumsoty.service', name); } catch { /* private mode */ }
  if (manifest) render();
}

// Unknown or missing route parts fall back to the active round (else the latest) and its first pool.
function current() {
  const [, slug, num] = /^#\/([^/]+)\/(\d+)/.exec(location.hash) || [];
  const rounds = manifest.rounds;
  const round = rounds.find((r) => r.slug === slug) || rounds.findLast((r) => r.active) || rounds.at(-1);
  const pool = round && (round.pools.find((p) => p.pool === Number(num)) || round.pools[0]);
  return { round, pool };
}

// A Bandcamp share block in the data, or a YouTube video from the link.
function player(alt) {
  const bc = /src="(https:\/\/bandcamp\.com\/EmbeddedPlayer\/[^"]+)"/.exec(alt.bandcamp_embed || '');
  if (bc) return `<iframe class="bandcamp" src="${esc(bc[1])}" title="Bandcamp player" loading="lazy"></iframe>`;
  const yt = /(?:youtube\.com\/watch\?.*\bv=|youtu\.be\/)([\w-]{11})/.exec(alt.link || '');
  if (yt) {
    // Carry a start time over from the link: t=2037s, t=2037 or t=33m57s becomes ?start=2037.
    const t = /[?&#](?:t|start)=([\dhms]+)/.exec(alt.link)?.[1] || '';
    const [, h = 0, m = 0, sec = 0] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t) || [];
    const start = h * 3600 + m * 60 + Number(sec);
    return `<iframe class="youtube" src="https://www.youtube.com/embed/${yt[1]}${start ? `?start=${start}` : ''}" title="YouTube player" loading="lazy"
      allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  }
  return '';
}

function trackRow(track, pool, svc) {
  const missingOn = (s) => pool[`${s}_missing`]?.find((m) => m.row === track.row);
  const miss = missingOn(svc);
  const guess = miss || missingOn(svc === 'tidal' ? 'spotify' : 'tidal');
  // closest_match reads "Song - Artist"; the artist is shown next to it anyway.
  const title = track.Song || (guess?.closest_match || '').replace(` - ${track.Artist}`, '') || 'Untitled';
  const meta = [track['Song Language'], track['Main Artist Country']].filter(Boolean).join(' · ');
  const alt = pool[`${svc}_replacement`]?.[`row ${track.row}`] || {};

  return `<li${miss ? ' class="gap"' : ''}><b>${esc(title)}</b> ${esc(track.Artist)}`
    + (meta ? `<br><small class="dim">${esc(meta)}</small>` : '')
    + (miss ? `<div><span class="missing">Not on ${LABEL[svc]}</span>`
      + (alt.link ? ` <a href="${esc(alt.link)}" target="_blank" rel="noopener">Listen</a>` : '')
      + player(alt) + '</div>' : '')
    + '</li>';
}

function renderPool(round, entry, pool) {
  const svc = service();
  const name = LABEL[svc];
  const url = pool[`${svc}_playlist_url`];
  const id = encodeURIComponent(pool[`${svc}_playlist_id`]);
  const embed = svc === 'spotify' ? `https://open.spotify.com/embed/playlist/${id}` : `https://embed.tidal.com/playlists/${id}`;
  const tracks = pool.tracks || [];
  const vote = /^https:\/\//.test(pool.vote_url) ? pool.vote_url : '';
  const missing = pool[`${svc}_missing`]?.length || 0;
  const i = round.pools.indexOf(entry);
  const [prev, next] = [round.pools[i - 1], round.pools[i + 1]];

  $('pool').innerHTML = `<h1>${esc(round.title)} · Pool ${entry.pool}</h1>`
    + (vote ? `<p><a class="vote" href="${esc(vote)}" target="_blank" rel="noopener">Vote on Pool ${entry.pool}</a></p>` : '')
    + (round.note ? `<p class="dim">${esc(round.note)}</p>` : '')
    + (url
      ? `<p${missing ? ' class="missing"' : ''}>${tracks.length - missing} of ${tracks.length} songs on ${name} ·
          <a href="${esc(url)}" target="_blank" rel="noopener">Open in ${name}</a></p>
        <iframe class="playlist" src="${esc(embed)}" title="${name} playlist" loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>`
      : `<p class="dim">No ${name} playlist for this pool yet.</p>`)
    + `<ol>${tracks.map((t) => trackRow(t, pool, svc)).join('')}</ol>`
    + `<p class="pager">${prev ? `<a href="${href(round, prev)}">&larr; Pool ${prev.pool}</a>` : '<span></span>'}`
    + `${next ? `<a href="${href(round, next)}">Pool ${next.pool} &rarr;</a>` : ''}</p>`;
}

async function render() {
  const at = current();
  const svc = service();
  const link = (r, p, active, extra = '') => `<a href="${href(r, p)}"${active ? ' aria-current="page"' : ''}${extra}>`;

  $('rounds').innerHTML = manifest.rounds
    .filter((r) => r.pools.length)
    .map((r) => `${link(r, r.pools[0], r === at.round)}${r.active ? '☆ ' : ''}${esc(r.name)}</a>`).join('');

  if (!at.pool) {
    $('pools').innerHTML = '';
    $('pool').innerHTML = '<p class="dim">No pools published yet.</p>';
    return;
  }

  $('pools').innerHTML = at.round.pools.map((p) => {
    const gap = p.gaps[svc] ? ` class="gap" title="${p.gaps[svc]} not on ${LABEL[svc]}"` : '';
    return `${link(at.round, p, p === at.pool, gap)}${p.pool}</a>`;
  }).join('');

  try {
    const pool = await getJSON(at.pool.file);
    // Skip if the reader moved on while this pool was loading.
    if (current().pool === at.pool && service() === svc) renderPool(at.round, at.pool, pool);
  } catch (err) {
    $('pool').innerHTML = `<p class="dim">Could not load pool ${at.pool.pool} (${esc(err.message)}).</p>`;
  }
}

$('service').addEventListener('click', (e) => e.target.dataset.service && setService(e.target.dataset.service));
window.addEventListener('hashchange', () => manifest && render());

let saved = null;
try { saved = localStorage.getItem('gumsoty.service'); } catch { /* private mode */ }
setService(LABEL[saved] ? saved : 'tidal');

getJSON('manifest.json').then((data) => {
  manifest = data;
  if (data.updated) $('updated').textContent = `Playlists updated ${data.updated}`;
  render();
}).catch((err) => {
  $('pool').innerHTML = `<p class="dim">Could not load manifest.json (${esc(err.message)}). Run <code>node build.mjs</code> first.</p>`;
});
