// Writes manifest.json from the rounds/ folder: which rounds and pools exist,
// and how many songs each pool is missing on each service.
// Usage: node build.mjs [output-dir]   (default: this folder)
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] || '.';
const SERVICES = ['tidal', 'spotify'];
const readJSON = (path) => JSON.parse(readFileSync(path, 'utf8'));
const numberIn = (name) => Number(name.match(/\d+/)?.[0]);

let updated = '';

const rounds = readdirSync('rounds', { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map(({ name: slug }) => {
    const dir = join('rounds', slug);
    const info = existsSync(join(dir, 'round.json')) ? readJSON(join(dir, 'round.json')) : {};
    const pools = readdirSync(dir)
      .filter((f) => /^pool-\d+\.json$/.test(f))
      .map((file) => {
        const data = readJSON(join(dir, file));
        const gaps = {};
        for (const s of SERVICES) {
          gaps[s] = data[`${s}_playlist_url`] ? (data[`${s}_missing`] || []).length : null;
          const at = data[`${s}_updated_at`];
          if (at && new Date(at) > new Date(updated || 0)) updated = at;
        }
        return { pool: numberIn(file), file: `${dir}/${file}`, gaps, vote: data.vote_url || '' };
      })
      .sort((a, b) => a.pool - b.pool);
    const title = `Round ${numberIn(slug)}`;
    return {
      slug,
      title,
      name: info.name || title,
      active: info.active_round === true,
      note: info.note || '',
      order: info.order ?? numberIn(slug),
      results: existsSync(join(dir, 'round_results.json')) ? `${dir}/round_results.json` : '',
      pools,
    };
  })
  .sort((a, b) => a.order - b.order);

// Format the date from the timestamp's own calendar day, so the time zone
// of the machine running the build cannot shift it.
if (updated) {
  updated = new Date(updated.slice(0, 10) + 'T12:00:00Z')
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

writeFileSync(join(out, 'manifest.json'), JSON.stringify({ updated, rounds }, null, 2) + '\n');
console.log(`manifest.json: ${rounds.length} rounds, ${rounds.reduce((n, r) => n + r.pools.length, 0)} pools`);
