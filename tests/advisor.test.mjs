// node --test tests/advisor.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { advise } from '../site/js/advisor.js';

const item = (v, past = 0, fc = 0) => ({ v, past, fc });
const key = (you, them, w = .5) => advise([].concat(you), [].concat(them), .05, w).key;

test('today decides when nothing is moving', () => {
  assert.equal(key(item(100), item(120)), 'win');
  assert.equal(key(item(100), item(103)), 'fair');
  assert.equal(key(item(120), item(100)), 'loss');
});
test('trend and forecast tip a fair trade', () => {
  assert.equal(key(item(100), item(100, .3)), 'fairUp');
  assert.equal(key(item(100), item(100, 0, -.1)), 'fairDown');
  assert.equal(key(item(100, .3), item(100, .3)), 'fair');
});
test('a strong move softens a win or a loss', () => {
  assert.equal(key(item(100), item(108, 0, -.1)), 'winFades');
  assert.equal(key(item(100), item(108, 0, -.4)), 'winTurns');
  assert.equal(key(item(108), item(100, 0, .1)), 'lossTurns');
});
test('a weak forecast counts for less', () => {
  assert.equal(key(item(100), item(100, 0, .06), .5), 'fairUp');
  assert.equal(key(item(100), item(100, 0, .06), .25), 'fair');
});
test('one crazy month is capped, and zero values do not break it', () => {
  assert.equal(key(item(130), item(100, 9), 0), 'loss');
  assert.equal(key(item(0), item(0)), 'fair');
});
