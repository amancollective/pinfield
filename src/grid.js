// The grid of points around a business, where each search is run from.

export const GRID_SIZES = [3, 5, 7, 9, 11, 13];
const KM_PER_DEGREE = 111.32;

/**
 * Points in rows from north to south, each row from west to east.
 * @param {{ lat: number, lng: number, size: number, radiusKm: number }} o
 *   size: points along each side (odd, so the business sits in the middle)
 *   radiusKm: from the middle to the edge of the grid
 */
export function makeGrid({ lat, lng, size, radiusKm }) {
  if (!GRID_SIZES.includes(size)) throw new Error(`The grid should be ${GRID_SIZES.join(', ')} points across.`);
  const half = (size - 1) / 2;
  const step = size > 1 ? radiusKm / half : 0;
  const kmPerLng = KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  const points = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const north = (half - row) * step, east = (col - half) * step;
      points.push({ row, col, lat: round(lat + north / KM_PER_DEGREE), lng: round(lng + east / kmPerLng) });
    }
  }
  return points;
}

const round = (v) => Math.round(v * 1e7) / 1e7;

/** Straight-line distance in kilometres. */
export function distanceKm(a, b) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
