// Search providers: given a keyword and a point, the Google Maps results there.
//
// SerpApi (serpapi.com) runs the search from the exact point and returns the list,
// with each business's Google place ID. The demo provider makes up believable
// results for made-up businesses, so you can try Pinfield without a key.

import { distanceKm } from './grid.js';

export class ProviderError extends Error {
  constructor(message, { retry = false } = {}) { super(message); this.retry = retry; }
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** Turns SerpApi's Google Maps answer into Pinfield's result list. */
export function readSerpApi(json) {
  if (json?.error) {
    if (/hasn't returned any results|no results/i.test(json.error)) return [];
    throw new ProviderError(`SerpApi said: ${json.error}`);
  }
  if (Array.isArray(json?.local_results)) {
    return json.local_results.map((r, i) => ({
      position: num(r.position) ?? i + 1,
      title: String(r.title ?? ''),
      placeId: r.place_id ? String(r.place_id) : null,
      address: r.address ? String(r.address) : '',
      lat: num(r.gps_coordinates?.latitude),
      lng: num(r.gps_coordinates?.longitude),
      rating: num(r.rating),
      reviews: num(r.reviews),
      category: r.type ? String(r.type) : '',
    }));
  }
  // A search that matches one place exactly shows that place on its own.
  const p = json?.place_results;
  if (p) return [{ position: 1, title: String(p.title ?? ''), placeId: p.place_id ? String(p.place_id) : null, address: String(p.address ?? ''), lat: num(p.gps_coordinates?.latitude), lng: num(p.gps_coordinates?.longitude), rating: num(p.rating), reviews: num(p.reviews), category: String(p.type ?? '') }];
  return [];
}

/**
 * @param {{ apiKey: string, fetch?: typeof fetch, language?: string, timeoutMs?: number }} o
 */
export function serpApi({ apiKey, fetch: fetchFn = globalThis.fetch, language = 'en', timeoutMs = 30000 }) {
  if (!apiKey) throw new Error('SerpApi needs an API key.');
  async function call(params) {
    const url = new URL('https://serpapi.com/search.json');
    for (const [k, v] of Object.entries({ engine: 'google_maps', type: 'search', hl: language, ...params, api_key: apiKey })) if (v != null && v !== '') url.searchParams.set(k, String(v));
    let res;
    try {
      res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } });
    } catch {
      throw new ProviderError("SerpApi didn't answer in time.", { retry: true });
    }
    let json = null;
    try { json = await res.json(); } catch { /* not JSON */ }
    if (res.status === 401 || res.status === 403) throw new ProviderError("SerpApi didn't accept the API key. Check SERPAPI_KEY.");
    if (res.status === 429) throw new ProviderError('SerpApi says the plan has run out of searches, or too many are running at once.', { retry: true });
    if (res.status >= 500) throw new ProviderError(`SerpApi had a problem (${res.status}).`, { retry: true });
    if (!json) throw new ProviderError(`SerpApi sent an answer Pinfield couldn't read (${res.status}).`);
    return readSerpApi(json);
  }
  return {
    name: 'serpapi',
    /** The map results for a keyword, as seen from one point. */
    search: ({ keyword, lat, lng, zoom = 14 }) => call({ q: keyword, ll: `@${lat},${lng},${zoom}z` }),
    /** Look up a business by name and area, to get its place ID and location. */
    find: ({ query, lat, lng }) => call({ q: query, ...(lat != null && lng != null ? { ll: `@${lat},${lng},13z` } : {}) }),
  };
}

// ---------- demo ----------

// Made-up businesses around one spot, used only by the demo provider.
const CENTRE = { lat: 43.6532, lng: -79.3832 };
const NAMES = [
  'Maple & Main Dental', 'Harbourfront Dental Care', 'Queen West Smiles', 'Bay Street Dental', 'Kensington Family Dentistry',
  'Yorkville Dental Studio', 'Union Station Dental', 'Spadina Dental Group', 'Riverdale Dental', 'Annex Dental',
  'Lakeshore Dental Centre', 'St. Lawrence Dental', 'Liberty Village Dental', 'Cabbagetown Dental', 'Distillery Dental',
  'Chinatown Dental Clinic', 'Rosedale Dental', 'Leslieville Smiles', 'Parkdale Dental', 'Corktown Dental',
  'Garden District Dental', 'Moss Park Dentistry', 'Trinity Bellwoods Dental', 'Grange Park Dental', 'Church Street Dental',
  'Dundas Square Dental', 'Little Italy Dental', 'Fort York Dental', 'CityPlace Dental', 'Regent Park Dental',
];

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

export const DEMO_PLACES = NAMES.map((title, i) => {
  // The first business sits in the middle; the others are spread up to about 4 km away.
  const a = hash(`a${i}`) * Math.PI * 2, d = i === 0 ? 0 : 0.4 + hash(`d${i}`) * 3.8;
  return {
    title,
    placeId: `demo-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    address: `${10 + Math.floor(hash(`n${i}`) * 890)} ${['Queen St W', 'King St E', 'Dundas St W', 'Bloor St', 'College St', 'Front St'][i % 6]}, Toronto`,
    lat: Math.round((CENTRE.lat + (Math.sin(a) * d) / 111.32) * 1e6) / 1e6,
    lng: Math.round((CENTRE.lng + (Math.cos(a) * d) / (111.32 * Math.cos((CENTRE.lat * Math.PI) / 180))) * 1e6) / 1e6,
    prominence: i === 0 ? 1.7 : 0.4 + hash(`p${i}`) * 1.4,
    rating: Math.round((3.8 + hash(`r${i}`) * 1.2) * 10) / 10,
    reviews: Math.floor(20 + hash(`v${i}`) * 600),
    category: 'Dentist',
  };
});

/** Believable made-up results: nearer and better-known businesses rank higher, with some noise. */
export function demoProvider({ seed = 'pinfield' } = {}) {
  const results = (keyword, point) => DEMO_PLACES
    .map((p) => {
      const km = distanceKm(point, p);
      const taste = hash(`${seed}|${keyword}|${p.title}`) * 1.6; // how well each place fits the keyword
      const noise = hash(`${seed}|${keyword}|${p.title}|${point.lat.toFixed(3)}|${point.lng.toFixed(3)}`) * 0.9;
      return { p, score: km - p.prominence - taste + noise };
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, 20)
    .map(({ p }, i) => ({ position: i + 1, title: p.title, placeId: p.placeId, address: p.address, lat: p.lat, lng: p.lng, rating: p.rating, reviews: p.reviews, category: p.category }));
  return {
    name: 'demo',
    search: async ({ keyword, lat, lng }) => results(keyword, { lat, lng }),
    find: async ({ query }) => {
      const words = String(query ?? '').toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      const hits = DEMO_PLACES.filter((p) => words.some((w) => p.title.toLowerCase().includes(w)));
      return (hits.length ? hits : DEMO_PLACES.slice(0, 5)).slice(0, 8).map((p, i) => ({ position: i + 1, title: p.title, placeId: p.placeId, address: p.address, lat: p.lat, lng: p.lng, rating: p.rating, reviews: p.reviews, category: p.category }));
    },
  };
}
