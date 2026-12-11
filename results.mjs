// Writes round_results.json for a round: { songs: one entry per song from its pool files, taste }.
// Running it again keeps the result fields already filled in (matched by pool and
// artist_title_together), so it is safe to rerun after a pool file changes.
// Usage: node results.mjs rounds/round-1
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node results.mjs rounds/<round>');
const readJSON = (path) => JSON.parse(readFileSync(path, 'utf8'));
const file = join(dir, 'round_results.json');
const RESULT = { eliminated: false, final_rank: 0, advancing_as: '', solo_submission: false, solo_submitter: '' };

const key = (s) => `${s.pool}|${s.artist_title_together}`;
const before = existsSync(file) ? readJSON(file) : {};
const old = new Map((Array.isArray(before) ? before : before.songs || []).map((s) => [key(s), s]));
// Filled in by hand; kept as it is on a rerun.
const taste = before.taste || { twin: {}, nemesis: {} };

const songs = readdirSync(dir)
  .filter((f) => /^pool-\d+\.json$/.test(f))
  .map((f) => readJSON(join(dir, f)))
  .sort((a, b) => a.pool - b.pool)
  .flatMap((pool) => pool.tracks.map((t) => {
    // A song with no title borrows the closest match a service found, as the site does.
    const guess = ['tidal', 'spotify'].map((s) => pool[`${s}_missing`]?.find((m) => m.row === t.row)?.closest_match)
      .find(Boolean) || '';
    const song = {
      pool: pool.pool,
      artist: t.Artist,
      title: t.Song || guess.replace(` - ${t.Artist}`, ''),
      artist_title_together: t.Artist_Song_Together,
      main_artist_country: t['Main Artist Country'],
      featured_artist_country: t['Featured Artist Country'],
      language: t['Song Language'],
    };
    const was = old.get(key(song)) || {};
    for (const [k, v] of Object.entries(RESULT)) song[k] = was[k] ?? v;
    return song;
  }));

writeFileSync(file, JSON.stringify({ songs, taste }, null, 2) + '\n');
console.log(`${file}: ${songs.length} songs, ${songs.filter((s) => old.has(key(s))).length} kept from the old file`);
