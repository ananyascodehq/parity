// node --test tests/search.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, parseSearch } from '../site/js/data.js';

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
