// Runs a scan: every keyword from every point of the grid.
import { makeGrid } from './grid.js';
import { rankOf } from './match.js';

/** How many searches a scan makes, which is what a provider charges for. */
export const searchesFor = (client) => client.grid.size ** 2 * client.keywords.length;

/**
 * @param {object} client  see store.js for its shape
 * @param {{ provider: object, concurrency?: number, retries?: number, onProgress?: Function, signal?: AbortSignal, wait?: Function, now?: Function }} o
 */
export async function runScan(client, { provider, concurrency = 4, retries = 2, onProgress = () => {}, signal, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => new Date() }) {
  const points = makeGrid({ lat: client.business.lat, lng: client.business.lng, size: client.grid.size, radiusKm: client.grid.radiusKm });
  const jobs = [];
  const keywords = client.keywords.map((keyword) => ({ keyword, points: points.map((p) => ({ ...p, rank: null, top: [] })), failed: 0 }));
  for (const k of keywords) for (const p of k.points) jobs.push({ k, p });
  const total = jobs.length;
  let done = 0, fatal = null;

  async function one({ k, p }) {
    for (let attempt = 0; ; attempt++) {
      try {
        const results = await provider.search({ keyword: k.keyword, lat: p.lat, lng: p.lng, zoom: client.grid.zoom ?? 14 });
        p.rank = rankOf(results, client.business);
        p.top = results.slice(0, 3).map((r) => ({ title: r.title, placeId: r.placeId }));
        return;
      } catch (e) {
        if (!e.retry || attempt >= retries) throw e;
        await wait(1000 * 2 ** attempt);
      }
    }
  }

  async function worker() {
    while (jobs.length && !fatal && !signal?.aborted) {
      const job = jobs.shift();
      try {
        await one(job);
      } catch (e) {
        job.p.error = true;
        job.k.failed++;
        // A wrong key or an empty plan won't fix itself, so stop rather than spend more.
        if (!e.retry) fatal = e;
        else if (keywords.reduce((n, k) => n + k.failed, 0) > Math.max(3, total * 0.1)) fatal = e;
      }
      done++;
      onProgress({ done, total });
    }
  }
  const startedAt = now().toISOString();
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
  const failed = keywords.reduce((n, k) => n + k.failed, 0) + (total - done);
  return {
    clientId: client.id,
    startedAt,
    finishedAt: now().toISOString(),
    status: signal?.aborted ? 'stopped' : fatal ? 'failed' : failed ? 'partial' : 'done',
    error: fatal ? fatal.message : null,
    provider: provider.name,
    searches: done,
    business: { name: client.business.name, placeId: client.business.placeId ?? null, lat: client.business.lat, lng: client.business.lng },
    grid: { ...client.grid },
    keywords,
  };
}

/**
 * The figures a report shows for one keyword. Points where the business wasn't in
 * the top 20 count as 21 in the average, the usual way rank grid tools do it.
 */
export function summarise(k) {
  const scanned = k.points.filter((p) => !p.error);
  const found = scanned.filter((p) => p.rank != null);
  const average = scanned.length ? scanned.reduce((s, p) => s + (p.rank ?? 21), 0) / scanned.length : null;
  return {
    keyword: k.keyword,
    points: scanned.length,
    found: found.length,
    top3: found.filter((p) => p.rank <= 3).length,
    average: average == null ? null : Math.round(average * 10) / 10,
  };
}

/** The businesses that show up most often in the top three, for a keyword. */
export function competitors(k, business, limit = 5) {
  const counts = new Map();
  for (const p of k.points) for (const r of p.top ?? []) {
    const key = r.placeId || r.title;
    const c = counts.get(key) ?? { title: r.title, placeId: r.placeId, top3: 0 };
    c.top3++;
    counts.set(key, c);
  }
  return [...counts.values()]
    .map((c) => ({ ...c, you: (business.placeId && c.placeId === business.placeId) || (!business.placeId && c.title === business.name) }))
    .sort((a, b) => b.top3 - a.top3 || a.title.localeCompare(b.title))
    .slice(0, limit);
}

/** The bucket a rank falls in, for colours and the legend. */
export function bucket(rank) {
  if (rank == null) return 5;
  if (rank <= 3) return 1;
  if (rank <= 7) return 2;
  if (rank <= 13) return 3;
  if (rank <= 20) return 4;
  return 5;
}
