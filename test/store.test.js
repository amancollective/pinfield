import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store, checkClient, InputError, newSlug } from '../src/store.js';
import { Runner } from '../src/runner.js';
import { tmpDir, clientInput, fakeProvider } from './helpers.js';

test('client details are checked and tidied', () => {
  const c = checkClient(clientInput({ keywords: ' dentist near me \n\nDentist near me\n dentist near me' }));
  assert.deepEqual(c.keywords, ['dentist near me', 'Dentist near me']);
  assert.match(c.id, /^[a-f0-9]{16}$/);
  assert.match(c.slug, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(c.language, 'en');
  try { checkClient({ business: { lat: 'x' }, grid: { size: 4, radiusKm: 99, zoom: 3 } }); assert.fail(); } catch (e) {
    assert.ok(e instanceof InputError);
    for (const bit of ['Give the client a name', "business's name", 'latitude and longitude', 'at least one keyword', '3, 5, 7', 'between 0.2 and 50', '10 to 18']) assert.ok(e.message.includes(bit), bit);
  }
  assert.throws(() => checkClient(clientInput({ keywords: Array.from({ length: 11 }, (_, i) => `k${i}`) })), /up to 10/);
  assert.equal(checkClient(clientInput({ schedule: 'hourly' })).schedule, 'off');
  assert.notEqual(newSlug(), newSlug());
});

test('clients and scans are kept in files and survive a restart', () => {
  const dir = tmpDir();
  const s = new Store(dir);
  const c = s.add(clientInput());
  const updated = s.update(c.id, clientInput({ name: 'Renamed' }));
  assert.equal(updated.slug, c.slug, 'the report link stays the same after an edit');
  s.saveScan({ id: 'aaaaaaaaaaaaaaaa', clientId: c.id, status: 'done', finishedAt: '2026-01-01T00:00:00Z', keywords: [] });
  s.saveScan({ id: 'bbbbbbbbbbbbbbbb', clientId: c.id, status: 'done', finishedAt: '2026-02-01T00:00:00Z', keywords: [] });
  s.saveScan({ id: 'cccccccccccccccc', clientId: c.id, status: 'failed', keywords: [] });
  const again = new Store(dir);
  const c2 = again.get(c.id);
  assert.equal(c2.name, 'Renamed');
  assert.equal(again.bySlug(c.slug).id, c.id);
  const { scan, previous } = again.latest(c2);
  assert.equal(scan.id, 'bbbbbbbbbbbbbbbb');
  assert.equal(previous.id, 'aaaaaaaaaaaaaaaa');
  assert.equal(again.scan('../../etc/passwd'), null);
  assert.ok(again.remove(c.id));
  assert.equal(fs.readdirSync(path.join(dir, 'scans')).length, 0);
  assert.equal(again.update('nope', clientInput()), null);
});

test('the runner scans one client at a time and starts scheduled scans', async () => {
  const store = new Store(tmpDir());
  const a = store.add(clientInput({ name: 'A', grid: { size: 3, radiusKm: 1 } }));
  const b = store.add(clientInput({ name: 'B', grid: { size: 3, radiusKm: 1 }, schedule: 'off' }));
  const p = fakeProvider(() => [{ position: 1, title: 'Maple & Main Dental', placeId: 'demo-maple-main-dental' }]);
  const runner = new Runner({ store, provider: p, log: () => {} });
  const id = runner.start(a.id);
  assert.equal(runner.start(a.id), null, 'no second scan while one is waiting or running');
  assert.ok(runner.busy(a.id));
  await runner.idle;
  const done = runner.status(id);
  assert.equal(done.status, 'done');
  assert.equal(done.searches, 18);
  assert.equal(done.reason, 'by hand');
  // A is weekly and was just scanned; B only scans by hand.
  assert.deepEqual(runner.tick(new Date()), []);
  const later = runner.tick(new Date(Date.now() + 8 * 864e5));
  assert.equal(later.length, 1);
  await runner.idle;
  assert.equal(runner.status(later[0]).reason, 'scheduled');
  assert.equal(store.scans(store.get(b.id)).length, 0);
});

test('scans cut short by a restart are marked stopped', () => {
  const store = new Store(tmpDir());
  const a = store.add(clientInput());
  store.saveScan({ id: 'dddddddddddddddd', clientId: a.id, status: 'running', keywords: [] });
  new Runner({ store, provider: fakeProvider(() => []), log: () => {} }).recover();
  assert.equal(store.scan('dddddddddddddddd').status, 'stopped');
});
