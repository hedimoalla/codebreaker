const test = require('node:test');
const assert = require('node:assert');
const { tierFor, seededRandom } = require('../src/constants.js');

const lengthsAt = (difficulty) => [1, 4, 5, 20].map((round) => tierFor(difficulty, round).lengths);

test('each difficulty keeps to its own word lengths', () => {
  assert.deepStrictEqual(lengthsAt('easy'), [[4], [4], [5], [5]]);
  assert.deepStrictEqual(lengthsAt('medium'), [[6], [6], [7], [7]]);
  assert.deepStrictEqual(lengthsAt('hard'), [[8], [8], [9, 10, 11], [9, 10, 11]]);
});

test('the same seed always gives the same sequence', () => {
  const take = (seed) => {
    const random = seededRandom(seed);
    return Array.from({ length: 20 }, random);
  };
  assert.deepStrictEqual(take('2026-12-16:en:HELLO'), take('2026-12-16:en:HELLO'));
  assert.notDeepStrictEqual(take('2026-12-16:en:HELLO'), take('2026-12-17:en:HELLO'));
  assert.ok(take('x').every((n) => n >= 0 && n < 1));
});
