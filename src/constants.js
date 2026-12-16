/**
 * constants.js — tunable game config + difficulty tiers.
 *
 * The word list itself lives in a real database file (src/data/words.sqlite,
 * queried at runtime by src/words-db.js) rather than being hardcoded here —
 * see data/words-source.json for the editable source and README.md's
 * "Word list" section for how to swap in a licensed NASPA/OWL2023 list.
 */
(function (root) {
  /**
   * Practice mode. Each difficulty has its own word lengths and ramps up once
   * or twice as rounds go by. A tier applies from `minRound` onwards.
   */
  const DIFFICULTY_TIERS = {
    easy: [
      { minRound: 1, lengths: [4], sumHints: 3 },
      { minRound: 5, lengths: [5], sumHints: 2 }
    ],
    medium: [
      { minRound: 1, lengths: [6], sumHints: 2 },
      { minRound: 5, lengths: [7], sumHints: 1 }
    ],
    hard: [
      { minRound: 1, lengths: [8], sumHints: 1 },
      { minRound: 5, lengths: [9, 10, 11], sumHints: 1 }
    ]
  };

  function tierFor(difficulty, round) {
    const tiers = DIFFICULTY_TIERS[difficulty] || DIFFICULTY_TIERS.medium;
    return tiers.filter((t) => round >= t.minRound).pop() || tiers[0];
  }

  /**
   * Repeatable stand-in for Math.random (FNV-1a hash of the seed, then
   * mulberry32), so every device builds the same daily puzzle.
   */
  function seededRandom(seed) {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    return function next() {
      h = (h + 0x6D2B79F5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const CONFIG = {
    startingShards: 50,
    shardsPerCorrect: 10,
    shardsBonusNoMistakes: 5,
    shardsBonusAmbiguousSolve: 5,
    hintCostShards: 15,
    maxAttempts: 3, // real-word guesses per puzzle; non-words are free
    quickThinkerMs: 10000,
    dailySumHints: 2 // fixed, so the daily doesn't depend on the chosen difficulty
  };

  const CONSTANTS = {
    DIFFICULTY_TIERS,
    CONFIG,
    tierFor,
    seededRandom
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CONSTANTS;
  } else {
    root.CONSTANTS = CONSTANTS;
  }
})(typeof window !== 'undefined' ? window : globalThis);
