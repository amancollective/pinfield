// The HTTP side of Pinfield, independent of any server framework.
//   /r/<link>            a client's report, open to anyone with the link
//   /api/...             the admin API, behind the admin password
//   /health              for hosting checks
import crypto from 'node:crypto';
import { InputError } from './store.js';
import { renderReport, OSM_TILES } from './report.js';
import { searchesFor } from './scan.js';
import { nextRun } from './schedule.js';
import { summarise } from './scan.js';

const MAX_BODY = 100 * 1024;
const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const LOOPBACK = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

/** Map tiles from a setting: "osm" (the default), "none", or an https address with {z}, {x} and {y}. */
export function tilesFrom(value, attribution) {
  const v = String(value ?? '').trim();
  if (!v || v === 'osm') return OSM_TILES;
  if (v === 'none') return null;
  let u;
  try { u = new URL(v.replace(/\{([zxy])\}/g, '0')); } catch { throw new Error('PINFIELD_TILES should be "osm", "none", or an https address with {z}, {x} and {y} in it.'); }
  if (u.protocol !== 'https:' || !/\{z\}/.test(v) || !/\{x\}/.test(v) || !/\{y\}/.test(v)) throw new Error('PINFIELD_TILES should be "osm", "none", or an https address with {z}, {x} and {y} in it.');
  return { url: v, attribution: attribution || '', link: '' };
}

export function optionsFromEnv(env = process.env) {
  return {
    adminPassword: env.PINFIELD_ADMIN_PASSWORD || '',
    agency: env.PINFIELD_AGENCY || '',
    tiles: tilesFrom(env.PINFIELD_TILES, env.PINFIELD_TILES_ATTRIBUTION),
    trustProxy: env.PINFIELD_TRUST_PROXY === '1',
  };
}

/**
 * @param {{ store: object, runner: object, provider: object, adminPassword?: string, agency?: string, tiles?: object|null, trustProxy?: boolean }} o
 */
export function createHandler({ store, runner, provider, adminPassword = '', agency = '', tiles = OSM_TILES, trustProxy = false }) {
  const json = (status, data, extra = {}) => ({ status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }, body: JSON.stringify(data) });
  const imgSrc = tiles?.url ? new URL(tiles.url.replace(/\{([zxy])\}/g, '0')).origin : '';

  function allowed(req) {
    // Behind a proxy, the last address in X-Forwarded-For is the one the proxy saw; earlier ones can be made up.
    const remote = trustProxy ? String(req.headers?.['x-forwarded-for'] || '').split(',').pop().trim() || req.remote : req.remote;
    if (!adminPassword) return LOOPBACK(remote) && !(req.headers?.['x-forwarded-for'] && !trustProxy);
    const m = /^Basic\s+(.+)$/i.exec(String(req.headers?.authorization || ''));
    if (!m) return false;
    const decoded = Buffer.from(m[1], 'base64').toString('utf8');
    return same(decoded.slice(decoded.indexOf(':') + 1), adminPassword);
  }

  function clientView(c) {
    const { scan, previous } = store.latest(c);
    const last = store.scans(c)[0] ?? null;
    return {
      ...c,
      searchesPerScan: searchesFor(c),
      busy: runner.busy(c.id),
      nextScan: nextRun(c, scan?.finishedAt ?? null)?.toISOString() ?? null,
      latest: scan ? { id: scan.id, finishedAt: scan.finishedAt, status: scan.status, keywords: scan.keywords.map(summarise) } : null,
      previous: previous ? { id: previous.id, keywords: previous.keywords.map(summarise) } : null,
      lastAttempt: last ? { id: last.id, status: last.status, error: last.error ?? null } : null,
    };
  }

  return async function handle(req) {
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method || 'GET').toUpperCase();
    try {
      if (route === '/health') return json(200, { ok: true, name: 'pinfield', provider: provider.name, clients: store.list().length });

      // Client reports.
      let m = /^\/r\/([A-Za-z0-9_-]{16})$/.exec(route);
      if (m && (method === 'GET' || method === 'HEAD')) {
        const client = store.bySlug(m[1]);
        const notFound = { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'This report link is not valid.' };
        if (!client) return notFound;
        let { scan, previous } = store.latest(client);
        const wanted = url.searchParams.get('scan');
        if (wanted) {
          const finished = store.scans(client).filter((s) => s.status === 'done' || s.status === 'partial');
          const i = finished.findIndex((s) => s.id === wanted);
          if (i < 0) return notFound;
          scan = finished[i];
          previous = finished[i + 1] ?? null;
        }
        if (!scan) return { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'This report has no finished scans yet. Check back after the first scan.' };
        const html = renderReport({ client, scan, previous, agency, tiles, demo: scan.provider === 'demo' });
        return {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy': `default-src 'none'; img-src ${imgSrc || "'none'"}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
            'X-Robots-Tag': 'noindex',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'X-Content-Type-Options': 'nosniff',
          },
          body: method === 'HEAD' ? '' : html,
        };
      }

      if (!route.startsWith('/api/')) return null; // not ours: the server serves files
      if (!allowed(req)) {
        return json(401, { error: adminPassword ? 'Sign in with the admin password.' : 'Set PINFIELD_ADMIN_PASSWORD to use Pinfield from another computer.' }, adminPassword ? { 'WWW-Authenticate': 'Basic realm="Pinfield", charset="UTF-8"' } : {});
      }
      // Changes must come from Pinfield's own admin page: other sites can't add this header.
      if (method !== 'GET' && req.headers?.['x-pinfield'] !== '1') return json(403, { error: 'Changes must come from the Pinfield admin page.' });
      const body = () => {
        const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body ?? '');
        if (raw.length > MAX_BODY) throw new InputError('That request is too big.');
        try { return JSON.parse(raw || '{}'); } catch { throw new InputError("The request isn't valid JSON."); }
      };

      if (route === '/api/status' && method === 'GET') return json(200, { provider: provider.name, agency, busy: Boolean(runner.active), queued: runner.queue.length });
      if (route === '/api/clients' && method === 'GET') return json(200, { clients: store.list().map(clientView) });
      if (route === '/api/clients' && method === 'POST') return json(201, { client: clientView(store.add(body())) });
      if (route === '/api/find' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim().slice(0, 150);
        if (q.length < 2) return json(400, { error: 'Type the business name and town, like "Maple & Main Dental Toronto".' });
        const results = await provider.find({ query: q });
        return json(200, { results: results.filter((r) => r.lat != null && r.lng != null).slice(0, 8) });
      }
      m = /^\/api\/clients\/([a-f0-9]{16})(\/scans)?$/.exec(route);
      if (m) {
        const client = store.get(m[1]);
        if (!client) return json(404, { error: 'No such client.' });
        if (m[2]) {
          if (method === 'GET') return json(200, { scans: store.scans(client).map((s) => ({ id: s.id, status: s.status, finishedAt: s.finishedAt ?? null, queuedAt: s.queuedAt ?? null, error: s.error ?? null, searches: s.searches ?? 0, reason: s.reason ?? '' })) });
          if (method === 'POST') {
            const id = runner.start(client.id);
            return id ? json(202, { scanId: id }) : json(409, { error: 'A scan for this client is already running.' });
          }
        } else {
          if (method === 'GET') return json(200, { client: clientView(client) });
          if (method === 'PUT') return json(200, { client: clientView(store.update(client.id, body())) });
          if (method === 'DELETE') {
            if (runner.busy(client.id)) return json(409, { error: 'Wait for the scan to finish before deleting this client.' });
            store.remove(client.id);
            return json(200, { ok: true });
          }
        }
        return json(405, { error: 'Not allowed.' });
      }
      m = /^\/api\/scans\/([a-f0-9]{16})$/.exec(route);
      if (m && method === 'GET') {
        const s = runner.status(m[1]);
        return s ? json(200, { scan: s }) : json(404, { error: 'No such scan.' });
      }
      return json(404, { error: 'Not found.' });
    } catch (e) {
      if (e instanceof InputError) return json(400, { error: e.message });
      if (e?.constructor?.name === 'ProviderError') return json(502, { error: e.message });
      console.error(e);
      return json(500, { error: 'Something went wrong.' });
    }
  };
}

export function nodeAdapter(handle) {
  return async (req, res) => {
    let body = '';
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks = [];
      let size = 0;
      for await (const c of req) { size += c.length; if (size > MAX_BODY + 1) break; chunks.push(c); }
      body = Buffer.concat(chunks);
    }
    return handle({ method: req.method, url: req.url, headers: req.headers, body, remote: req.socket.remoteAddress });
  };
}
