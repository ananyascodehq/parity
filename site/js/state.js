// Trade state: two sides, active source, undo/redo, persistence (URL hash + localStorage).
import { MAX_SLOTS, MODE } from './data.js';

const KEY = 'parity:v1';
export const S = { src: 'a', you: [], them: [], fair: 0.05, mode: 'b', demand: true, defs: { f: 1, r: 1, n: 0, m: 0 } };
/** The sites being shown: one, or both in Compare (src 'c'). Their scales differ, so values are never added across sites. */
export const sites = () => (S.src === 'c' ? ['a', 'e'] : [S.src]);
const PREFS = 'parity:prefs';
let past = [], future = [];
const subs = new Set();

export const subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };
const emit = what => subs.forEach(fn => fn(what));
const snap = () => JSON.stringify({ you: S.you, them: S.them });
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

const enc = list => list.map(e => `${e.id}.${e.t}.${e.f}`).join(',');
const dec = str => String(str || '').split(',').filter(Boolean).slice(0, MAX_SLOTS).map(x => {
  const [id, t, f] = x.split('.');
  return { id, t: Math.min(2, Math.max(0, +t || 0)), f: Math.min(3, Math.max(0, +f || 0)) };
});

export function hash() {
  const p = new URLSearchParams();
  p.set('s', S.src);
  if (S.you.length) p.set('y', enc(S.you));
  if (S.them.length) p.set('t', enc(S.them));
  if (S.fair !== 0.05) p.set('r', String(Math.round(S.fair * 100)));
  if (S.mode !== 'b') p.set('m', S.mode);
  return '#' + p.toString();
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify({ src: S.src, you: S.you, them: S.them, fair: S.fair })); } catch (e) { /* private mode */ }
  try { const h = hash(); if (h !== location.hash) history.replaceState(null, '', h); } catch (e) { /* sandboxed */ }
}

function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) || 'null');
    if (!p) return;
    if (['b', 'f', 'r'].includes(p.mode)) S.mode = p.mode;
    if (typeof p.demand === 'boolean') S.demand = p.demand;
    if (p.defs) S.defs = { f: +!!p.defs.f, r: +!!p.defs.r, n: +!!p.defs.n, m: +(!p.defs.n && !!p.defs.m) };
  } catch (e) { /* ignore */ }
}
function savePrefs() {
  try { localStorage.setItem(PREFS, JSON.stringify({ mode: S.mode, demand: S.demand, defs: S.defs })); } catch (e) { /* ignore */ }
}

export function restore() {
  loadPrefs();
  if (location.hash.length > 1) {
    const mp = new URLSearchParams(location.hash.slice(1)).get('m');
    if (['b', 'f', 'r'].includes(mp)) S.mode = mp;   // a shared link keeps its units
  }
  MODE.m = S.mode;
  let from = null;
  if (location.hash.length > 1) {
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.has('y') || p.has('t') || p.has('s')) {
      from = { src: p.get('s'), you: dec(p.get('y')), them: dec(p.get('t')), fair: p.has('r') ? +p.get('r') / 100 : 0.05 };
    }
  }
  if (!from) {
    try { from = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { from = null; }
  }
  if (from) {
    if (['a', 'e', 'c'].includes(from.src)) S.src = from.src;
    S.you = Array.isArray(from.you) ? from.you : [];
    S.them = Array.isArray(from.them) ? from.them : [];
    if (from.fair > 0 && from.fair <= 0.25) S.fair = from.fair;
  }
}

/** Drop entries whose item no longer exists after a data refresh */
export function sanitize(byId) {
  S.you = S.you.filter(e => byId.has(e.id));
  S.them = S.them.filter(e => byId.has(e.id));
}

export function commit(mutator) {
  past.push(snap());
  if (past.length > 100) past.shift();
  future = [];
  mutator();
  persist();
  emit('trade');
}
function apply(json) { const p = JSON.parse(json); S.you = p.you; S.them = p.them; persist(); emit('trade'); }
export function undo() { if (!past.length) return false; future.push(snap()); apply(past.pop()); return true; }
export function redo() { if (!future.length) return false; past.push(snap()); apply(future.pop()); return true; }
export function setSource(src) { if (S.src === src) return; S.src = src; persist(); emit('src'); }
export function setFair(f) { S.fair = f; persist(); emit('fair'); }
export function setMode(m) { if (!['b', 'f', 'r'].includes(m) || S.mode === m) return; S.mode = m; MODE.m = m; savePrefs(); persist(); emit('mode'); }
export function setDemand(on) { S.demand = !!on; savePrefs(); emit('prefs'); }
export function setDefs(d) { S.defs = { f: +!!d.f, r: +!!d.r, n: +!!d.n, m: +(!d.n && !!d.m) }; savePrefs(); emit('prefs'); }
