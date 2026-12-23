// Forecast tab: pick an item, see its history and the test forecast (tools/forecast.py), for the site picked at the top.
import { DB, SRC, conv, fmt, pct, esc, variantName, unitLabel, thumb, parseSearch, matches, isNick } from './data.js';

import { S as APP } from './state.js';

const $ = (s, r = document) => r.querySelector(s);
const DAY = 86400000;
const RANGES = [['30 days', 30], ['3 months', 91], ['6 months', 182], ['1 year', 365], ['All time', Infinity]]; // days of history on the chart
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const KEY = /^(default|neon|mega) (no potion|fly ride|fly|ride)$/;
const keyOf = l => { const m = KEY.exec(l); return m && `${['default', 'neon', 'mega'].indexOf(m[1])}|${['no potion', 'fly', 'ride', 'fly ride'].indexOf(m[2])}`; };
const vname = k => variantName(...k.split('|').map(Number));
const dshort = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const S = { src: 'e', idx: null, fc: null, sel: null, key: null, range: 91, guide: true, now: 0, plot: null };
const FILES = { e: ['data/history_raw.json', 'data/forecast.json'], a: ['data/history_amvgg.json', 'data/forecast_amvgg.json'] };
const loaded = {};

export function load(src) {
  return loaded[src] || (loaded[src] = Promise.all(FILES[src].map(u => fetch(u).then(r => r.json()))).then(([raw, fc]) => {
    const idx = new Map();
    for (const b of raw) {
      const t = Date.parse(b.t);
      for (const [name, label, prev, next] of Object.values(b.c)) {
        const k = keyOf(label); if (!k) continue;
        const id = slug(name);
        let it = idx.get(id); if (!it) idx.set(id, it = new Map());
        let pts = it.get(k); if (!pts) it.set(k, pts = [{ t: t - 1, v: prev }]);
        pts.push({ t, v: next });
      }
    }
    return { idx, fc, now: Date.parse(raw[raw.length - 1].t) };
  }).catch(e => { delete loaded[src]; throw e; })); // a failed download is retried next time
}

/** Each site's full history, shared with the graphs on Updates. */
const long = {};
export const loadLong = src => load(src).then(d => { long[src] = d; });
export const longHistory = (src, id, key) => long[src] && long[src].idx.get(id) && long[src].idx.get(id).get(key);
export const longForecast = (src, id, key) => long[src] && (long[src].fc.f[id] || {})[key];

/** Did the forecast beat guessing "nothing changes" in its own tests, this many days ahead? */
export const skilled = (fc, days) => { const m = (fc.metrics || {})[days]; return !!m && m.model_mae < m.naive_mae * .98; };

/** amvgg only records fly + ride, so "nfr" or "n" both mean that tier there. */
const keyFor = key => (key && S.src === 'a' ? key.split('|')[0] + '|3' : key);

/** Round axis values inside [lo, hi]: steps of 1, 2, 2.5 or 5 times a power of ten. */
function ticks(lo, hi, n) {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw);
  const out = [];
  for (let i = Math.ceil(lo / step); i * step <= hi; i++) out.push(i * step);
  return out;
}

/** How far this variant's value really moved over the past year, 8 times out of 10: [[days ahead, low, high]] from today's value.
 *  Null with under 90 days to learn from, or if it never moves. */
export function usual(pts, now) {
  const days = Math.floor((now - Math.max(pts[0].t, now - 365 * DAY)) / DAY), cur = pts[pts.length - 1].v;
  if (days < 90) return null;
  const v = [];
  for (let i = 0, j = 0; i <= days; i++) {
    const t = now - (days - i) * DAY;
    while (pts[j + 1] && pts[j + 1].t <= t) j++;
    v.push(pts[j].v);
  }
  const out = [1, 7, 14, 21, 30].map(d => {
    const r = [];
    for (let i = 0; i + d <= days; i++) if (v[i]) r.push(v[i + d] / v[i]);
    r.sort((a, b) => a - b);
    return [d, cur * r[Math.floor(r.length * .1)], cur * r[Math.floor(r.length * .9)]];
  });
  return out.some(([, a, b]) => b > a) ? out : null;
}

function chart(pts, fc, band, now, W) {
  const small = W < 500, H = small ? 250 : 340, L = 48, R = 16, T = 26, B = 30;
  const from = now - S.range * DAY, end = now + 30 * DAY;
  const h = pts.filter(p => p.t >= from), before = pts.filter(p => p.t < from).pop();
  if (before) h.unshift({ t: from, v: before.v });
  const cur = pts[pts.length - 1].v;
  h.push({ t: now, v: cur });
  const f = [{ t: now, v: cur }, ...[1, 7, 30].map((d, i) => ({ t: now + d * DAY, v: fc[i] }))];
  const ys = [...h, ...f].map(p => p.v).concat(band ? band.flatMap(b => b.slice(1)) : []).map(v => conv(S.src, v));
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (lo === hi) { lo *= .95; hi = hi * 1.05 || 1; }
  const pad = (hi - lo) * .08; lo = Math.max(0, lo - pad); hi += pad;
  const X = t => L + ((t - h[0].t) / (end - h[0].t)) * (W - L - R);
  const Yc = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B), Y = v => Yc(conv(S.src, v));
  const n = v => v.toFixed(1), at = (t, v) => `${n(X(t))} ${n(Y(v))}`;
  S.plot = { pts: [...h, ...f.slice(1)], now, end, X, Y, L, R, W, H, i: h.length - 1, cur, band };

  let d = `M${at(h[0].t, h[0].v)}`; // step line: a value holds until the next change
  for (let i = 1; i < h.length; i++) d += `H${n(X(h[i].t))}V${n(Y(h[i].v))}`;
  const grid = ticks(lo, hi, small ? 4 : 6).map(g => `<line class="fc-grid" x1="${L}" x2="${W - R}" y1="${n(Yc(g))}" y2="${n(Yc(g))}"/><text class="ax" x="${L - 8}" y="${n(Yc(g) + 4)}" text-anchor="end">${fmt(g)}</text>`).join('');
  const span = end - h[0].t, count = small ? 3 : 5, long = span > 400 * DAY;
  const dates = Array.from({ length: count }, (_, i) => h[0].t + span * i / (count - 1)).map((t, i) => `<text class="ax" x="${n(X(t))}" y="${H - 8}" text-anchor="${i ? (i === count - 1 ? 'end' : 'middle') : 'start'}">${new Date(t).toLocaleDateString(undefined, long ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { month: 'short', day: 'numeric', timeZone: 'UTC' })}</text>`).join('');
  const range = band ? `<path class="fc-band" d="M${at(now, cur)}${band.map(([k, , b]) => `L${at(now + k * DAY, b)}`).join('')}${[...band].reverse().map(([k, a]) => `L${at(now + k * DAY, a)}`).join('')}Z"/>` : '';
  const last = f[3], above = last.v >= cur;
  return `<svg class="fc-chart" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Value history and forecast. Use the left and right arrow keys to read exact values.">
    <rect class="fc-zone" x="${n(X(now))}" y="${T - 20}" width="${n(W - R - X(now))}" height="${H - T - B + 20}" rx="8"/>
    ${grid}${dates}${W - R - X(now) > 84 ? `<text class="ax" x="${n((X(now) + W - R) / 2)}" y="${T - 5}" text-anchor="middle">Next 30 days</text>` : ''}
    <path class="fc-area" d="${d}V${H - B}H${n(X(h[0].t))}Z"/>${range}
    <path class="fc-hist" d="${d}"/><path class="fc-line" d="${f.map((p, i) => (i ? 'L' : 'M') + at(p.t, p.v)).join('')}"/>
    ${f.slice(2).map(p => `<circle class="fc-dot" cx="${n(X(p.t))}" cy="${n(Y(p.v))}" r="4.5"/>`).join('')}<circle class="fc-cur" cx="${n(X(now))}" cy="${n(Y(cur))}" r="5.5"/>
    <text class="fc-end" x="${W - R - 2}" y="${n(Y(last.v) + (above ? -11 : 21))}" text-anchor="end">${fmt(conv(S.src, last.v))}</text>
    <g id="fcMark" class="fc-mark" visibility="hidden"><line y1="${T}" y2="${H - B}"/><circle r="6"/></g></svg>`;
}

/** "▲ 46% in 6 months, between 82 and 201" for the part of the history on the chart. */
function summary() {
  const { pts, now, cur } = S.plot, past = pts.filter(p => p.t <= now), first = past[0], r = first.v ? (cur - first.v) / first.v : 0, vs = past.map(p => p.v);
  const label = RANGES.find(([, d]) => d === S.range)[0], whole = S.range !== Infinity && first.t <= now - S.range * DAY;
  const lo = Math.min(...vs), hi = Math.max(...vs);
  return `<b class="${r > 0 ? 'up' : r < 0 ? 'down' : ''}">${r ? (r > 0 ? '▲ ' : '▼ ') + pct(r) : 'No change'}</b> ${whole ? 'in ' + label : 'since ' + dshort(first.t)}${lo === hi ? '' : `, between ${fmt(conv(S.src, lo))} and ${fmt(conv(S.src, hi))}`}`;
}

/** Marks time t with value v on the chart and shows both in a small label beside it. */
function mark(t, v) {
  const p = S.plot, g = $('#fcMark'), x = p.X(t), y = p.Y(v), tip = $('#fcRead');
  g.setAttribute('visibility', 'visible');
  g.firstChild.setAttribute('x1', x); g.firstChild.setAttribute('x2', x);
  g.lastChild.setAttribute('cx', x); g.lastChild.setAttribute('cy', y);
  const ahead = t > p.now, r = p.cur ? (v - p.cur) / p.cur : 0, b = ahead && p.band && p.band.find(q => Math.abs(p.now + q[0] * DAY - t) < DAY / 2);
  tip.innerHTML = `<b>${conv(S.src, v).toLocaleString('en-US', { maximumFractionDigits: 4 })}</b><span>${ahead ? 'Forecast for ' : ''}${dshort(t)}</span>`
    + (ahead ? `<span>${r ? `${r > 0 ? '▲' : '▼'} ${pct(r)} from now` : 'No change from now'}</span>` : '')
    + (b ? `<span>Usually ${fmt(conv(S.src, b[1]))} to ${fmt(conv(S.src, b[2]))}</span>` : '');
  tip.hidden = false;
  const w = tip.offsetWidth, k = tip.parentElement.clientWidth / p.W; // beside the line, never over the point
  tip.style.left = `${x * k + 14 + w > p.W * k ? Math.max(0, x * k - 14 - w) : x * k + 14}px`;
  tip.style.top = `${Math.max(0, Math.min(p.H * k - tip.offsetHeight - 34, y * k - tip.offsetHeight / 2))}px`;
}
function unmark() { $('#fcRead').hidden = true; $('#fcMark').setAttribute('visibility', 'hidden'); }

function point(e) {
  const svg = e.target.closest('.fc-chart'); if (!svg) return;
  const p = S.plot, b = svg.getBoundingClientRect(), t0 = p.pts[0].t;
  const x = (e.clientX - b.left) / b.width * p.W;
  const t = Math.max(t0, Math.min(p.end, t0 + (x - p.L) / (p.W - p.L - p.R) * (p.end - t0)));
  const near = p.pts.reduce((a, q, i) => Math.abs(q.t - t) < Math.abs(p.pts[a].t - t) ? i : a, 0);
  // Past: the value held on that day. Future: only the forecast days exist, so snap to the nearest.
  if (t > p.now) { p.i = near; mark(p.pts[near].t, p.pts[near].v); } else { p.i = p.pts.findLastIndex(q => q.t <= t); mark(t, p.pts[p.i].v); }
}

function arrow(e) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step || !e.target.closest('.fc-chart')) return;
  e.preventDefault();
  const p = S.plot; p.i = Math.max(0, Math.min(p.pts.length - 1, p.i + step));
  mark(p.pts[p.i].t, p.pts[p.i].v);
}

/** The chart in plain words: what it's worth, how it's been going, the guess, and how far to trust it. */
function explain(it, pts, fc, band) {
  const cur = pts[pts.length - 1].v, unit = unitLabel(S.src) ? ' ' + unitLabel(S.src) : '';
  const say = v => { const x = conv(S.src, v); return (x >= 100 ? Math.round(x) : +x.toPrecision(3)).toLocaleString('en-US', { maximumFractionDigits: 4 }) + unit; };
  const then = (pts.filter(p => p.t <= S.now - 30 * DAY).pop() || pts[0]).v, past = then ? (cur - then) / then : 0;
  const next = cur ? (fc[2] - cur) / cur : 0, size = r => (Math.abs(r) < .05 ? 'a little' : Math.abs(r) < .2 ? 'a fair bit' : 'a lot');
  const lately = Math.abs(past) < .005 ? 'It has barely changed in the last month.' : `It went <b>${past > 0 ? 'up' : 'down'} ${size(past)}</b> in the last month, from ${say(then)} to ${say(cur)}.`;
  const guess = Math.abs(next) < .005 ? 'It should <b>stay about the same</b> for the next month.' : `It might go <b>${next > 0 ? 'up' : 'down'} ${size(next)}</b>, to about ${say(fc[2])} in a month.`;
  const young = S.now - pts[0].t < 90 * DAY, [, lo, hi] = band ? band[4] : [0, cur, cur], swing = cur ? (hi - lo) / cur : 0;
  const trust = young ? ['New', "There isn't enough history yet to say. Treat the guess as a coin flip."]
    : !band || swing < .06 ? ['Steady', 'This one hardly moves, so a big surprise is unlikely.']
      : swing < .25 ? ['Moves a bit', `A month from now it's usually somewhere between ${say(lo)} and ${say(hi)}.`]
        : ['Wild', `This one jumps around. It could easily land anywhere from ${say(lo)} to ${say(hi)}, so don't count on the guess.`];
  if (band && (fc[2] < lo * .995 || fc[2] > hi * 1.005)) trust[1] += ` The guess is outside what's normal for this pet, so be extra careful with it.`;
  return `<dl class="plain"><div><dt>Right now</dt><dd>${it.variants ? `${vname(S.key)} ` : ''}${esc(it.name)} is worth <b>${say(cur)}</b> on ${SRC[S.src].name}.</dd></div><div><dt>Lately</dt><dd>${lately}</dd></div>
    <div><dt>The guess</dt><dd>${guess}</dd></div><div><dt>How sure?</dt><dd><b class="mood m-${trust[0][0].toLowerCase()}">${trust[0]}</b> ${trust[1]}</dd></div></dl>`;
}
const GUIDE = `<summary>What am I looking at?</summary><ul>
  <li><i class="k-hist"></i><span><b>Purple line: what really happened.</b> Higher means worth more. Flat means nothing changed.</span></li>
  <li><i class="k-line"></i><span><b>Orange dots: the computer's guess</b> for the next 30 days. It looks at how pets moved before. It can't know about new updates or hype.</span></li>
  <li><i class="k-band"></i><span><b>Orange shaded part: the normal range.</b> Wide means the pet jumps around. Thin means it's steady.</span></li>
  <li><i class="k-pct">▲ 5%</i><span><b>Percent: how much it changed.</b> Up 5% means something worth 100 is now worth 105.</span></li>
  </ul><p><b>So should I trade on it?</b> Not by itself. Check the calculator for what a pet is worth today, and use this to see if it's been going up or down.</p>`;

function show() {
  const it = S.sel, vars = S.idx.get(it.id), box = $('#fcOut');
  if (!vars) { box.innerHTML = `<p class="empty">${esc(it.name)} has no recorded value changes on ${SRC[S.src].name}.</p>`; return; }
  const keys = [...vars.keys()].sort();
  if (!vars.has(S.key)) S.key = keys.includes('0|3') ? '0|3' : keys[0];
  const pts = vars.get(S.key), cur = pts[pts.length - 1].v;
  const asof = Date.parse(S.fc.asof + 'T00:00:00Z');
  const given = (S.fc.f[it.id] || {})[S.key];
  const fc = given || [cur, cur, cur], band = usual(pts, S.now);
  const unit = unitLabel(S.src) ? `<small class="u">${unitLabel(S.src)}</small>` : '';
  const [t, fl] = S.key.split('|');
  const next = [['Tomorrow', 1], ['In 7 days', 7], ['In 30 days', 30]].map(([l, d], i) => {
    const ch = cur ? (fc[i] - cur) / cur : 0;
    return `<li><span>${l}</span><b>${fmt(conv(S.src, fc[i]))}</b><small class="${ch > 0 ? 'up' : ch < 0 ? 'down' : ''}" title="${dshort(asof + d * DAY)}">${ch ? (ch > 0 ? '▲ ' : '▼ ') + pct(ch) : 'No change'}</small>${band ? `<small>Usually ${fmt(conv(S.src, band[[0, 1, 4][i]][1]))} to ${fmt(conv(S.src, band[[0, 1, 4][i]][2]))}</small>` : ''}</li>`;
  }).join('');
  box.innerHTML = `<div class="fc-head">${thumb(it)}<span class="nm"><b>${esc(it.name)}</b><small>${vname(S.key)} · ${dshort(S.now)}</small></span><span class="fc-val">${fmt(conv(S.src, cur))}${unit}</span></div>
    ${keys.length > 1 ? `<div class="chips" role="group" aria-label="Variant">${keys.map(k => `<button type="button" class="chip" data-k="${k}" aria-pressed="${k === S.key}">${esc(vname(k))}</button>`).join('')}</div>` : ''}
    ${explain(it, pts, fc, band)}
    <div class="fc-bar"><p class="fc-sum" id="fcSum"></p>
    <span class="ranges" role="group" aria-label="How far back">${RANGES.map(([l, d]) => `<button type="button" data-r="${d}" aria-pressed="${d === S.range}">${l}</button>`).join('')}</span></div>
    <div class="fc-plot">${chart(pts, fc, band, S.now, Math.max(280, box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) * 2))}<output class="fc-read" id="fcRead" hidden></output></div>
    <ul class="fc-key"><li><i class="k-hist"></i>Value</li><li><i class="k-line"></i>Forecast</li>${band ? '<li><i class="k-band"></i>Usual range: where it landed 8 times out of 10 in the past year</li>' : ''}</ul>
    <ul class="fc-next" aria-label="Forecast">${next}</ul>
    <details class="guide" id="fcGuide"${S.guide ? ' open' : ''}>${GUIDE}</details>
    <button class="more" type="button" data-item="${esc(it.id)}" data-t="${t}" data-f="${fl}">Add to a trade</button>`;
  $('#fcSum').innerHTML = summary();
}

function pick(it, key) {
  const vars = S.idx.get(it.id) || new Map(), k = keyFor(key);
  S.sel = it; S.key = vars.has(k) ? k : null; // show() falls back to Fly Ride
  $('#fcQ').value = ''; $('#fcRes').hidden = true; show();
}

function results(q) {
  const { toks, v } = parseSearch(q), name = toks.join(' '), key = v ? keyFor(`${v.t}|${v.f}`) : '';
  const rank = i => (i.plain === name ? 8 : 0) + (isNick(i, toks) ? 4 : 0) + (i.plain.startsWith(name) ? 2 : 0) + (i.cat === 'pet' ? 1 : 0);
  const list = toks.length ? DB.items.filter(i => matches(i, toks) && S.idx.has(i.id) && (!v || S.idx.get(i.id).has(key))).sort((x, y) => rank(y) - rank(x)).slice(0, 6) : [];
  const box = $('#fcRes');
  box.innerHTML = list.map(i => `<button type="button" data-id="${esc(i.id)}" data-key="${key}">${thumb(i)}${esc(i.name)}${v ? ' \u00B7 ' + vname(key) : ''}</button>`).join('') || (toks.length ? '<p>No pet with recorded changes matches that.</p>' : '');
  box.hidden = !box.innerHTML;
}

export function initForecast() {
  try { S.guide = localStorage.getItem('parity:guide') !== '0'; } catch (e) { /* ignore */ }
  // open until it's been closed once, then it stays how it was left
  $('#fcOut').addEventListener('click', e => {
    if (!e.target.closest('#fcGuide summary')) return;
    S.guide = !$('#fcGuide').open;
    try { localStorage.setItem('parity:guide', S.guide ? '1' : '0'); } catch (err) { /* ignore */ }
  });
  $('#fcQ').addEventListener('input', e => results(e.target.value));
  $('#fcRes').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) pick(DB.byId.get(b.dataset.id), b.dataset.key); });
  $('#fcOut').addEventListener('click', e => { const b = e.target.closest('[data-r], [data-k]'); if (!b) return;
    if (b.dataset.r) S.range = Number(b.dataset.r); else S.key = b.dataset.k;
    show();
    $(b.dataset.r ? `#fcOut [data-r="${b.dataset.r}"]` : `#fcOut [data-k="${b.dataset.k}"]`).focus({ preventScroll: true }); // show() replaced the button
  });
  for (const ev of ['pointerdown', 'pointermove']) $('#fcOut').addEventListener(ev, point);
  $('#fcOut').addEventListener('keydown', arrow);
  $('#fcOut').addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && e.target.closest('.fc-chart') && !(e.relatedTarget && e.relatedTarget.closest('.fc-plot'))) unmark(); });
  $('#fcOut').addEventListener('focusout', e => { if (e.target.matches('.fc-chart')) unmark(); });
  $('#fcQ').addEventListener('keydown', e => {
    const first = $('#fcRes button');
    if (e.key === 'Enter' && first) first.click();
    if (e.key === 'Escape') { e.target.value = ''; results(''); }
  });
  $('#fcPicks').addEventListener('click', e => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    pick(DB.byId.get(b.dataset.id), b.dataset.key);
    $('#fcOut').scrollIntoView({ block: 'nearest' });
  });
  let w = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== w && S.sel && !$('#forecast').hidden) { w = innerWidth; show(); } });
}

/** Lists what the model expects to move and shows one pet: the one asked for, the last one, or the first on the list. */
export async function openForecast(id, key) {
  const src = APP.src === 'a' ? 'a' : 'e'; // Compare shows Elvebredd, which has the longer history
  let data;
  try { data = await load(src); } catch (e) {
    $('#fcOut').innerHTML = '<p class="empty">Could not load the history. Check your connection and open this page again.</p>';
    return;
  }
  if (src !== (APP.src === 'a' ? 'a' : 'e')) return; // the site was switched while this one downloaded
  if (S.src !== src) S.key = keyFor(S.key);
  Object.assign(S, data, { src });
  // say how good it really is, from the test results that come with every forecast
  const good = Object.keys(S.fc.metrics || {}).filter(d => skilled(S.fc, d)).length;
  $('#fcSub').textContent = `A computer's guess at where ${SRC[src].name} values go next. It's ${good === 3 ? 'only a bit better than' : good ? 'about as good as' : 'no better than'} guessing "nothing changes".`;
  const picks = Object.entries(S.fc.f).filter(([i]) => DB.byId.has(i) && S.idx.has(i)).map(([i, vars]) => {
    const all = Object.entries(vars).filter(([k]) => S.idx.get(i).has(k)).map(([k, fc]) => { const p = S.idx.get(i).get(k), cur = p[p.length - 1].v; return { i, k, r: cur ? (fc[2] - cur) / cur : 0 }; });
    return all.sort((x, y) => Math.abs(y.r) - Math.abs(x.r))[0];
  }).filter(p => p && Math.abs(p.r) >= 0.001).slice(0, 8);
  $('#fcSide').hidden = !picks.length;
  $('#fcPicks').innerHTML = picks.map(p => { const it = DB.byId.get(p.i); return `<button type="button" class="move" data-id="${esc(p.i)}" data-key="${p.k}">${thumb(it)}<span class="nm"><b>${esc(it.name)}</b><small>${vname(p.k)}</small></span><span class="delta ${p.r > 0 ? 'up' : 'down'}"><b>${p.r > 0 ? '▲' : '▼'} ${pct(p.r)}</b></span></button>`; }).join('');
  if (id) pick(DB.byId.get(id), key);
  else if (S.sel) show(); // units or site may have changed
  else if (picks.length) pick(DB.byId.get(picks[0].i), picks[0].k);
}
