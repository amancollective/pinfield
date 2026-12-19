// Keeps clients and scans as JSON files in one folder. Small, readable, easy to
// back up: copy the folder.
//   data/clients.json      every client
//   data/scans/<id>.json   one file per scan
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GRID_SIZES } from './grid.js';
import { SCHEDULES } from './schedule.js';

const KEEP_SCANS = 60;

export const newId = () => crypto.randomBytes(8).toString('hex');
/** Report links are long and random, so nobody can guess another client's. */
export const newSlug = () => crypto.randomBytes(12).toString('base64url');

export class InputError extends Error {}

/** Checks a client from the admin screen, and returns it cleaned up. */
export function checkClient(input, existing = {}) {
  const problems = [];
  const s = (v, max) => String(v ?? '').trim().slice(0, max);
  const name = s(input.name, 100);
  if (!name) problems.push('Give the client a name.');
  const b = input.business ?? {};
  const business = { name: s(b.name, 150), placeId: s(b.placeId, 200) || null, address: s(b.address, 250), lat: Number(b.lat), lng: Number(b.lng) };
  if (!business.name) problems.push("Add the business's name exactly as it shows on Google Maps.");
  if (!(Math.abs(business.lat) <= 90) || !(Math.abs(business.lng) <= 180) || b.lat === '' || b.lng === '' || b.lat == null || b.lng == null) problems.push('Find the business on the map, or enter its latitude and longitude.');
  const keywords = [...new Set((Array.isArray(input.keywords) ? input.keywords : String(input.keywords ?? '').split('\n')).map((k) => s(k, 80)).filter(Boolean))];
  if (!keywords.length) problems.push('Add at least one keyword, like "dentist near me".');
  if (keywords.length > 10) problems.push('Use up to 10 keywords per client.');
  const g = input.grid ?? {};
  const grid = { size: Number(g.size ?? 7), radiusKm: Number(g.radiusKm ?? 3), zoom: Number(g.zoom ?? 14) };
  if (!GRID_SIZES.includes(grid.size)) problems.push(`The grid should be ${GRID_SIZES.join(', ')} points across.`);
  if (!(grid.radiusKm >= 0.2 && grid.radiusKm <= 50)) problems.push('The distance to the edge of the grid should be between 0.2 and 50 km.');
  if (!(Number.isInteger(grid.zoom) && grid.zoom >= 10 && grid.zoom <= 18)) problems.push('The map zoom should be a whole number from 10 to 18.');
  const schedule = SCHEDULES[input.schedule] !== undefined ? input.schedule : 'off';
  const language = /^[a-z]{2}(-[A-Z]{2})?$/.test(String(input.language ?? 'en')) ? String(input.language ?? 'en') : 'en';
  if (problems.length) throw new InputError(problems.join(' '));
  return {
    id: existing.id ?? newId(),
    slug: existing.slug ?? newSlug(),
    createdAt: existing.createdAt ?? new Date().toISOString(),
    scans: existing.scans ?? [],
    name, business, keywords, grid, schedule, language,
  };
}

export class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(path.join(dir, 'scans'), { recursive: true });
    this.file = path.join(dir, 'clients.json');
    this.clients = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')).clients ?? [] : [];
  }

  #write(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, file);
  }
  #saveClients() { this.#write(this.file, { clients: this.clients }); }

  list() { return this.clients; }
  get(id) { return this.clients.find((c) => c.id === id) ?? null; }
  bySlug(slug) { return this.clients.find((c) => c.slug === slug) ?? null; }

  add(input) {
    const c = checkClient(input);
    this.clients.push(c);
    this.#saveClients();
    return c;
  }
  update(id, input) {
    const i = this.clients.findIndex((c) => c.id === id);
    if (i < 0) return null;
    this.clients[i] = checkClient(input, this.clients[i]);
    this.#saveClients();
    return this.clients[i];
  }
  remove(id) {
    const c = this.get(id);
    if (!c) return false;
    for (const s of c.scans) fs.rmSync(this.#scanFile(s), { force: true });
    this.clients = this.clients.filter((x) => x.id !== id);
    this.#saveClients();
    return true;
  }

  #scanFile(id) {
    if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('Bad scan id.');
    return path.join(this.dir, 'scans', `${id}.json`);
  }
  saveScan(scan) {
    this.#write(this.#scanFile(scan.id), scan);
    const c = this.get(scan.clientId);
    if (c && !c.scans.includes(scan.id)) {
      c.scans.unshift(scan.id);
      for (const old of c.scans.splice(KEEP_SCANS)) fs.rmSync(this.#scanFile(old), { force: true });
      this.#saveClients();
    }
    return scan;
  }
  scan(id) {
    try { return JSON.parse(fs.readFileSync(this.#scanFile(id), 'utf8')); } catch { return null; }
  }
  /** The client's scans, newest first. */
  scans(client) { return client.scans.map((id) => this.scan(id)).filter(Boolean); }
  /** The newest finished scan, and the one before it for comparison. */
  latest(client) {
    const finished = this.scans(client).filter((s) => s.status === 'done' || s.status === 'partial');
    return { scan: finished[0] ?? null, previous: finished[1] ?? null };
  }
}
