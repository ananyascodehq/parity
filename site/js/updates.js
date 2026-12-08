// Updates tab: what changed on the chosen site, newest day first, with a small graph and the forecast for each item.
import { DB, loadHistory, conv, fmt, pct, esc, variantName, thumb, parseSearch, matches, SRC } from './data.js';
import { S, sites } from './state.js';
import { loadLong, longHistory } from './forecast.js';

const $ = (s, r = document) => r.querySelector(s);
const DAY = 86400000;
const PER_DAY = 6; // cards shown per day until it is opened, so several days fit on the page
const GRAPH_DAYS = 60;
const st = { days: null, fc: {}, long: false, pets: true, dir: 'all', sort: 'value', toks: [], v: null, open: new Set(), pick: new Map() };

const ms = d => Date.parse(d + 'T00:00:00Z');
const dayName = d => new Date(ms(d)).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const shortDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dirOf = r => (r > 0 ? 'up' : 'down');
const arrowPct = r => `${r > 0 ? '▲' : '▼'} ${pct(r)}`;

/** Every variant that moved in one change, biggest move first. */
function movesOf(c) {
  const out = [];
  for (let t = 0; t < 3; t++) {
    for (let f = 0; f < 4; f++) {
      const from = c.from[t] && c.from[t][f], to = c.to[t] && c.to[t][f];
      if (from && to != null && from !== to) out.push({ t, f, from, to, r: (to - from) / from });
    }
  }
  return out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
}
/** The variant to show: the one tapped, else the one typed in the search, else the default pet type if it moved, else the biggest mover. */
function chosen(moves, key) {
  const t = S.defs.m ? 2 : S.defs.n ? 1 : 0, f = (S.defs.f ? 1 : 0) | (S.defs.r ? 2 : 0);
  const same = v => v && moves.find(m => m.t === v.t && m.f === v.f);
  return moves.find(m => `${m.t}|${m.f}` === st.pick.get(key)) || same(st.v) || moves.find(m => m.t === t && m.f === f) || moves[0];
}

function rowsOf(date, file) {
  const rows = [];
  for (const [id, srcs] of Object.entries(file.changes)) {
    const it = DB.byId.get(id);
    if (!it || (st.pets && it.cat !== 'pet') || !matches(it, st.toks)) continue;
    for (const src of sites()) {
      const moves = srcs[src] ? movesOf(srcs[src]) : [], key = `${date}|${src}|${id}`;
      if (!moves.length || (st.v && !moves.some(m => m.t === st.v.t && m.f === st.v.f))) continue;
      const m = chosen(moves, key);
      if (st.dir === 'all' || st.dir === dirOf(m.r)) rows.push({ it, src, key, moves, m });
    }
  }
  const worth = x => x.m.to / DB.meta.units.frost[x.src]; // in Frost Dragons, so both sites sort together
  return rows.sort(st.sort === 'value' ? (x, y) => worth(y) - worth(x) : (x, y) => Math.abs(y.m.r) - Math.abs(x.m.r));
}

/** [{t, v}] oldest first: the value at the start of the graph, every change, and today.
 *  Uses the long Elvebredd history once it has loaded, else every day since Parity started recording. */
function seriesOf(id, t, f, src) {
  const now = ms(DB.meta.date), full = src === 'e' && st.long && longHistory(id, `${t}|${f}`);
  const start = full ? now - GRAPH_DAYS * DAY : ms(st.days[st.days.length - 1][0]);
  let pts = [];
  if (full) {
    const before = full.filter(p => p.t <= start).pop() || full[0];
    pts = [{ t: start, v: before.v }, ...full.filter(p => p.t > start)];
  } else {
    for (const [date, file] of [...st.days].reverse()) {
      const c = file.changes[id] && file.changes[id][src];
      const a = c && c.from[t] && c.from[t][f], b = c && c.to[t] && c.to[t][f];
      if (b == null || a === b) continue;
      if (!pts.length && a != null) pts.push({ t: start, v: a });
      pts.push({ t: ms(date), v: b });
    }
  }
  const last = pts[pts.length - 1];
  const v = DB.byId.get(id)[src].v[t], cur = (v && v[f]) ?? (last && last.v); // the long history can be a day behind
  if (last && (last.t < now || last.v !== cur)) pts.push({ t: Math.max(now, last.t), v: cur });
  return pts;
}
/** A value holds until the day it changes, so the line stays flat and then moves within that day. */
const held = pts => pts.flatMap((p, i) => (i && p.t - DAY > pts[i - 1].t ? [{ t: p.t - DAY, v: pts[i - 1].v }, p] : [p]));

const forecastOf = (it, m) => (st.fc[it.id] || {})[`${m.t}|${m.f}`];

function graph(it, m, src) {
  const pts = seriesOf(it.id, m.t, m.f, src);
  if (pts.length < 2) return '';
  const W = 280, H = 64, P = 6, end = pts[pts.length - 1], given = src === 'e' && forecastOf(it, m);
  const next = given ? [end, ...[1, 7, 30].map((d, i) => ({ t: end.t + d * DAY, v: given[i] }))] : [];
  const all = [...pts, ...next], ys = all.map(p => p.v), lo = Math.min(...ys), hi = Math.max(...ys);
  const x0 = pts[0].t, x1 = all[all.length - 1].t;
  const X = p => (P + (p.t - x0) / (x1 - x0 || 1) * (W - 2 * P)).toFixed(1);
  const Y = p => (H - P - (p.v - lo) / (hi - lo || 1) * (H - 2 * P)).toFixed(1);
  const line = list => list.map((p, i) => `${i ? 'L' : 'M'}${X(p)} ${Y(p)}`).join('');
  const flat = held(pts), dots = pts.length > 12 ? '' : pts.slice(1, -1).filter((p, i) => p.v !== pts[i].v).map(p => `<circle class="pt" cx="${X(p)}" cy="${Y(p)}" r="3"/>`).join('');
  const label = `From ${fmt(conv(src, pts[0].v))} on ${shortDate(x0)} to ${fmt(conv(src, end.v))} on ${shortDate(end.t)}`;
  return `<svg class="spark ${end.v >= pts[0].v ? 'up' : 'down'}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><title>${label}</title>`
    + `<path class="area" d="${line(flat)}L${X(end)} ${H}L${X(pts[0])} ${H}Z"/><path class="line" d="${line(flat)}"/>${given ? `<path class="next" d="${line(next)}"/>` : ''}${dots}<circle cx="${X(end)}" cy="${Y(end)}" r="4"/></svg>`
    + `<div class="spark-x"><span>${shortDate(x0)}</span><span>${given ? 'Forecast to ' : ''}${shortDate(x1)}</span></div>`;
}

/** The forecast is made from Elvebredd values, so on amvgg only its direction means anything. */
function forecastLine(it, m, src) {
  const p = forecastOf(it, m), cur = it.e && it.e.v[m.t] && it.e.v[m.t][m.f];
  if (!cur) return '';
  if (!p) return `<p class="upd-fc">${src === 'e' ? 'Forecast' : 'Elvebredd forecast'}: no change expected</p>`;
  const r = (p[2] - cur) / cur;
  if (src === 'a') return `<p class="upd-fc">Elvebredd forecast: ${Math.abs(r) < .0005 ? 'no change expected' : `<b class="${dirOf(r)}">${arrowPct(r)}</b> in 30 days`}</p>`;
  return `<dl class="upd-fc3">${['Tomorrow', '7 days', '30 days'].map((l, i) => `<div><dt>${l}</dt><dd class="${p[i] === cur ? '' : dirOf(p[i] - cur)}">${fmt(conv('e', p[i]))}</dd></div>`).join('')}</dl>`;
}

function cardHTML({ it, src, key, moves, m }) {
  const chips = moves.length < 2 ? '' : `<div class="vchips" role="group" aria-label="Variants that changed">${[...moves].sort((x, y) => x.t - y.t || x.f - y.f).map(v => `<button type="button" data-v="${v.t}|${v.f}" aria-pressed="${v === m}">${variantName(v.t, v.f)}</button>`).join('')}</div>`;
  return `<article class="upd" data-key="${esc(key)}"><button class="move" type="button" data-item="${esc(it.id)}" data-t="${m.t}" data-f="${m.f}">${thumb(it)}`
    + `<span class="nm"><b>${esc(it.name)}</b><small>${S.src === 'c' ? `<i class="seg-dot ${src}"></i>${SRC[src].name}${it.variants ? ' · ' : ''}` : ''}${it.variants ? variantName(m.t, m.f) : ''}</small></span>`
    + `<span class="delta ${dirOf(m.r)}"><b>${arrowPct(m.r)}</b><small>${fmt(conv(src, m.from))} → ${fmt(conv(src, m.to))}</small></span></button>`
    + `${graph(it, m, src)}${forecastLine(it, m, src)}${chips}</article>`;
}

export function renderUpdates() {
  if (!st.days || $('#updates').hidden) return;
  if (sites().includes('e') && !st.long) loadLong().then(() => { st.long = true; renderUpdates(); }, () => { /* the recorded days still draw a graph */ });
  let html = '';
  for (const [date, file] of st.days) {
    const rows = rowsOf(date, file), show = st.open.has(date) ? rows : rows.slice(0, PER_DAY), more = rows.length - show.length;
    if (show.length) html += `<section><h2 class="day">${esc(dayName(date))}<small>${rows.length} change${rows.length === 1 ? '' : 's'}</small></h2><div class="upds">${show.map(cardHTML).join('')}</div>${more ? `<button class="more" type="button" data-day="${date}">Show ${more} more from this day</button>` : ''}</section>`;
  }
  $('#updList').innerHTML = html || (st.days.length
    ? '<p class="empty">No changes match. Try another search, or turn off Pets only.</p>'
    : '<p class="empty">No changes recorded yet. Parity checks both sites every day.</p>');
}

export async function initUpdates(seg) {
  const set = (k, v) => { st[k] = v; renderUpdates(); };
  $('#updQ').addEventListener('input', e => { st.pick.clear(); Object.assign(st, parseSearch(e.target.value)); renderUpdates(); });
  $('#updPets').addEventListener('change', e => set('pets', e.target.checked));
  const graphs = $('#updGraphs'), showGraphs = () => $('#updList').classList.toggle('no-graphs', !graphs.checked);
  try { graphs.checked = localStorage.getItem('parity:graphs') !== '0'; } catch (e) { /* ignore */ }
  graphs.addEventListener('change', () => { showGraphs(); try { localStorage.setItem('parity:graphs', graphs.checked ? '1' : '0'); } catch (e) { /* ignore */ } });
  showGraphs();
  seg($('#updDir'), b => set('dir', b.dataset.dir));
  seg($('#updSort'), b => set('sort', b.dataset.sort));
  // swap only the tapped card, so nothing else on the page moves
  $('#updList').addEventListener('click', e => {
    const day = e.target.closest('[data-day]');
    if (day) { st.open.add(day.dataset.day); renderUpdates(); return; }
    const b = e.target.closest('[data-v]'); if (!b) return;
    const card = b.closest('.upd'), key = card.dataset.key, [date, src, id] = key.split('|');
    const scroll = b.parentElement.scrollLeft, v = b.dataset.v;
    st.pick.set(key, v);
    const moves = movesOf(st.days.find(([d]) => d === date)[1].changes[id][src]);
    card.outerHTML = cardHTML({ it: DB.byId.get(id), src, key, moves, m: chosen(moves, key) });
    const now = [...document.querySelectorAll('.upd')].find(x => x.dataset.key === key);
    $('.vchips', now).scrollLeft = scroll; $(`[data-v="${v}"]`, now).focus({ preventScroll: true });
  });
  const [days, fc] = await Promise.all([loadHistory(), fetch('data/forecast.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}))]);
  st.days = days.reverse(); st.fc = fc.f || {};
  renderUpdates();
}
