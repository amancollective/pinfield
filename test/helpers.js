import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pinfield-'));

export const clientInput = (over = {}) => ({
  name: 'Maple & Main Dental',
  business: { name: 'Maple & Main Dental', placeId: 'demo-maple-main-dental', address: '1 Queen St W', lat: 43.6532, lng: -79.3832 },
  keywords: 'dentist near me\nemergency dentist',
  grid: { size: 5, radiusKm: 2, zoom: 14 },
  schedule: 'weekly',
  ...over,
});

/** A provider that answers from a function, and counts calls. */
export function fakeProvider(answer) {
  const p = { name: 'fake', calls: [], search: async (q) => { p.calls.push(q); return answer(q, p.calls.length); }, find: async () => [{ position: 1, title: 'Found Co', placeId: 'pid', address: 'A', lat: 1, lng: 2 }, { position: 2, title: 'No Location', placeId: 'x', lat: null, lng: null }] };
  return p;
}
