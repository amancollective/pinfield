import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid, distanceKm, GRID_SIZES } from '../src/grid.js';
import { normaliseName, isBusiness, rankOf } from '../src/match.js';
import { isDue, nextRun } from '../src/schedule.js';

test('the grid is centred on the business and evenly spaced', () => {
  const g = makeGrid({ lat: 43.65, lng: -79.38, size: 7, radiusKm: 3 });
  assert.equal(g.length, 49);
  const mid = g[24];
  assert.deepEqual([mid.row, mid.col, mid.lat, mid.lng], [3, 3, 43.65, -79.38]);
  assert.ok(g[0].lat > mid.lat && g[0].lng < mid.lng, 'first point is north-west');
  // The edge is 3 km from the middle, and neighbours are 1 km apart.
  assert.ok(Math.abs(distanceKm(mid, g[21]) - 3) < 0.01);
  assert.ok(Math.abs(distanceKm(mid, g[3]) - 3) < 0.01);
  assert.ok(Math.abs(distanceKm(g[0], g[1]) - 1) < 0.01);
  assert.throws(() => makeGrid({ lat: 0, lng: 0, size: 4, radiusKm: 1 }), /3, 5, 7/);
  assert.deepEqual(GRID_SIZES, [3, 5, 7, 9, 11, 13]);
});

test('distance', () => {
  assert.ok(Math.abs(distanceKm({ lat: 51.5007, lng: -0.1246 }, { lat: 48.8584, lng: 2.2945 }) - 340.5) < 1);
});

test('names are compared without case, accents, punctuation or company words', () => {
  assert.equal(normaliseName('Café Olé & Co., Inc.'), 'cafe ole');
  assert.equal(normaliseName("Joe's Plumbing LLC"), 'joes plumbing');
  assert.ok(isBusiness({ title: 'MAPLE AND MAIN DENTAL' }, { name: 'Maple & Main Dental' }));
  assert.ok(!isBusiness({ title: 'Maple & Main Dental Clinic' }, { name: 'Maple & Main Dental' }));
});

test('the place ID wins over the name', () => {
  const biz = { name: 'Maple & Main Dental', placeId: 'P1' };
  assert.ok(isBusiness({ title: 'Renamed', placeId: 'P1' }, biz));
  assert.ok(!isBusiness({ title: 'Maple & Main Dental', placeId: 'P2' }, biz));
  const results = [{ position: 1, title: 'A', placeId: 'X' }, { position: 2, title: 'B', placeId: 'P1' }];
  assert.equal(rankOf(results, biz), 2);
  assert.equal(rankOf(results, { name: 'Nobody', placeId: 'P9' }), null);
});

test('weekly and monthly scans come due', () => {
  const c = { schedule: 'weekly', createdAt: '2026-01-01T00:00:00Z' };
  assert.ok(isDue(c, null, new Date('2026-01-01T00:00:01Z')), 'never scanned');
  assert.ok(!isDue(c, '2026-01-01T06:00:00Z', new Date('2026-01-07T06:00:00Z')));
  assert.ok(isDue(c, '2026-01-01T06:00:00Z', new Date('2026-01-08T05:30:00Z')), 'an hour early is fine');
  assert.ok(!isDue({ ...c, schedule: 'monthly' }, '2026-01-01T06:00:00Z', new Date('2026-01-20T00:00:00Z')));
  assert.ok(isDue({ ...c, schedule: 'monthly' }, '2026-01-01T06:00:00Z', new Date('2026-01-31T06:00:00Z')));
  assert.equal(nextRun({ schedule: 'off' }, null), null);
  assert.ok(!isDue({ schedule: 'off' }, null));
});
