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

  /* Practice levels open in order: solve enough words on one to unlock the next. */
  const LEVEL_UNLOCKS = Object.freeze({
    medium: Object.freeze({ after: 'easy', solves: 4 }),
    hard: Object.freeze({ after: 'medium', solves: 3 })
  });

  /*
   * The solve counts are saved with a checksum, so editing them in the browser's
   * storage locks the levels again instead of opening them. This is not proof
   * against someone who reads this file and works out the checksum.
   */
  function sealLevels(easy, medium) {
    let h = 2166136261;
    const text = `levels:${easy}:${medium}:codebreaker`;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }

  function levelProgress(easy, medium) {
    return { easy, medium, seal: sealLevels(easy, medium) };
  }

  /** The saved counts, or zeros if they are missing or were changed by hand. */
  function readLevels(saved) {
    return saved && saved.seal === sealLevels(saved.easy, saved.medium)
      ? { easy: saved.easy, medium: saved.medium }
      : { easy: 0, medium: 0 };
  }

  function isUnlocked(saved, level) {
    if (level === 'easy') return true;
    const rule = LEVEL_UNLOCKS[level];
    return Boolean(rule) && isUnlocked(saved, rule.after) && readLevels(saved)[rule.after] >= rule.solves;
  }

  /** Progress after solving a word on `level`. A locked level earns nothing. */
  function addLevelSolve(saved, level) {
    const counts = readLevels(saved);
    const rule = Object.values(LEVEL_UNLOCKS).find((r) => r.after === level);
    if (rule && isUnlocked(saved, level)) counts[level] = Math.min(rule.solves, counts[level] + 1);
    return levelProgress(counts.easy, counts.medium);
  }

  /** For cloud save: keeps whichever side got further. */
  function mergeLevels(a, b) {
    const x = readLevels(a);
    const y = readLevels(b);
    return levelProgress(Math.max(x.easy, y.easy), Math.max(x.medium, y.medium));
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

  /** The UTC date string before `date` (YYYY-MM-DD). */
  function dayBefore(date) {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().split('T')[0];
  }

  /*
   * The daily streak counts days on which at least one daily (either language)
   * was solved. Only solves are stored (`lastSolved` is the last such day), so
   * the order in which the two languages are played doesn't matter.
   */
  function streakAfterSolve(streak, lastSolved, date) {
    if (streak && lastSolved >= date) return { streak, lastSolved }; // that day already counts
    return { streak: lastSolved === dayBefore(date) ? (streak || 0) + 1 : 1, lastSolved: date };
  }

  /** A miss hides the streak until the other language is solved the same day. */
  function shownStreak(streak, lastSolved, today, missedToday) {
    const alive = lastSolved === today || (lastSolved === dayBefore(today) && !missedToday);
    return alive ? streak || 0 : 0;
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
    LEVEL_UNLOCKS,
    readLevels,
    isUnlocked,
    addLevelSolve,
    mergeLevels,
    CONFIG,
    tierFor,
    seededRandom,
    dayBefore,
    streakAfterSolve,
    shownStreak
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CONSTANTS;
  } else {
    root.CONSTANTS = CONSTANTS;
  }
})(typeof window !== 'undefined' ? window : globalThis);
