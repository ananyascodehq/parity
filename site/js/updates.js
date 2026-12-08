// Updates tab: every item whose value changed in the recorded history, with a small graph per item.
import { DB, loadHistory, conv, fmt, pct, esc, SRC, TIER_SHORT, FLAG_SHORT } from './data.js';

const $ = (s, r = document) => r.querySelector(s);
const DAY = 86400000;
const PAGE = 48;
let FC = {};
const st = { src: 'all', pets: false, q: '', shown: PAGE, rows: null, pick: new Map(), today: null, days: [] };

const dayMs = d => Date.parse(d + 'T00:00:00Z');
const shiftDay = (d, n) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);
const shortDate = d => new Date(dayMs(d)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const variantLabel = (t, f) => (t === 0 && f === 0 ? 'No potion' : `${TIER_SHORT[t]} ${FLAG_SHORT[f] || 'No potion'}`.trim());

/** One row per item + site, holding a series for every variant that changed. */
function aggregate(days, today) {
  const map = new Map();
  for (const [date, file] of days) {
    for (const [id, srcs] of Object.entries(file.changes)) {
      const item = DB.byId.get(id);
      if (!item) continue;
      for (const [src, c] of Object.entries(srcs)) {
        if (!SRC[src]) continue;
        const key = id + '|' + src;
        let row = map.get(key);
        if (!row) map.set(key, row = { item, src, vars: new Map(), last: date });
        row.last = date;
        for (let t = 0; t < 3; t++) {
          for (let f = 0; f < 4; f++) {
            const from = c.from[t] && c.from[t][f], to = c.to[t] && c.to[t][f];
            if (from === to) continue;
            const k = t * 4 + f;
            let v = row.vars.get(k);
            if (!v) row.vars.set(k, v = { t, f, pts: [] });
            if (!v.pts.length && from != null) v.pts.push({ d: shiftDay(date, -1), v: from });
            if (to != null) v.pts.push({ d: date, v: to });
          }
        }
      }
    }
  }
  const rows = [];
  for (const row of map.values()) {
    for (const [k, v] of row.vars) {
      if (v.pts.length < 2) { row.vars.delete(k); continue; }
      const end = v.pts[v.pts.length - 1];
      if (end.d < today) v.pts.push({ d: today, v: end.v }); // hold the latest value up to today
      const a = v.pts[0].v, b = end.v;
      v.net = a ? (b - a) / a : 0;
    }
    if (row.vars.size) rows.push(row);
  }
  rows.sort((x, y) => (y.last > x.last) - (y.last < x.last) || bestMove(y) - bestMove(x));
  return rows;
}
const bestMove = row => Math.max(...[...row.vars.values()].map(v => Math.abs(v.net)));

function chosen(row) {
  const key = row.item.id + '|' + row.src;
  const want = st.pick.get(key);
  if (want != null && row.vars.has(want)) return row.vars.get(want);
  return [...row.vars.values()].sort((a, b) => Math.abs(b.net) - Math.abs(a.net))[0];
}

function spark(v, src) {
  const W = 190, H = 44, P = 5;
  const xs = v.pts.map(p => dayMs(p.d)), ys = v.pts.map(p => conv(src, p.v));
  const x0 = xs[0], x1 = xs[xs.length - 1] || x0 + 1;
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const X = t => P + ((t - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const Y = y => H - P - ((y - lo) / span) * (H - 2 * P);
  const pts = v.pts.map((p, i) => [X(xs[i]), Y(ys[i])]);
  // step the line: a value holds until the day it changes
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += `L${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  const up = v.net >= 0, last = pts[pts.length - 1];
  const dots = pts.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2" class="pt"/>`).join('');
  const label = v.pts.map((p, i) => `${shortDate(p.d)}: ${fmt(ys[i])}`).join(', ');
  return `<svg class="spark ${up ? 'up' : 'down'}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><path d="${d}" fill="none"/>${dots}<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.4" class="end"/></svg>`;
}

/** Test forecast (tools/forecast.py, elvebredd values only). Absent = model expects no change. */
function fcLine(row, v) {
  if (row.src !== 'e') return '';
  const p = FC[row.item.id] && FC[row.item.id][v.t + '|' + v.f];
  const cur = v.pts[v.pts.length - 1].v;
  const t = p ? p.map(x => fmt(conv('e', x))).join(' · ') : `${fmt(conv('e', cur))} (flat)`;
  return `<div class="upd-fc" title="Experimental: tomorrow · 7 days · 30 days">Forecast ${t}</div>`;
}

function cardHTML(row, imgTag) {
  const v = chosen(row), it = row.item;
  const first = v.pts[0], end = v.pts[v.pts.length - 1];
  const a = conv(row.src, first.v), b = conv(row.src, end.v);
  const all = [...row.vars.entries()].sort((x, y) => Math.abs(y[1].net) - Math.abs(x[1].net) || x[0] - y[0]);
  const top = all.slice(0, 4);
  if (!top.some(([, x]) => x === v)) top[3] = all.find(([, x]) => x === v);
  const more = all.length - top.length;
  const chips = all.length > 1
    ? `<span class="vchips" role="group" aria-label="Changed variants">${top.map(([k, x]) =>
      `<button type="button" class="vchip" data-k="${k}" aria-pressed="${x === v}">${esc(variantLabel(x.t, x.f))}</button>`).join('')}${more > 0 ? `<span class="vmore">+${more} more</span>` : ''}</span>` : '';
  return `<article class="upd" data-key="${esc(it.id + '|' + row.src)}">
    <div class="upd-top">
      <span class="thumb">${imgTag(it)}</span>
      <span class="nm"><b>${esc(it.name)}</b><small><i class="seg-dot ${row.src}"></i>${SRC[row.src].name} Â· ${esc(variantLabel(v.t, v.f))}</small></span>
      <span class="delta ${v.net >= 0 ? 'up' : 'down'}"><b>${v.net >= 0 ? 'â–²' : 'â–¼'} ${pct(v.net)}</b><span>${fmt(a)} â†’ ${fmt(b)}</span></span>
    </div>
    ${fcLine(row, v)}
    <div class="upd-graph">${spark(v, row.src)}<span class="upd-when">Updated ${shortDate(row.last)}</span></div>
    ${chips}
  </article>`;
}

function visible() {
  const q = st.q.trim().toLowerCase();
  return st.rows.filter(r => (st.src === 'all' || r.src === st.src) && (!st.pets || r.item.cat === 'pet') && (!q || r.item.words.includes(q)));
}

let imgFn = () => '';
export function renderUpdates() {
  if (!st.rows) return;
  const list = visible(), box = $('#updList');
  $('#updCount').textContent = `${list.length.toLocaleString('en-US')} item${list.length === 1 ? '' : 's'} with a recorded change`;
  if (!list.length) {
    box.innerHTML = st.rows.length
      ? '<div class="move-empty"><b>No matches.</b>Try another search or turn off a filter.</div>'
      : '<div class="move-empty"><b>No changes recorded yet.</b>Parity checks both lists every day. Items whose value changes get a graph here.</div>';
    $('#updMore').hidden = true;
    return;
  }
  box.innerHTML = list.slice(0, st.shown).map(r => cardHTML(r, imgFn)).join('');
  $('#updMore').hidden = list.length <= st.shown;
}

export async function initUpdates(imgTag) {
  imgFn = imgTag;
  const m = DB.meta;
  st.today = m.date;
  const checked = new Date(m.generated_at);
  $('#updStamp').innerHTML = `<i class="live" aria-hidden="true"></i>Last updated <time datetime="${esc(m.generated_at)}">${esc(checked.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</time>`;

  FC = await fetch('data/forecast.json').then(r => r.ok ? r.json() : {}).then(j => j.f || {}).catch(() => ({}));
  const days = await loadHistory();
  st.days = days;
  st.rows = aggregate(days, st.today);
  const since = days.length ? days[0][0] : null;
  const lastChange = days.length ? days[days.length - 1][0] : null;
  $('#updMeta').textContent = since
    ? `Last value change ${shortDate(lastChange)} Â· tracking since ${shortDate(since)}. Only items that have moved appear here.`
    : 'No value changes have been recorded yet.';
  renderUpdates();

  $('#updQ').addEventListener('input', e => { st.q = e.target.value; st.shown = PAGE; renderUpdates(); });
  $('#updPets').addEventListener('change', e => { st.pets = e.target.checked; st.shown = PAGE; renderUpdates(); });
  $('#updSrc').addEventListener('click', e => {
    const b = e.target.closest('[data-src]'); if (!b) return;
    st.src = b.dataset.src; st.shown = PAGE;
    for (const x of $('#updSrc').querySelectorAll('.chip')) x.setAttribute('aria-pressed', String(x === b));
    renderUpdates();
  });
  $('#updMore').addEventListener('click', () => { st.shown += PAGE; renderUpdates(); });
  $('#updList').addEventListener('click', e => {
    const b = e.target.closest('.vchip'); if (!b) return;
    const key = b.closest('.upd').dataset.key;
    st.pick.set(key, +b.dataset.k);
    const row = st.rows.find(r => r.item.id + '|' + r.src === key);
    b.closest('.upd').outerHTML = cardHTML(row, imgFn);
  });
}
