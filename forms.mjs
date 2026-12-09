// Reads each pool's Google Form and saves the form's question IDs into the pool
// file, so the site can open the form already filled in with a ranking.
// Run once per round, after the forms are made and vote_url is in every pool:
//   node forms.mjs rounds/round-1
//
// A form holds one ranking grid per pool, in pool-number order, and each grid
// lists the songs in the pool file's track order. The script checks both, and
// prints any song whose name on the form differs from the pool file so you can
// confirm it is the same song.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node forms.mjs rounds/<round>');

const files = readdirSync(dir).filter((f) => /^pool-\d+\.json$/.test(f)).map((f) => join(dir, f));
const pools = files.map((file) => ({ file, data: JSON.parse(readFileSync(file, 'utf8')) }))
  .sort((a, b) => a.data.pool - b.data.pool);

// Group pools by form: the form ID is the part of vote_url after /forms/d/e/.
const forms = new Map();
for (const p of pools) {
  const id = /\/forms\/d\/e\/([\w-]+)/.exec(p.data.vote_url || '')?.[1];
  if (!id) { console.log(`pool ${p.data.pool}: no Google Form in vote_url, skipped`); continue; }
  forms.set(id, [...(forms.get(id) || []), p]);
}

const simple = (s) => s.toLowerCase().replace(/[“”"'’\s]+/g, ' ').trim();

for (const [id, group] of forms) {
  const res = await fetch(`https://docs.google.com/forms/d/e/${id}/viewform`);
  if (!res.ok) throw new Error(`form ${id}: ${res.status}`);
  const html = await res.text();
  const json = /FB_PUBLIC_LOAD_DATA_ = (.*?);<\/script>/s.exec(html)?.[1];
  if (!json) throw new Error(`form ${id}: could not find the question data (did Google change the page?)`);
  const form = JSON.parse(json)[1];
  const items = form[1];
  // Item layout: [id, title, description, type, [[entryId, options, required, [rowLabel]], ...]]
  const username = items.find((q) => q[3] === 0 && /username/i.test(q[1]))?.[4][0][0];
  const grids = items.filter((q) => q[3] === 7);
  const numbers = group.map((p) => p.data.pool).join(', ');
  console.log(`\n${form[8]}  (pools ${numbers})`);
  if (grids.length !== group.length) throw new Error(`form has ${grids.length} ranking grids for ${group.length} pools`);
  if (!username) console.log('  no username question found; the username will not be filled in');

  grids.forEach((grid, i) => {
    const { file, data } = group[i];
    const rows = grid[4];
    if (rows.length !== data.tracks.length) {
      throw new Error(`pool ${data.pool}: form lists ${rows.length} songs, pool file has ${data.tracks.length}`);
    }
    rows.forEach((row, j) => {
      const track = data.tracks[j];
      if (simple(row[3][0]) !== simple(track.Artist_Song_Together)) {
        console.log(`  pool ${data.pool} song ${j + 1}: form says ${JSON.stringify(row[3][0])}, pool file says ${JSON.stringify(track.Artist_Song_Together)}`);
      }
    });
    data.vote_username_entry = username ? String(username) : null;
    data.vote_entries = rows.map((row) => String(row[0]));
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
    console.log(`  pool ${data.pool}: saved ${rows.length} question IDs`);
  });
}
