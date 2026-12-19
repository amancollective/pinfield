import test from 'node:test';
import assert from 'node:assert/strict';
import { serpApi, readSerpApi, demoProvider, DEMO_PLACES, ProviderError } from '../src/providers.js';

const sample = {
  search_metadata: { status: 'Success' },
  local_results: [
    { position: 1, title: 'Bay Street Dental', place_id: 'ChIJ1', address: '1 Bay St', gps_coordinates: { latitude: 43.64, longitude: -79.37 }, rating: 4.8, reviews: 210, type: 'Dentist' },
    { position: 2, title: 'Maple & Main Dental', place_id: 'ChIJ2', gps_coordinates: { latitude: 43.65, longitude: -79.38 } },
  ],
};

test("SerpApi's answer is read into results", () => {
  const r = readSerpApi(sample);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { position: 1, title: 'Bay Street Dental', placeId: 'ChIJ1', address: '1 Bay St', lat: 43.64, lng: -79.37, rating: 4.8, reviews: 210, category: 'Dentist' });
  assert.equal(r[1].rating, null);
  const one = readSerpApi({ place_results: { title: 'Only One', place_id: 'P', gps_coordinates: { latitude: 1, longitude: 2 } } });
  assert.equal(one[0].position, 1);
  assert.deepEqual(readSerpApi({ error: "Google hasn't returned any results for this query." }), []);
  assert.throws(() => readSerpApi({ error: 'Invalid API key.' }), /SerpApi said: Invalid API key/);
});

function fakeFetch(status, body) {
  const calls = [];
  const fn = async (url) => { calls.push(new URL(url)); return { status, json: async () => body }; };
  fn.calls = calls;
  return fn;
}

test('searches run from the point, with the keyword and zoom', async () => {
  const f = fakeFetch(200, sample);
  const p = serpApi({ apiKey: 'k123', fetch: f, language: 'fr' });
  const r = await p.search({ keyword: 'dentist near me', lat: 43.6532, lng: -79.3832, zoom: 15 });
  assert.equal(r.length, 2);
  const u = f.calls[0];
  assert.equal(u.origin + u.pathname, 'https://serpapi.com/search.json');
  assert.equal(u.searchParams.get('engine'), 'google_maps');
  assert.equal(u.searchParams.get('type'), 'search');
  assert.equal(u.searchParams.get('q'), 'dentist near me');
  assert.equal(u.searchParams.get('ll'), '@43.6532,-79.3832,15z');
  assert.equal(u.searchParams.get('hl'), 'fr');
  assert.equal(u.searchParams.get('api_key'), 'k123');
  await p.find({ query: 'Maple Main Toronto' });
  assert.equal(f.calls[1].searchParams.get('ll'), null);
});

test('provider problems say what to do, and say when to try again', async () => {
  const bad = serpApi({ apiKey: 'k', fetch: fakeFetch(401, { error: 'Invalid API key.' }) });
  await assert.rejects(bad.search({ keyword: 'x', lat: 0, lng: 0 }), (e) => e instanceof ProviderError && !e.retry && /SERPAPI_KEY/.test(e.message));
  const busy = serpApi({ apiKey: 'k', fetch: fakeFetch(429, {}) });
  await assert.rejects(busy.search({ keyword: 'x', lat: 0, lng: 0 }), (e) => e.retry);
  const down = serpApi({ apiKey: 'k', fetch: async () => { throw new Error('socket'); } });
  await assert.rejects(down.search({ keyword: 'x', lat: 0, lng: 0 }), (e) => e.retry && /in time/.test(e.message));
  assert.throws(() => serpApi({}), /API key/);
});

test('the demo is made up, believable and repeatable', async () => {
  const d = demoProvider();
  const at = { keyword: 'dentist near me', lat: DEMO_PLACES[0].lat, lng: DEMO_PLACES[0].lng };
  const a = await d.search(at), b = await d.search(at);
  assert.deepEqual(a, b);
  assert.equal(a.length, 20);
  assert.ok(a.slice(0, 3).some((r) => r.title === 'Maple & Main Dental'), 'the business ranks well next door');
  const far = await d.search({ ...at, lat: at.lat + 0.05 });
  assert.ok(!far.slice(0, 3).some((r) => r.title === 'Maple & Main Dental'), 'and worse far away');
  assert.equal((await d.find({ query: 'harbourfront' }))[0].title, 'Harbourfront Dental Care');
});
