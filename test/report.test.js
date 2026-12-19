import test from 'node:test';
import assert from 'node:assert/strict';
import { toPixels, fitZoom, renderReport, mapHtml } from '../src/report.js';
import { makeGrid } from '../src/grid.js';

test('map maths matches the standard web map tiles', () => {
  const p = toPixels(0, 0, 1);
  assert.deepEqual([p.x, p.y], [256, 256]);
  const london = toPixels(51.5074, -0.1278, 10);
  assert.equal(Math.floor(london.x / 256), 511);
  assert.equal(Math.floor(london.y / 256), 340);
  const grid = makeGrid({ lat: 43.65, lng: -79.38, size: 7, radiusKm: 3 });
  const z = fitZoom(grid);
  assert.ok(z >= 12 && z <= 14, `zoom ${z}`);
  assert.ok(fitZoom(makeGrid({ lat: 43.65, lng: -79.38, size: 7, radiusKm: 0.3 })) > z);
});

const scan = {
  finishedAt: '2026-12-14T06:00:00Z', provider: 'serpapi',
  business: { name: 'Maple <Main>', placeId: 'P', lat: 43.65, lng: -79.38 },
  grid: { size: 3, radiusKm: 1, zoom: 14 },
  keywords: [{ keyword: 'dentist "near" me', failed: 1, points: makeGrid({ lat: 43.65, lng: -79.38, size: 3, radiusKm: 1 }).map((p, i) => ({ ...p, rank: [1, 2, null, 4, 1, 9, 15, null, 3][i], error: i === 8, top: [{ title: 'Rival <b>', placeId: 'R' }, { title: 'Maple <Main>', placeId: 'P' }] })) }],
};
const client = { name: 'Maple <Main> & Co', language: 'en', business: { address: '1 <Queen> St' } };

test('the report shows the figures and escapes every name', () => {
  const html = renderReport({ client, scan, agency: '<Agency>', tiles: null });
  assert.ok(!/<Main>|<Queen>|<Agency>|Rival <b>/.test(html));
  assert.match(html, /Maple &lt;Main&gt; &amp; Co/);
  assert.match(html, /dentist &quot;near&quot; me/);
  assert.match(html, /December 14, 2026|14 December 2026/);
  assert.match(html, /3 × 3 grid, 1\.0 km between points/);
  // 8 points checked: 1, 2, 21, 4, 1, 9, 15, 21 -> 74 / 8 = 9.3
  assert.match(html, /<span class="big">9\.3<\/span>/);
  assert.match(html, /1 point couldn't be checked/);
  assert.match(html, />20\+<\/text>/);
  assert.match(html, />\?<\/text>/);
  assert.match(html, /Rival &lt;b&gt;/);
  assert.ok(!html.includes('<script'), 'no scripts in reports');
  assert.ok(!html.includes('class="tile"'), 'no tiles when turned off');
});

test('changes since the last scan', () => {
  const before = structuredClone(scan);
  for (const p of before.keywords[0].points) p.rank = 12;
  assert.match(renderReport({ client, scan, previous: before, tiles: null }), /Up 2\.7 places since last scan/);
  for (const p of before.keywords[0].points) p.rank = 1;
  assert.match(renderReport({ client, scan, previous: before, tiles: null }), /Down 8\.3 places since last scan/);
});

test('tiles cover the map and carry the credit', () => {
  const html = mapHtml(scan.keywords[0], scan, { url: 'https://t.example/{z}/{x}/{y}.png', attribution: '© Map <people>', link: 'https://example.com' });
  const tiles = [...html.matchAll(/class="tile" alt="" src="https:\/\/t\.example\/(\d+)\/(\d+)\/(\d+)\.png"/g)];
  assert.ok(tiles.length >= 4 && tiles.length <= 16, `${tiles.length} tiles`);
  assert.match(html, /© Map &lt;people&gt;/);
  assert.match(html, /class="pt b1 home"|class="pt b\d home"/);
});
