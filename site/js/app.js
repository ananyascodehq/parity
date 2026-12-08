import {
  DB, loadData, MAX_SLOTS, TIERS, TIER_SHORT, FLAGS, SRC, CATS, CAT_LABEL,
  price, tierAvailable, flagAvailable, movement, round, fmt, pct, esc, loose, isRecent, demandLevel as demandOf, MODES, unitLabel, conv,
} from './data.js';
import {
  S, subscribe, restore, sanitize, commit, undo, redo, canUndo, canRedo, setSource, setFair, addEntry, hash, setMode, setDemand, setDefs,
} from './state.js';
import { initUpdates, renderUpdates } from './updates.js';
import { initForecast, openForecast } from './forecast.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cap = s => s[0].toUpperCase() + s.slice(1);
const other = side => (side === 'you' ? 'them' : 'you');
const sideWord = side => (side === 'you' ? 'you' : 'them');
const PLUS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
let lenis = null;

/* ------------------------------------------------------------------ small helpers */
const initial = it => (it.name.match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase();
const ph = it => `<span class="ph" aria-hidden="true">${esc(initial(it))}</span>`;
const imgTag = it => (it.img && it.img[0]
  ? `<img src="${esc(it.img[0])}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ph="${esc(initial(it))}">`
  : ph(it));
// a broken image becomes the lettered placeholder
document.addEventListener('error', e => {
  const t = e.target;
  if (t && t.tagName === 'IMG' && t.dataset.ph) {
    const s = document.createElement('span');
    s.className = 'ph'; s.textContent = t.dataset.ph; s.setAttribute('aria-hidden', 'true');
    t.replaceWith(s);
  }
}, true);

const arrow = m => `<i class="mv ${m.dir}" title="was ${fmt(m.from)}" aria-label="${m.dir === 'up' ? 'went up' : 'went down'}">${m.dir === 'up' ? '▲' : '▼'}</i>`;

const STAR = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" stroke-linejoin="round"/></svg>';
const DEMAND_WORD = ['', 'Low', 'Medium', 'High'];
/* demand is published by amvgg only: Low = 1 star, Medium = 2, High = 3 */
const defTier = () => (S.defs.m ? 2 : S.defs.n ? 1 : 0);
const defFlag = () => (S.defs.f ? 1 : 0) | (S.defs.r ? 2 : 0);
function starsHTML(it, t = 0, f = 3) {
  if (!S.demand) return '';
  const n = demandOf(it, t, f);
  if (!n) return '';
  return `<span class="stars n${n}" role="img" aria-label="${DEMAND_WORD[n]} demand" title="${DEMAND_WORD[n]} demand (amvgg)">${STAR.repeat(3)}</span>`;
}

function toast(msg, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>`;
  let timer;
  const kill = () => { clearTimeout(timer); el.classList.add('out'); setTimeout(() => el.remove(), 350); };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { action.fn(); kill(); };
    el.append(b);
  }
  $('#toasts').append(el);
  timer = setTimeout(kill, action ? 5200 : 2600);
}

function countTo(el, to) {
  el.dataset.v = String(to);
  el.textContent = fmt(to);
}

function morphHeight(el, mutate) {
  const h0 = el.offsetHeight;
  mutate();
  const h1 = el.offsetHeight;
  if (reduce || !h0 || h0 === h1) return;
  el.style.height = h0 + 'px';
  el.getBoundingClientRect();
  el.style.transition = 'height .22s cubic-bezier(.23,1,.32,1)';
  el.style.height = h1 + 'px';
  clearTimeout(el._mh);
  el._mh = setTimeout(() => { el.style.height = ''; el.style.transition = ''; }, 260);
}

/* ------------------------------------------------------------------ theme, scroll, reveal */
function initTheme() {
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('parity:theme', next); } catch (e) { /* ignore */ }
    $('meta[name="theme-color"]').content = next === 'dark' ? '#0E0E0D' : '#FAF9F5';
  });
}

function initScroll() {
  const nav = $('#nav'), root = document.documentElement;
  const onScroll = y => { nav.classList.toggle('scrolled', y > 8); };
  if (window.Lenis && !reduce) {
    lenis = new window.Lenis({ lerp: 0.085, wheelMultiplier: 0.95 });
    lenis.on('scroll', e => onScroll(e.scroll));
    const raf = t => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  } else {
    addEventListener('scroll', () => onScroll(scrollY), { passive: true });
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    const target = id === '#top' ? null : $(id);
    if (id !== '#top' && !target) return;
    e.preventDefault();
    const navH = nav.offsetHeight + 12;
    if (lenis) lenis.scrollTo(target || 0, { offset: -navH, duration: 1.2 });
    else if (target) target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    else scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  });
  onScroll(scrollY);
}

function initReveal() {
  const els = $$('.reveal');
  if (reduce || !('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
  const io = new IntersectionObserver(es => es.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
  els.forEach(e => io.observe(e));
}

/* ------------------------------------------------------------------ segmented control */
function seg(root, onChange) {
  const pill = $('.pill', root), btns = $$('button', root);
  let first = true;
  const place = () => {
    const b = btns.find(x => x.getAttribute('aria-selected') === 'true');
    if (!b || !pill || !b.offsetWidth) return;
    if (first) { pill.style.transition = 'none'; }
    pill.style.setProperty('--x', b.offsetLeft + 'px');
    pill.style.setProperty('--w', b.offsetWidth + 'px');
    if (first) { pill.getBoundingClientRect(); pill.style.transition = ''; first = false; }
  };
  const mark = b => btns.forEach(x => { x.setAttribute('aria-selected', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
  btns.forEach(b => b.addEventListener('click', () => { mark(b); place(); onChange(b); }));
  root.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const i = btns.findIndex(b => b.getAttribute('aria-selected') === 'true');
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length;
    mark(btns[n]); place(); btns[n].focus(); onChange(btns[n]);
  });
  new ResizeObserver(place).observe(root);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  return { select(fn) { const b = btns.find(fn); if (b) { mark(b); place(); } }, place };
}

/* ------------------------------------------------------------------ trade: slots, totals, verdict */
const pops = { you: -1, them: -1, all: false };
let srcSeg, listTierSeg, modeSeg;

const total = (entries, src) => {
  let sum = 0, miss = 0;
  for (const e of entries) {
    const p = price(DB.byId.get(e.id), src, e.t, e.f);
    if (p == null) miss++; else sum += p;
  }
  return { sum: round(sum), miss };
};

function valHTML(it, e) {
  if (S.src === 'c') {
    const line = k => {
      const p = price(it, k, e.t, e.f), m = movement(it, k, e.t, e.f);
      return p == null ? `<b class="${k} none">n/a</b>` : `<b class="${k}">${fmt(p)}${m ? arrow(m) : ''}</b>`;
    };
    return `<span class="s-vals">${line('a')}${line('e')}</span>`;
  }
  const p = price(it, S.src, e.t, e.f), m = movement(it, S.src, e.t, e.f);
  return `<span class="s-val${p == null ? ' none' : ''}">${p == null ? 'Not listed' : fmt(p)}${m ? arrow(m) : ''}</span>`;
}

function slotHTML(side, e, i) {
  const it = DB.byId.get(e.id);
  const tags = [(e.f & 1) && ['f', 'F'], (e.f & 2) && ['r', 'R'], e.t === 1 && ['n', 'N'], e.t === 2 && ['m', 'M']].filter(Boolean).map(([k, l]) => `<span class="tag ${k}">${l}</span>`).join('');
  const animate = pops.all || pops[side] === i;
  const style = pops.all ? ` style="animation-delay:${Math.min(i, 6) * 25}ms"` : '';
  const label = `${it.name}${e.t ? ', ' + TIERS[e.t] : ''}${e.f ? ', ' + FLAGS[e.f] : ''}. Edit`;
  return `<button class="slot filled${animate ? '' : ' still'}" type="button" data-edit="${side}:${i}"${style} aria-label="${esc(label)}">`
    + (tags ? `<span class="s-tags">${tags}</span>` : '')
    + `<span class="s-img">${imgTag(it)}</span><span class="s-name">${esc(it.name)}</span><span class="s-foot">${valHTML(it, e)}${starsHTML(it, e.t, e.f)}</span></button>`;
}

function renderSide(side) {
  const entries = S[side], n = entries.length;
  const slots = $('#slots' + cap(side));
  const count = n >= MAX_SLOTS ? MAX_SLOTS : Math.min(MAX_SLOTS, Math.max(9, Math.ceil((n + 1) / 3) * 3));
  let html = '';
  for (let i = 0; i < count; i++) {
    if (i < n) html += slotHTML(side, entries[i], i);
    else if (i === n) html += `<button class="slot empty add" type="button" data-add="${side}" aria-label="Add an item to ${side === 'you' ? 'your' : 'their'} side"><span class="plus">${PLUS}</span></button>`;
    else html += '<span class="slot empty" aria-hidden="true"></span>';
  }
  morphHeight(slots.parentElement, () => { slots.innerHTML = html; });
  const c = $('#count' + cap(side));
  c.textContent = `${n}/${MAX_SLOTS}`;
  c.classList.toggle('full', n >= MAX_SLOTS);
  pops[side] = -1;
}

function renderTotals() {
  for (const side of ['you', 'them']) {
    const el = $('#total' + cap(side));
    el.dataset.mode = S.src;
    for (const k of ['a', 'e']) { countTo($(`.tv.${k} em`, el), total(S[side], k).sum); $(`.tv.${k} .u`, el).textContent = unitLabel(k); }
    const note = $('#note' + cap(side));
    const parts = [];
    for (const k of (S.src === 'c' ? ['a', 'e'] : [S.src])) {
      const { miss } = total(S[side], k);
      if (miss) parts.push(`<b>${miss}</b> not listed on ${SRC[k].name}`);
    }
    note.innerHTML = parts.length ? parts.join(' &middot; ') + ' (counted as 0)' : '';
  }
  const un = DB.meta.units;
  const modeNote = S.mode === 'f' ? ' In Frost Dragons (FD).' : S.mode === 'r' ? ` In ride potions (RP)${S.src === 'e' ? ', which Elvebredd does not have, so its values stay raw' : ''}.` : '';
  $('#stageSub').textContent = (S.src === 'c'
    ? (S.mode === 'f' ? 'Showing both sites, each in Frost Dragons, so the numbers line up.' : 'Showing both sites. Each uses its own scale, so verdicts are judged per site.')
    : `Add up to ${MAX_SLOTS} items per side. Using ${SRC[S.src].name} values.`) + (S.src === 'c' && S.mode === 'f' ? '' : modeNote);
}

const LABEL = { win: 'Win', fair: 'Fair', loss: 'Loss' };
function judge(src) {
  const give = total(S.you, src).sum, get = total(S.them, src).sum;
  if (!S.you.length || !S.them.length) return { state: 'empty', give, get };
  if (give === 0 && get === 0) return { state: 'none', give, get };
  const diff = get - give, base = Math.max(give, get), r = base ? diff / base : 0;
  const state = Math.abs(r) <= S.fair ? 'fair' : diff > 0 ? 'win' : 'loss';
  return { state, give, get, diff, r };
}
function emptyHint() {
  if (!S.you.length && !S.them.length) return 'Add what you give and what you get';
  return !S.you.length ? 'Add what you give' : 'Add what you get';
}
const lastState = new Map();
function cellHTML(key, j, k) {
  const changed = lastState.get(key) !== j.state;
  lastState.set(key, j.state);
  const src = k ? `<span class="v-src"><i class="seg-dot ${k}"></i>${SRC[k].name}</span>` : '';
  let body;
  if (j.state === 'empty') body = `<span class="v-hint">${emptyHint()}</span>`;
  else if (j.state === 'none') body = `<span class="v-hint">No value listed${k ? '' : ' on ' + SRC[S.src].name} for these items</span>`;
  else {
    const amt = fmt(Math.abs(j.diff));
    const word = `<span class="v-word${changed ? ' swapin' : ''}">${LABEL[j.state]}</span>`;
    let text;
    if (j.state === 'fair') text = j.diff === 0 ? 'Exactly even' : `Gap <b>${amt}</b>`;
    else if (k) text = `<b>${j.state === 'win' ? '+' : '\u2212'}${amt}</b>`;
    else text = `You ${j.state === 'win' ? 'gain' : 'lose'} <b>${amt}</b> <span class="v-pct">${j.r > 0 ? '+' : '\u2212'}${pct(j.r)}</span>`;
    body = `${word}<span class="v-text">${text}</span>`;
  }
  return `<div class="vcell state-${j.state}">${src}<div class="v-line">${body}</div></div>`;
}

function renderVerdict() {
  const root = $('#verdict');
  const fairBtn = `<button class="fair-btn" type="button" data-fair title="How close counts as fair. Click to change.">Fair \u00B1${Math.round(S.fair * 100)}%</button>`;
  if (S.src === 'c') {
    const ja = judge('a'), je = judge('e');
    const ok = x => ['win', 'fair', 'loss'].includes(x.state);
    const differ = ok(ja) && ok(je) && ja.state !== je.state;
    root.className = 'verdict cmp';
    root.innerHTML = `<div class="vrow"><div class="vcells">${cellHTML('ca', ja, 'a')}${cellHTML('ce', je, 'e')}</div>${fairBtn}</div>`
      + (differ ? '<p class="v-flag">The sites disagree on this trade. Each is judged on its own scale.</p>' : '');
  } else {
    root.className = 'verdict';
    root.innerHTML = `<div class="vrow"><div class="vcells">${cellHTML('s', judge(S.src))}</div>${fairBtn}</div>`;
  }
}

function refreshTools() {
  $('#undoBtn').disabled = !canUndo();
  $('#redoBtn').disabled = !canRedo();
  $('#clearBtn').disabled = !(S.you.length || S.them.length);
}

function renderTrade() {
  renderSide('you'); renderSide('them'); pops.all = false;
  renderTotals(); renderVerdict(); refreshTools();
}

function addWithPop(side, entry) {
  pops[side] = S[side].length;
  const ok = addEntry(side, entry);
  if (!ok) { pops[side] = -1; toast(`${cap(sideWord(side))} side is full (${MAX_SLOTS}/${MAX_SLOTS})`); }
  return ok;
}

function initTrade() {
  const stage = $('#stage');
  for (const side of ['you', 'them']) {
    $('#total' + cap(side)).innerHTML = '<span class="tv a"><i class="seg-dot a"></i><em>0</em><small class="u"></small></span><span class="tv e"><i class="seg-dot e"></i><em>0</em><small class="u"></small></span>';
  }
  stage.addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) return openPicker(add.dataset.add);
    const ed = e.target.closest('[data-edit]');
    if (ed) { const [side, i] = ed.dataset.edit.split(':'); return openPicker(side, +i); }
    if (e.target.closest('[data-fair]')) {
      const steps = [0.02, 0.05, 0.1], i = steps.findIndex(x => Math.abs(x - S.fair) < 1e-9);
      setFair(steps[(i + 1) % steps.length]);
    }
  });
  $('#swapBtn').addEventListener('click', e => {
    if (!S.you.length && !S.them.length) return;
    e.currentTarget.classList.toggle('spin');
    commit(() => { const t = S.you; S.you = S.them; S.them = t; });
  });
  $('#undoBtn').addEventListener('click', () => undo());
  $('#redoBtn').addEventListener('click', () => redo());
  $('#clearBtn').addEventListener('click', () => {
    if (!S.you.length && !S.them.length) return;
    commit(() => { S.you = []; S.them = []; });
    toast('Trade cleared', { label: 'Undo', fn: () => undo() });
  });
  $('#exampleBtn').addEventListener('click', () => {
    const mk = (id, t = 0, f = 0) => ({ id, t, f });
    const you = [mk('shadow-dragon', 0, 3), mk('owl', 1, 0), mk('crow', 0, 1)];
    const them = [mk('frost-dragon', 0, 3), mk('bat-dragon', 0, 3), mk('giraffe', 0, 0)];
    commit(() => { S.you = you.filter(e => DB.byId.has(e.id)); S.them = them.filter(e => DB.byId.has(e.id)); });
    pops.all = true; renderTrade();
    toast('Example trade loaded');
  });
  $('#shareBtn').addEventListener('click', async () => {
    const url = location.origin + location.pathname + hash();
    try { await navigator.clipboard.writeText(url); toast('Link copied. It opens this exact trade.'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = url; document.body.append(ta); ta.select();
      try { document.execCommand('copy'); toast('Link copied. It opens this exact trade.'); } catch (err) { toast('Copy the address bar to share this trade'); }
      ta.remove();
    }
  });
}

/* ------------------------------------------------------------------ picker */
const P = { open: false, side: 'you', edit: null, cat: 'pet', q: '', both: false, keep: false, list: [], shown: 0, sel: null, tier: 0, flag: 0, qty: 1, popOpen: false, popLast: null, last: null, lastSide: 'you' };
try { P.keep = localStorage.getItem('parity:keep') === '1'; } catch (e) { /* ignore */ }
const CHUNK = 72;
const isMobile = () => matchMedia('(max-width: 900px)').matches;

function tileValue(it, k) { const p = price(it, k, defTier(), defFlag()); return p == null ? `<span class="${k} none">n/a</span>` : `<span class="${k}">${fmt(p)}</span>`; }
function tileHTML(it, i) {
  const missing = S.src === 'c' ? (!it.a || !it.e ? (!it.a ? 'amvgg' : 'Elvebredd') : '') : (!it[S.src] ? SRC[S.src].name : '');
  const vals = S.src === 'c' ? tileValue(it, 'a') + tileValue(it, 'e') : tileValue(it, S.src);
  return `<button class="tile" type="button" role="option" aria-selected="${!!(P.sel && P.sel.id === it.id)}" data-id="${esc(it.id)}">`
    + (missing ? `<span class="t-flag">Not on ${esc(missing)}</span>` : '')
    + `<span class="t-img">${imgTag(it)}</span><span class="t-name">${esc(it.name)}</span><span class="t-foot"><span class="t-val">${vals}</span>${starsHTML(it, defTier(), defFlag())}</span></button>`;
}

function sortValue(it) {
  const k = S.src === 'e' ? 'e' : 'a';
  const v = price(it, k, defTier(), defFlag());
  return v == null ? -1 : v;
}

function buildChips(root, current, counts, onPick) {
  const items = [['all', 'All'], ...CATS.filter(([k]) => counts[k])];
  root.innerHTML = items.map(([k, l]) => `<button class="chip" type="button" data-cat="${k}" aria-pressed="${k === current}">${l}<small>${k === 'all' ? DB.items.length : counts[k]}</small></button>`).join('');
  root.onclick = e => { const b = e.target.closest('[data-cat]'); if (b) onPick(b.dataset.cat); };
}
function setPressed(root, cat) { $$('.chip', root).forEach(c => c.setAttribute('aria-pressed', String(c.dataset.cat === cat))); }

function filterPicker() {
  const toks = P.q.trim().toLowerCase().split(/\s+/).map(loose).filter(Boolean);
  let arr = DB.items.filter(it => (P.cat === 'all' || it.cat === P.cat) && (!P.both || (it.a && it.e)) && toks.every(t => it.k.includes(t)));
  const byVal = (x, y) => (sortValue(y) - sortValue(x)) || x.name.localeCompare(y.name);
  arr.sort(toks.length ? (x, y) => ((y.k.startsWith(toks[0]) ? 1 : 0) - (x.k.startsWith(toks[0]) ? 1 : 0)) || byVal(x, y) : byVal);
  P.list = arr; P.shown = 0;
  const grid = $('#pickGrid');
  grid.innerHTML = '';
  $('#gridScroll').scrollTop = 0;
  renderMorePicker();
  $('#pickCount').textContent = `${arr.length.toLocaleString('en-US')} item${arr.length === 1 ? '' : 's'}`;
  $('#pickEmpty').hidden = arr.length > 0;
}
function renderMorePicker() {
  if (P.shown >= P.list.length) return;
  const slice = P.list.slice(P.shown, P.shown + CHUNK);
  $('#pickGrid').insertAdjacentHTML('beforeend', slice.map((it, i) => tileHTML(it, P.shown + i)).join(''));
  P.shown += slice.length;
  requestAnimationFrame(fillPicker);
}
function fillPicker() {
  const sc = $('#gridScroll'), s = $('#pickSentinel');
  if (!P.open || P.shown >= P.list.length) return;
  if (s.getBoundingClientRect().top < sc.getBoundingClientRect().bottom + 500) renderMorePicker();
}

function openPicker(side, editIdx = null, preselect = null, viaKey = false) {
  P.side = side; P.lastSide = side;
  P.edit = editIdx == null ? null : { side, i: editIdx };
  P.last = document.activeElement;
  P.q = ''; $('#pickQ').value = '';
  P.sel = null; P.tier = 0; P.flag = 0; P.qty = 1;
  if (P.edit) {
    const e = S[side][editIdx];
    P.sel = DB.byId.get(e.id); P.tier = e.t; P.flag = e.f; P.cat = P.sel.cat;
  } else if (preselect) {
    P.sel = preselect; P.cat = preselect.cat; applyDefs();
  }
  const counts = {};
  for (const it of DB.items) counts[it.cat] = (counts[it.cat] || 0) + 1;
  buildChips($('#pickCats'), P.cat, counts, c => { P.cat = c; setPressed($('#pickCats'), c); filterPicker(); });
  $('#pickBoth').checked = P.both; $('#pickKeep').checked = P.keep;
  setTitle();
  const modal = $('#picker');
  modal.classList.toggle('instant', viaKey);
  modal.classList.toggle('edit', !!P.edit);
  modal.hidden = false; P.open = true;
  if (lenis) lenis.stop(); else document.body.style.overflow = 'hidden';
  if (!P.edit) filterPicker();
  if (P.sel) showPop(P.sel);
  else if (!isMobile()) setTimeout(() => $('#pickQ').focus({ preventScroll: true }), 60);
}
function setTitle() {
  $('#pickerTitle').innerHTML = `Add to <span>${sideWord(P.side)}</span>`;
}
function closePicker() {
  if (!P.open) return;
  P.open = false; P.popOpen = false;
  $('#pop').hidden = true;
  $('#picker').hidden = true;
  if (lenis) lenis.start(); else document.body.style.overflow = '';
  if (P.last && document.contains(P.last) && P.last.focus) P.last.focus({ preventScroll: true });
}

/* ---- the popup ---- */
const TG = [['f', 'F', 'Fly'], ['r', 'R', 'Ride'], ['n', 'N', 'Neon'], ['m', 'M', 'Mega']];
const remaining = () => MAX_SLOTS - S[P.side].length;
function applyDefs() { P.qty = 1; P.tier = defTier(); P.flag = defFlag(); }

function tgState(it, k) {
  if (k === 'f') return { on: !!(P.flag & 1), off: !(flagAvailable(it, P.tier, 1) || flagAvailable(it, P.tier, 3)) };
  if (k === 'r') return { on: !!(P.flag & 2), off: !(flagAvailable(it, P.tier, 2) || flagAvailable(it, P.tier, 3)) };
  if (k === 'n') return { on: P.tier === 1, off: !tierAvailable(it, 1) };
  return { on: P.tier === 2, off: !tierAvailable(it, 2) };
}
function fixFlag(it) {
  if (flagAvailable(it, P.tier, P.flag)) return;
  P.flag = [1, 2].find(f => P.flag > 0 && flagAvailable(it, P.tier, f) && (P.flag & f)) || 0;
}
function togglePop(k) {
  const it = P.sel;
  if (!it || !it.variants || tgState(it, k).off) return;
  if (k === 'f') P.flag ^= 1;
  else if (k === 'r') P.flag ^= 2;
  else if (k === 'n') P.tier = P.tier === 1 ? 0 : 1;
  else P.tier = P.tier === 2 ? 0 : 2;
  fixFlag(it);
  updatePop();
}

function popValsHTML(it) {
  const q = P.edit ? 1 : P.qty;
  return (S.src === 'c' ? ['a', 'e'] : [S.src]).map(k => {
    const p = price(it, k, P.tier, P.flag), m = movement(it, k, P.tier, P.flag);
    if (p == null) return `<span class="pv none"><i class="seg-dot ${k}"></i>Not on ${SRC[k].name}</span>`;
    const total = q > 1 ? `<small>\u00D7 ${q} = ${fmt(round(p * q))}</small>` : '';
    return `<span class="pv"><i class="seg-dot ${k}"></i><b>${fmt(p)}</b>${unitLabel(k) ? `<small class="u">${unitLabel(k)}</small>` : ''}${m ? arrow(m) : ''}${total}</span>`;
  }).join('');
}
function updatePop() {
  const it = P.sel;
  if (!it || !P.popOpen) return;
  $('#popVals').innerHTML = popValsHTML(it);
  const dn = demandOf(it, P.tier, P.flag);
  $('#popDemand').innerHTML = !S.demand ? '' : dn ? `Demand ${starsHTML(it, P.tier, P.flag)} <span>${DEMAND_WORD[dn]}</span>` : '<span>No demand rating for this item</span>';
  for (const [k] of TG) {
    const b = $(`[data-tg="${k}"]`, $('#popCard'));
    if (!b) continue;
    const st = tgState(it, k);
    b.setAttribute('aria-pressed', String(st.on)); b.disabled = st.off;
  }
}

function showPop(it) {
  P.sel = it;
  if (!tierAvailable(it, P.tier)) P.tier = 0;
  fixFlag(it);
  P.popLast = document.activeElement;
  const edit = !!P.edit, room = Math.max(remaining(), 0);
  const meta = `${it.rar ? `<i class="rar r-${esc(it.rar)}"></i>${esc(it.rar)} \u00B7 ` : ''}${esc(CAT_LABEL[it.cat] || 'Item')}${!it.a || !it.e ? ` \u00B7 only on ${it.a ? 'amvgg' : 'Elvebredd'}` : ''}`;
  const qty = edit ? '' : `<label class="qty"><span class="sr">Quantity</span><select id="popQty" aria-label="Quantity">${Array.from({ length: Math.max(room, 1) }, (_, i) => `<option value="${i + 1}"${i + 1 === P.qty ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>`;
  const extras = edit ? `<div class="pop-extra"><button type="button" data-act="dup">Duplicate</button><button type="button" data-act="move">Move to ${sideWord(other(P.edit.side))}</button><button type="button" class="danger" data-act="remove">Remove</button></div>` : '';
  const hint = it.variants ? '<p class="pop-hint">Shortcuts: F, R, N, M. Enter to confirm.</p>' : '';
  $('#popCard').innerHTML = `
    <button class="pop-x" type="button" data-pop-close aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <div class="pop-img">${imgTag(it)}</div>
    <h3 class="pop-name" id="popName">${esc(it.name)}</h3>
    <p class="pop-meta">${meta}</p>
    <div class="pop-vals" id="popVals" aria-live="polite"></div>
    <p class="pop-demand" id="popDemand"></p>
    ${it.variants ? `<div class="tgs" role="group" aria-label="Variant">${TG.map(([k, l, w]) => `<button class="tg" type="button" data-tg="${k}" aria-pressed="false" aria-label="${w}"><b>${l}</b><span>${w}</span></button>`).join('')}</div>` : ''}
    <div class="pop-act">${qty}<button class="btn primary" type="button" data-act="${edit ? 'save' : 'add'}">${edit ? 'Save' : `Add to ${sideWord(P.side)}`}</button></div>
    ${extras}${edit ? '' : hint}`;
  $('#pop').hidden = false; P.popOpen = true;
  $$('.tile', $('#pickGrid')).forEach(t => t.setAttribute('aria-selected', String(t.dataset.id === it.id)));
  updatePop();
  $('[data-act="add"], [data-act="save"]', $('#popCard')).focus({ preventScroll: true });
}
function closePop() {
  if (!P.popOpen) return;
  if (P.edit) { closePicker(); return; }
  P.popOpen = false; P.sel = null;
  $('#pop').hidden = true;
  $$('.tile[aria-selected="true"]', $('#pickGrid')).forEach(t => t.setAttribute('aria-selected', 'false'));
  const back = P.popLast && document.contains(P.popLast) ? P.popLast : null;
  if (back) back.focus({ preventScroll: true });
}

function addMany(side, entry, n) {
  const room = MAX_SLOTS - S[side].length;
  if (room <= 0) { toast(`${cap(sideWord(side))} side is full (${MAX_SLOTS}/${MAX_SLOTS})`); return 0; }
  const count = Math.min(n, room);
  pops[side] = S[side].length;
  commit(() => { for (let i = 0; i < count; i++) S[side].push({ ...entry }); });
  return count;
}
function confirmPop(act) {
  const it = P.sel;
  if (!it) return;
  const entry = { id: it.id, t: P.tier, f: P.flag };
  if (P.edit) {
    const { side, i } = P.edit;
    if (act === 'save') { commit(() => { S[side][i] = entry; }); toast('Updated'); closePicker(); }
    else if (act === 'dup') { if (addMany(side, entry, 1)) toast('Duplicated'); closePicker(); }
    else if (act === 'move') {
      const to = other(side);
      if (S[to].length >= MAX_SLOTS) { toast(`${cap(sideWord(to))} side is full`); return; }
      pops[to] = S[to].length;
      commit(() => { S[side].splice(i, 1); S[to].push(entry); });
      closePicker();
    } else if (act === 'remove') {
      commit(() => { S[side].splice(i, 1); });
      closePicker();
      toast(`${it.name} removed`, { label: 'Undo', fn: () => undo() });
    }
    return;
  }
  const n = addMany(P.side, entry, P.qty);
  if (!n) return;
  toast(`${n > 1 ? n + '\u00D7 ' : ''}${it.name} added to ${sideWord(P.side)}`);
  if (P.keep) {
    P.qty = 1; closePop();
    if (!isMobile()) $('#pickQ').select();
  } else closePicker();
}

function initPicker() {
  const picker = $('#picker');
  picker.addEventListener('click', e => {
    if (e.target.closest('[data-pop-close]')) { closePop(); return; }
    if (e.target.closest('[data-close]')) closePicker();
  });
  $('#pickQ').addEventListener('input', e => { P.q = e.target.value; filterPicker(); });
  $('#pickQ').addEventListener('keydown', e => {
    if (e.key === 'Enter' && P.list[0]) { e.preventDefault(); applyDefs(); showPop(P.list[0]); }
    if (e.key === 'ArrowDown') { e.preventDefault(); const t = $('.tile', $('#pickGrid')); if (t) t.focus(); }
  });
  $('#pickBoth').addEventListener('change', e => { P.both = e.target.checked; filterPicker(); });
  $('#pickKeep').addEventListener('change', e => { P.keep = e.target.checked; try { localStorage.setItem('parity:keep', P.keep ? '1' : '0'); } catch (err) { /* ignore */ } });

  const grid = $('#pickGrid');
  grid.addEventListener('click', e => { const t = e.target.closest('.tile'); if (t) { applyDefs(); showPop(DB.byId.get(t.dataset.id)); } });
  grid.addEventListener('keydown', e => {
    const tiles = $$('.tile', grid), i = tiles.indexOf(document.activeElement);
    if (i < 0) return;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (move == null) return;
    e.preventDefault();
    const n = i + move;
    if (n < 0) { $('#pickQ').focus(); return; }
    if (n >= tiles.length && P.shown < P.list.length) renderMorePicker();
    const all = $$('.tile', grid), target = all[Math.min(n, all.length - 1)];
    if (target) { target.focus(); target.scrollIntoView({ block: 'nearest' }); }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { if (es[0].isIntersecting) renderMorePicker(); }, { root: $('#gridScroll'), rootMargin: '500px' }).observe($('#pickSentinel'));
  }

  const card = $('#popCard');
  card.addEventListener('click', e => {
    const tg = e.target.closest('[data-tg]');
    if (tg) { togglePop(tg.dataset.tg); return; }
    const b = e.target.closest('[data-act]');
    if (b) confirmPop(b.dataset.act);
  });
  card.addEventListener('change', e => {
    if (e.target.id === 'popQty') { P.qty = +e.target.value || 1; updatePop(); }
  });

  // keep focus inside whichever layer is on top
  picker.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const root = P.popOpen ? card : $('#sheet');
    const f = $$('button:not(:disabled), input, select, [href]', root).filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  $('#sheet').tabIndex = -1;
  $('#pop').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !['BUTTON', 'SELECT', 'A'].includes(e.target.tagName)) {
      e.preventDefault(); confirmPop(P.edit ? 'save' : 'add');
    }
  });
}

/* ------------------------------------------------------------------ the full list */
const L = { q: '', cat: 'all', tier: 0, both: false, sort: 'a', shown: 0, list: [] };
const LCHUNK = 60;

function rowHTML(it) {
  const cell = k => {
    const p = price(it, k, L.tier, defFlag()), m = movement(it, k, L.tier, defFlag());
    return p == null ? `<div class="cell num ${k} none" role="cell">—</div>` : `<div class="cell num ${k}" role="cell">${fmt(p)}${m ? arrow(m) : ''}</div>`;
  };
  const d = starsHTML(it, L.tier, defFlag());
  return `<div class="trow" role="row"><div class="cell name" role="cell"><span class="thumb">${imgTag(it)}</span><span class="nm"><b>${esc(it.name)}</b><small>${it.rar ? esc(it.rar) + ' · ' : ''}${esc(CAT_LABEL[it.cat] || '')}</small></span></div>${cell('a')}${cell('e')}<div class="cell dem" role="cell">${d}</div><div class="cell act" role="cell"><button class="mini" type="button" data-lq="you:${esc(it.id)}">+ You</button><button class="mini" type="button" data-lq="them:${esc(it.id)}">+ Them</button></div></div>`;
}
function filterTable() {
  const toks = L.q.trim().toLowerCase().split(/\s+/).map(loose).filter(Boolean);
  let arr = DB.items.filter(it => (L.cat === 'all' || it.cat === L.cat) && (!L.both || (it.a && it.e)) && toks.every(t => it.k.includes(t))
    && (L.tier === 0 || tierAvailable(it, L.tier)));
  const val = (it, k) => { const p = price(it, k, L.tier, defFlag()); return p == null ? -1 : p; };
  if (L.sort === 'name') arr.sort((x, y) => x.name.localeCompare(y.name));
  else arr.sort((x, y) => (val(y, L.sort) - val(x, L.sort)) || x.name.localeCompare(y.name));
  L.list = arr; L.shown = 0;
  $('#tbody').innerHTML = '';
  moreTable();
  $('#listEmpty').hidden = arr.length > 0;
  $$('.th[data-sort]').forEach(h => h.classList.toggle('sorted', h.dataset.sort === L.sort));
}
function moreTable() {
  if (L.shown >= L.list.length) return;
  const slice = L.list.slice(L.shown, L.shown + LCHUNK);
  $('#tbody').insertAdjacentHTML('beforeend', slice.map(rowHTML).join(''));
  L.shown += slice.length;
}
function initList() {
  const counts = {};
  for (const it of DB.items) counts[it.cat] = (counts[it.cat] || 0) + 1;
  buildChips($('#listCats'), L.cat, counts, c => { L.cat = c; setPressed($('#listCats'), c); filterTable(); });
  $('#listQ').addEventListener('input', e => { L.q = e.target.value; filterTable(); });
  $('#listBoth').addEventListener('change', e => { L.both = e.target.checked; filterTable(); });
  listTierSeg = seg($('#listTier'), b => { L.tier = +b.dataset.tier; filterTable(); });
  $('#table').addEventListener('click', e => {
    const s = e.target.closest('[data-sort]');
    if (s) { L.sort = s.dataset.sort; filterTable(); return; }
    const q = e.target.closest('[data-lq]');
    if (q) {
      const [side, id] = q.dataset.lq.split(':');
      openPicker(side, null, DB.byId.get(id));
    }
  });
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { if (es[0].isIntersecting) moreTable(); }, { rootMargin: '600px' }).observe($('#listSentinel'));
  filterTable();
}

/* ------------------------------------------------------------------ recent moves */
function renderMoves() {
  const out = [];
  for (const it of DB.items) {
    for (const k of ['a', 'e']) {
      const b = it[k];
      if (!isRecent(b)) continue;
      for (let t = 0; t < 3; t++) {
        const from = b.p[t] && b.p[t][0], to = b.v[t] && b.v[t][0];
        if (from != null && to != null && from !== to) { out.push({ it, k, t, from, to, r: (to - from) / from }); break; }
      }
    }
  }
  out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
  const box = $('#moves');
  if (!out.length) {
    box.innerHTML = '<div class="move-empty"><b>Nothing has moved yet.</b>Parity refreshes both lists every day. Anything that changes shows up here.</div>';
    return;
  }
  $('#changesNote').textContent = `${out.length} change${out.length === 1 ? '' : 's'} in the last few days. Biggest moves first.`;
  box.innerHTML = out.slice(0, 24).map(m => `<div class="move"><span class="thumb">${imgTag(m.it)}</span><span class="nm"><b>${esc(m.it.name)}</b><small><i class="seg-dot ${m.k}"></i>${SRC[m.k].name}${m.t ? ' · ' + TIER_SHORT[m.t] : ''}</small></span><span class="delta ${m.r > 0 ? 'up' : 'down'}"><b>${m.r > 0 ? '▲' : '▼'} ${pct(m.r)}</b><span>${fmt(conv(m.k, m.from))} → ${fmt(conv(m.k, m.to))}</span></span></div>`).join('');
}

/* ------------------------------------------------------------------ settings (value mode, demand, default pet type) */
function modeNoteText() {
  const u = DB.meta.units || {};
  if (S.mode === 'f') return `Every value is divided by that site's Frost Dragon (amvgg ${u.frost && u.frost.a}, Elvebredd ${u.frost && u.frost.e}), so both sites share one unit.`;
  if (S.mode === 'r') return 'amvgg values are multiplied by 143 to give ride potions. Elvebredd has no ride pot unit, so it stays in its own scale.';
  return 'Raw values, exactly as each site lists them.';
}
function updateSettingsUI() {
  for (const k of ['f', 'r', 'n', 'm']) { const b = $(`#defTg [data-def="${k}"]`); if (b) b.setAttribute('aria-pressed', String(!!S.defs[k])); }
  if (modeSeg) modeSeg.select(b => b.dataset.mode === S.mode);
  $('#demandToggle').checked = S.demand;
  $('#modeNote').textContent = modeNoteText();
  const u = (MODES.find(m => m[0] === S.mode) || [])[2] || '';
  const badge = $('#settingsBadge');
  badge.textContent = u; badge.hidden = !u;
}
function initSettings() {
  const btn = $('#settingsBtn'), pop = $('#settings');
  const open = on => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  btn.addEventListener('click', e => { e.stopPropagation(); open(pop.hidden); });
  document.addEventListener('click', e => { if (!pop.hidden && !e.target.closest('#settings') && !e.target.closest('#settingsBtn')) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden && !P.open) { open(false); btn.focus(); } });
  modeSeg = seg($('#modeSeg'), b => setMode(b.dataset.mode));
  $('#demandToggle').addEventListener('change', e => setDemand(e.target.checked));
  $('#defTg').addEventListener('click', e => {
    const b = e.target.closest('[data-def]');
    if (!b) return;
    const k = b.dataset.def, d = { ...S.defs };
    if (k === 'f' || k === 'r') d[k] = d[k] ? 0 : 1;
    else { const on = !d[k]; d.n = 0; d.m = 0; d[k] = on ? 1 : 0; }
    setDefs(d);
  });
  updateSettingsUI();
}

/* ------------------------------------------------------------------ keyboard */
function initKeys() {
  addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !typing && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      (e.key.toLowerCase() === 'y' || e.shiftKey) ? redo() : undo();
      return;
    }
    if (P.open) {
      if (e.key === 'Escape') { e.preventDefault(); P.popOpen ? closePop() : closePicker(); }
      else if (P.popOpen && !typing && ['f', 'r', 'n', 'm'].includes(e.key.toLowerCase()) && !e.altKey && !mod) { e.preventDefault(); togglePop(e.key.toLowerCase()); }
      else if (e.key === '/' && !typing && !P.popOpen) { e.preventDefault(); $('#pickQ').focus(); }
      return;
    }
    if (typing || e.altKey || mod) return;
    if (e.key === '/') { e.preventDefault(); openPicker(P.lastSide, null, null, true); }
    else if (['1', '2', '3'].includes(e.key)) setSource(['a', 'e', 'c'][+e.key - 1]);
  });
}

/* ------------------------------------------------------------------ views (calculator / updates) */
function setView(view, push = true) {
  const upd = view !== 'calc';
  document.body.dataset.view = view;
  for (const el of [$('.hero'), $('#calc'), $('#list'), $('#changes')]) if (el) el.hidden = upd;
  $('#updates').hidden = view !== 'updates';
  $('#forecast').hidden = view !== 'forecast';
  if (view === 'forecast') openForecast();
  $$('#views button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  if (push) {
    const u = new URL(location.href);
    if (upd) u.searchParams.set('view', view); else u.searchParams.delete('view');
    history.replaceState(null, '', u);
  }
  scrollTo(0, 0);
}
function initViews() {
  $('#views').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
  const v = new URLSearchParams(location.search).get('view');
  if (v === 'updates' || v === 'forecast') setView(v, false);
}

/* ------------------------------------------------------------------ boot */
function fail(msg) {
  $('#freshness').textContent = 'Values unavailable';
  $('#stageSub').textContent = msg;
  toast(msg);
}

async function init() {
  initTheme(); initScroll(); initReveal();
  restore();
  srcSeg = seg($('#srcSeg'), b => setSource(b.dataset.src));
  srcSeg.select(b => b.dataset.src === S.src);
  try {
    await loadData();
  } catch (err) {
    fail(location.protocol === 'file:' ? 'Open this page through a web server (python -m http.server) so it can load the data.' : 'Could not load the value data. Please refresh.');
    return;
  }
  sanitize(DB.byId);
  const m = DB.meta;
  const when = new Date(m.generated_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('#freshness').textContent = `Updated ${when} · ${m.total.toLocaleString('en-US')} items · ${m.both.toLocaleString('en-US')} on both sites`;

  initTrade(); initPicker(); initList(); renderMoves(); initKeys(); initSettings();
  initViews();
  initUpdates(imgTag); initForecast(imgTag);
  subscribe(what => {
    if (what === 'src') {
      srcSeg.select(b => b.dataset.src === S.src);
      renderTrade();
      if (P.open) { if (!P.edit) filterPicker(); updatePop(); }
    } else if (what === 'mode' || what === 'prefs') {
      renderTrade(); filterTable(); renderMoves(); renderUpdates(); updateSettingsUI();
      if (P.open) { if (!P.edit) filterPicker(); updatePop(); }
    } else if (what === 'fair') renderVerdict();
    else renderTrade();
  });
  pops.all = true;
  renderTrade();
}

init();
