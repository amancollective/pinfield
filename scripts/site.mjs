// Builds dist/ for GitHub Pages: the documentation page and an example report
// made from demo data (made-up businesses), so nothing real is published.
//   node scripts/site.mjs [out-folder]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoProvider, DEMO_PLACES } from '../src/providers.js';
import { runScan } from '../src/scan.js';
import { renderReport } from '../src/report.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.resolve(root, process.argv[2] || 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of ['index.html', 'docs.css', 'logo.svg', 'favicon.svg']) fs.copyFileSync(path.join(root, 'site', f), path.join(out, f));
fs.cpSync(path.join(root, 'site', 'fonts'), path.join(out, 'fonts'), { recursive: true });

const p = DEMO_PLACES[0];
const client = { id: 'example', name: p.title, language: 'en', business: { name: p.title, placeId: p.placeId, address: p.address, lat: p.lat, lng: p.lng }, keywords: ['dentist near me', 'emergency dentist', 'teeth whitening'], grid: { size: 7, radiusKm: 3, zoom: 14 } };
const previous = await runScan(client, { provider: demoProvider({ seed: 'last-month' }), now: () => new Date('2026-11-16T06:00:00Z') });
const scan = await runScan(client, { provider: demoProvider(), now: () => new Date('2026-12-14T06:00:00Z') });
fs.writeFileSync(path.join(out, 'example-report.html'), renderReport({ client, scan, previous, agency: 'Northline Digital', demo: true }));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Built the documentation and example report into ${path.relative(process.cwd(), out) || out}.`);
