const test = require('node:test');
const assert = require('node:assert');
const { streakAfterSolve, shownStreak } = require('../src/constants.js');

const today = '2026-12-16';
const yesterday = '2026-12-15';

test('solving on consecutive days grows the streak, a gap restarts it', () => {
  assert.deepStrictEqual(streakAfterSolve(0, null, today), { streak: 1, lastSolved: today });
  assert.deepStrictEqual(streakAfterSolve(4, yesterday, today), { streak: 5, lastSolved: today });
  assert.deepStrictEqual(streakAfterSolve(4, '2026-12-14', today), { streak: 1, lastSolved: today });
});

test('a second solve on the same day does not count twice', () => {
  assert.deepStrictEqual(streakAfterSolve(5, today, today), { streak: 5, lastSolved: today });
});

test('missing one language then solving the other keeps the streak', () => {
  assert.strictEqual(shownStreak(4, yesterday, today, true), 0); // after the miss
  const after = streakAfterSolve(4, yesterday, today);
  assert.strictEqual(shownStreak(after.streak, after.lastSolved, today, true), 5);
});

test('a day with only misses breaks the streak', () => {
  assert.strictEqual(shownStreak(4, yesterday, today, true), 0);
  assert.strictEqual(shownStreak(4, yesterday, '2026-12-17', false), 0); // next day
});

test('a profile saved by the old rule (miss stored as 0 today) recovers on a solve', () => {
  assert.deepStrictEqual(streakAfterSolve(0, today, today), { streak: 1, lastSolved: today });
});
