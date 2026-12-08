// node --test tests/search.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, matches, parseSearch } from '../site/js/data.js';

DB.items = ['owl', 'candicorn', 'frost dragon', 'frost fury', 'fly a pet potion', 'neon black scooter'].map(plain => ({ plain }));
const check = (q, toks, v) => assert.deepEqual(parseSearch(q), { toks, v }, q);

test('trade chat shorthand sets the variant', () => {
  check('n candicorn', ['candicorn'], { t: 1, f: 0 });
  check('N Candic', ['candic'], { t: 1, f: 0 });
  check('nfr owl', ['owl'], { t: 1, f: 3 });
  check('owl mfr', ['owl'], { t: 2, f: 3 });
  check('fr frost dragon', ['frost', 'dragon'], { t: 0, f: 3 });
  check('mega fly ride owl', ['owl'], { t: 2, f: 3 });
  check('np owl', ['owl'], { t: 0, f: 0 });
});
test('plain names and real names that look like shorthand are left alone', () => {
  check('owl', ['owl'], null);
  check('n', ['n'], null);
  check('', [], null);
  check('frost f', ['frost', 'f'], null);
  check('fly a pet', ['fly', 'a', 'pet'], null);
  check('neon black', ['neon', 'black'], null);
});
test('ssbd, ccbd and fbd are the only nicknames', () => {
  const pet = id => ({ id, k: id.replace(/-/g, '') }), found = (q, id) => matches(pet(id), parseSearch(q).toks);
  assert.ok(found('ssbd', 'strawberry-shortcake-bat-dragon'));
  assert.ok(found('ccbd', 'chocolate-chip-bat-dragon'));
  assert.ok(found('fbd', 'fairy-bat-dragon'));
  assert.ok(!found('fbd', 'bat-dragon')); assert.ok(!found('bd', 'bat-dragon')); assert.ok(!found('sd', 'shadow-dragon'));
  assert.ok(found('ssbd', 'ssbd-beanie'));
  check('nfr ssbd', ['ssbd'], { t: 1, f: 3 });
});
