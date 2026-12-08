// The playful layer: particles, sounds, the pet parade and the egg. Nothing here is needed to use the site,
// and "Fun effects" in Settings (or the system's reduced motion) turns the movement off.
import { DB, price, esc } from './data.js';
import { S } from './state.js';

const $ = (s, r = document) => r.querySelector(s);
const root = document.documentElement;
const KEY = 'parity:fun';
const prefs = { calm: matchMedia('(prefers-reduced-motion: reduce)').matches, sound: false };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ }
const rnd = (a, b) => a + Math.random() * (b - a);
const pickOne = list => list[Math.floor(Math.random() * list.length)];

/* ------------------------------------------------------------------ particles */
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21C5 15.500 2 12 2 8a5 5 0 019.500-2.200h1A5 5 0 0122 8c0 4-3 7.500-10 13z"/></svg>';
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 1.800l3 6.700 7.200.8-5.400 4.900 1.500 7.200L12 17.700l-6.300 3.700 1.500-7.200L1.800 9.300 9 8.500z"/></svg>';
const PARTY = ['#FFC93C', '#FF8A5B', '#5EC4FF', '#FF7FB2', '#B6F23A', '#A78BFA'];

function bit(x, y, color, html, size, frames, time) {
  const s = document.createElement('i');
  s.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;${html ? `color:${color}` : `background:${color}`}`;
  s.innerHTML = html || '';
  $('#fx').append(s);
  s.animate(frames, { duration: time, easing: 'cubic-bezier(.2, .8, .4, 1)' }).onfinish = () => s.remove();
}
/** Throws n pieces out from the middle of an element. */
export function burst(el, { n = 14, colors = PARTY, shape = '', reach = 110, size = 12 } = {}) {
  if (prefs.calm || !el) return;
  const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), d = rnd(.4, 1) * reach, dx = Math.cos(a) * d, dy = Math.sin(a) * d * .7 - reach * .25, spin = rnd(-300, 300);
    bit(x, y, pickOne(colors), shape, rnd(.7, 1.3) * size, [
      { transform: 'translate(-50%, -50%) scale(.2)' },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${spin / 2}deg)`, opacity: 1, offset: .55 },
      { transform: `translate(calc(-50% + ${dx * 1.1}px), calc(-50% + ${dy + 70}px)) scale(.7) rotate(${spin}deg)`, opacity: 0 },
    ], rnd(800, 1300));
  }
}
function rain(el) {
  if (prefs.calm) return;
  const b = el.getBoundingClientRect();
  for (let i = 0; i < 30; i++) {
    setTimeout(() => bit(rnd(b.left + 20, b.right - 20), b.top + 4, '#8FD0FF', '', 7, [{ transform: 'scaleY(1.800)', opacity: .95 }, { transform: `translateY(${rnd(90, 150)}px) scaleY(2.200)`, opacity: 0 }], rnd(450, 700)), rnd(0, 800));
  }
}
/** The table's reaction to a new result. */
export function react(state) {
  const stage = $('#stage'), word = $('#word');
  if (state === 'win') { burst(word, { n: 60, reach: 330 }); burst(word, { n: 10, reach: 260, shape: STAR, size: 24, colors: ['#FFE14D', '#fff'] }); }
  else if (state === 'fair') burst(word, { n: 18, reach: 240, shape: HEART, size: 22, colors: ['#FF5C8A', '#FF8A5B', '#fff'] });
  else if (state === 'loss') rain($('.result', stage));
  if (!state) return;
  sound(state);
  stage.classList.add('moment');
  clearTimeout(react.t);
  react.t = setTimeout(() => stage.classList.remove('moment'), 1600);
}
const POTION = { f: ['#5EC4FF', '#1672C8', '#fff'], r: ['#FF7FB2', '#D81B7E', '#fff'], n: ['#B6F23A', '#E4FF9E', '#fff'], m: PARTY };
/** A splash when Fly, Ride, Neon or Mega is turned on. */
export function splash(k, el) { burst(el, { n: k === 'f' || k === 'r' ? 16 : 22, colors: POTION[k], reach: 130, size: k === 'm' ? 18 : 11, shape: k === 'n' || k === 'm' ? STAR : '' }); sound(k === 'f' || k === 'r' ? 'sip' : 'glow'); }

/* ------------------------------------------------------------------ sounds: tiny synth notes, off until switched on */
let audio = null;
const TUNES = { // [frequency, start, length]
  pop: [[520, 0, .07], [780, .05, .09]], sip: [[420, 0, .06], [520, .06, .06], [640, .12, .08]], glow: [[660, 0, .1], [880, .08, .1], [1320, .16, .18]],
  win: [[523, 0, .12], [659, .1, .12], [784, .2, .12], [1047, .3, .3]], fair: [[587, 0, .14], [587, .16, .2]], loss: [[392, 0, .18], [330, .17, .18], [262, .34, .34]],
  tap: [[300, 0, .05]], hatch: [[392, 0, .08], [523, .08, .08], [659, .16, .08], [784, .24, .08], [1047, .32, .35]], jump: [[440, 0, .06], [880, .05, .1]],
};
export function sound(name) {
  if (!prefs.sound) return;
  try {
    audio = audio || new AudioContext();
    for (const [f, at, len] of TUNES[name] || []) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.16, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + len);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len + .02);
    }
  } catch (e) { /* no audio here */ }
}

/* ------------------------------------------------------------------ the parade: the pets in the trade go for a walk */
const REGULARS = ['owl', 'frost-dragon', 'giraffe', 'parrot', 'balloon-unicorn', 'crow'];
const WALKERS = 6;
let walking = '';
export function parade() {
  const mine = [...S.you, ...S.them].map(e => ({ ...e, mine: true }));
  const list = [...mine, ...REGULARS.map(id => ({ id, t: 0 }))].filter((e, i, all) => all.findIndex(x => x.id === e.id) === i)
    .filter(e => { const it = DB.byId.get(e.id); return it && it.cat === 'pet' && it.img && it.img[0]; }).slice(0, WALKERS);
  const key = list.map(e => e.id + e.t).join();
  if (key === walking) return; // same pets: let them keep walking
  walking = key;
  $('#parade').innerHTML = list.map((e, i) => `<span class="walker t${e.t}" style="--i:${i};--d:${34 + (i % 3) * 5}s"><img src="${esc(DB.byId.get(e.id).img[0])}" alt="" referrerpolicy="no-referrer" draggable="false" onerror="this.parentElement.remove()"></span>`).join('');
}

/* ------------------------------------------------------------------ the egg: three taps and a surprise pet comes out */
function initEgg(openItem) {
  const egg = $('#egg');
  let taps = 0;
  egg.addEventListener('click', () => {
    taps++;
    egg.dataset.crack = taps;
    egg.classList.remove('wobble'); egg.getBoundingClientRect(); egg.classList.add('wobble');
    if (taps < 3) { sound('tap'); burst(egg, { n: 5, colors: ['#FFF3D6', '#FFD98A'], reach: 50, size: 8 }); return; }
    taps = 0;
    sound('hatch');
    burst(egg, { n: 40, reach: 200 });
    const k = S.src === 'e' ? 'e' : 'a', pets = DB.items.filter(it => it.cat === 'pet' && it.img && it.img[0] && price(it, k, 0, 3) != null);
    setTimeout(() => { egg.dataset.crack = 0; openItem(pickOne(pets)); }, prefs.calm ? 0 : 380);
  });
}

/* ------------------------------------------------------------------ set-up */
function apply() {
  root.toggleAttribute('data-calm', prefs.calm);
  $('#funToggle').checked = !prefs.calm; $('#soundToggle').checked = prefs.sound;
}
export function initFun(openItem) {
  const save = () => { apply(); try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ } };
  $('#funToggle').addEventListener('change', e => { prefs.calm = !e.target.checked; save(); });
  $('#soundToggle').addEventListener('change', e => { prefs.sound = e.target.checked; save(); sound('pop'); });
  $('#parade').addEventListener('click', e => {
    const w = e.target.closest('.walker');
    if (!w) return;
    sound('jump');
    burst(w, { n: 9, shape: HEART, size: 18, reach: 80, colors: ['#FF5C8A', '#FF9CC2', '#fff'] });
    if (!prefs.calm) w.firstChild.animate([{ transform: 'none' }, { transform: 'translateY(-60px) rotate(-14deg)' }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3, 0, .3, 1)' });
  });
  initEgg(openItem);
  apply();
}
