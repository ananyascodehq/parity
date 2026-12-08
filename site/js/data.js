// Data loading and pricing helpers. Values are never converted between sites: each site keeps its own scale.

export const MAX_SLOTS = 18;
export const TIERS = ['Normal', 'Neon', 'Mega neon'];
export const TIER_SHORT = ['', 'Neon', 'Mega'];
export const FLAGS = ['No potion', 'Fly', 'Ride', 'Fly + Ride'];
export const FLAG_SHORT = ['', 'Fly', 'Ride', 'F+R'];
export const SRC = {
  a: { key: 'a', name: 'amvgg', url: 'https://amvgg.com' },
  e: { key: 'e', name: 'Elvebredd', url: 'https://elvebredd.com' },
};
export const CATS = [
  ['pet', 'Pets'], ['egg', 'Eggs'], ['petwear', 'Pet wear'], ['stroller', 'Strollers'],
  ['vehicle', 'Vehicles'], ['toy', 'Toys'], ['food', 'Food'], ['gift', 'Gifts'],
  ['sticker', 'Stickers'], ['house', 'Houses'], ['other', 'Other'],
];
export const CAT_LABEL = Object.fromEntries(CATS);

export const DB = { meta: null, items: [], byId: new Map() };

export function loose(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
}

export async function loadData() {
  const res = await fetch('data/combined.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('Could not load values (' + res.status + ')');
  const json = await res.json();
  DB.meta = json.meta;
  DB.items = json.items;
  DB.byId = new Map();
  for (const it of DB.items) {
    it.k = loose(it.name);
    it.words = String(it.name).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
    it.variants = it.cat === 'pet' || [it.a, it.e].some(b => b && (b.v[1].some(x => x != null) || b.v[2].some(x => x != null)
      || b.v[0].slice(1).some(x => x != null)));
    DB.byId.set(it.id, it);
  }
  return DB;
}

/** Value of an item variant on one site (null = not listed). Falls back from fly/ride to the tier's base value. */
/* Value modes (amvgg's "Value Mode"): b = baseless (raw), f = Frost (divide by Frost Dragon), r = Ride Pot (x143, amvgg only) */
export const MODE = { m: 'b' };
export const MODES = [['b', 'Baseless', ''], ['f', 'Frost', 'FD'], ['r', 'Ride Pot', 'RP']];
export function conv(src, v) {
  if (v == null) return null;
  const u = DB.meta && DB.meta.units;
  if (MODE.m === 'f') { const d = u && u.frost && u.frost[src]; return d ? v / d : v; }
  if (MODE.m === 'r') return src === 'a' && u && u.rp ? Math.round(v * u.rp.a * 20) / 20 : v; // Elvebredd has no ride pot unit
  return v;
}
export function unitLabel(src) { return MODE.m === 'f' ? 'FD' : MODE.m === 'r' && src === 'a' ? 'RP' : ''; }

const raw = (b, which, tier, flag) => {
  const t = b && b[which] && b[which][tier];
  if (!t) return null;
  return t[flag] ?? t[0] ?? t[3] ?? t[2] ?? t[1] ?? null; // some items (e.g. Strawberry Hatchlings) only list fly+ride
};
/** Value of an item variant on one site in the current value mode (null = not listed). */
export function price(item, src, tier = 0, flag = 0) {
  return conv(src, raw(item && item[src], 'v', tier, flag));
}
export function prevPrice(item, src, tier = 0, flag = 0) {
  const b = item && item[src];
  return b && b.p ? conv(src, raw(b, 'p', tier, flag)) : null;
}

/** Demand 0-3 for a specific variant (amvgg only). tier 0-2, flag 0-3 (3 = fly+ride). */
export function demandLevel(it, t = 0, f = 3) {
  const b = it && it.a;
  if (!b) return 0;
  const n = b.dm && b.dm[t] && b.dm[t][f];
  if (n) return n;
  return b.d === 'High' ? 3 : b.d === 'Medium' ? 2 : b.d === 'Low' ? 1 : 0;
}

export function tierAvailable(item, tier) {
  return [item.a, item.e].some(b => b && b.v[tier] && b.v[tier].some(x => x != null));
}
export function flagAvailable(item, tier, flag) {
  if (flag === 0) return true;
  return [item.a, item.e].some(b => b && b.v[tier] && b.v[tier][flag] != null);
}

const DAY = 86400000;
export function isRecent(block, days = 3) {
  if (!block || !block.p || !block.pd || !DB.meta) return false;
  return (Date.parse(DB.meta.date) - Date.parse(block.pd)) / DAY < days;
}

/** {dir:'up'|'down', from, to} when this variant's value moved recently, else null */
export function movement(item, src, tier, flag) {
  const b = item[src];
  if (!isRecent(b)) return null;
  const from = prevPrice(item, src, tier, flag);
  const to = price(item, src, tier, flag);
  if (from == null || to == null || from === to) return null;
  return { dir: to > from ? 'up' : 'down', from, to, pct: (to - from) / from };
}

export function round(n) { return Math.round(n * 10000) / 10000; }

export function fmt(n) {
  if (n == null || Number.isNaN(n)) return '\u2014';
  const a = Math.abs(n);
  const d = a >= 10000 ? 0 : a >= 1000 ? 1 : a >= 1 ? 2 : 3;
  return n.toLocaleString('en-US', { maximumFractionDigits: d });
}
export function pct(n, d = 1) { return (Math.abs(n) * 100).toFixed(d).replace(/\.0$/, '') + '%'; }

export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- price history (grows as daily files accumulate) ----
const hist = { index: null, files: new Map() };
async function getJSON(url) {
  try { const r = await fetch(url, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
export async function loadHistory() {
  if (!hist.index) {
    const idx = await getJSON('data/history/index.json');
    hist.index = ((idx && idx.dates) || []).slice(-30);
  }
  await Promise.all(hist.index.filter(d => !hist.files.has(d)).map(async d => hist.files.set(d, await getJSON(`data/history/${d}.json`))));
  return hist.index.map(d => [d, hist.files.get(d)]).filter(([, f]) => f && f.changes);
}
/** [{date, value}] for one item/site/variant, oldest first; needs at least one recorded change */
export async function series(item, src, tier, flag) {
  const days = await loadHistory();
  const pts = [];
  for (const [date, f] of days) {
    const c = f.changes[item.id] && f.changes[item.id][src];
    if (!c) continue;
    const pick = v => (v[tier] && (v[tier][flag] != null ? v[tier][flag] : v[tier][0]));
    const from = pick(c.from), to = pick(c.to);
    if (!pts.length && from != null) pts.push({ date: 'before', value: from });
    if (to != null) pts.push({ date, value: to });
  }
  return pts;
}
