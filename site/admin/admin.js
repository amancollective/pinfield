// The Pinfield admin screens: clients, scans and report links.
const $ = (s) => document.querySelector(s);
const state = { clients: [], editing: null, provider: '', watching: new Map() };

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e;
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { Accept: 'application/json', ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-Pinfield': '1' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status}).`);
  return data;
}

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const reportUrl = (c) => `${location.origin}/r/${c.slug}`;

// ---------- list ----------
function renderList() {
  $('#empty').hidden = state.clients.length > 0;
  $('#clients').replaceChildren(...state.clients.map((c) => {
    const prog = state.watching.get(c.id);
    const latest = c.latest;
    const sub = latest ? `Last scan ${fmtDate(latest.finishedAt)}` : 'Not scanned yet';
    const next = c.schedule !== 'off' && c.nextScan ? ` · next ${fmtDate(c.nextScan) || 'soon'}` : '';
    return el('li', { class: 'client' },
      el('div', { class: 'client-top' }, el('h2', { text: c.name }), el('span', { class: 'sub', text: `${c.grid.size} × ${c.grid.size}, ${c.grid.radiusKm} km · ${sub}${next}` })),
      el('div', { class: 'kws' }, c.keywords.map((k) => {
        const s = latest?.keywords.find((x) => x.keyword === k);
        const before = c.previous?.keywords.find((x) => x.keyword === k);
        const d = s?.average != null && before?.average != null ? Math.round((before.average - s.average) * 10) / 10 : null;
        return el('span', { class: 'kw' }, k, s ? el('b', { text: s.average ?? '–', title: 'Average rank' }) : null,
          d ? el('span', { class: d > 0 ? 'up' : 'down', text: ` ${d > 0 ? '▲' : '▼'}${Math.abs(d)}`, title: d > 0 ? 'Better than last scan' : 'Worse than last scan' }) : null);
      })),
      prog ? el('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': prog.total, 'aria-valuenow': prog.done, 'aria-label': 'Scan progress' }, bar(prog)) : null,
      prog ? el('p', { class: 'note', text: `Scanning: ${prog.done} of ${prog.total} searches done.` }) : null,
      !prog && c.lastAttempt && ['failed', 'stopped'].includes(c.lastAttempt.status) ? el('p', { class: 'note bad', text: `The last scan didn't finish: ${c.lastAttempt.error || 'it stopped.'}` }) : null,
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'btn primary', disabled: Boolean(prog || c.busy), text: prog || c.busy ? 'Scanning…' : 'Scan now', onclick: () => scan(c) }),
        latest ? el('a', { class: 'btn', href: `/r/${c.slug}`, target: '_blank', rel: 'noopener', text: 'Open report' }) : null,
        latest ? el('button', { type: 'button', class: 'btn', text: 'Copy report link', onclick: () => copy(reportUrl(c)) }) : null,
        el('button', { type: 'button', class: 'btn ghost', text: 'Edit', onclick: () => openForm(c) })));
  }));
}

// Set through the style property: the page's security rules block style attributes.
function bar(prog) {
  const span = el('span');
  span.style.width = `${prog.total ? Math.round((prog.done / prog.total) * 100) : 0}%`;
  return span;
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Report link copied. Anyone with it can see the report.'); } catch { window.prompt('Copy the report link:', text); }
}

async function scan(c) {
  const cost = `${c.searchesPerScan} searches`;
  if (state.provider !== 'demo' && !window.confirm(`Scan ${c.name} now? This uses ${cost} from your SerpApi plan.`)) return;
  try {
    const { scanId } = await api(`/clients/${c.id}/scans`, { method: 'POST' });
    state.watching.set(c.id, { scanId, done: 0, total: c.searchesPerScan });
    renderList();
    watch();
  } catch (e) {
    toast(e.message);
  }
}

let watchTimer;
function watch() {
  clearTimeout(watchTimer);
  if (!state.watching.size) return;
  watchTimer = setTimeout(async () => {
    for (const [clientId, w] of state.watching) {
      try {
        const { scan } = await api(`/scans/${w.scanId}`);
        if (scan.progress) Object.assign(w, scan.progress);
        if (!['queued', 'running'].includes(scan.status)) {
          state.watching.delete(clientId);
          toast(scan.status === 'done' ? 'Scan finished. The report is up to date.' : scan.status === 'partial' ? 'Scan finished, but some points couldn’t be checked.' : `The scan stopped: ${scan.error || 'unknown problem'}`);
        }
      } catch { state.watching.delete(clientId); }
    }
    await load();
    watch();
  }, 1500);
}

async function load() {
  const { clients } = await api('/clients');
  state.clients = clients;
  for (const c of clients) if (c.busy && !state.watching.has(c.id)) {
    const { scans } = await api(`/clients/${c.id}/scans`);
    const running = scans.find((s) => s.status === 'running' || s.status === 'queued');
    if (running) state.watching.set(c.id, { scanId: running.id, done: 0, total: c.searchesPerScan });
  }
  renderList();
  if (state.watching.size && !watchTimer) watch();
}

// ---------- form ----------
function openForm(c = null) {
  state.editing = c;
  $('#form-title').textContent = c ? `Edit ${c.name}` : 'Add a client';
  $('#delete').hidden = !c;
  $('#form-error').hidden = true;
  $('#found').replaceChildren();
  $('#find-q').value = '';
  $('#b-name').value = c?.business.name ?? '';
  $('#b-address').value = c?.business.address ?? '';
  $('#b-lat').value = c?.business.lat ?? '';
  $('#b-lng').value = c?.business.lng ?? '';
  $('#b-name').dataset.placeId = c?.business.placeId ?? '';
  $('#name').value = c?.name ?? '';
  $('#keywords').value = c?.keywords.join('\n') ?? '';
  $('#size').value = String(c?.grid.size ?? 7);
  $('#radius').value = String(c?.grid.radiusKm ?? 3);
  $('#zoom').value = String(c?.grid.zoom ?? 14);
  $('#schedule').value = c?.schedule ?? 'off';
  $('#language').value = c?.language ?? 'en';
  showPlace();
  showCost();
  $('#list-view').hidden = true;
  $('#form-view').hidden = false;
  (c ? $('#name') : $('#find-q')).focus();
}
function closeForm() {
  $('#form-view').hidden = true;
  $('#list-view').hidden = false;
}
function showPlace() {
  const id = $('#b-name').dataset.placeId;
  $('#b-place').textContent = id ? "Matched by Google's place ID, so a name change on Google won't break scans." : 'Not matched to a Google place yet: scans will look for this exact name. Use Find to match it.';
}
function showCost() {
  const n = Number($('#size').value);
  const k = $('#keywords').value.split('\n').map((x) => x.trim()).filter(Boolean).length || 1;
  const sched = $('#schedule').value;
  const per = n * n * k;
  const month = sched === 'weekly' ? per * 4.35 : sched === 'monthly' ? per : 0;
  $('#cost').textContent = `Each scan makes ${per} searches (${n * n} points × ${k} keyword${k === 1 ? '' : 's'}).${month ? ` About ${Math.round(month)} a month on this schedule.` : ''}`;
}

async function find() {
  const q = $('#find-q').value.trim();
  if (q.length < 2) { $('#find-q').focus(); return; }
  $('#find').disabled = true;
  try {
    const { results } = await api(`/find?q=${encodeURIComponent(q)}`);
    $('#found').replaceChildren(...(results.length ? results.map((r) => el('li', {}, el('button', {
      type: 'button',
      onclick: () => {
        $('#b-name').value = r.title;
        $('#b-name').dataset.placeId = r.placeId || '';
        $('#b-address').value = r.address || '';
        $('#b-lat').value = r.lat;
        $('#b-lng').value = r.lng;
        if (!$('#name').value) $('#name').value = r.title;
        $('#found').replaceChildren();
        showPlace();
        $('#keywords').focus();
      },
    }, el('b', { text: r.title }), r.rating ? ` · ${r.rating}★` : '', el('span', { class: 'addr', text: [r.category, r.address].filter(Boolean).join(' · ') })))) : [el('li', { class: 'muted', text: 'Nothing found. Try the name with the town or street.' })]));
  } catch (e) {
    toast(e.message);
  } finally {
    $('#find').disabled = false;
  }
}

async function save(e) {
  e.preventDefault();
  const body = {
    name: $('#name').value,
    business: { name: $('#b-name').value, address: $('#b-address').value, placeId: $('#b-name').dataset.placeId || null, lat: $('#b-lat').value, lng: $('#b-lng').value },
    keywords: $('#keywords').value,
    grid: { size: Number($('#size').value), radiusKm: Number($('#radius').value), zoom: Number($('#zoom').value) },
    schedule: $('#schedule').value,
    language: $('#language').value.trim() || 'en',
  };
  try {
    if (state.editing) await api(`/clients/${state.editing.id}`, { method: 'PUT', body });
    else await api('/clients', { method: 'POST', body });
    closeForm();
    await load();
    toast(state.editing ? 'Saved.' : 'Client added. Press Scan now for the first report.');
  } catch (err) {
    $('#form-error').textContent = err.message;
    $('#form-error').hidden = false;
  }
}

async function remove() {
  const c = state.editing;
  if (!c || !window.confirm(`Delete ${c.name} and all its scans? Its report link will stop working.`)) return;
  try {
    await api(`/clients/${c.id}`, { method: 'DELETE' });
    closeForm();
    await load();
  } catch (e) {
    toast(e.message);
  }
}

async function start() {
  $('#zoom').replaceChildren(...Array.from({ length: 9 }, (_, i) => el('option', { value: String(10 + i), text: String(10 + i) })));
  $('#add').addEventListener('click', () => openForm());
  $('#cancel').addEventListener('click', closeForm);
  $('#find').addEventListener('click', find);
  $('#find-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
  $('#form').addEventListener('submit', save);
  $('#delete').addEventListener('click', remove);
  for (const id of ['#size', '#keywords', '#schedule']) $(id).addEventListener('input', showCost);
  $('#b-name').addEventListener('input', () => { $('#b-name').dataset.placeId = ''; showPlace(); });
  try {
    const s = await api('/status');
    state.provider = s.provider;
    $('#demo-badge').hidden = $('#demo-banner').hidden = s.provider !== 'demo';
    $('#agency').textContent = s.agency || '';
    await load();
  } catch (e) {
    $('#clients').replaceChildren(el('li', { class: 'client', text: e.message }));
  }
}
start();
