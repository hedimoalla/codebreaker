const test = require('node:test');
const assert = require('node:assert');
const CONSTANTS = require('../src/constants');
const CloudSync = require('../src/cloud-sync');

const { isUnlocked, addLevelSolve, mergeLevels, readLevels } = CONSTANTS;
const solve = (progress, level, times) => {
  for (let i = 0; i < times; i++) progress = addLevelSolve(progress, level);
  return progress;
};

test('a new player has Easy only', () => {
  assert.deepStrictEqual(['easy', 'medium', 'hard'].map((level) => isUnlocked(undefined, level)), [true, false, false]);
  assert.strictEqual(isUnlocked(undefined, 'nonsense'), false);
});

test('4 Easy solves open Medium, then 3 Medium solves open Hard', () => {
  let progress = solve(undefined, 'easy', 3);
  assert.strictEqual(isUnlocked(progress, 'medium'), false);
  progress = solve(progress, 'easy', 1);
  assert.strictEqual(isUnlocked(progress, 'medium'), true);
  progress = solve(progress, 'medium', 2);
  assert.strictEqual(isUnlocked(progress, 'hard'), false);
  progress = solve(progress, 'medium', 1);
  assert.strictEqual(isUnlocked(progress, 'hard'), true);
});

test('solves on a level that is still locked do not count', () => {
  const progress = solve(undefined, 'medium', 10);
  assert.deepStrictEqual(readLevels(progress), { easy: 0, medium: 0 });
  assert.strictEqual(isUnlocked(progress, 'hard'), false);
});

test('editing the saved counts locks the levels instead of opening them', () => {
  const edited = { ...solve(undefined, 'easy', 1), easy: 99, medium: 99 };
  assert.strictEqual(isUnlocked(edited, 'medium'), false);
  assert.strictEqual(isUnlocked(edited, 'hard'), false);
  assert.strictEqual(isUnlocked({ easy: 4, medium: 3 }, 'medium'), false);
});

test('cloud save keeps whichever device got further', () => {
  const ahead = solve(solve(undefined, 'easy', 4), 'medium', 2);
  const behind = solve(undefined, 'easy', 1);
  assert.deepStrictEqual(readLevels(mergeLevels(behind, ahead)), { easy: 4, medium: 2 });
  const merged = CloudSync.mergeProfiles({ settings: {} }, { settings: { levelProgress: ahead } });
  assert.strictEqual(isUnlocked(merged.settings.levelProgress, 'medium'), true);
});
