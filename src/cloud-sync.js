/**
 * cloud-sync.js — keeps the local profile and the player's `profiles` row in step.
 *
 * The first sync of a session downloads the row and merges it into the local
 * profile before anything is uploaded, so a fresh or stale device can't wipe
 * progress stored in the cloud. Later syncs only upload.
 */
(function (root) {
  'use strict';

  /** local profile key -> column in the `profiles` table */
  const COLUMNS = {
    shards: 'shards',
    correctGuesses: 'correct_guesses',
    totalAttempts: 'total_attempts',
    bestRound: 'best_round',
    bestStreak: 'best_streak',
    fastestSolveMs: 'fastest_solve_ms',
    solvedAmbiguousCount: 'solved_ambiguous_count',
    hasSeenRules: 'has_seen_rules',
    achievements: 'achievements',
    purchases: 'purchases',
    settings: 'settings',
    dailyStreak: 'daily_streak',
    lastDailyPlayDate: 'last_daily_play_date',
    dailyBestRound: 'daily_best_round'
  };

  function toRow(profile) {
    const row = { display_name: profile.displayName || 'Player' };
    Object.entries(COLUMNS).forEach(([key, column]) => { row[column] = profile[key]; });
    return row;
  }

  function fromRow(row) {
    const profile = {};
    Object.entries(COLUMNS).forEach(([key, column]) => { profile[key] = row[column]; });
    return profile;
  }

  const constants = () => root.CONSTANTS || require('./constants');

  /** Nothing earned on either side is lost. */
  function mergeProfiles(local, cloud) {
    const higher = (key) => Math.max(local[key] || 0, cloud[key] || 0);
    const times = [local.fastestSolveMs, cloud.fastestSolveMs].filter((t) => t != null);
    const latestDaily = (cloud.lastDailyPlayDate || '') > (local.lastDailyPlayDate || '') ? cloud : local;

    const purchases = { ...cloud.purchases };
    Object.entries(local.purchases || {}).forEach(([id, count]) => {
      purchases[id] = Math.max(count, purchases[id] || 0);
    });

    return {
      ...local,
      correctGuesses: higher('correctGuesses'),
      totalAttempts: higher('totalAttempts'),
      bestRound: higher('bestRound'),
      bestStreak: higher('bestStreak'),
      solvedAmbiguousCount: higher('solvedAmbiguousCount'),
      dailyBestRound: higher('dailyBestRound'),
      fastestSolveMs: times.length ? Math.min(...times) : null,
      // Shards get spent, so take the balance of whoever has played more rather than the larger one.
      shards: (cloud.totalAttempts || 0) > (local.totalAttempts || 0) ? cloud.shards : local.shards,
      hasSeenRules: Boolean(local.hasSeenRules || cloud.hasSeenRules),
      achievements: { ...cloud.achievements, ...local.achievements },
      purchases,
      settings: {
        ...cloud.settings,
        ...local.settings,
        levelProgress: constants().mergeLevels(local.settings?.levelProgress, cloud.settings?.levelProgress)
      },
      dailyStreak: latestDaily.dailyStreak || 0,
      lastDailyPlayDate: latestDaily.lastDailyPlayDate || null
    };
  }

  /**
   * @param client     SupabaseClient
   * @param getProfile returns the live profile object
   * @param onChange   called after this module has modified that object
   */
  function create({ client, getProfile, onChange }) {
    let mergedFor = null; // the account whose cloud copy has been merged in
    let queue = Promise.resolve();

    async function run() {
      const { user } = await client.ensureSession();
      if (mergedFor !== user.id) { // first sync, or the player has signed in to another account
        const row = await client.fetchProfile(); // throws on failure, so nothing gets overwritten
        const profile = getProfile(); // read after the await: play may have continued
        if (row && !profile.replaceCloud) {
          Object.assign(profile, mergeProfiles(profile, fromRow(row)));
          onChange();
        }
        mergedFor = user.id;
      }
      const profile = getProfile();
      await client.upsertProfile(toRow(profile));
      if (profile.replaceCloud) { // set by "reset progress"; done once the reset is uploaded
        delete profile.replaceCloud;
        onChange();
      }
    }

    /** Uploads are queued so they can't arrive out of order. */
    function sync() {
      const next = queue.then(run);
      queue = next.catch(() => {});
      return next;
    }

    /** Resolves once uploads already queued have finished. */
    const idle = () => queue;

    return { sync, idle };
  }

  const CloudSync = { create, mergeProfiles, toRow, fromRow };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CloudSync;
  } else {
    root.CloudSync = CloudSync;
  }
})(typeof window !== 'undefined' ? window : globalThis);
