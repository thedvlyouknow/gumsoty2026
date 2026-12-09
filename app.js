// Gumheads SOTY 2026. Reads manifest.json (built from rounds/ by build.mjs),
// then each pool's JSON as it is opened. Routes look like #/round-1/12.
(function () {
  'use strict';

  var LABEL = { tidal: 'Tidal', spotify: 'Spotify' };
  var $ = function (id) { return document.getElementById(id); };
  var manifest;
  var pools = new Map();

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return '&#' + c.charCodeAt(0) + ';';
    });
  }

  function service() { return document.body.dataset.service; }

  function setService(name) {
    document.body.dataset.service = name;
    document.querySelectorAll('#service button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.service === name);
    });
    try { localStorage.setItem('gumsoty.service', name); } catch (e) { /* private mode */ }
    if (manifest) render();
  }

  // Unknown or missing route parts fall back to the latest round and its first pool.
  function current() {
    var m = /^#\/([^/]+)\/(\d+)/.exec(location.hash) || [];
    var rounds = manifest.rounds;
    var round = rounds.find(function (r) { return r.slug === m[1]; }) || rounds[rounds.length - 1];
    var pool = round && (round.pools.find(function (p) { return p.pool === Number(m[2]); }) || round.pools[0]);
    return { round: round, pool: pool };
  }

  function href(round, pool) { return '#/' + round.slug + '/' + pool.pool; }

  function load(entry) {
    if (!pools.has(entry.file)) {
      pools.set(entry.file, fetch(entry.file).then(function (r) {
        if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
        return r.json();
      }).catch(function (err) { pools.delete(entry.file); throw err; }));
    }
    return pools.get(entry.file);
  }

  /* --- one track row --- */

  function linkLabel(url) {
    if (/bandcamp\.com/.test(url)) return 'Bandcamp';
    if (/youtube\.com|youtu\.be/.test(url)) return 'YouTube';
    if (/soundcloud\.com/.test(url)) return 'SoundCloud';
    return 'Listen';
  }

  // A Bandcamp share block in the data, or a YouTube video from the link.
  function player(alt) {
    var bc = /src="(https:\/\/bandcamp\.com\/EmbeddedPlayer\/[^"]+)"/.exec(alt.bandcamp_embed || '');
    if (bc) return '<iframe class="bandcamp" src="' + esc(bc[1]) + '" title="Bandcamp player" loading="lazy"></iframe>';
    var yt = /(?:youtube\.com\/watch\?.*\bv=|youtu\.be\/)([\w-]{11})/.exec(alt.link || '');
    if (yt) {
      return '<iframe class="youtube" src="https://www.youtube.com/embed/' + yt[1] + '" title="YouTube player"'
        + ' loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    }
    return '';
  }

  function trackRow(track, pool, svc) {
    var other = svc === 'tidal' ? 'spotify' : 'tidal';
    var missingOn = function (s) {
      return (pool[s + '_missing'] || []).find(function (m) { return m.row === track.row; });
    };
    var miss = missingOn(svc);
    var guess = miss || missingOn(other) || {};
    // closest_match reads "Song - Artist"; the artist is shown next to it anyway.
    var title = track.Song || (guess.closest_match || '').replace(' - ' + track.Artist, '') || 'Untitled';
    var meta = [track['Song Language'], track['Main Artist Country']].filter(Boolean).join(' · ');

    var extra = '';
    if (miss) {
      var alt = (pool[svc + '_replacement'] || {})['row ' + track.row] || {};
      extra = '<span class="missing">Not on ' + LABEL[svc] + '</span>'
        + (pool[other + '_playlist_url'] && !missingOn(other) ? ' <span class="dim">· on ' + LABEL[other] + '</span>' : '')
        + (alt.link ? ' <a href="' + esc(alt.link) + '" target="_blank" rel="noopener">' + linkLabel(alt.link) + '</a>' : '')
        + player(alt);
    }

    return '<li' + (miss ? ' class="gap"' : '') + '><b>' + esc(title) + '</b> ' + esc(track.Artist)
      + (meta ? '<br><small class="dim">' + esc(meta) + '</small>' : '')
      + (extra ? '<div>' + extra + '</div>' : '') + '</li>';
  }

  /* --- page --- */

  function renderPool(round, entry, pool) {
    var svc = service();
    var url = pool[svc + '_playlist_url'];
    var id = pool[svc + '_playlist_id'];
    var tracks = pool.tracks || [];
    var missing = (pool[svc + '_missing'] || []).length;
    var embed = svc === 'spotify'
      ? 'https://open.spotify.com/embed/playlist/' + encodeURIComponent(id)
      : 'https://embed.tidal.com/playlists/' + encodeURIComponent(id);
    var i = round.pools.indexOf(entry);
    var prev = round.pools[i - 1];
    var next = round.pools[i + 1];

    $('pool').innerHTML = '<h1>' + esc(round.label) + ' · Pool ' + entry.pool + '</h1>'
      + (round.note ? '<p class="dim">' + esc(round.note) + '</p>' : '')
      + (url
        ? '<p' + (missing ? ' class="missing"' : '') + '>' + (tracks.length - missing) + ' of ' + tracks.length
          + ' songs on ' + LABEL[svc] + ' · <a href="' + esc(url) + '" target="_blank" rel="noopener">Open in '
          + LABEL[svc] + '</a></p>'
          + '<iframe class="playlist" src="' + esc(embed) + '" title="' + LABEL[svc] + ' playlist" loading="lazy"'
          + ' allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>'
        : '<p class="dim">No ' + LABEL[svc] + ' playlist for this pool yet.</p>')
      + '<ol>' + tracks.map(function (t) { return trackRow(t, pool, svc); }).join('') + '</ol>'
      + '<p class="pager">'
      + (prev ? '<a href="' + href(round, prev) + '">&larr; Pool ' + prev.pool + '</a>' : '<span></span>')
      + (next ? '<a href="' + href(round, next) + '">Pool ' + next.pool + ' &rarr;</a>' : '')
      + '</p>';
  }

  function render() {
    var at = current();
    var svc = service();

    $('rounds').innerHTML = manifest.rounds.map(function (r) {
      return r.pools.length ? '<a href="' + href(r, r.pools[0]) + '"' + (r === at.round ? ' aria-current="page"' : '')
        + '>' + esc(r.label) + '</a>' : '';
    }).join('');

    if (!at.pool) {
      $('pools').innerHTML = '';
      $('pool').innerHTML = '<p class="dim">No pools published yet.</p>';
      return;
    }

    $('pools').innerHTML = at.round.pools.map(function (p) {
      return '<a href="' + href(at.round, p) + '"' + (p === at.pool ? ' aria-current="page"' : '')
        + (p.gaps[svc] ? ' class="gap" title="' + p.gaps[svc] + ' not on ' + LABEL[svc] + '"' : '')
        + '>' + p.pool + '</a>';
    }).join('');

    load(at.pool).then(function (pool) {
      var now = current();
      if (now.pool === at.pool && service() === svc) renderPool(at.round, at.pool, pool);
    }, function (err) {
      $('pool').innerHTML = '<p class="dim">Could not load pool ' + at.pool.pool + ' (' + esc(err.message) + ').</p>';
    });
  }

  $('service').addEventListener('click', function (e) {
    if (e.target.dataset.service) setService(e.target.dataset.service);
  });

  // Left and right arrows step through the pools of the current round.
  document.addEventListener('keydown', function (e) {
    if (!manifest || e.metaKey || e.ctrlKey || e.altKey) return;
    var step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    var at = current();
    var to = step && at.pool && at.round.pools[at.round.pools.indexOf(at.pool) + step];
    if (to) location.hash = href(at.round, to);
  });

  window.addEventListener('hashchange', function () { if (manifest) render(); });

  var saved = null;
  try { saved = localStorage.getItem('gumsoty.service'); } catch (e) { /* private mode */ }
  setService(LABEL[saved] ? saved : 'tidal');

  fetch('manifest.json').then(function (r) {
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    return r.json();
  }).then(function (data) {
    manifest = data;
    if (data.updated) {
      $('updated').textContent = 'Playlists updated ' + new Date(data.updated)
        .toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    }
    render();
  }).catch(function (err) {
    $('pool').innerHTML = '<p class="dim">Could not load manifest.json (' + esc(err.message)
      + '). Run <code>node build.mjs</code> first.</p>';
  });
})();
