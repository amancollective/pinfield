import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, staticFile } from '../server.mjs';
import { tmpDir } from './helpers.js';

test('only the admin files are served', () => {
  assert.match(staticFile('/admin/'), /site\/admin\/index\.html$/);
  assert.match(staticFile('/fonts/inter.woff2'), /site\/fonts\/inter\.woff2$/);
  for (const bad of ['/server.mjs', '/admin/../../server.mjs', '/%2e%2e/package.json', '/data/clients.json', '/.env', '/admin/.hidden', '/%E0%A4%A']) assert.equal(staticFile(bad), null, bad);
});

test('the server answers', async () => {
  const server = createServer({ env: { PINFIELD_TILES: 'none' }, dataDir: tmpDir(), log: () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    const root = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(root.status, 302);
    const page = await fetch(`${base}/admin/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal((await fetch(`${base}/api/clients`)).status, 200);
    assert.equal(server.provider.name, 'demo');
    assert.equal((await fetch(`${base}/nothing`)).status, 404);
  } finally {
    server.close();
  }
});
