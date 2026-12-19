// The client report: one page per scan, readable without signing in, with no
// scripts at all. Each keyword gets a map of the grid, its averages, the change
// since the last scan and the businesses that most often beat the client.
import { summarise, competitors, bucket } from './scan.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MAP = 560;
export const OSM_TILES = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors', link: 'https://www.openstreetmap.org/copyright' };

/** Web Mercator: degrees to pixels at a zoom level. */
export function toPixels(lat, lng, z) {
  const s = 256 * 2 ** z, r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  return { x: ((lng + 180) / 360) * s, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s };
}

/** The closest zoom that fits all the points, with room around them. */
export function fitZoom(points, size = MAP, pad = 70) {
  for (let z = 18; z >= 3; z--) {
    const px = points.map((p) => toPixels(p.lat, p.lng, z));
    const w = Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x));
    const h = Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y));
    if (w <= size - pad * 2 && h <= size - pad * 2) return z;
  }
  return 3;
}

/** One keyword's grid on a map, as HTML: map tiles underneath, an SVG of the points on top. */
export function mapHtml(k, scan, tiles) {
  const pts = k.points;
  const z = fitZoom(pts);
  const raw = pts.map((p) => toPixels(p.lat, p.lng, z));
  const minX = Math.min(...raw.map((p) => p.x)), maxX = Math.max(...raw.map((p) => p.x));
  const minY = Math.min(...raw.map((p) => p.y)), maxY = Math.max(...raw.map((p) => p.y));
  // Tiles come in whole zoom levels, so stretch the map a little (up to twice) to fill the box.
  const k2 = Math.min(2, (MAP - 140) / Math.max(maxX - minX, maxY - minY, 1));
  const cx = (maxX + minX) / 2, cy = (maxY + minY) / 2;
  const ox = cx - MAP / 2 / k2, oy = cy - MAP / 2 / k2;
  const px = raw.map((p) => ({ x: (p.x - ox) * k2 + ox, y: (p.y - oy) * k2 + oy }));
  const T = 256 * k2;
  const pct = (v) => `${Math.round((v / MAP) * 100000) / 1000}%`;
  const out = [`<div class="map" role="img" aria-label="Map of ${pts.length} points for ${esc(k.keyword)}">`];
  if (tiles?.url) {
    const n = 2 ** z;
    for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + MAP / k2) / 256); ty++) {
      for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + MAP / k2) / 256); tx++) {
        if (ty < 0 || ty >= n) continue;
        const src = tiles.url.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty);
        out.push(`<img class="tile" alt="" src="${esc(src)}" style="left:${pct((tx * 256 - ox) * k2)};top:${pct((ty * 256 - oy) * k2)};width:${pct(T)};height:${pct(T)}">`);
      }
    }
  }
  // Points: a coloured circle with the rank, or 20+ when the business wasn't in the list.
  const step = pts.length > 1 ? Math.min(...px.slice(1).map((p, i) => Math.hypot(p.x - px[i].x, p.y - px[i].y) || Infinity)) : 60;
  const r = Math.max(9, Math.min(22, step * 0.42));
  const svg = [`<svg viewBox="0 0 ${MAP} ${MAP}" aria-hidden="true">`];
  // The point nearest the business gets an orange ring.
  const biz = toPixels(scan.business.lat, scan.business.lng, z);
  const bz = { x: (biz.x - ox) * k2 + ox, y: (biz.y - oy) * k2 + oy };
  let home = 0;
  px.forEach((p, i) => { if (Math.hypot(p.x - bz.x, p.y - bz.y) < Math.hypot(px[home].x - bz.x, px[home].y - bz.y)) home = i; });
  pts.forEach((p, i) => {
    const x = px[i].x - ox, y = px[i].y - oy;
    const label = p.error ? '?' : p.rank == null ? '20+' : String(p.rank);
    const b = p.error ? 0 : bucket(p.rank);
    svg.push(`<g class="pt b${b}${i === home ? ' home' : ''}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}"/><text x="${x.toFixed(1)}" y="${(y + r * 0.34).toFixed(1)}" font-size="${(label.length > 2 ? r * 0.72 : r * 0.9).toFixed(1)}">${label}</text></g>`);
  });
  svg.push('</svg>');
  out.push(svg.join(''));
  if (tiles?.url && tiles.attribution) out.push(`<a class="credit" href="${esc(tiles.link || '#')}">${esc(tiles.attribution)}</a>`);
  out.push('</div>');
  return out.join('');
}

const fmtDate = (iso, lang = 'en') => new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function change(now, before) {
  if (now.average == null || before?.average == null) return '';
  const d = Math.round((before.average - now.average) * 10) / 10;
  if (Math.abs(d) < 0.1) return '<span class="chg same">No change since last scan</span>';
  return d > 0 ? `<span class="chg up">Up ${d} places since last scan</span>` : `<span class="chg down">Down ${-d} places since last scan</span>`;
}

/**
 * @param {{ client: object, scan: object, previous?: object, agency?: string, tiles?: object|null, demo?: boolean }} o
 * @returns {string} a whole HTML page
 */
export function renderReport({ client, scan, previous = null, agency = '', tiles = OSM_TILES, demo = false }) {
  const lang = client.language || 'en';
  const n = scan.grid.size;
  const spacing = n > 1 ? (scan.grid.radiusKm * 2) / (n - 1) : 0;
  const sections = scan.keywords.map((k) => {
    const s = summarise(k);
    const before = previous?.keywords.find((x) => x.keyword === k.keyword);
    const comp = competitors(k, scan.business);
    return `<section class="kw">
  <h2>${esc(k.keyword)}</h2>
  <div class="stats">
    <div class="stat"><span class="big">${s.average == null ? '–' : s.average}</span><span class="lab">Average rank</span>${change(s, before && summarise(before))}</div>
    <div class="stat"><span class="big">${s.top3}<small>/${s.points}</small></span><span class="lab">Points in the top 3</span></div>
    <div class="stat"><span class="big">${s.found}<small>/${s.points}</small></span><span class="lab">Points in the top 20</span></div>
  </div>
  <div class="split">
    ${mapHtml(k, scan, tiles)}
    <div class="comp">
      <h3>Most often in the top 3</h3>
      <ol>${comp.map((c) => `<li${c.you ? ' class="you"' : ''}><span>${esc(c.title)}${c.you ? ' <b>(you)</b>' : ''}</span><span class="n">${c.top3} of ${k.points.length}</span></li>`).join('') || '<li>No results.</li>'}</ol>
      ${k.failed ? `<p class="warn">${k.failed} point${k.failed === 1 ? '' : 's'} couldn't be checked and show as ?.</p>` : ''}
    </div>
  </div>
</section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(client.name)}: local visibility report</title>
<style>${REPORT_CSS}</style>
</head>
<body>
${demo ? '<p class="demo">This is an example report with made-up businesses and rankings.</p>' : ''}
<header class="head">
  <p class="agency">${esc(agency || 'Local visibility report')}</p>
  <h1>${esc(client.name)}</h1>
  <p class="meta">${esc(scan.business.name)}${client.business.address ? ` · ${esc(client.business.address)}` : ''}</p>
  <p class="meta">Scanned ${esc(fmtDate(scan.finishedAt, lang))} · ${n} × ${n} grid, ${spacing.toFixed(spacing < 1 ? 2 : 1)} km between points</p>
</header>
<main>
<div class="legend" aria-label="What the colours mean"><span class="b1">1–3</span><span class="b2">4–7</span><span class="b3">8–13</span><span class="b4">14–20</span><span class="b5">20+</span><span class="home">Orange ring: the business</span></div>
${sections}
<section class="how">
  <h2>How to read this</h2>
  <p>Each circle is a spot around the business where we searched Google Maps for the keyword, as a customer standing there would. The number is where ${esc(scan.business.name)} came in the list. <b>20+</b> means it wasn't in the first 20 results.</p>
  <p>The average counts 20+ as 21. Rankings move from day to day, so look at the trend over several scans rather than any one number.</p>
</section>
</main>
<footer class="foot">Made with <a href="https://github.com/amancollective/pinfield">Pinfield</a></footer>
</body>
</html>`;
}

const REPORT_CSS = `
:root{--ink:#14161F;--body:#3F3F46;--mute:#6B6B74;--line:#E6E6E9;--paper:#F5F1E8;--blue:#1D3BFF;--orange:#FF6A3D}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.55 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
.demo{margin:0;background:#FFF6D6;color:#5C4300;text-align:center;padding:8px 16px;font-size:14px}
.head{background:var(--paper);padding:40px 24px 32px}.head>*{max-width:1040px;margin-left:auto;margin-right:auto}
.agency{margin-bottom:4px;font-weight:600;color:var(--blue);letter-spacing:.02em}
h1{font-size:clamp(28px,5vw,44px);line-height:1.1;letter-spacing:-.02em;margin-top:0;margin-bottom:8px}
.meta{margin-top:0;margin-bottom:2px;color:var(--body)}
main{max-width:1040px;margin:0 auto;padding:24px}
.legend{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 8px}.legend span{font:600 13px/1 ui-monospace,Menlo,monospace;padding:6px 10px;border-radius:999px}
.legend .b1,.pt.b1 circle{background:#1D3BFF;fill:#1D3BFF}.legend .b1{color:#fff}
.legend .b2,.pt.b2 circle{background:#6F83FF;fill:#6F83FF}.legend .b2{color:#14161F}
.legend .b3,.pt.b3 circle{background:#C9D0FF;fill:#C9D0FF}
.legend .b4,.pt.b4 circle{background:#FFC6AF;fill:#FFC6AF}
.legend .b5,.pt.b5 circle{background:#FF6A3D;fill:#FF6A3D}
.pt.b0 circle{fill:#B4B4BC}
.legend .home{background:#fff;border:3px solid var(--orange);padding:3px 8px;font-family:Inter,system-ui,sans-serif;font-weight:500}
.pt circle{stroke:#fff;stroke-width:2}.pt text{text-anchor:middle;font-family:ui-monospace,Menlo,monospace;font-weight:700;fill:#14161F}.pt.b1 text{fill:#fff}
.pt.home circle{stroke:var(--orange);stroke-width:4}
.kw{border-top:1px solid var(--line);padding:28px 0}
.kw h2{font-size:24px;letter-spacing:-.01em;margin:0 0 14px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px}
.stat{background:#F7F7F8;border-radius:10px;padding:14px 16px}
.big{display:block;font:600 34px/1.1 ui-monospace,Menlo,monospace;letter-spacing:-.02em}.big small{font-size:18px;color:var(--mute)}
.lab{display:block;color:var(--body);font-size:14px}
.chg{display:inline-block;margin-top:6px;font-size:13px;font-weight:600;border-radius:6px;padding:2px 8px}
.chg.up{background:#E7F7EC;color:#146C2E}.chg.down{background:#FDECEA;color:#A1281B}.chg.same{background:#F0F0F2;color:var(--body)}
.split{display:grid;grid-template-columns:minmax(0,560px) minmax(0,1fr);gap:24px;align-items:start}
.map{position:relative;width:100%;aspect-ratio:1;overflow:hidden;border-radius:12px;background:#EDE9E0}
.map .tile{position:absolute;display:block;max-width:none}
.map svg{position:absolute;inset:0;width:100%;height:100%}
.credit{position:absolute;right:0;bottom:0;background:rgba(255,255,255,.85);font-size:11px;padding:2px 6px;color:#333;text-decoration:none}
.comp h3{font-size:16px;margin:0 0 8px}.comp ol{margin:0;padding-left:20px}.comp li{padding:6px 0;border-bottom:1px solid var(--line)}
.comp li span{display:inline}.comp .n{float:right;color:var(--mute);font-size:14px;margin-left:8px}.comp .you{font-weight:600}
.warn{color:#A1281B;font-size:14px}
.how{border-top:1px solid var(--line);padding-top:24px;color:var(--body)}.how h2{color:var(--ink);font-size:20px}
.foot{text-align:center;color:var(--mute);font-size:13px;padding:24px}.foot a{color:inherit}
@media (max-width:760px){.split{grid-template-columns:1fr}.stats{grid-template-columns:1fr 1fr 1fr}.big{font-size:26px}}
@media print{.head{background:none}.kw{break-inside:avoid}}
`;
