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
        return { pool: numberIn(file), file: `${dir}/${file}`, gaps };
      })
      .sort((a, b) => a.pool - b.pool);
    return {
      slug,
      label: info.label || `Round ${numberIn(slug)}`,
      note: info.note || '',
      order: info.order ?? numberIn(slug),
      pools,
    };
  })
  .sort((a, b) => a.order - b.order);

writeFileSync(join(out, 'manifest.json'), JSON.stringify({ updated, rounds }, null, 2) + '\n');
console.log(`manifest.json: ${rounds.length} rounds, ${rounds.reduce((n, r) => n + r.pools.length, 0)} pools`);
