// Runs scans one at a time, in the background, and starts scheduled ones.
import { runScan, searchesFor } from './scan.js';
import { isDue } from './schedule.js';
import { newId } from './store.js';

export class Runner {
  /** @param {{ store: import('./store.js').Store, provider: object, concurrency?: number, log?: Function, scanOptions?: object }} o */
  constructor({ store, provider, concurrency = 4, log = console.log, scanOptions = {} }) {
    Object.assign(this, { store, provider, concurrency, log, scanOptions });
    this.queue = [];
    this.active = null;
    this.progress = new Map();
    this.idle = Promise.resolve();
  }

  /** Marks scans that were running when the server stopped, so they don't look stuck. */
  recover() {
    for (const c of this.store.list()) for (const s of this.store.scans(c)) {
      if (s.status === 'queued' || s.status === 'running') this.store.saveScan({ ...s, status: 'stopped', error: 'The server restarted during this scan.' });
    }
  }

  busy(clientId) {
    return this.queue.some((q) => q.clientId === clientId) || this.active?.clientId === clientId;
  }

  /** Queues a scan and returns its id. */
  start(clientId, reason = 'by hand') {
    const client = this.store.get(clientId);
    if (!client) throw new Error('No such client.');
    if (this.busy(clientId)) return null;
    const scan = { id: newId(), clientId, status: 'queued', reason, queuedAt: new Date().toISOString(), searches: searchesFor(client), keywords: [] };
    this.store.saveScan(scan);
    this.queue.push(scan);
    this.progress.set(scan.id, { done: 0, total: scan.searches });
    this.idle = this.#pump();
    return scan.id;
  }

  async #pump() {
    if (this.active) return this.idle;
    while (this.queue.length) {
      const job = this.queue.shift();
      const client = this.store.get(job.clientId);
      if (!client) continue;
      this.active = job;
      this.store.saveScan({ ...job, status: 'running' });
      let result;
      try {
        result = await runScan(client, { provider: this.provider, concurrency: this.concurrency, onProgress: (p) => this.progress.set(job.id, p), ...this.scanOptions });
      } catch (e) {
        result = { clientId: client.id, status: 'failed', error: e.message, keywords: [] };
      }
      this.store.saveScan({ ...job, ...result, id: job.id, reason: job.reason });
      this.log(`Scan for ${client.name}: ${result.status}${result.error ? ` (${result.error})` : ''}`);
      this.progress.delete(job.id);
      this.active = null;
    }
  }

  /** The scan as stored, with live progress while it runs. */
  status(scanId) {
    const s = this.store.scan(scanId);
    if (!s) return null;
    return { ...s, progress: this.progress.get(scanId) ?? null };
  }

  /** Starts any scheduled scans that are due. */
  tick(now = new Date()) {
    const started = [];
    for (const c of this.store.list()) {
      const last = this.store.scans(c).find((s) => ['done', 'partial', 'failed'].includes(s.status));
      if (isDue(c, last?.finishedAt ?? null, now) && !this.busy(c.id)) {
        const id = this.start(c.id, 'scheduled');
        if (id) started.push(id);
      }
    }
    return started;
  }
}
