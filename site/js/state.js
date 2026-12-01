// Trade state: two sides, active source, undo/redo, persistence (URL hash + localStorage).
import { MAX_SLOTS } from './data.js';

const KEY = 'parity:v1';
export const S = { src: 'a', you: [], them: [], fair: 0.05 };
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
  return '#' + p.toString();
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify({ src: S.src, you: S.you, them: S.them, fair: S.fair })); } catch (e) { /* private mode */ }
  try { const h = hash(); if (h !== location.hash) history.replaceState(null, '', h); } catch (e) { /* sandboxed */ }
}

export function restore() {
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
export function addEntry(side, entry) {
  if (S[side].length >= MAX_SLOTS) return false;
  commit(() => S[side].push(entry));
  return true;
}
