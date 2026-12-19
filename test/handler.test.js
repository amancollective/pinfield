import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, tilesFrom, optionsFromEnv } from '../src/handler.js';
import { Store } from '../src/store.js';
import { Runner } from '../src/runner.js';
import { demoProvider } from '../src/providers.js';
import { tmpDir, clientInput } from './helpers.js';

function setup(o = {}) {
  const store = new Store(tmpDir());
  const provider = demoProvider();
  const runner = new Runner({ store, provider, log: () => {} });
  const h = createHandler({ store, runner, provider, ...o });
  const call = (method, url, { body, headers = {}, remote = '127.0.0.1' } = {}) => h({ method, url, headers: { ...(method !== 'GET' ? { 'x-pinfield': '1', 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : '', remote });
  return { store, runner, call };
}
const basic = (pw) => ({ authorization: `Basic ${Buffer.from(`admin:${pw}`).toString('base64')}` });

test('without a password, only this computer can use the admin API', async () => {
  const { call } = setup();
  assert.equal((await call('GET', '/api/clients')).status, 200);
  assert.equal((await call('GET', '/api/clients', { remote: '10.0.0.5' })).status, 401);
  assert.equal((await call('GET', '/api/clients', { headers: { 'x-forwarded-for': '8.8.8.8' } })).status, 401, 'a proxy in front counts as another computer');
});

test('with a password, the admin API needs it', async () => {
  const { call } = setup({ adminPassword: 's3cret' });
  const r = await call('GET', '/api/clients', { remote: '10.0.0.5' });
  assert.equal(r.status, 401);
  assert.match(r.headers['WWW-Authenticate'], /Basic/);
  assert.equal((await call('GET', '/api/clients', { remote: '10.0.0.5', headers: basic('wrong') })).status, 401);
  assert.equal((await call('GET', '/api/clients', { remote: '10.0.0.5', headers: basic('s3cret') })).status, 200);
});

test('changes need the header only the admin page sends', async () => {
  const { call } = setup();
  const r = await call('POST', '/api/clients', { body: clientInput(), headers: { 'x-pinfield': '' } });
  assert.equal(r.status, 403);
});

test('clients can be added, scanned, edited and removed', async () => {
  const { call, runner } = setup();
  const add = await call('POST', '/api/clients', { body: clientInput() });
  assert.equal(add.status, 201);
  const c = JSON.parse(add.body).client;
  assert.equal(c.searchesPerScan, 50);
  assert.equal((await call('POST', '/api/clients', { body: { name: '' } })).status, 400);
  const scan = await call('POST', `/api/clients/${c.id}/scans`);
  assert.equal(scan.status, 202);
  assert.equal((await call('POST', `/api/clients/${c.id}/scans`)).status, 409);
  assert.equal((await call('DELETE', `/api/clients/${c.id}`)).status, 409, "can't delete while scanning");
  await runner.idle;
  const { scanId } = JSON.parse(scan.body);
  const status = JSON.parse((await call('GET', `/api/scans/${scanId}`)).body).scan;
  assert.equal(status.status, 'done');
  const listed = JSON.parse((await call('GET', '/api/clients')).body).clients[0];
  assert.equal(listed.latest.keywords.length, 2);
  assert.ok(listed.nextScan);
  const edit = await call('PUT', `/api/clients/${c.id}`, { body: clientInput({ name: 'New name' }) });
  assert.equal(JSON.parse(edit.body).client.name, 'New name');
  assert.equal(JSON.parse((await call('GET', `/api/clients/${c.id}/scans`)).body).scans.length, 1);
  assert.equal((await call('DELETE', `/api/clients/${c.id}`)).status, 200);
  assert.equal((await call('GET', `/api/clients/${c.id}`)).status, 404);
});

test('finding a business', async () => {
  const { call } = setup();
  assert.equal((await call('GET', '/api/find?q=a')).status, 400);
  const r = JSON.parse((await call('GET', '/api/find?q=Harbourfront%20Toronto')).body);
  assert.equal(r.results[0].title, 'Harbourfront Dental Care');
});

test('reports are open to anyone with the link, and nothing else', async () => {
  const { call, store, runner } = setup({ agency: 'Northline <Digital>' });
  const c = JSON.parse((await call('POST', '/api/clients', { body: clientInput() })).body).client;
  assert.match((await call('GET', `/r/${c.slug}`, { remote: '1.2.3.4' })).body, /no finished scans yet/);
  runner.start(c.id);
  await runner.idle;
  const r = await call('GET', `/r/${c.slug}`, { remote: '1.2.3.4' });
  assert.equal(r.status, 200);
  assert.match(r.headers['Content-Security-Policy'], /default-src 'none'; img-src https:\/\/tile.openstreetmap.org;/);
  assert.equal(r.headers['X-Robots-Tag'], 'noindex');
  assert.match(r.body, /Northline &lt;Digital&gt;/);
  assert.match(r.body, /made-up businesses/);
  assert.equal((await call('GET', '/r/AAAAAAAAAAAAAAAA')).status, 404);
  assert.equal((await call('GET', `/r/${c.slug}?scan=ffffffffffffffff`)).status, 404);
  const scanId = store.get(c.id).scans[0];
  assert.equal((await call('GET', `/r/${c.slug}?scan=${scanId}`)).status, 200);
  assert.equal(await call('GET', '/admin/'), null, 'not ours: the server serves the page');
  assert.equal((await call('GET', '/health')).status, 200);
});

test('map tile settings', () => {
  assert.equal(tilesFrom('').url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.equal(tilesFrom('none'), null);
  assert.equal(tilesFrom('https://tiles.example.com/{z}/{x}/{y}.png', 'Example').attribution, 'Example');
  assert.throws(() => tilesFrom('http://tiles.example.com/{z}/{x}/{y}.png'), /https/);
  assert.throws(() => tilesFrom('https://tiles.example.com/x.png'), /\{z\}/);
  assert.equal(optionsFromEnv({ PINFIELD_ADMIN_PASSWORD: 'p', PINFIELD_TILES: 'none' }).tiles, null);
});

test('behind a proxy, a made-up forwarded address does not count as this computer', async () => {
  const { call } = setup({ trustProxy: true });
  assert.equal((await call('GET', '/api/clients', { headers: { 'x-forwarded-for': '127.0.0.1, 203.0.113.9' } })).status, 401);
  assert.equal((await call('GET', '/api/clients', { headers: { 'x-forwarded-for': '127.0.0.1' } })).status, 200);
});
