// Trade advisor: today's values, the last month's updates and the forecast, turned into "do it", "your call" or "don't".
import { DB, SRC, price, round, fmt, pct, esc, variantName, unitLabel, thumb } from './data.js';
import { S } from './state.js';
import { load, usual, skilled } from './forecast.js';

const DAY = 86400000;
/* Backtest on both sites' history (Dec 2026): about a fifth of a month's change carries on into the next month. */
const CARRY = 0.2;
const NUDGE = 0.02; // a fair trade has to shift this much in a month before the advice takes a side

const WORDS = {
  win: ['yes', 'Do it', "You're up today and it should stay that way."],
  winFades: ['yes', 'Do it', "You're up today, but the gap should shrink, so don't sit on it too long."],
  winTurns: ['maybe', 'Your call', "You're up today, but what you'd get is dropping fast enough to undo it."],
  fairUp: ['yes', 'Do it', "It's fair today and it's moving your way."],
  fair: ['maybe', 'Your call', "It's fair today and nothing says that will change. Pick the side you like more."],
  fairDown: ['no', "Don't do it", "It's fair today, but it's moving against you."],
  lossTurns: ['maybe', 'Your call', "You're down today. It could even out, but only if the trends hold."],
  loss: ['no', "Don't do it", "You're down today and the trends don't make up for it."],
};

/** Each item is { v: value now, past: change over the last month, fc: forecast change over the next }.
 *  w is how much the forecast counts next to the trend, 0 to 1. */
export function advise(you, them, fair, w) {
  const outlook = i => CARRY * Math.max(-.5, Math.min(.5, i.past)) * (1 - w) + i.fc * w;
  const side = l => {
    const sum = fn => round(l.reduce((n, i) => n + fn(i), 0)), now = sum(i => i.v), then = sum(i => i.v / (1 + i.past));
    return { now, later: sum(i => i.v * (1 + outlook(i))), past: then ? now / then - 1 : 0, fc: now ? sum(i => i.v * (1 + i.fc)) / now - 1 : 0 };
  };
  const a = side(you), b = side(them);
  const edge = k => (b[k] - a[k]) / (Math.max(a[k], b[k]) || 1), today = edge('now'), later = edge('later'), shift = later - today;
  const key = today > fair ? (later > fair ? 'win' : later >= -fair ? 'winFades' : 'winTurns')
    : today < -fair ? (later >= -fair ? 'lossTurns' : 'loss')
      : shift >= NUDGE ? 'fairUp' : shift <= -NUDGE ? 'fairDown' : 'fair';
  return { key, today, later, you: a, them: b };
}

/** What the history and forecast know about one item. No recorded change counts as steady. */
function look(e, k, d) {
  const it = DB.byId.get(e.id), v = price(it, k, e.t, e.f), vars = d.idx.get(e.id);
  const key = vars && [`${e.t}|${e.f}`, `${e.t}|3`, `${e.t}|0`].find(x => vars.has(x)), out = { it, e, v, past: 0, fc: 0 };
  if (!key) return out;
  const pts = vars.get(key), last = pts[pts.length - 1], cur = last.v, was = (pts.filter(p => p.t <= d.now - 30 * DAY).pop() || pts[0]).v;
  const f = (d.fc.f[e.id] || {})[key], band = usual(pts, d.now), prev = pts[pts.length - 2].v;
  if (cur && was) out.past = cur / was - 1;
  if (cur && f) out.fc = f[2] / cur - 1;
  out.key = key;
  out.upd = { t: last.t, r: prev ? cur / prev - 1 : 0 };
  out.wild = !!band && cur > 0 && (band[4][2] - band[4][1]) / cur >= .25;
  return out;
}

const date = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const move = (r, min = .005) => (Math.abs(r) < min ? 'about the same' : `<b class="${r > 0 ? 'up' : 'down'}">${r > 0 ? '▲' : '▼'} ${pct(r)}</b>`);
const names = l => { const n = [...new Set(l.map(i => esc(i.it.name)))]; return n.length > 3 ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more` : n.join(', ').replace(/, ([^,]*)$/, ' and $1'); };

function card(k, d) {
  const you = S.you.map(e => look(e, k, d)), them = S.them.map(e => look(e, k, d)), all = [...you, ...them], good = skilled(d.fc, 30);
  const r = advise(you, them, S.fair, good ? .5 : .25), [tone, title, why] = WORDS[r.key], unit = unitLabel(k) ? ' ' + unitLabel(k) : '';
  const wild = all.filter(i => i.wild), blank = all.filter(i => !i.upd);
  const sure = [
    wild.length ? `${names(wild)} jump${new Set(wild.map(i => i.it.id)).size > 1 ? '' : 's'} around a lot, so this could change quickly.` : '',
    blank.length ? `No recorded changes for ${names(blank)}, so I counted that as steady.` : '',
    good ? 'The forecast is only a bit better than guessing "nothing changes".' : 'In tests the forecast was no better than guessing "nothing changes", so it counts for less here.',
  ].filter(Boolean).join(' ');
  const seen = new Set(), linked = k === (S.src === 'a' ? 'a' : 'e'); // in Compare the Forecast page shows Elvebredd
  const rows = [[you, 'your side'], [them, 'their side']].flatMap(([l, side]) => l.map(i => {
    const id = `${side}|${i.e.id}|${i.e.t}|${i.e.f}`;
    if (seen.has(id)) return '';
    seen.add(id);
    const [open, close] = linked && i.key ? [`<button class="move" type="button" data-fc="${esc(i.e.id)}" data-key="${i.key}" title="See its history and forecast">`, '</button>'] : ['<div class="move">', '</div>'];
    return `<li>${open}${thumb(i.it)}<span class="nm"><b>${esc(i.it.name)}</b><small>${i.it.variants ? variantName(i.e.t, i.e.f) + ', ' : ''}${side}</small></span>
      <span class="adv-nums"><span>Last update <em>${i.upd ? `${move(i.upd.r, .0005)}, ${date(i.upd.t)}` : 'none recorded'}</em></span><span>Last month <em>${move(i.past)}</em></span><span>Forecast <em>${move(i.fc)}</em></span></span>${close}</li>`;
  })).join('');
  const html = `<article class="panel adv ${tone}"><header><small>${S.src === 'c' ? `Advice from ${SRC[k].name} values` : 'Should you do it?'}</small><h2>${title}</h2><p>${why}</p></header>
    <dl class="plain"><div><dt>Today</dt><dd>Your side: ${fmt(r.you.now)}${unit}. Their side: ${fmt(r.them.now)}${unit}.</dd></div>
    <div><dt>Last month</dt><dd>Your side: ${move(r.you.past)}. Their side: ${move(r.them.past)}.</dd></div>
    <div><dt>Forecast</dt><dd>In 30 days, your side: ${move(r.you.fc)}. Their side: ${move(r.them.fc)}.</dd></div>
    <div><dt>How sure?</dt><dd>${sure}</dd></div></dl>
    <details><summary>See every item${linked ? ' (tap one for its graph)' : ''}</summary><ul>${rows}</ul><p>History up to ${date(d.now)}.</p></details></article>`;
  return { tone, title, html };
}

let run = 0;
/** btn is the short version up in the result. ready: the sites where both sides are filled in and every item has a value */
export async function renderAdvice(box, btn, ready) {
  const mine = ++run;
  box.hidden = !ready.length;
  btn.hidden = true;
  if (!ready.length) { box.innerHTML = ''; return; }
  if (!box.innerHTML) box.innerHTML = '<p class="panel">Checking trends and forecasts</p>';
  try {
    const data = await Promise.all(ready.map(load));
    if (mine !== run) return; // the trade changed while this downloaded
    const open = !!box.querySelector('details[open]');
    const cards = ready.map((k, i) => card(k, data[i])), html = cards.map(c => c.html).join('');
    btn.innerHTML = cards.map((c, i) => `<span class="${c.tone}">${S.src === 'c' ? `${SRC[ready[i]].name}: ` : ''}${c.title}</span>`).join('') + '<u>See why</u>';
    btn.hidden = false;
    box.innerHTML = open ? html.replaceAll('<details>', '<details open>') : html;
  } catch (e) {
    if (mine === run) box.innerHTML = '<p class="panel">Could not load the trends, so there is no advice right now. The result above still works.</p>';
  }
}
