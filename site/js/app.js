import {
  DB, loadData, MAX_SLOTS, TIERS, TIER_SHORT, FLAGS, FLAG_SHORT, SRC, CATS, CAT_LABEL,
  price, tierAvailable, flagAvailable, movement, round, fmt, pct, esc, loose, series, isRecent,
} from './data.js';
import {
  S, subscribe, restore, sanitize, commit, undo, redo, canUndo, canRedo, setSource, setFair, addEntry, hash,
} from './state.js';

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
let srcSeg, listTierSeg;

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
  const tags = (e.t ? `<span class="tag t${e.t}">${TIER_SHORT[e.t]}</span>` : '') + (e.f ? `<span class="tag">${FLAG_SHORT[e.f]}</span>` : '');
  const animate = pops.all || pops[side] === i;
  const style = pops.all ? ` style="animation-delay:${Math.min(i, 6) * 25}ms"` : '';
  const label = `${it.name}${e.t ? ', ' + TIERS[e.t] : ''}${e.f ? ', ' + FLAGS[e.f] : ''}. Edit`;
  return `<button class="slot filled${animate ? '' : ' still'}" type="button" data-edit="${side}:${i}"${style} aria-label="${esc(label)}">`
    + (tags ? `<span class="s-tags">${tags}</span>` : '')
    + `<span class="s-img">${imgTag(it)}</span><span class="s-name">${esc(it.name)}</span>${valHTML(it, e)}</button>`;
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
    for (const k of ['a', 'e']) countTo($(`.tv.${k} em`, el), total(S[side], k).sum);
    const note = $('#note' + cap(side));
    const parts = [];
    for (const k of (S.src === 'c' ? ['a', 'e'] : [S.src])) {
      const { miss } = total(S[side], k);
      if (miss) parts.push(`<b>${miss}</b> not listed on ${SRC[k].name}`);
    }
    note.innerHTML = parts.length ? parts.join(' &middot; ') + ' (counted as 0)' : '';
  }
  $('#stageSub').textContent = S.src === 'c'
    ? 'Showing both sites. Each uses its own scale, so verdicts are judged per site.'
    : `Add up to ${MAX_SLOTS} items per side. Using ${SRC[S.src].name} values.`;
}

const LABEL = { win: 'Win', fair: 'Fair', loss: 'Loss', empty: 'Add items' };
function judge(src) {
  const give = total(S.you, src).sum, get = total(S.them, src).sum;
  if (!S.you.length && !S.them.length) return { state: 'empty', give, get };
  const diff = get - give, base = Math.max(give, get), r = base ? diff / base : 0;
  const state = Math.abs(r) <= S.fair ? 'fair' : diff > 0 ? 'win' : 'loss';
  return { state, give, get, diff, r };
}
function deltaText(j) {
  if (j.state === 'empty') return 'Fill both sides to see if it is a win, fair or a loss.';
  if (j.state === 'win') return `You gain <b>${fmt(Math.abs(j.diff))}</b> &middot; ${pct(j.r)} better`;
  if (j.state === 'loss') return `You lose <b>${fmt(Math.abs(j.diff))}</b> &middot; ${pct(j.r)} worse`;
  return `Within ±${Math.round(S.fair * 100)}% &middot; gap <b>${fmt(Math.abs(j.diff))}</b>`;
}
const shares = new Map(), lastState = new Map();
function barHTML(key, j) {
  const target = j.give + j.get > 0 ? (j.give / (j.give + j.get)) * 100 : 50;
  const from = shares.has(key) ? shares.get(key) : 50;
  shares.set(key, target);
  return { html: `<div class="bar" data-key="${key}" data-to="${target}"><i class="you" style="--w:${from}%"></i><i class="them" style="--w:${100 - from}%"></i></div>`, target };
}
function legendHTML(j) { return `<div class="bar-legend"><span>You give <b>${fmt(j.give)}</b></span><span>You get <b>${fmt(j.get)}</b></span></div>`; }
function labelHTML(key, j) {
  const changed = lastState.get(key) !== j.state;
  lastState.set(key, j.state);
  return `<span class="v-label${changed ? ' swapin' : ''}">${LABEL[j.state]}</span>`;
}

function renderVerdict() {
  const root = $('#verdict');
  let html;
  if (S.src === 'c') {
    const ja = judge('a'), je = judge('e');
    const differ = ja.state !== je.state && ja.state !== 'empty';
    const banner = ja.state === 'empty' ? '' : `<div class="agree${differ ? ' differ' : ''}"><span class="ic">${differ ? '!' : '✓'}</span><span>${differ
      ? `The sites disagree: amvgg says <b>${LABEL[ja.state]}</b>, Elvebredd says <b>${LABEL[je.state]}</b>.`
      : `Both sites agree: <b>${LABEL[ja.state]}</b>.`}</span></div>`;
    const card = (k, j) => `<div class="v-card state-${j.state}"><span class="v-src"><i class="seg-dot ${k}"></i>${SRC[k].name}</span>${labelHTML('c' + k, j)}<span class="v-delta">${deltaText(j)}</span>${barHTML('c' + k, j).html}${legendHTML(j)}</div>`;
    html = `${banner}<div class="v-cards">${card('a', ja)}${card('e', je)}</div>`;
  } else {
    const j = judge(S.src);
    html = `<div class="v-wrap state-${j.state}"><div class="v-main">${labelHTML('s', j)}<span class="v-delta">${deltaText(j)}</span></div>${barHTML('s', j).html}${legendHTML(j)}</div>`;
  }
  html += `<div class="v-foot"><button class="fair-btn" type="button" data-fair title="Click to change how close counts as fair">Fair range ±${Math.round(S.fair * 100)}%</button><span>${S.src === 'c' ? 'Scales differ between sites, so each verdict is judged on its own scale.' : 'Win means what you get is worth more than what you give.'}</span></div>`;
  root.innerHTML = html;
  // animate bars from their previous share
  requestAnimationFrame(() => requestAnimationFrame(() => $$('.bar', root).forEach(b => {
    const to = +b.dataset.to; $('.you', b).style.setProperty('--w', to + '%'); $('.them', b).style.setProperty('--w', (100 - to) + '%');
  })));
  renderDock();
}

let dockWanted = false;
function renderDock() {
  const dock = $('#dock');
  if (!S.you.length && !S.them.length) { dock.classList.remove('show'); return; }
  let state, label, nums;
  if (S.src === 'c') {
    const ja = judge('a'), je = judge('e');
    state = ja.state === je.state ? ja.state : 'mixed';
    label = ja.state === je.state ? LABEL[ja.state] : 'Mixed';
    nums = `amvgg <b>${LABEL[ja.state]}</b><br>Elvebredd <b>${LABEL[je.state]}</b>`;
  } else {
    const j = judge(S.src);
    state = j.state; label = LABEL[j.state];
    nums = `Give <b>${fmt(j.give)}</b><br>Get <b>${fmt(j.get)}</b>`;
  }
  dock.className = `dock state-${state}${dockWanted ? ' show' : ''}`;
  dock.innerHTML = `<span class="d-lbl">${label}</span><span class="d-nums">${nums}</span>`;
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
    $('#total' + cap(side)).innerHTML = '<span class="tv a"><i class="seg-dot a"></i><em>0</em></span><span class="tv e"><i class="seg-dot e"></i><em>0</em></span>';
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
  // mobile dock visibility: while inside the calculator but its verdict is off screen
  if ('IntersectionObserver' in window) {
    let stageIn = false, verdictIn = false;
    const upd = () => { dockWanted = stageIn && !verdictIn; renderDock(); };
    // ignore the part of the stage hidden behind the sticky header
    new IntersectionObserver(es => { stageIn = es[0].isIntersecting; upd(); }, { threshold: 0, rootMargin: '-130px 0px 0px 0px' }).observe(stage);
    new IntersectionObserver(es => { verdictIn = es[0].isIntersecting; upd(); }, { threshold: 0.2 }).observe($('#verdict'));
  }
}

/* ------------------------------------------------------------------ picker */
const P = { open: false, side: 'you', edit: null, cat: 'pet', q: '', both: false, keep: false, list: [], shown: 0, sel: null, tier: 0, flag: 0, last: null, token: 0, lastSide: 'you' };
try { P.keep = localStorage.getItem('parity:keep') === '1'; } catch (e) { /* ignore */ }
const CHUNK = 72;
const isMobile = () => matchMedia('(max-width: 900px)').matches;

function tileValue(it, k) { const p = price(it, k, 0, 0); return p == null ? `<span class="${k} none">n/a</span>` : `<span class="${k}">${fmt(p)}</span>`; }
function tileHTML(it, i) {
  const missing = S.src === 'c' ? (!it.a || !it.e ? (!it.a ? 'amvgg' : 'Elvebredd') : '') : (!it[S.src] ? SRC[S.src].name : '');
  const vals = S.src === 'c' ? tileValue(it, 'a') + tileValue(it, 'e') : tileValue(it, S.src);
  return `<button class="tile" type="button" role="option" aria-selected="${!!(P.sel && P.sel.id === it.id)}" data-id="${esc(it.id)}">`
    + (missing ? `<span class="t-flag">Not on ${esc(missing)}</span>` : '')
    + `<span class="t-img">${imgTag(it)}</span><span class="t-name">${esc(it.name)}</span><span class="t-val">${vals}</span></button>`;
}

function sortValue(it) {
  const k = S.src === 'e' ? 'e' : 'a';
  const v = price(it, k, 0, 0);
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
  P.sel = null; P.tier = 0; P.flag = 0;
  if (P.edit) {
    const e = S[side][editIdx];
    P.sel = DB.byId.get(e.id); P.tier = e.t; P.flag = e.f; P.cat = P.sel.cat;
  } else if (preselect) {
    P.sel = preselect; P.cat = preselect.cat;
  }
  const counts = {};
  for (const it of DB.items) counts[it.cat] = (counts[it.cat] || 0) + 1;
  buildChips($('#pickCats'), P.cat, counts, c => { P.cat = c; setPressed($('#pickCats'), c); filterPicker(); });
  $('#pickBoth').checked = P.both; $('#pickKeep').checked = P.keep;
  setTitle();
  const modal = $('#picker');
  modal.classList.toggle('instant', viaKey);
  modal.hidden = false; P.open = true;
  if (lenis) lenis.stop(); else document.body.style.overflow = 'hidden';
  filterPicker(); renderDetail();
  $('#sheet').dataset.step = (P.edit || preselect) && P.sel ? 'detail' : 'browse';
  if (!isMobile() && !P.edit) setTimeout(() => $('#pickQ').focus({ preventScroll: true }), 60);
  else $('#sheet').focus?.();
}
function setTitle() {
  $('#pickerTitle').innerHTML = P.edit ? `Edit item <span>on ${sideWord(P.side)}</span>` : `Add to <span>${sideWord(P.side)}</span>`;
}
function closePicker() {
  if (!P.open) return;
  P.open = false;
  $('#picker').hidden = true;
  if (lenis) lenis.start(); else document.body.style.overflow = '';
  if (P.last && document.contains(P.last) && P.last.focus) P.last.focus({ preventScroll: true });
}
function finishAdd() {
  if (P.keep) {
    P.sel = null; renderDetail(); $('#sheet').dataset.step = 'browse';
    $$('.tile[aria-selected="true"]', $('#pickGrid')).forEach(t => t.setAttribute('aria-selected', 'false'));
    if (!isMobile()) $('#pickQ').select();
  } else closePicker();
}

function selectItem(it) {
  if (!P.edit && !it.variants) {
    if (addWithPop(P.side, { id: it.id, t: 0, f: 0 })) toast(`${it.name} added to ${sideWord(P.side)}`);
    finishAdd();
    return;
  }
  P.sel = it;
  if (!tierAvailable(it, P.tier)) P.tier = 0;
  if (!flagAvailable(it, P.tier, P.flag)) P.flag = 0;
  $$('.tile', $('#pickGrid')).forEach(t => t.setAttribute('aria-selected', String(t.dataset.id === it.id)));
  renderDetail();
  $('#sheet').dataset.step = 'detail';
  $('#detail').scrollTop = 0;
}

function valCard(it, k) {
  const p = price(it, k, P.tier, P.flag), m = movement(it, k, P.tier, P.flag), b = it[k];
  const on = S.src === k || S.src === 'c';
  const dem = b && b.d ? `<small>Demand: ${esc(b.d)}</small>` : '';
  const num = p == null ? '<span class="num none">Not listed</span>'
    : `<span class="num">${fmt(p)}${m ? arrow(m) : ''}</span>`;
  return `<div class="val-card${on ? ' on' : ''}"><div class="who"><div><span class="seg-dot ${k}"></span> ${SRC[k].name}${dem}</div></div>${m ? `<div style="text-align:right">${num}<small>was ${fmt(m.from)}</small></div>` : num}</div>`;
}

function renderDetail() {
  const el = $('#detail'), it = P.sel;
  if (!it) {
    el.innerHTML = '<div class="d-empty"><b>Pick an item</b><p>Choose a variant and see its value on both sites before you add it.</p></div>';
    return;
  }
  const tiers = TIERS.map((t, i) => `<button class="opt" type="button" data-tier="${i}" aria-pressed="${P.tier === i}"${tierAvailable(it, i) ? '' : ' disabled'}>${i === 2 ? 'Mega' : t}</button>`).join('');
  const flags = FLAGS.map((f, i) => `<button class="opt" type="button" data-flag="${i}" aria-pressed="${P.flag === i}"${flagAvailable(it, P.tier, i) ? '' : ' disabled'}>${f}</button>`).join('');
  const entry = P.edit ? S[P.edit.side][P.edit.i] : null;
  const actions = P.edit
    ? `<button class="btn primary" type="button" data-act="save">Save changes</button>
       <div class="btn-row"><button class="btn" type="button" data-act="dup">Duplicate</button><button class="btn" type="button" data-act="move">Move to ${sideWord(other(P.edit.side))}</button></div>
       <button class="btn danger" type="button" data-act="remove">Remove</button>`
    : `<button class="btn primary" type="button" data-act="add">Add to ${sideWord(P.side)}</button>
       <button class="btn" type="button" data-act="more">Add and pick another</button>`;
  el.innerHTML = `<div class="d-scroll">
    <button class="d-back" type="button" data-act="back"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg> Back</button>
    <div class="d-hero">${imgTag(it)}</div>
    <div><h3 class="d-name">${esc(it.name)}</h3>
      <div class="d-tags">${it.rar ? `<span><i class="rar r-${esc(it.rar)}"></i>${esc(it.rar)}</span>` : ''}<span>${esc(CAT_LABEL[it.cat] || 'Item')}</span>${!it.a || !it.e ? `<span>Only on ${it.a ? 'amvgg' : 'Elvebredd'}</span>` : ''}</div></div>
    ${it.variants ? `<div><div class="d-label">Variant</div><div class="opts" role="group" aria-label="Neon level">${tiers}</div></div>
    <div><div class="d-label">Potions</div><div class="opts four" role="group" aria-label="Potions">${flags}</div></div>` : ''}
    <div><div class="d-label">Value${S.src === 'c' ? ' on both sites' : ''}</div><div class="vals">${valCard(it, 'a')}${valCard(it, 'e')}</div>
      <div class="spark" id="spark"></div><p class="spark-note" id="sparkNote"></p></div>
    <p class="scale-note">Each site has its own scale. A value on amvgg is not comparable to the same number on Elvebredd.</p></div>
    <div class="d-actions">${actions}</div>`;
  drawSpark();
}

async function drawSpark() {
  const it = P.sel, tok = ++P.token;
  const k = S.src === 'e' ? 'e' : 'a';
  const note = $('#sparkNote'), box = $('#spark');
  if (!it || !box) return;
  const pts = await series(it, k, P.tier, P.flag);
  if (tok !== P.token || !$('#spark')) return;
  if (pts.length < 2) { $('#sparkNote').textContent = `${SRC[k].name} history builds up as daily refreshes arrive.`; return; }
  const vs = pts.map(p => p.value), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const W = 280, H = 40;
  const xy = pts.map((p, i) => [(i / (pts.length - 1)) * W, H - 4 - ((p.value - lo) / span) * (H - 8)]);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--or)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  note.textContent = `${SRC[k].name}: ${fmt(vs[0])} → ${fmt(vs[vs.length - 1])} over ${pts.length - 1} change${pts.length > 2 ? 's' : ''}.`;
}

function initPicker() {
  const picker = $('#picker');
  picker.addEventListener('click', e => { if (e.target.closest('[data-close]')) closePicker(); });
  $('#pickQ').addEventListener('input', e => { P.q = e.target.value; filterPicker(); });
  $('#pickQ').addEventListener('keydown', e => {
    if (e.key === 'Enter' && P.list[0]) { e.preventDefault(); selectItem(P.list[0]); }
    if (e.key === 'ArrowDown') { e.preventDefault(); const t = $('.tile', $('#pickGrid')); if (t) t.focus(); }
  });
  $('#pickBoth').addEventListener('change', e => { P.both = e.target.checked; filterPicker(); });
  $('#pickKeep').addEventListener('change', e => { P.keep = e.target.checked; try { localStorage.setItem('parity:keep', P.keep ? '1' : '0'); } catch (err) { /* ignore */ } });

  const grid = $('#pickGrid');
  grid.addEventListener('click', e => { const t = e.target.closest('.tile'); if (t) selectItem(DB.byId.get(t.dataset.id)); });
  grid.addEventListener('keydown', e => {
    const tiles = $$('.tile', grid), i = tiles.indexOf(document.activeElement);
    if (i < 0) return;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (move == null) return;
    e.preventDefault();
    let n = i + move;
    if (n < 0) { $('#pickQ').focus(); return; }
    while (n >= tiles.length && P.shown < P.list.length) { renderMorePicker(); n = Math.min(n, $$('.tile', grid).length - 1); break; }
    const target = $$('.tile', grid)[Math.min(n, $$('.tile', grid).length - 1)];
    if (target) { target.focus(); target.scrollIntoView({ block: 'nearest' }); }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { if (es[0].isIntersecting) renderMorePicker(); }, { root: $('#gridScroll'), rootMargin: '500px' }).observe($('#pickSentinel'));
  }

  $('#detail').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const it = P.sel;
    if (b.dataset.tier !== undefined) {
      P.tier = +b.dataset.tier; if (!flagAvailable(it, P.tier, P.flag)) P.flag = 0;
      renderDetail(); $(`[data-tier="${P.tier}"]`, $('#detail'))?.focus(); return;
    }
    if (b.dataset.flag !== undefined) { P.flag = +b.dataset.flag; renderDetail(); $(`[data-flag="${P.flag}"]`, $('#detail'))?.focus(); return; }
    const act = b.dataset.act;
    if (!act) return;
    if (act === 'back') { $('#sheet').dataset.step = 'browse'; return; }
    const entry = { id: it.id, t: P.tier, f: P.flag };
    if (act === 'add') { if (addWithPop(P.side, entry)) toast(`${it.name} added to ${sideWord(P.side)}`); finishAdd(); }
    else if (act === 'more') {
      if (addWithPop(P.side, entry)) toast(`${it.name} added to ${sideWord(P.side)}`);
      P.sel = null; renderDetail(); $('#sheet').dataset.step = 'browse'; $$('.tile', grid).forEach(t => t.setAttribute('aria-selected', 'false'));
    } else if (P.edit) {
      const { side, i } = P.edit;
      if (act === 'save') { commit(() => { S[side][i] = entry; }); toast('Updated'); closePicker(); }
      else if (act === 'dup') { if (addWithPop(side, { ...entry })) toast('Duplicated'); closePicker(); }
      else if (act === 'move') {
        const to = other(side);
        if (S[to].length >= MAX_SLOTS) { toast(`${cap(sideWord(to))} side is full`); return; }
        pops[to] = S[to].length;
        commit(() => { const [x] = S[side].splice(i, 1); S[to].push({ ...x, id: entry.id, t: entry.t, f: entry.f }); });
        closePicker();
      } else if (act === 'remove') {
        const name = it.name;
        commit(() => { S[side].splice(i, 1); });
        closePicker();
        toast(`${name} removed`, { label: 'Undo', fn: () => undo() });
      }
    }
  });

  // keep focus inside the dialog
  picker.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = $$('button:not(:disabled), input, [href]', $('#sheet')).filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  $('#sheet').tabIndex = -1;
  $('#sheet').addEventListener('keydown', e => {
    if (e.key === 'Enter' && P.sel && !['BUTTON', 'INPUT', 'A'].includes(e.target.tagName)) {
      const primary = $('[data-act="add"], [data-act="save"]', $('#detail')); if (primary) primary.click();
    }
  });
}

/* ------------------------------------------------------------------ the full list */
const L = { q: '', cat: 'all', tier: 0, both: false, sort: 'a', shown: 0, list: [] };
const LCHUNK = 60;

function rowHTML(it) {
  const cell = k => {
    const p = price(it, k, L.tier, 0), m = movement(it, k, L.tier, 0);
    return p == null ? `<div class="cell num ${k} none" role="cell">—</div>` : `<div class="cell num ${k}" role="cell">${fmt(p)}${m ? arrow(m) : ''}</div>`;
  };
  const d = it.a && it.a.d ? `<span class="pill-d ${esc(it.a.d.toLowerCase())}">${esc(it.a.d)}</span>` : '';
  return `<div class="trow" role="row"><div class="cell name" role="cell"><span class="thumb">${imgTag(it)}</span><span class="nm"><b>${esc(it.name)}</b><small>${it.rar ? esc(it.rar) + ' · ' : ''}${esc(CAT_LABEL[it.cat] || '')}</small></span></div>${cell('a')}${cell('e')}<div class="cell dem" role="cell">${d}</div><div class="cell act" role="cell"><button class="mini" type="button" data-lq="you:${esc(it.id)}">+ You</button><button class="mini" type="button" data-lq="them:${esc(it.id)}">+ Them</button></div></div>`;
}
function filterTable() {
  const toks = L.q.trim().toLowerCase().split(/\s+/).map(loose).filter(Boolean);
  let arr = DB.items.filter(it => (L.cat === 'all' || it.cat === L.cat) && (!L.both || (it.a && it.e)) && toks.every(t => it.k.includes(t))
    && (L.tier === 0 || tierAvailable(it, L.tier)));
  const val = (it, k) => { const p = price(it, k, L.tier, 0); return p == null ? -1 : p; };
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
      const [side, id] = q.dataset.lq.split(':'), it = DB.byId.get(id);
      if (it.variants) openPicker(side, null, it);
      else if (addWithPop(side, { id, t: 0, f: 0 })) toast(`${it.name} added to ${sideWord(side)}`);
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
  box.innerHTML = out.slice(0, 24).map(m => `<div class="move"><span class="thumb">${imgTag(m.it)}</span><span class="nm"><b>${esc(m.it.name)}</b><small><i class="seg-dot ${m.k}"></i>${SRC[m.k].name}${m.t ? ' · ' + TIER_SHORT[m.t] : ''}</small></span><span class="delta ${m.r > 0 ? 'up' : 'down'}"><b>${m.r > 0 ? '▲' : '▼'} ${pct(m.r)}</b><span>${fmt(m.from)} → ${fmt(m.to)}</span></span></div>`).join('');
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
      if (e.key === 'Escape') { e.preventDefault(); closePicker(); }
      else if (e.key === '/' && !typing) { e.preventDefault(); $('#pickQ').focus(); }
      return;
    }
    if (typing || e.altKey || mod) return;
    if (e.key === '/') { e.preventDefault(); openPicker(P.lastSide, null, null, true); }
    else if (['1', '2', '3'].includes(e.key)) setSource(['a', 'e', 'c'][+e.key - 1]);
  });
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

  initTrade(); initPicker(); initList(); renderMoves(); initKeys();
  subscribe(what => {
    if (what === 'src') {
      srcSeg.select(b => b.dataset.src === S.src);
      renderTrade();
      if (P.open) { filterPicker(); renderDetail(); }
    } else if (what === 'fair') renderVerdict();
    else renderTrade();
  });
  pops.all = true;
  renderTrade();
}

init();
