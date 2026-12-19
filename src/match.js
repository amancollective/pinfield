// Finding the business in a list of map results.

const STOP = new Set(['the', 'and', 'inc', 'ltd', 'llc', 'llp', 'co', 'corp', 'limited', 'company', 'pllc', 'pc', 'plc']);

/** Lower case, no accents or punctuation, "&" as "and", without words like "Inc". */
export function normaliseName(name) {
  return String(name ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .join(' ');
}

/** True when a result is the business. Google's place ID is certain; the name is the fallback. */
export function isBusiness(result, business) {
  if (business.placeId && result.placeId) return business.placeId === result.placeId;
  const a = normaliseName(result.title), b = normaliseName(business.name);
  return Boolean(a) && a === b;
}

/** The business's position in the results, or null when it isn't there. */
export function rankOf(results, business) {
  const hit = results.find((r) => isBusiness(r, business));
  return hit ? hit.position : null;
}
