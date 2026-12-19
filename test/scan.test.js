import test from 'node:test';
import assert from 'node:assert/strict';
import { runScan, summarise, competitors, bucket, searchesFor } from '../src/scan.js';
import { ProviderError } from '../src/providers.js';
import { checkClient } from '../src/store.js';
import { clientInput, fakeProvider } from './helpers.js';

const client = checkClient(clientInput({ grid: { size: 3, radiusKm: 1, zoom: 13 } }));
const results = (...titles) => titles.map((t, i) => ({ position: i + 1, title: t, placeId: t === 'Maple & Main Dental' ? 'demo-maple-main-dental' : `id-${t}` }));
const noWait = { wait: async () => {} };

test('a scan searches every keyword from every point and records the rank', async () => {
  const p = fakeProvider((q) => (q.lat > 43.6532 ? results('Rival', 'Maple & Main Dental') : q.lat < 43.6532 ? results('Rival', 'Other') : results('Maple & Main Dental', 'Rival')));
  const s = await runScan(client, { provider: p, ...noWait });
  assert.equal(searchesFor(client), 18);
  assert.equal(p.calls.length, 18);
  assert.equal(p.calls[0].zoom, 13);
  assert.equal(s.status, 'done');
  const k = s.keywords[0];
  assert.deepEqual(k.points.map((x) => x.rank), [2, 2, 2, 1, 1, 1, null, null, null]);
  assert.deepEqual(summarise(k), { keyword: 'dentist near me', points: 9, found: 6, top3: 6, average: 8 }); // (2 + 2 + 2 + 1 + 1 + 1 + 21 + 21 + 21) / 9
  const comp = competitors(k, s.business);
  assert.equal(comp[0].title, 'Rival');
  assert.equal(comp[0].top3, 9);
  assert.ok(comp.find((c) => c.title === 'Maple & Main Dental').you);
});

test('busy moments are retried; a bad key stops the scan straight away', async () => {
  let n = 0;
  const flaky = fakeProvider(() => { n++; if (n % 3 === 1) throw new ProviderError('busy', { retry: true }); return results('Maple & Main Dental'); });
  const ok = await runScan(client, { provider: flaky, ...noWait });
  assert.equal(ok.status, 'done');
  const bad = fakeProvider(() => { throw new ProviderError('SerpApi didn\'t accept the API key.'); });
  const s = await runScan(client, { provider: bad, concurrency: 1, ...noWait });
  assert.equal(s.status, 'failed');
  assert.match(s.error, /API key/);
  assert.equal(bad.calls.length, 1, 'no more searches after a bad key');
});

test('points that keep failing are marked, and the rest still count', async () => {
  let n = 0;
  const p = fakeProvider(() => { n++; if (n === 2) throw new ProviderError('down', { retry: true }); return results('Maple & Main Dental'); });
  const s = await runScan(client, { provider: p, retries: 0, concurrency: 1, ...noWait });
  assert.equal(s.status, 'partial');
  assert.equal(s.keywords[0].failed, 1);
  assert.equal(summarise(s.keywords[0]).points, 8);
});

test('progress is reported, and a scan can be stopped', async () => {
  const seen = [];
  const ctrl = new AbortController();
  const p = fakeProvider((q, n) => { if (n === 5) ctrl.abort(); return results('X'); });
  const s = await runScan(client, { provider: p, concurrency: 1, signal: ctrl.signal, onProgress: (x) => seen.push(x.done), ...noWait });
  assert.equal(s.status, 'stopped');
  assert.deepEqual(seen, [1, 2, 3, 4, 5]);
});

test('rank buckets', () => {
  assert.deepEqual([1, 3, 4, 7, 8, 13, 14, 20, null].map(bucket), [1, 1, 2, 2, 3, 3, 4, 4, 5]);
});
