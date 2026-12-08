// Forecast tab: pick an item, see its history and the test forecast (tools/forecast.py, elvebredd values).
import { DB, conv, fmt, pct, esc, TIER_SHORT, FLAG_SHORT } from './data.js';

const $ = (s, r = document) => r.querySelector(s);
const DAY = 86400000, SHOW = 180; // days of history on the chart
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const KEY = /^(default|neon|mega) (no potion|fly ride|fly|ride)$/;
const keyOf = l => { const m = KEY.exec(l); return m && `${['default', 'neon', 'mega'].indexOf(m[1])}|${['no potion', 'fly', 'ride', 'fly ride'].indexOf(m[2])}`; };
const vname = k => { const [t, f] = k.split('|').map(Number); return t === 0 && f === 0 ? 'No potion' : `${TIER_SHORT[t]} ${FLAG_SHORT[f] || 'No potion'}`.trim(); };
const dshort = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

let imgFn = () => '';
const S = { hist: null, fc: null, idx: new Map(), sel: null, key: null, ready: null };

function load() {
  return S.ready || (S.ready = Promise.all([
    fetch('data/history_raw.json').then(r => r.json()),
    fetch('data/forecast.json').then(r => r.json()),
  ]).then(([raw, fc]) => {
    S.fc = fc;
    for (const b of raw) {
      const t = Date.parse(b.t);
      for (const [name, label, prev, next] of Object.values(b.c)) {
        const k = keyOf(label); if (!k) continue;
        const id = slug(name);
        let it = S.idx.get(id); if (!it) S.idx.set(id, it = new Map());
        let pts = it.get(k); if (!pts) it.set(k, pts = [{ t: t - 1, v: prev }]);
        pts.push({ t, v: next });
      }
    }
  }));
}

function chart(pts, fc, now) {
  const W = 640, H = 260, L = 46, R = 14, T = 14, B = 28;
  const from = now - SHOW * DAY, end = now + 30 * DAY;
  let h = pts.filter(p => p.t >= from);
  const before = pts.filter(p => p.t < from).pop();
  if (before) h.unshift({ t: from, v: before.v });
  const cur = pts[pts.length - 1].v;
  h.push({ t: now, v: cur });
  const f = [{ t: now, v: cur }, ...[1, 7, 30].map((d, i) => ({ t: now + d * DAY, v: fc[i] }))];
  const ys = [...h, ...f].map(p => conv('e', p.v));
  let lo = Math.min(...ys), hi = Math.max(...ys); if (lo === hi) { lo *= 0.95; hi = hi * 1.05 || 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const X = t => L + ((t - h[0].t) / (end - h[0].t)) * (W - L - R);
  const Y = v => T + (1 - (conv('e', v) - lo) / (hi - lo)) * (H - T - B);
  let d = `M${X(h[0].t).toFixed(1)} ${Y(h[0].v).toFixed(1)}`; // step line: a value holds until the next change
  for (let i = 1; i < h.length; i++) d += `H${X(h[i].t).toFixed(1)}V${Y(h[i].v).toFixed(1)}`;
  const fd = f.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join('');
  const dots = f.slice(1).map(p => `<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="4" class="fc-dot"/>`).join('');
  const grid = [lo + pad, (lo + hi) / 2, hi - pad].map(g => `<text x="${L - 6}" y="${(T + (1 - (g - lo) / (hi - lo)) * (H - T - B) + 4).toFixed(1)}" text-anchor="end" class="ax">${fmt(g)}</text>`).join('');
  return `<svg class="fc-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Value history and forecast">${grid}
    <line x1="${X(now).toFixed(1)}" x2="${X(now).toFixed(1)}" y1="${T}" y2="${H - B}" class="fc-now"/>
    <path d="${d}" class="fc-hist" fill="none"/><path d="${fd}" class="fc-line" fill="none"/>${dots}
    <circle cx="${X(now).toFixed(1)}" cy="${Y(cur).toFixed(1)}" r="4" class="fc-cur"/>
    <text x="${L}" y="${H - 8}" class="ax">${dshort(h[0].t)}</text><text x="${X(now).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="ax">today</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="ax">${dshort(end)}</text></svg>`;
}

function show() {
  const it = S.sel, vars = S.idx.get(it.id), box = $('#fcOut');
  if (!vars) { box.innerHTML = '<div class="move-empty"><b>No history for this item.</b>It has no recorded Elvebredd value changes.</div>'; return; }
  const keys = [...vars.keys()].sort((a, b) => vars.get(b).length - vars.get(a).length);
  if (!vars.has(S.key)) S.key = keys.includes('0|0') ? '0|0' : keys[0];
  const pts = vars.get(S.key), cur = pts[pts.length - 1].v;
  const asof = Date.parse(S.fc.asof + 'T00:00:00Z');
  const given = (S.fc.f[it.id] || {})[S.key];
  const fc = given || [cur, cur, cur];
  const rows = [['Tomorrow', 1], ['In 7 days', 7], ['In 30 days', 30]].map(([l, d], i) => {
    const ch = cur ? (fc[i] - cur) / cur : 0;
    return `<tr><td>${l}</td><td>${dshort(asof + d * DAY)}</td><td><b>${fmt(conv('e', fc[i]))}</b></td><td class="${ch > 0 ? 'up' : ch < 0 ? 'down' : ''}">${ch ? (ch > 0 ? '▲ ' : '▼ ') + pct(Math.abs(ch)) : 'no change'}</td></tr>`;
  }).join('');
  box.innerHTML = `<div class="fc-head"><span class="thumb">${imgFn(it)}</span><span class="nm"><b>${esc(it.name)}</b><small>Now ${fmt(conv('e', cur))} · ${pts.length - 1} recorded change${pts.length === 2 ? '' : 's'}</small></span></div>
    <span class="vchips" role="group" aria-label="Variant">${keys.map(k => `<button type="button" class="vchip" data-k="${k}" aria-pressed="${k === S.key}">${esc(vname(k))}</button>`).join('')}</span>
    ${chart(pts, fc, asof)}
    <table class="fc-tbl"><tbody>${rows}</tbody></table>
    <p class="block-note">${given ? 'The model expects a move.' : 'The model expects no change for this variant. Most items get this.'} Experimental: on a 14-day test it was only marginally better than guessing no change.</p>`;
}

function pick(it) { S.sel = it; S.key = Object.keys(S.fc.f[it.id] || {}).find(k => (S.idx.get(it.id) || new Map()).has(k)) || null; $('#fcQ').value = it.name; $('#fcRes').hidden = true; show(); }

function results(q) {
  q = q.trim().toLowerCase();
  const list = q ? DB.items.filter(i => i.words.includes(q) && S.idx.has(i.id)).slice(0, 8) : [];
  const box = $('#fcRes');
  box.innerHTML = list.map(i => `<button type="button" data-id="${esc(i.id)}"><span class="thumb">${imgFn(i)}</span>${esc(i.name)}</button>`).join('') || (q ? '<p class="block-note">No match.</p>' : '');
  box.hidden = !box.innerHTML;
}

export async function initForecast(imgTag) {
  imgFn = imgTag;
  $('#fcQ').addEventListener('input', e => results(e.target.value));
  $('#fcRes').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) pick(DB.byId.get(b.dataset.id)); });
  $('#fcOut').addEventListener('click', e => { const b = e.target.closest('.vchip'); if (b) { S.key = b.dataset.k; show(); } });
  $('#fcPicks').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) pick(DB.byId.get(b.dataset.id)); });
}

/** Called the first time the tab opens: loads the data and lists the items the model expects to move. */
export async function openForecast() {
  await load();
  const ids = Object.keys(S.fc.f).filter(id => DB.byId.has(id)).slice(0, 14);
  $('#fcPicks').innerHTML = ids.map(id => `<button type="button" class="chip" data-id="${esc(id)}">${esc(DB.byId.get(id).name)}</button>`).join('');
  $('#fcMeta').textContent = `Elvebredd values · forecast made ${S.fc.asof}`;
  if (!S.sel && ids.length) pick(DB.byId.get(ids[0]));
}
