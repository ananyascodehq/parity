import {
  DB, loadData, MAX_SLOTS, TIERS, FLAGS, SRC, CATS, CAT_LABEL,
  price, tierAvailable, flagAvailable, movement, round, fmt, esc, demandLevel as demandOf, MODES, unitLabel, variantName, imgTag, thumb, parseSearch, matches, isNick,
} from './data.js';
import {
  S, sites, subscribe, restore, sanitize, commit, undo, redo, canUndo, canRedo, setSource, setFair, hash, setMode, setDemand, setDefs,
} from './state.js';
import { initUpdates, renderUpdates } from './updates.js';
import { initForecast, openForecast } from './forecast.js';
import { renderAdvice } from './advisor.js';
import { initFun, parade, react, sound, splash } from './fun.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const cap = s => s[0].toUpperCase() + s.slice(1);
const other = side => (side === 'you' ? 'them' : 'you');
const sideWord = side => (side === 'you' ? 'you' : 'them');
const PLUS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

/* ------------------------------------------------------------------ small helpers */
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

/* ------------------------------------------------------------------ theme, scroll */
function initTheme() {
  const t = $('#themeToggle'), root = document.documentElement;
  t.checked = root.dataset.theme === 'dark';
  t.addEventListener('change', () => {
    root.dataset.theme = t.checked ? 'dark' : 'light';
    try { localStorage.setItem('parity:theme', root.dataset.theme); } catch (e) { /* ignore */ }
    $('meta[name="theme-color"]').content = t.checked ? '#10151A' : '#F5FAFF';
  });
}

function initScroll() {
  const onScroll = () => $('#nav').classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  // the address bar's #... holds the trade, so in-page links must not replace it
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    if (a.matches('.skip')) { $('#top').tabIndex = -1; $('#top').focus(); } else scrollTo(0, 0);
  });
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

/* ------------------------------------------------------------------ trade: slots, totals, result */
let srcSeg, modeSeg, fairSeg;
const phone = matchMedia('(max-width: 600px)');
const valueOf = (e, k) => price(DB.byId.get(e.id), k, e.t, e.f);
const total = (side, k) => round(S[side].reduce((n, e) => n + (valueOf(e, k) ?? 0), 0));
const unitHTML = k => (unitLabel(k) ? `<small class="u">${unitLabel(k)}</small>` : '');
/** The chosen site's value, or in Compare both, each with its site's dot */
const perSite = fn => (S.src === 'c' ? sites().map(k => `<span class="per"><i class="seg-dot ${k}" role="img" aria-label="${SRC[k].name}"></i>${fn(k)}</span>`).join('') : fn(S.src));

function slotHTML(side, e, i, fresh) {
  const it = DB.byId.get(e.id), none = S.src === 'c' ? 'none' : 'No value';
  const tags = [(e.f & 1) && 'f', (e.f & 2) && 'r', e.t === 1 && 'n', e.t === 2 && 'm'].filter(Boolean).map(k => `<b class="${k}">${k.toUpperCase()}</b>`).join('');
  const label = `${it.name}${e.t ? ', ' + TIERS[e.t] : ''}${e.f ? ', ' + FLAGS[e.f] : ''}. Change or remove`;
  return `<button class="slot item ${it.hue} t${e.t}${fresh ? ' hop' : ''}" type="button" data-edit="${side}:${i}" title="${esc(it.name)}" aria-label="${esc(label)}">`
    + `${it.img && it.img[0] ? imgTag(it) : `<span class="noimg">${esc(it.name)}</span>`}<span class="tags">${tags}</span><em>${perSite(k => { const p = valueOf(e, k); return p == null ? none : fmt(p); })}</em></button>`;
}

const had = {}; // items per side at the last draw, so only new ones hop in
function renderSide(side) {
  const entries = S[side], n = entries.length, cols = phone.matches ? 2 : 3;
  const count = Math.min(MAX_SLOTS, Math.max(cols * 3, Math.ceil((n + 1) / cols) * cols));
  let html = '';
  for (let i = 0; i < count; i++) {
    if (i < n) html += slotHTML(side, entries[i], i, had[side] != null && i >= had[side]);
    else if (i === n) html += `<button class="slot add" type="button" data-add="${side}" aria-label="Add an item to ${side === 'you' ? 'your' : 'their'} side">${PLUS}</button>`;
    else html += '<span class="slot" aria-hidden="true"></span>';
  }
  had[side] = n;
  $('#slots' + cap(side)).innerHTML = html;
  $('#total' + cap(side)).innerHTML = n ? perSite(k => fmt(total(side, k)) + unitHTML(k)) : '';
}

const nextStep = () => (S.you.length ? { state: '', word: 'Now add their side', text: 'Tap the blue + and pick what they are offering' }
  : { state: '', word: S.them.length ? 'Now add your side' : 'What are you trading?', text: 'Tap the orange + and pick what you would give' });
/** state is win, fair, loss or '' (no verdict yet); an item without a value never counts as 0 */
function judge(k) {
  const missing = [...S.you, ...S.them].find(e => valueOf(e, k) == null), name = missing && DB.byId.get(missing.id).name;
  if (missing) return { state: '', word: `${name} has no value on ${SRC[k].name}`, missing: name };
  if (!S.you.length || !S.them.length) return nextStep();
  const give = total('you', k), get = total('them', k), diff = round(get - give), unit = unitLabel(k);
  const gap = fmt(Math.abs(diff)) + (unit ? ' ' + unit : '');
  if (Math.abs(diff) <= S.fair * Math.max(give, get)) return { state: 'fair', word: 'Fair', text: diff ? `Only ${gap} apart` : 'Exactly even' };
  return diff > 0 ? { state: 'win', word: 'Win', text: `You're up ${gap}` } : { state: 'loss', word: 'Lose', text: `You're down ${gap}` };
}
let lastState = null;
function renderResult() {
  const ready = S.you.length && S.them.length, cmp = S.src === 'c' && ready, js = sites().map(judge);
  let j = js[0];
  if (S.src === 'c') {
    const [a, e] = js, known = js.findIndex(x => x.state);
    const word = { win: 'Both sites say win', fair: 'Both sites say fair', loss: 'Both sites say lose' };
    if (!ready) j = nextStep();
    else if (a.state && e.state) j = a.state === e.state ? { state: a.state, word: word[a.state] } : { state: '', word: 'The sites disagree' };
    else j = { state: '', word: known < 0 ? 'Some items have no value' : `Only ${SRC[sites()[known]].name} has every value` };
  }
  renderAdvice($('#advice'), $('#advBtn'), sites().filter((k, i) => js[i].state));
  const changed = lastState != null && lastState !== j.state;
  lastState = j.state;
  $('#stage').className = `stage ${S.you.length || S.them.length ? j.state : 'blank'}${cmp ? ' cmp' : ''}`;
  $('#word').textContent = j.word;
  $('#diff').textContent = j.text || '';
  $('#vs').hidden = !cmp;
  if (changed) react(j.state);
  $('#vs').innerHTML = cmp ? js.map((x, i) => `<div class="${x.state || 'unknown'}"><small>${SRC[sites()[i]].name}</small><b>${x.state ? x.word : 'No value'}</b><span>${x.state ? x.text : `for ${esc(x.missing)}`}</span></div>`).join('') : '';
}

function refreshTools() {
  const empty = !(S.you.length || S.them.length);
  $('#undoBtn').disabled = !canUndo();
  $('#redoBtn').disabled = !canRedo();
  $('#clearBtn').disabled = $('#swapBtn').disabled = $('#shareBtn').disabled = empty;
  $('#exampleBtn').hidden = !empty;
}

function renderFresh() {
  const at = new Date(DB.meta.generated_at), days = Math.floor((Date.now() - at) / 864e5);
  const when = at.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('#freshness').textContent = `Using ${sites().map(k => SRC[k].name).join(' and ')} values from ${when}${days > 1 ? `. That's ${days} days old, so check before you trade.` : ''}`;
}
function renderTrade() { document.body.dataset.src = S.src; renderFresh(); renderSide('you'); renderSide('them'); renderResult(); refreshTools(); parade(); }

function initTrade() {
  $('#stage').addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) return openPicker(add.dataset.add);
    const ed = e.target.closest('[data-edit]');
    if (ed) { const [side, i] = ed.dataset.edit.split(':'); openPicker(side, +i); }
  });
  phone.addEventListener('change', renderTrade);
  $('#advBtn').addEventListener('click', () => $('#advice').scrollIntoView());
  $('#advice').addEventListener('click', e => { const b = e.target.closest('[data-fc]'); if (b) { setView('forecast'); openForecast(b.dataset.fc, b.dataset.key); } });
  $('#swapBtn').addEventListener('click', () => commit(() => { const t = S.you; S.you = S.them; S.them = t; }));
  $('#undoBtn').addEventListener('click', () => undo());
  $('#redoBtn').addEventListener('click', () => redo());
  $('#clearBtn').addEventListener('click', () => {
    commit(() => { S.you = []; S.them = []; });
    toast('Trade cleared', { label: 'Undo', fn: () => undo() });
  });
  $('#exampleBtn').addEventListener('click', () => {
    const mk = (id, t = 0, f = 0) => ({ id, t, f });
    const you = [mk('shadow-dragon', 0, 3), mk('owl', 1, 0), mk('crow', 0, 1)];
    const them = [mk('frost-dragon', 0, 3), mk('bat-dragon', 0, 3), mk('giraffe', 0, 0)];
    commit(() => { S.you = you.filter(e => DB.byId.has(e.id)); S.them = them.filter(e => DB.byId.has(e.id)); });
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
const P = { open: false, side: 'you', edit: null, cat: 'pet', q: '', keep: false, list: [], shown: 0, sel: null, tier: 0, flag: 0, qty: 1, info: false, v: null, popOpen: false, popLast: null, last: null, lastSide: 'you' };
try { P.keep = localStorage.getItem('parity:keep') === '1'; } catch (e) { /* ignore */ }
const CHUNK = 72;
const isTouch = () => matchMedia('(pointer: coarse)').matches;

const X = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const MINUS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>';

const defPrice = (it, k) => (P.v ? price(it, k, P.v.t, P.v.f) : price(it, k, defTier(), defFlag()) ?? price(it, k, 0, defFlag()));
function tileHTML(it) {
  return `<button class="tile ${it.hue}${P.v ? ' t' + P.v.t : ''}" type="button" role="option" aria-selected="${!!(P.sel && P.sel.id === it.id)}" data-id="${esc(it.id)}">${imgTag(it)}<small>${esc(it.name)}${P.v ? ' \u00B7 ' + variantName(P.v.t, P.v.f) : ''}</small><em>${perSite(k => { const p = defPrice(it, k); return p == null ? 'none' : fmt(p); })}</em></button>`;
}
const listedOn = (it, k, v) => (v ? it.variants && price(it, k, v.t, v.f) != null : [0, 1, 2].some(t => price(it, k, t, 3) != null));
function emptyHTML(toks, v) {
  const o = S.src === 'a' ? 'e' : 'a', n = toks.length && S.src !== 'c' ? DB.items.filter(it => listedOn(it, o, v) && matches(it, toks)).length : 0;
  return n ? `<p>Not on ${SRC[S.src].name}, but ${SRC[o].name} has ${n === 1 ? 'a match' : n + ' matches'}.</p><button class="more" type="button" data-try="${o}">Switch to ${SRC[o].name}</button>`
    : '<p>Nothing found. Try fewer letters or another category.</p>';
}
/* by the first site shown, then the second */
function byVal(x, y) {
  for (const k of sites()) { const d = (defPrice(y, k) ?? -1) - (defPrice(x, k) ?? -1); if (d) return d; }
  return x.name.localeCompare(y.name);
}

function buildChips(root, current, counts, onPick) {
  const items = [['all', 'All'], ...CATS.filter(([k]) => counts[k])];
  root.innerHTML = items.map(([k, l]) => `<button class="chip" type="button" data-cat="${k}" aria-pressed="${k === current}">${l}<small>${k === 'all' ? DB.items.length : counts[k]}</small></button>`).join('');
  root.onclick = e => { const b = e.target.closest('[data-cat]'); if (b) onPick(b.dataset.cat); };
}
function setPressed(root, cat) { $$('.chip', root).forEach(c => c.setAttribute('aria-pressed', String(c.dataset.cat === cat))); }

/* a search looks through every category; only items with a value on the chosen site are offered */
function filterPicker() {
  const { toks, v } = parseSearch(P.q), q = toks.join('');
  P.v = v;
  const arr = DB.items.filter(it => sites().some(k => listedOn(it, k, v)) && (toks.length ? matches(it, toks) : P.cat === 'all' || it.cat === P.cat));
  const rank = it => (it.k === q ? 4 : isNick(it, toks) ? 3 : it.k.startsWith(q) ? 2 : it.k.startsWith(toks[0]) ? 1 : 0);
  arr.sort(toks.length ? (x, y) => rank(y) - rank(x) || byVal(x, y) : byVal);
  setPressed($('#pickCats'), toks.length ? '' : P.cat);
  P.list = arr; P.shown = 0;
  const grid = $('#pickGrid');
  grid.innerHTML = '';
  $('#gridScroll').scrollTop = 0;
  renderMorePicker();
  $('#pickEmpty').hidden = arr.length > 0;
  if (!arr.length) $('#pickEmpty').innerHTML = emptyHTML(toks, v);
}
function renderMorePicker() {
  if (P.shown >= P.list.length) return;
  const slice = P.list.slice(P.shown, P.shown + CHUNK);
  $('#pickGrid').insertAdjacentHTML('beforeend', slice.map(tileHTML).join(''));
  P.shown += slice.length;
  requestAnimationFrame(fillPicker);
}
function fillPicker() {
  const sc = $('#gridScroll'), s = $('#pickSentinel');
  if (!P.open || P.shown >= P.list.length) return;
  if (s.getBoundingClientRect().top < sc.getBoundingClientRect().bottom + 500) renderMorePicker();
}

function openPicker(side, editIdx = null, info = null, viaKey = false) {
  P.side = side; P.lastSide = side;
  P.edit = editIdx == null ? null : { side, i: editIdx };
  P.last = document.activeElement;
  P.q = ''; $('#pickQ').value = '';
  P.sel = null; P.tier = 0; P.flag = 0; P.qty = 1;
  if (P.edit) {
    const e = S[side][editIdx];
    P.sel = DB.byId.get(e.id); P.tier = e.t; P.flag = e.f; P.cat = P.sel.cat;
  } else if (info) {
    P.sel = info.it; P.tier = info.t; P.flag = info.f;
  }
  P.info = !!info;
  const counts = {};
  for (const it of DB.items) counts[it.cat] = (counts[it.cat] || 0) + 1;
  buildChips($('#pickCats'), P.cat, counts, c => { P.cat = c; P.q = ''; $('#pickQ').value = ''; filterPicker(); });
  $('#sheet').setAttribute('aria-label', `Add to ${sideWord(side)}`);
  const modal = $('#picker');
  modal.classList.toggle('instant', viaKey);
  modal.classList.toggle('edit', !!P.edit || P.info);
  modal.hidden = false; P.open = true;
  document.body.style.overflow = 'hidden';
  if (!P.edit && !P.info) filterPicker();
  if (P.sel) showPop(P.sel);
  else if (!isTouch()) setTimeout(() => $('#pickQ').focus({ preventScroll: true }), 60);
}
function closePicker() {
  if (!P.open) return;
  P.open = false; P.popOpen = false;
  $('#pop').hidden = true;
  $('#picker').hidden = true;
  document.body.style.overflow = '';
  if (P.last && document.contains(P.last) && P.last.focus) P.last.focus({ preventScroll: true });
}

const openItem = (it, t = defTier(), f = defFlag()) => openPicker(P.lastSide, null, { it, t, f });

/* ---- the popup ---- */
const TG = [['f', 'Fly'], ['r', 'Ride'], ['n', 'Neon'], ['m', 'Mega']];
const remaining = () => MAX_SLOTS - S[P.side].length;
function applyDefs() { P.qty = 1; P.tier = P.v ? P.v.t : defTier(); P.flag = P.v ? P.v.f : defFlag(); }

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
  if (tgState(it, k).on) splash(k, $('#popImg'));
}

function updatePop() {
  const it = P.sel;
  if (!it || !P.popOpen) return;
  const val = k => {
    const p = price(it, k, P.tier, P.flag), m = movement(it, k, P.tier, P.flag);
    return p == null ? `<span class="none">Not on ${SRC[k].name}</span>` : fmt(p) + unitHTML(k) + (m ? arrow(m) : '');
  };
  $('#popVals').innerHTML = perSite(val);
  $('#popImg').className = `pop-pic ${it.hue} t${P.tier}${it.variants && P.flag & 1 ? ' fly' : ''}${it.variants && P.flag & 2 ? ' ride' : ''}`;
  const dn = S.demand && demandOf(it, P.tier, P.flag);
  $('#popDemand').innerHTML = dn ? `${starsHTML(it, P.tier, P.flag)}${DEMAND_WORD[dn]} demand` : '';
  for (const [k] of TG) {
    const b = $(`[data-tg="${k}"]`, $('#popCard'));
    if (!b) continue;
    const st = tgState(it, k);
    b.setAttribute('aria-pressed', String(st.on)); b.disabled = st.off;
  }
  const o = S.src === 'a' ? 'e' : 'a', op = price(it, o, P.tier, P.flag);
  $('#popOther').textContent = S.src === 'c' ? '' : op == null ? `Not on ${SRC[o].name}` : `${fmt(op)}${unitLabel(o) ? ' ' + unitLabel(o) : ''} on ${SRC[o].name}`;
  if ($('#popQty')) {
    $('#popQty').textContent = P.qty;
    $('[data-q="-1"]').disabled = P.qty <= 1; $('[data-q="1"]').disabled = P.qty >= remaining();
  }
}

function showPop(it) {
  P.sel = it;
  if (!tierAvailable(it, P.tier)) P.tier = 0;
  fixFlag(it);
  P.popLast = document.activeElement;
  const edit = !!P.edit;
  const meta = `${it.rar ? `${esc(it.rar)} \u00B7 ` : ''}${esc(CAT_LABEL[it.cat] || 'Item')}`;
  const qty = `<div class="qty" role="group" aria-label="How many"><button type="button" data-q="-1" aria-label="One less">${MINUS}</button><output id="popQty"></output><button type="button" data-q="1" aria-label="One more">${PLUS}</button></div>`;
  $('#popCard').innerHTML = `
    <div class="pop-pic" id="popImg">${imgTag(it)}</div>
    <div class="who"><h3 class="pop-name" id="popName">${esc(it.name)}</h3><div class="pop-vals" id="popVals" aria-live="polite"></div></div>
    <p class="pop-meta"><span>${meta}</span><span id="popOther"></span></p>
    <p class="pop-meta" id="popDemand"></p>
    ${it.variants ? `<div class="fr" role="group" aria-label="Variant">${TG.map(([k, w]) => `<button type="button" data-tg="${k}" aria-pressed="false">${w}</button>`).join('')}</div>` : ''}
    <div class="go">${P.info ? '<button class="primary" type="button" data-act="you">Add to your side</button><button class="primary them" type="button" data-act="them">Add to their side</button>'
    : `${edit ? '<button type="button" data-act="remove">Remove</button>' : qty}<button class="primary${!edit && P.side === 'them' ? ' them' : ''}" type="button" data-act="${edit ? 'save' : 'add'}">${edit ? 'Save' : `Add to ${P.side === 'you' ? 'your' : 'their'} side`}</button>`}</div>
    <div class="pop-extra">${edit ? `<button type="button" data-act="dup">Add another</button><button type="button" data-act="move">Move to ${sideWord(other(P.edit.side))}</button>` : ''}${(S.src === 'a' ? it.a : it.e) && it.cat === 'pet' && document.body.dataset.view !== 'forecast' && (P.info || edit) ? '<button type="button" data-act="history">See its history and forecast</button>' : ''}</div>
    <button class="pick-x" type="button" data-pop-close aria-label="Close">${X}</button>`;
  $('#pop').hidden = false; P.popOpen = true;
  $$('.tile', $('#pickGrid')).forEach(t => t.setAttribute('aria-selected', String(t.dataset.id === it.id)));
  updatePop();
  $('.go .primary', $('#popCard')).focus({ preventScroll: true });
}
function closePop() {
  if (!P.popOpen) return;
  if (P.edit || P.info) { closePicker(); return; }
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
  commit(() => { for (let i = 0; i < count; i++) S[side].push({ ...entry }); });
  sound('pop');
  return count;
}
function confirmPop(act) {
  const it = P.sel;
  if (!it) return;
  const entry = { id: it.id, t: P.tier, f: P.flag };
  if (act === 'history') { const key = `${P.tier}|${P.flag}`; closePicker(); setView('forecast'); openForecast(it.id, key); return; }
  if (P.info) {
    if (!addMany(act, entry, 1)) return;
    closePicker();
    toast(`${it.name} added to ${sideWord(act)}`, document.body.dataset.view === 'calc' ? null : { label: 'Open trade', fn: () => setView('calc') });
    return;
  }
  if (P.edit) {
    const { side, i } = P.edit;
    if (act === 'save') { commit(() => { S[side][i] = entry; }); toast('Updated'); closePicker(); }
    else if (act === 'dup') { if (addMany(side, entry, 1)) toast('Added another'); closePicker(); }
    else if (act === 'move') {
      const to = other(side);
      if (S[to].length >= MAX_SLOTS) { toast(`${cap(sideWord(to))} side is full`); return; }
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
    if (!isTouch()) $('#pickQ').select();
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
    const q = e.target.closest('[data-q]');
    if (q) { P.qty += +q.dataset.q; updatePop(); return; }
    const b = e.target.closest('[data-act]');
    if (b) confirmPop(b.dataset.act);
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

/* ------------------------------------------------------------------ value list */
const L = { q: '', cat: 'pet', tier: 0, flag: 3, sort: 'a', shown: 0, list: [], now: { t: 0, f: 3 }, toks: [] };
const LCHUNK = 60;

function rowHTML(it) {
  const cell = k => {
    const p = price(it, k, L.now.t, L.now.f), m = movement(it, k, L.now.t, L.now.f);
    return `<span class="cell num ${k}${p == null ? ' none' : ''}" role="cell">${p == null ? 'Not listed' : `<i class="seg-dot ${k}"></i>${fmt(p)}${m ? arrow(m) : ''}`}</span>`;
  };
  return `<button class="trow" type="button" role="row" data-item="${esc(it.id)}" data-t="${L.now.t}" data-f="${L.now.f}"><span class="cell name" role="cell">${thumb(it)}<span class="nm"><b>${esc(it.name)}</b><small>${it.rar ? esc(it.rar) + ' \u00B7 ' : ''}${esc(CAT_LABEL[it.cat] || '')}</small></span></span>`
    + `<span class="cell dem" role="cell">${starsHTML(it, L.now.t, L.now.f)}</span>${cell('a')}${cell('e')}</button>`;
}
function filterTable() {
  const { toks, v } = parseSearch(L.q);
  L.now = v || { t: L.tier, f: L.flag }; // what is on screen: the variant typed, else the buttons
  L.toks = toks;
  const val = it => price(it, L.sort, L.now.t, L.now.f) ?? -1;
  const arr = DB.items.filter(it => (!v || it.variants) && sites().some(k => price(it, k, L.now.t, L.now.f) != null) && (toks.length ? matches(it, toks) : L.cat === 'all' || it.cat === L.cat));
  const nick = it => isNick(it, toks); // ssbd: the pet comes before the SSBD Beanie
  arr.sort((x, y) => nick(y) - nick(x) || (L.sort === 'name' ? 0 : val(y) - val(x)) || x.name.localeCompare(y.name));
  L.list = arr; L.shown = 0;
  $('#tbody').innerHTML = '';
  moreTable();
  $('#table').hidden = !arr.length;
  $('#table').dataset.src = S.src;
  $('#listEmpty').hidden = arr.length > 0;
  if (!arr.length) $('#listEmpty').innerHTML = emptyHTML(toks, v);
  const unit = { f: ', in Frost Dragons', r: { a: ', in ride potions', c: ', in ride potions on amvgg' }[S.src] || '' }[S.mode] || '';
  $('#listSub').textContent = `${variantName(L.now.t, L.now.f)} prices for pets${unit}. Tap one to add it to a trade. ${DB.meta.total.toLocaleString('en-US')} items, ${DB.meta.both.toLocaleString('en-US')} on both sites.`;
  setPressed($('#listCats'), toks.length ? '' : L.cat);
  const on = { f: L.now.f & 1, r: L.now.f & 2, n: L.now.t === 1, m: L.now.t === 2 };
  $$('#listVar button').forEach(b => b.setAttribute('aria-pressed', String(!!on[b.dataset.tg])));
  $$('.th[data-sort]').forEach(x => { x.classList.toggle('sorted', x.dataset.sort === L.sort); });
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
  buildChips($('#listCats'), L.cat, counts, c => { L.cat = c; L.q = ''; $('#listQ').value = ''; filterTable(); });
  L.sort = sites()[0]; L.tier = defTier(); L.flag = defFlag();
  $('#listQ').addEventListener('input', e => { L.q = e.target.value; filterTable(); });
  $('#listVar').addEventListener('click', e => {
    const b = e.target.closest('[data-tg]'), k = b && b.dataset.tg;
    if (!k) return;
    if (parseSearch(L.q).v) { L.tier = L.now.t; L.flag = L.now.f; L.q = L.toks.join(' '); $('#listQ').value = L.q; } // the buttons take over from a typed variant
    if (k === 'f') L.flag ^= 1; else if (k === 'r') L.flag ^= 2;
    else { const t = k === 'n' ? 1 : 2; L.tier = L.tier === t ? 0 : t; }
    filterTable();
  });
  $('#table').addEventListener('click', e => { const s = e.target.closest('[data-sort]'); if (s) { L.sort = s.dataset.sort; filterTable(); } });
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { if (es[0].isIntersecting) moreTable(); }, { rootMargin: '600px' }).observe($('#listSentinel'));
  filterTable();
}

/* any pet, on any page, opens the same popup */
function initItems() {
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-item]');
    if (b) openItem(DB.byId.get(b.dataset.item), +b.dataset.t, +b.dataset.f);
    const t = e.target.closest('[data-try]');
    if (t) setSource(t.dataset.try);
  });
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
  if (fairSeg) fairSeg.select(b => +b.dataset.fair === S.fair);
  $('#demandToggle').checked = S.demand;
  $('#keepToggle').checked = P.keep;
  $('#modeNote').textContent = modeNoteText();
  const u = (MODES.find(m => m[0] === S.mode) || [])[2] || '';
  const badge = $('#settingsBadge');
  badge.textContent = u; badge.hidden = !u;
}
function initSettings() {
  const btn = $('#settingsBtn'), pop = $('#settings');
  const open = on => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  btn.addEventListener('click', e => { e.stopPropagation(); open(pop.hidden); });
  document.addEventListener('click', e => { if (!pop.hidden && !e.target.closest('#settings, #settingsBtn')) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden && !P.open) { open(false); btn.focus(); } });
  modeSeg = seg($('#modeSeg'), b => setMode(b.dataset.mode));
  fairSeg = seg($('#fairSeg'), b => setFair(+b.dataset.fair));
  $('#keepToggle').addEventListener('change', e => { P.keep = e.target.checked; try { localStorage.setItem('parity:keep', P.keep ? '1' : '0'); } catch (err) { /* ignore */ } });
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
    if (e.key === '/') {
      e.preventDefault();
      const q = $({ list: '#listQ', updates: '#updQ', forecast: '#fcQ' }[document.body.dataset.view] || 'none');
      if (q) q.focus(); else openPicker(P.lastSide, null, null, true);
    }
    else if (['1', '2', '3'].includes(e.key)) setSource(['a', 'e', 'c'][+e.key - 1]);
  });
}

/* ------------------------------------------------------------------ views (calculator / value list / updates / forecast) */
const VIEWS = { calc: ['#calc'], list: ['#list'], updates: ['#updates'], forecast: ['#forecast'] };
function setView(view, push = true) {
  document.body.dataset.view = view;
  for (const [v, els] of Object.entries(VIEWS)) els.forEach(s => { $(s).hidden = v !== view; });
  if (view === 'forecast') openForecast();
  if (view === 'updates') renderUpdates();
  $$('#views button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  if (push) {
    const u = new URL(location.href);
    if (view !== 'calc') u.searchParams.set('view', view); else u.searchParams.delete('view');
    if (u.href !== location.href) history.pushState(null, '', u);
  }
  scrollTo(0, 0);
}
function initViews() {
  $('#views').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
  const fromURL = () => { const v = new URLSearchParams(location.search).get('view'); return Object.hasOwn(VIEWS, v || '') ? v : 'calc'; };
  setView(fromURL(), false);
  addEventListener('popstate', () => {
    closePicker();
    history.replaceState(null, '', location.pathname + location.search + hash()); // Back changes the page, never the trade
    if (fromURL() !== document.body.dataset.view) setView(fromURL(), false);
  });
  $('#nav .brand').addEventListener('click', () => setView('calc'));
}

/* ------------------------------------------------------------------ boot */
function fail(msg) {
  $('#freshness').textContent = 'Values unavailable';
  $('#word').textContent = msg;
  toast(msg);
}

async function init() {
  initTheme(); initScroll();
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

  $$('[data-pets]').forEach(b => { b.innerHTML = b.dataset.pets.split(' ').map(id => DB.byId.get(id)).filter(it => it && it.img && it.img[0]).map(it => `<img src="${esc(it.img[0])}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`).join(''); });
  initTrade(); initPicker(); initList(); initItems(); initKeys(); initSettings(); initFun(openItem);
  initViews();
  initUpdates(seg); initForecast();
  subscribe(what => {
    if (what === 'src') {
      srcSeg.select(b => b.dataset.src === S.src);
      if (L.sort !== 'name' && !sites().includes(L.sort)) L.sort = S.src;
      renderTrade(); filterTable(); renderUpdates();
      if (document.body.dataset.view === 'forecast') openForecast();
      if (P.open) { if (!P.edit && !P.info) filterPicker(); updatePop(); }
    } else if (what === 'mode' || what === 'prefs') {
      if (what === 'prefs') { L.tier = defTier(); L.flag = defFlag(); }
      renderTrade(); filterTable(); renderUpdates(); updateSettingsUI();
      if (document.body.dataset.view === 'forecast') openForecast();
      if (P.open) { if (!P.edit && !P.info) filterPicker(); updatePop(); }
    } else if (what === 'fair') { renderResult(); updateSettingsUI(); }
    else renderTrade();
  });
  renderTrade();
  window.parityStarted = true;
  try { sessionStorage.removeItem('parity:retry'); } catch (e) { /* ignore */ }
  // a phone app left open has no refresh button: get today's values when it's opened again (the trade is saved)
  const opened = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine && !P.open && Date.now() - opened > 6 * 3600e3) location.reload(); });
}

init();
