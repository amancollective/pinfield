// Runs Pinfield: the admin screens at /admin, client reports at /r/<link>.
//   PORT                       port to listen on (default 8080)
//   PINFIELD_ADMIN_PASSWORD    the password for the admin screens (needed when not on your own computer)
//   SERPAPI_KEY                your SerpApi key; without it Pinfield runs on made-up demo data
//   PINFIELD_AGENCY            your agency's name, shown at the top of reports
//   PINFIELD_DATA_DIR          where clients and scans are kept (default ./data)
//   PINFIELD_TILES             map tiles for reports: osm (default), none, or your own https://.../{z}/{x}/{y}.png
//   PINFIELD_SCHEDULE          set to 0 to turn off weekly and monthly scans
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './src/store.js';
import { Runner } from './src/runner.js';
import { serpApi, demoProvider } from './src/providers.js';
import { createHandler, optionsFromEnv, nodeAdapter } from './src/handler.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const ADMIN_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** The admin page's files, or null. */
export function staticFile(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel === '/admin' || rel === '/admin/') rel = '/admin/index.html';
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length || !['admin', 'fonts', 'logo.svg', 'favicon.svg'].includes(parts[0])) return null;
  if (parts.some((p) => p === '..' || p.startsWith('.'))) return null;
  const file = path.join(SITE, ...parts);
  return file.startsWith(SITE + path.sep) ? file : null;
}

export function createServer({ env = process.env, provider, dataDir, log = console.log } = {}) {
  const options = optionsFromEnv(env);
  const store = new Store(dataDir ?? env.PINFIELD_DATA_DIR ?? path.join(here, 'data'));
  const prov = provider ?? (env.SERPAPI_KEY ? serpApi({ apiKey: env.SERPAPI_KEY }) : demoProvider());
  const runner = new Runner({ store, provider: prov, log, concurrency: Number(env.PINFIELD_SCAN_CONCURRENCY) || 4 });
  runner.recover();
  const api = nodeAdapter(createHandler({ ...options, store, runner, provider: prov }));
  const server = http.createServer(async (req, res) => {
    try {
      const out = await api(req, res);
      if (out) {
        res.writeHead(out.status, out.headers);
        return res.end(out.body);
      }
      const p = new URL(req.url, 'http://localhost').pathname;
      if (p === '/') { res.writeHead(302, { Location: '/admin/' }); return res.end(); }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
      const file = staticFile(p);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found.'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': ADMIN_CSP, 'Referrer-Policy': 'no-referrer' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Something went wrong.');
    }
  });
  server.runner = runner;
  server.store = store;
  server.provider = prov;
  server.options = options;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  let server;
  try { server = createServer(); } catch (e) { console.error(e.message); process.exit(1); }
  server.listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log(`Pinfield is running at http://localhost:${port}/admin/`);
    if (server.provider.name === 'demo') console.log('  No SERPAPI_KEY set, so scans use made-up demo data.');
    if (!server.options.adminPassword) console.log('  No PINFIELD_ADMIN_PASSWORD set, so the admin screens only work from this computer.');
  });
  if (process.env.PINFIELD_SCHEDULE !== '0') {
    const tick = () => { try { server.runner.tick(); } catch (e) { console.error(e); } };
    setTimeout(tick, 30_000).unref();
    setInterval(tick, 15 * 60_000).unref();
  }
}
