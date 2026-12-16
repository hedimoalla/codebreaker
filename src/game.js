/**
 * game.js — CodeBreaker game logic: cipher mechanics, scribble notes, audio,
 * persistence, monetization/achievements, and UI wiring.
 *
 * Depends on globals from (loaded before this file in index.html):
 *   analytics.js  -> window.ANALYTICS
 *   constants.js  -> window.CONSTANTS
 *   words-db.js   -> window.WORDSDB
 * Optionally: window.electronAPI (injected by preload.js under Electron).
 */
(function () {
  'use strict';

  const CONFIG = CONSTANTS.CONFIG;
  const THEME_COLORS = { default: 'var(--text)', neon: '#39ff14', gold: '#d4af37' };

  // ===========================================================================
  // Cipher helpers
  // ===========================================================================
  function wordToNumbers(word) {
    return word.split('').map((letter) => letter.charCodeAt(0) - 64);
  }

  function numbersToLetters(numbers) {
    return numbers.map((n) => String.fromCharCode(64 + n)).join('');
  }

  function scrambleNumbers(numbers, random = Math.random) {
    const scrambled = [...numbers];
    for (let i = scrambled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [scrambled[i], scrambled[j]] = [scrambled[j], scrambled[i]];
    }
    return scrambled.map((n) => n.toString()).join('');
  }

  /** All ways `sequence` can be split into tokens of 1-26 (i.e. A-Z). */
  function parseNumberSequence(sequence) {
    const possibilities = [];
    function backtrack(index, current) {
      if (index === sequence.length) {
        if (current.length > 0) possibilities.push([...current]);
        return;
      }
      if (index < sequence.length) {
        const single = parseInt(sequence[index], 10);
        if (single >= 1 && single <= 9) {
          current.push(single);
          backtrack(index + 1, current);
          current.pop();
        }
      }
      if (index + 1 < sequence.length) {
        const double = parseInt(sequence.substr(index, 2), 10);
        if (double >= 10 && double <= 26) {
          current.push(double);
          backtrack(index + 2, current);
          current.pop();
        }
      }
    }
    backtrack(0, []);
    return possibilities;
  }

  function checkForAmbiguity(sequence) {
    return parseNumberSequence(sequence)
      .map((numbers) => ({ numbers, letters: numbersToLetters(numbers) }))
      .filter((candidate) => WORDSDB.isCommonWord(candidate.letters));
  }

  // The numbers are shuffled, so every anagram of the answer fits the same puzzle.
  // Accept one if it's a real word AND matches every running total shown on the tiles.
  function isAcceptableAnagram(guess) {
    const answer = state.run.currentWord;
    if (!answer || guess.length !== answer.length) return false;
    const sorted = (w) => w.split('').sort().join('');
    if (sorted(guess) !== sorted(answer)) return false;
    if (!WORDSDB.isValidWord(guess)) return false;
    const numbers = wordToNumbers(guess);
    let sum = 0;
    for (let i = 0; i < numbers.length; i++) {
      sum += numbers[i];
      const shown = state.run.checkpointSums && state.run.checkpointSums[i];
      if (shown !== undefined && shown !== sum) return false;
    }
    return true;
  }

  function pickSumCheckpoints(wordLength, count) {
    const positions = new Set();
    const target = Math.min(count, wordLength);
    for (let k = 1; k <= target; k++) {
      const pos = Math.max(0, Math.min(wordLength - 1, Math.floor((k * wordLength) / (target + 1))));
      positions.add(pos);
    }
    let i = 0;
    while (positions.size < target && i < wordLength) {
      positions.add(i);
      i++;
    }
    return positions;
  }

  // ===========================================================================
  // Audio (synthesized — no external asset files)
  // ===========================================================================
  // ===========================================================================
  // Haptics — Capacitor's Haptics plugin when present (native apps), otherwise
  // the Vibration API (Android browsers). iOS Safari has neither, so it no-ops.
  // ===========================================================================
  const Haptics = {
    enabled: true,
    plugin() { return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics; },
    supported() { return Boolean(this.plugin() || navigator.vibrate); },
    fire(kind) {
      if (!this.enabled) return;
      try {
        const plugin = this.plugin();
        if (plugin) {
          if (kind === 'success') plugin.notification({ type: 'SUCCESS' });
          else if (kind === 'error') plugin.notification({ type: 'ERROR' });
          else if (kind === 'warn') plugin.notification({ type: 'WARNING' });
          else plugin.impact({ style: 'LIGHT' });
          return;
        }
        const patterns = { success: [18, 40, 28], error: [45, 30, 45], warn: [30], light: [10] };
        if (navigator.vibrate) navigator.vibrate(patterns[kind] || patterns.light);
      } catch { /* haptics are best-effort */ }
    }
  };

  const AudioFX = (function () {
    let ctx = null;
    let enabled = true;

    function getCtx() {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }

    function tone(freq, start, duration, type = 'sine', peak = 0.15) {
      if (!enabled) return;
      try {
        const c = getCtx();
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, c.currentTime + start);
        gain.gain.linearRampToValueAtTime(peak, c.currentTime + start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + start + duration);
        osc.connect(gain).connect(c.destination);
        osc.start(c.currentTime + start);
        osc.stop(c.currentTime + start + duration + 0.02);
      } catch {
        // AudioContext unavailable/blocked — fail silently, sound is a nice-to-have.
      }
    }

    return {
      setEnabled: (v) => { enabled = v; },
      isEnabled: () => enabled,
      correct: () => { tone(523.25, 0, 0.12); tone(659.25, 0.1, 0.12); tone(783.99, 0.2, 0.22); },
      incorrect: () => tone(233.08, 0, 0.25, 'sawtooth', 0.1),
      invalid: () => tone(160, 0, 0.15, 'square', 0.08),
      click: () => tone(440, 0, 0.05, 'sine', 0.06),
      achievement: () => { tone(659.25, 0, 0.1); tone(880, 0.1, 0.1); tone(1174.66, 0.2, 0.25); }
    };
  })();

  // ===========================================================================
  // Persistence (Electron IPC file store, or localStorage on web/mobile)
  // ===========================================================================
  const STORAGE_KEY = 'codebreaker:profile';
  const Persistence = {
    async load() {
      if (window.electronAPI) return window.electronAPI.storage.get();
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    async save(profile) {
      if (window.electronAPI) return window.electronAPI.storage.set(profile);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
      } catch {
        // Storage unavailable (private browsing, quota) — progress just won't persist.
      }
      // If cloud save is enabled and session exists, also push to cloud.
      if (profile.settings?.cloudSaveEnabled && typeof window.SupabaseClient !== 'undefined') {
        try {
          const session = await window.SupabaseClient.getSession();
          if (session) {
            await window.SupabaseClient.upsertProfile({
              display_name: profile.displayName || 'Player',
              shards: profile.shards,
              correct_guesses: profile.correctGuesses,
              total_attempts: profile.totalAttempts,
              best_round: profile.bestRound,
              best_streak: profile.bestStreak,
              fastest_solve_ms: profile.fastestSolveMs,
              solved_ambiguous_count: profile.solvedAmbiguousCount,
              has_seen_rules: profile.hasSeenRules,
              achievements: profile.achievements,
              purchases: profile.purchases,
              settings: profile.settings
            });
          }
        } catch (err) {
          console.warn('Cloud sync failed:', err.message);
          // Silently fail — local save succeeded, cloud sync is optional.
        }
      }
    },
    async pullFromCloud() {
      if (typeof window.SupabaseClient === 'undefined') return null;
      try {
        const session = await window.SupabaseClient.getSession();
        if (!session) return null;
        const profile = await window.SupabaseClient.fetchProfile();
        if (!profile) return null;
        // Map cloud profile to local structure
        return {
          shards: profile.shards,
          correctGuesses: profile.correct_guesses,
          totalAttempts: profile.total_attempts,
          bestRound: profile.best_round,
          bestStreak: profile.best_streak,
          fastestSolveMs: profile.fastest_solve_ms,
          solvedAmbiguousCount: profile.solved_ambiguous_count,
          hasSeenRules: profile.has_seen_rules,
          achievements: profile.achievements || {},
          purchases: profile.purchases || {},
          settings: profile.settings || {}
        };
      } catch (err) {
        console.warn('Cloud pull failed:', err.message);
        return null;
      }
    }
  };

  function defaultProfile() {
    return {
      shards: CONFIG.startingShards,
      correctGuesses: 0,
      totalAttempts: 0,
      bestRound: 1,
      bestStreak: 0,
      fastestSolveMs: null,
      solvedAmbiguousCount: 0,
      hasSeenRules: false,
      achievements: {},
      purchases: {},
      settings: { audioEnabled: true, hapticsEnabled: true, inkTheme: 'default', adsFree: false, showAlphabet: true },
      dailyStreak: 0,
      dailyBestRound: 0,
      lastDailyPlayDate: null,
      dailyResults: {},
      dailyProgress: {} // start time and wrong guesses of an unfinished daily, so reopening it can't reset them
    };
  }

  // ===========================================================================
  // Monetization: soft currency, IAP catalog (simulated), ads stub
  // ===========================================================================
  // NOTE — sandbox mode: there is no real payment backend wired up here.
  // purchase() below applies the entitlement locally and logs the intent.
  // To ship real monetization, replace purchase() with calls into:
  //   - Steam: Steamworks micro-transactions (ISteamMicroTxn) from the
  //     Electron main process via steamworks.js/Greenworks, IPC'd like storage:*.
  //   - iOS/Android: a Capacitor IAP plugin (StoreKit / Play Billing) that
  //     validates the receipt server-side before granting entitlements.
  const MONETIZATION_CATALOG = [
    { id: 'ad_free', type: 'ad-free', name: 'Remove Ads', desc: 'Disable ads permanently on this device.', price: '$2.99', consumable: false, grantsAdsFree: true },
    { id: 'shards_small', type: 'currency', name: 'Small Shard Pouch', desc: '+200 Shards', price: '$0.99', consumable: true, grantsShards: 200 },
    { id: 'shards_large', type: 'currency', name: 'Large Shard Chest', desc: '+1200 Shards', price: '$4.99', consumable: true, grantsShards: 1200 },
    { id: 'hint_pack', type: 'hint-pack', name: 'Hint Pack', desc: `Instantly grants 150 Shards (~${Math.floor(150 / CONFIG.hintCostShards)} hints).`, price: '$1.99', consumable: true, grantsShards: 150 },
    { id: 'cosmetic_neon', type: 'cosmetics', name: 'Neon Ink Theme', desc: 'Neon green ink & accents.', price: '$0.99', consumable: false, grantsTheme: 'neon' },
    { id: 'cosmetic_gold', type: 'cosmetics', name: 'Gold Ink Theme', desc: 'Gold ink & accents.', price: '$0.99', consumable: false, grantsTheme: 'gold' },
    { id: 'season_pass', type: 'season-pass', name: 'Season Pass (Monthly)', desc: 'Exclusive gold theme + supports development. Simulated — no recurring billing is wired up.', price: '$9.99/mo', consumable: false, grantsTheme: 'gold' }
  ];

  const AdManager = {
    // TODO: wire to a real SDK — e.g. @capacitor-community/admob on mobile.
    // Desktop/Steam builds typically ship ad-free and skip this entirely.
    showInterstitial() {
      if (state.profile.settings.adsFree) return;
      console.log('[Ads] (sandbox) would show an interstitial ad here');
      ANALYTICS.track('ad_interstitial_shown', { sandbox: true });
    }
  };

  const ACHIEVEMENTS = [
    { id: 'first_blood', icon: '\u{1F3AF}', name: 'First Crack', desc: 'Solve your first code.', check: (p) => p.correctGuesses >= 1 },
    { id: 'ten_correct', icon: '\u{1F51F}', name: 'Code Adept', desc: 'Solve 10 codes.', check: (p) => p.correctGuesses >= 10 },
    { id: 'fifty_correct', icon: '\u{1F3C5}', name: 'Code Veteran', desc: 'Solve 50 codes.', check: (p) => p.correctGuesses >= 50 },
    { id: 'century', icon: '\u{1F4AF}', name: 'Century Breaker', desc: 'Solve 100 codes.', check: (p) => p.correctGuesses >= 100 },
    { id: 'streak_5', icon: '\u{1F525}', name: 'On a Roll', desc: '5 correct in a row.', check: (p) => p.bestStreak >= 5 },
    { id: 'streak_10', icon: '⚡', name: 'Unstoppable', desc: '10 correct in a row.', check: (p) => p.bestStreak >= 10 },
    { id: 'quick_thinker', icon: '\u{1F9E0}', name: 'Quick Thinker', desc: 'Solve a code in under 10 seconds.', check: (p) => p.fastestSolveMs != null && p.fastestSolveMs < CONFIG.quickThinkerMs },
    { id: 'ambiguity_master', icon: '\u{1F9E9}', name: 'Ambiguity Master', desc: 'Solve a code that had multiple valid interpretations.', check: (p) => p.solvedAmbiguousCount >= 1 },
    { id: 'grandmaster', icon: '\u{1F451}', name: 'Grandmaster', desc: 'Reach round 16 (11-letter words).', check: (p) => p.bestRound >= 16 }
  ];

  function checkAchievements(profile) {
    const unlocked = [];
    ACHIEVEMENTS.forEach((a) => {
      if (!profile.achievements[a.id] && a.check(profile)) {
        profile.achievements[a.id] = true;
        unlocked.push(a);
      }
    });
    return unlocked;
  }

  // ===========================================================================
  // Game state
  // ===========================================================================
  const state = {
    profile: defaultProfile(),
    run: {
      round: 1,
      streak: 0,
      attemptsThisRound: 0,
      wrongGuesses: [],
      checking: false,
      currentWord: '',
      currentNumbers: '',
      scrambledSequence: '',
      roundStartTime: 0,
      roundIsAmbiguous: false,
      isActive: true
    },
    difficulty: 'medium',
    dom: {},
  };

  function q(id) { return document.getElementById(id); }

  function cacheDom() {
    const ids = [
      'currentRound', 'correctGuesses', 'totalAttempts', 'streakValue',
      'challengeNumbers', 'wordLengthHint', 'difficultyHint',
      'scribblePad', 'clearCanvasBtn', 'ambiguityWarning', 'ambiguityToggle', 'ambiguityCount', 'parsingOptions', 'digitProgress',
      'letterContainer', 'submitBtn', 'nextWordBtn', 'hintBtn', 'hintCost', 'newGameBtn', 'clearBtn',
      'result', 'resultText', 'validityIndicator', 'validityText',
      'shardsValue', 'audioToggleBtn', 'achievementsBtn', 'storeBtn', 'settingsBtn', 'rulesBtn', 'rulesModal',
      'languageToggleBtn', 'themeToggleBtn', 'alphabetToggleBtn', 'alphabetReference',
      'bestRoundValue', 'lifetimeCorrectValue', 'achievementsCountValue', 'alphabetGrid',
      'storeModal', 'storeItems', 'achievementsModal', 'achievementsList',
      'settingsModal', 'audioToggleCheckbox', 'hapticsToggle', 'hapticsRow', 'skipToPuzzle', 'inkThemeSelect', 'adsStatusLabel', 'cloudSaveToggle',
      'appVersionLabel', 'aboutVersionLabel', 'aboutModal', 'resetProgressBtn',
      'toast', 'loadingOverlay', 'loadingText', 'footerVersion',
      'languageSelect', 'themeSelect',
      'enLangBtn', 'frLangBtn',
      'gameMenu', 'easyBtn', 'mediumBtn', 'hardBtn', 'playBtn', 'menuSettingsBtn', 'menuRulesBtn',
      'dailyChallengeBtn', 'dailyCard', 'dailyStats', 'dailyStreakValue', 'dailyResult', 'dailyCountdown'
    ];
    ids.forEach((id) => { state.dom[id] = q(id); });
  }

  // ===========================================================================
  // Toast
  // ===========================================================================
  let toastTimer = null;
  function showToast(message) {
    const el = state.dom.toast;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  // ===========================================================================
  // Scribble area (typed notes)
  // ===========================================================================
  function clearScribble() {
    state.dom.scribblePad.value = '';
  }

  function applyInkTheme() {
    state.dom.scribblePad.style.color = THEME_COLORS[state.profile.settings.inkTheme] || THEME_COLORS.default;
  }

  // ===========================================================================
  // Letter boxes
  // ===========================================================================
  function createLetterBoxes(wordLength, sumHints) {
    const container = state.dom.letterContainer;
    container.innerHTML = '';

    const checkpoints = pickSumCheckpoints(wordLength, sumHints);
    const numbers = wordToNumbers(state.run.currentWord);
    let cumulative = 0;
    state.run.checkpointSums = {};

    for (let i = 0; i < wordLength; i++) {
      const wrapper = document.createElement('div');
      wrapper.className = 'letter-box-wrapper';

      const box = document.createElement('input');
      box.className = 'letter-box';
      box.type = 'text';
      box.maxLength = 1;
      box.autocomplete = 'off';
      box.spellcheck = false;
      box.dataset.index = String(i);

      cumulative += numbers[i];
      const i18nTiles = window.I18n;
      let tileLabel = i18nTiles.t('letterOf').replace('{n}', String(i + 1)).replace('{total}', String(wordLength));
      if (checkpoints.has(i)) tileLabel += `, ${i18nTiles.t('runningTotal').replace('{sum}', String(cumulative))}`;
      box.setAttribute('aria-label', tileLabel);
      const sumDisplay = document.createElement('div');
      sumDisplay.className = 'cumulative-sum';
      sumDisplay.setAttribute('aria-hidden', 'true');
      if (checkpoints.has(i)) {
        state.run.checkpointSums[i] = cumulative;
        sumDisplay.textContent = String(cumulative);
        sumDisplay.title = `Sum of the first ${i + 1} letters' values`;
      } else {
        sumDisplay.style.visibility = 'hidden';
      }

      box.addEventListener('input', function onInput() {
        this.value = this.value.replace(/[^a-zA-Z]/g, '').toUpperCase();
        this.classList.remove('rejected');
        if (this.value) {
          this.classList.add('filled');
          const next = container.children[i + 1];
          next?.querySelector('.letter-box')?.focus();
        } else {
          this.classList.remove('filled');
        }
        updateCipherPreview();
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !box.value && i > 0) {
          const prevBox = container.children[i - 1]?.querySelector('.letter-box');
          if (prevBox) {
            prevBox.focus();
            prevBox.value = '';
            prevBox.classList.remove('filled', 'hinted');
            updateCipherPreview();
          }
        } else if (e.key === 'Enter') {
          submitGuess();
        }
      });

      wrapper.appendChild(box);
      wrapper.appendChild(sumDisplay);
      container.appendChild(wrapper);
    }

    container.children[0]?.querySelector('.letter-box')?.focus();
    updateCipherPreview();
  }

  // ---- Tile feedback (checking pulse, solved flip, wrong/rejected shake) ----
  const prefersReducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function tileBoxes() {
    return Array.from(state.dom.letterContainer.querySelectorAll('.letter-box'));
  }

  function setTileState(cls, { stagger = 0, lock = false } = {}) {
    tileBoxes().forEach((box, i) => {
      box.classList.remove('checking', 'solved', 'wrong', 'rejected');
      void box.offsetWidth; // restart the animation if the same class is re-applied
      box.style.setProperty('--d', `${i * stagger}ms`);
      if (cls) box.classList.add(cls);
      if (lock) box.disabled = true;
    });
  }

  function clearTileState() {
    tileBoxes().forEach((box) => box.classList.remove('checking', 'rejected', 'wrong'));
  }

  function burstConfetti() {
    if (prefersReducedMotion()) return;
    const anchor = state.dom.letterContainer.getBoundingClientRect();
    const colors = ['#ffb454', '#3ddc97', '#e8edf7', '#ff9c6e'];
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    document.body.appendChild(layer);
    const cx = anchor.left + anchor.width / 2;
    const cy = anchor.top + anchor.height / 2;
    for (let n = 0; n < 42; n++) {
      const bit = document.createElement('span');
      bit.className = 'confetti-bit';
      bit.style.left = `${cx}px`;
      bit.style.top = `${cy}px`;
      bit.style.background = colors[n % colors.length];
      layer.appendChild(bit);
      const angle = Math.random() * Math.PI * 2;
      const dist = 90 + Math.random() * 190;
      bit.animate([
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist - 40}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${Math.cos(angle) * dist * 1.1}px, ${Math.sin(angle) * dist + 80}px) rotate(720deg)`, opacity: 0 }
      ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' });
    }
    setTimeout(() => layer.remove(), 1600);
  }

  // ---- Cipher split preview: shows how the typed letters use up the digit string ----
  function typedCounts() {
    const counts = {};
    let placed = 0;
    tileBoxes().forEach((box) => {
      if (/^[A-Z]$/.test(box.value)) {
        const n = box.value.charCodeAt(0) - 64;
        counts[n] = (counts[n] || 0) + 1;
        placed += 1;
      }
    });
    return { counts, placed };
  }

  function fitsParsing(numbers, counts) {
    const have = {};
    numbers.forEach((n) => { have[n] = (have[n] || 0) + 1; });
    return Object.keys(counts).every((k) => (have[k] || 0) >= counts[k]);
  }

  function parsingsForRound() {
    const seq = state.run.scrambledSequence;
    if (state.run.parsingsFor !== seq) {
      const len = state.run.currentWord.length;
      state.run.parsings = parseNumberSequence(seq).filter((p) => p.length === len);
      state.run.parsingsFor = seq;
    }
    return state.run.parsings;
  }

  function drawChunks(el, numbers, remaining) {
    el.textContent = '';
    numbers.forEach((n, i) => {
      const chunk = document.createElement('span');
      chunk.className = 'chunk';
      chunk.textContent = String(n);
      if (remaining) {
        if (remaining[n] > 0) { remaining[n] -= 1; chunk.classList.add('matched'); }
      } else if (i % 2) {
        chunk.classList.add('alt');
      }
      el.appendChild(chunk);
    });
  }

  function updateCipherPreview() {
    const seq = state.run.scrambledSequence;
    if (!seq || !state.run.currentWord) return;
    const el = state.dom.challengeNumbers;
    const progress = state.dom.digitProgress;
    el.classList.remove('conflict', 'previewing', 'tracking');
    progress.className = 'digit-progress';

    if (state.run.previewNumbers) {
      drawChunks(el, state.run.previewNumbers, null);
      el.classList.add('previewing');
      progress.hidden = true;
      return;
    }

    const { counts, placed } = typedCounts();
    if (!placed) {
      el.textContent = seq;
      progress.hidden = true;
      return;
    }

    const i18n = window.I18n;
    const parsing = parsingsForRound().find((p) => fitsParsing(p, counts));
    progress.hidden = false;
    if (!parsing) {
      el.textContent = seq;
      el.classList.add('conflict');
      progress.classList.add('conflict');
      progress.textContent = `✕ ${i18n.t('digitsConflict')}`;
      return;
    }
    drawChunks(el, parsing, { ...counts });
    el.classList.add('tracking');
    progress.textContent = `${i18n.t('placed')} ${placed}/${state.run.currentWord.length}`;
  }

  function getGuessFromBoxes() {
    return Array.from(state.dom.letterContainer.querySelectorAll('.letter-box'))
      .map((box) => box.value.toUpperCase())
      .join('');
  }

  function clearLetterBoxes() {
    state.dom.letterContainer.querySelectorAll('.letter-box-wrapper').forEach((wrapper, index) => {
      const box = wrapper.querySelector('.letter-box');
      box.value = '';
      box.classList.remove('filled', 'hinted', 'rejected');
      if (index === 0) box.focus();
    });
    updateCipherPreview();
  }

  function useHint() {
    if (!state.run.isActive) return;
    const cost = CONFIG.hintCostShards;
    if (state.profile.shards < cost) {
      showToast(`Not enough shards — hints cost ${cost}◆`);
      return;
    }
    const boxes = Array.from(state.dom.letterContainer.querySelectorAll('.letter-box'));
    const emptyBox = boxes.find((b) => !b.value);
    if (!emptyBox) {
      showToast('No empty boxes left to hint');
      return;
    }
    const index = Number(emptyBox.dataset.index);
    emptyBox.value = state.run.currentWord[index];
    emptyBox.classList.add('filled', 'hinted');

    state.profile.shards -= cost;
    updateShardsDisplay();
    persistProfile();
    Haptics.fire('light');
    ANALYTICS.track('hint_used', { round: state.run.round, cost });

    const next = boxes[index + 1];
    if (next) next.focus();
    updateCipherPreview();
  }

  // ===========================================================================
  // Round flow
  // ===========================================================================
  function showSubmitButton() {
    state.dom.submitBtn.hidden = false;
    state.dom.nextWordBtn.hidden = true;
  }

  function startNewRound() {
    showSubmitButton();
    resetRoundUi();
    const tier = CONSTANTS.tierFor(state.difficulty, state.run.round);
    state.run.currentWord = WORDSDB.randomWordForTier(tier);
    const numbers = wordToNumbers(state.run.currentWord);
    state.run.currentNumbers = numbers.join('-');
    state.run.scrambledSequence = scrambleNumbers(numbers);
    state.run.attemptsThisRound = 0;
    state.run.wrongGuesses = [];
    state.run.roundStartTime = Date.now();

    const ambiguousMatches = checkForAmbiguity(state.run.scrambledSequence);
    state.run.roundIsAmbiguous = ambiguousMatches.length > 1;
    renderAmbiguity(ambiguousMatches);

    const i18n = window.I18n;
    state.dom.challengeNumbers.textContent = state.run.scrambledSequence;
    const wordLengthKey = i18n.t('wordLength');
    state.dom.wordLengthHint.textContent = wordLengthKey.replace('?', state.run.currentWord.length);
    const roundKey = i18n.t('round');
    state.dom.difficultyHint.textContent = `${i18n.t('difficulty').replace('—', i18n.t(state.difficulty))} (${roundKey} ${state.run.round})`;
    state.dom.currentRound.textContent = String(state.run.round);
    state.dom.streakValue.textContent = String(state.run.streak);

    createLetterBoxes(state.run.currentWord.length, tier.sumHints);

    state.dom.resultText.textContent = promptText();
    state.dom.result.className = 'result empty';
    state.dom.validityIndicator.style.display = 'none';

    ANALYTICS.track('round_start', { round: state.run.round, wordLength: state.run.currentWord.length, ambiguous: state.run.roundIsAmbiguous });
  }

  function renderAmbiguity(matches) {
    const warning = state.dom.ambiguityWarning;
    const optionsContainer = state.dom.parsingOptions;
    state.run.previewNumbers = null;
    warning.classList.remove('open');
    state.dom.ambiguityToggle.setAttribute('aria-expanded', 'false');
    if (matches.length > 1) {
      warning.style.display = 'block';
      state.dom.ambiguityCount.textContent = String(matches.length);
      optionsContainer.innerHTML = '';
      matches.forEach((m) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'parsing-option';
        chip.title = m.numbers.join('-');
        chip.innerHTML = `<span class="pi-nums">${m.numbers.join('·')}</span><span class="pi-word">${m.letters}</span>`;
        chip.addEventListener('click', () => {
          const same = state.run.previewNumbers && state.run.previewNumbers.join(',') === m.numbers.join(',');
          optionsContainer.querySelectorAll('.parsing-option').forEach((c) => c.classList.remove('active'));
          state.run.previewNumbers = same ? null : m.numbers;
          if (!same) chip.classList.add('active');
          updateCipherPreview();
        });
        optionsContainer.appendChild(chip);
      });
    } else {
      warning.style.display = 'none';
    }
  }

  function newGame() {
    showMenu();
    AudioFX.click();
  }

  function goToNextWord() {
    clearScribble();
    state.dom.validityIndicator.style.display = 'none';
    state.run.round += 1;
    state.run.isActive = true;
    startNewRound();
  }

  function submitGuess() {
    if (!state.dom.nextWordBtn.hidden) return goToNextWord();
    if (!state.run.isActive || state.run.checking) return; // a double Enter must not cost two attempts
    const guess = getGuessFromBoxes();

    if (!guess || guess.length !== state.run.currentWord.length) {
      return showError('Please fill in all letter boxes!');
    }
    if (!/^[A-Z]+$/.test(guess)) {
      return showError('Please enter only letters!');
    }

    state.run.attemptsThisRound += 1;
    state.profile.totalAttempts += 1;
    state.dom.totalAttempts.textContent = String(state.profile.totalAttempts);

    const indicator = state.dom.validityIndicator;
    const validityText = state.dom.validityText;
    indicator.style.display = 'block';
    indicator.className = 'validity-indicator checking';
    validityText.innerHTML = 'Checking your guess<span class="loading-dots">...</span>';
    setTileState('checking', { stagger: 70 });

    state.run.checking = true;
    setTimeout(() => resolveGuess(guess), 500);
  }

  function attemptsLeftText() {
    const left = CONFIG.maxAttempts - state.run.wrongGuesses.length;
    return window.I18n.t(left === 1 ? 'oneAttemptLeft' : 'attemptsLeft').replace('{n}', String(left));
  }

  function promptText() {
    return `${window.I18n.t('makeGuess')} ${attemptsLeftText()}`;
  }

  function resolveGuess(guess) {
    state.run.checking = false;
    const indicator = state.dom.validityIndicator;
    const validityText = state.dom.validityText;
    const result = state.dom.result;

    const isValidWordGuess = WORDSDB.isValidWord(guess);
    const isCorrect = guess === state.run.currentWord || isAcceptableAnagram(guess);


    const guessNumbers = wordToNumbers(guess);
    state.dom.resultText.textContent = guessNumbers.join('-');
    result.className = 'result';

    if (isCorrect) {
      handleCorrectGuess(result, indicator, validityText);
    } else if (state.run.wrongGuesses.includes(guess)) {
      clearTileState();
      indicator.style.display = 'none';
      showError(`${window.I18n.t('alreadyTried')} ${attemptsLeftText()}`);
    } else if (isValidWordGuess) {
      handleValidButWrongGuess(guess, result, indicator, validityText);
    } else {
      handleInvalidGuess(result, indicator, validityText);
    }
  }

  function awardShardsForRound() {
    let shards = CONFIG.shardsPerCorrect;
    if (state.run.attemptsThisRound === 1) shards += CONFIG.shardsBonusNoMistakes;
    if (state.run.roundIsAmbiguous) shards += CONFIG.shardsBonusAmbiguousSolve;
    return shards;
  }

  function handleCorrectGuess(result, indicator, validityText) {
    AudioFX.correct();
    Haptics.fire('success');
    setTileState('solved', { stagger: 110, lock: true });
    setTimeout(burstConfetti, 150 + state.run.currentWord.length * 110);
    result.classList.add('correct');
    indicator.className = 'validity-indicator valid';

    const solveMs = Date.now() - state.run.roundStartTime;
    const shardsEarned = awardShardsForRound();

    state.profile.correctGuesses += 1;
    state.profile.shards += shardsEarned;
    state.run.streak += 1;
    state.profile.bestStreak = Math.max(state.profile.bestStreak, state.run.streak);
    state.profile.bestRound = Math.max(state.profile.bestRound, state.run.round);
    if (state.profile.fastestSolveMs == null || solveMs < state.profile.fastestSolveMs) {
      state.profile.fastestSolveMs = solveMs;
    }
    if (state.run.roundIsAmbiguous) state.profile.solvedAmbiguousCount += 1;

    const i18n = window.I18n;
    validityText.innerHTML = `🎉 ${i18n.t('correctGuess')} +${shardsEarned}◆ &nbsp; (${formatDuration(solveMs)})`;

    const unlocked = checkAchievements(state.profile);

    updateShardsDisplay();
    updateStatsDisplay();
    persistProfile();
    ANALYTICS.track('guess_correct', { round: state.run.round, attempts: state.run.attemptsThisRound, solveMs, shardsEarned });

    if (unlocked.length) announceAchievements(unlocked);

    if (state.run.round % 5 === 0) AdManager.showInterstitial();

    state.run.isActive = false;

    if (state.mode === 'daily') {
      const dailyResult = recordDailyResult(true, solveMs);
      setTimeout(() => {
        indicator.style.display = 'none';
        showDailyResult(dailyResult, shardsEarned);
      }, 2200);
    } else {
      state.dom.submitBtn.hidden = true;
      state.dom.nextWordBtn.hidden = false;
    }
  }

  function dayBefore(date) {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().split('T')[0];
  }

  function getYesterdayDate() {
    return dayBefore(getCurrentDate());
  }

  function todaysDailyResult(lang) {
    const result = state.profile.dailyResults?.[lang];
    return result && result.date === getCurrentDate() ? result : null;
  }

  function saveDailyProgress() {
    const { dailyDate: date, dailyLang: lang, wrongGuesses, roundStartTime: startedAt } = state.run;
    state.profile.dailyProgress = { ...state.profile.dailyProgress, [lang]: { date, startedAt, wrong: [...wrongGuesses] } };
    persistProfile();
  }

  function formatDuration(ms) {
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}${window.I18n.t('solveTime')}`;
    const total = Math.floor(ms / 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return hours ? `${hours} h ${pad(minutes)} min` : `${minutes} min ${pad(total % 60)} s`;
  }

  function recordDailyResult(solved, solveMs) {
    const { dailyDate: date, dailyLang: lang } = state.run;
    const result = {
      date,
      word: state.run.dailyWord,
      solved,
      attempts: state.run.wrongGuesses.length + (solved ? 1 : 0),
      solveMs: solved ? solveMs : null
    };
    state.profile.dailyResults = { ...state.profile.dailyResults, [lang]: result };

    // The streak counts days, so a second language on the same day leaves it unchanged.
    if (!solved) {
      state.profile.dailyStreak = 0;
    } else if (state.profile.lastDailyPlayDate !== date) {
      state.profile.dailyStreak = state.profile.lastDailyPlayDate === dayBefore(date)
        ? (state.profile.dailyStreak || 0) + 1
        : 1;
    }
    state.profile.lastDailyPlayDate = date;
    state.profile.dailyBestRound = Math.max(state.profile.dailyBestRound || 0, 1);

    persistProfile();
    renderDailyMenuState();
    return result;
  }

  function showDailyResult(dailyResult, shardsEarned) {
    const i18n = window.I18n;
    const heading = dailyResult.solved ? i18n.t('dailyComplete') : i18n.t('dailyMissed');
    const timeLine = dailyResult.solved
      ? `<div style="color: var(--text-dim); font-size: 0.9em; margin-bottom: 8px;">${i18n.t('dailyTime')}: ${formatDuration(dailyResult.solveMs)}</div>`
      : '';
    const shardsLine = shardsEarned
      ? `<div style="color: var(--accent-text); font-size: 1.1em; font-weight: bold;">+${shardsEarned}◆</div>`
      : '';

    const modal = state.dom.result;
    modal.innerHTML = `
      <div style="text-align: center; padding: 40px 20px;">
        <h2 style="color: var(--accent-text); font-size: 2em; margin-bottom: 20px;">${heading}</h2>
        <div style="background: var(--surface-2); border: 1px solid var(--line); border-radius: 12px; padding: 30px; margin-bottom: 20px;">
          <div style="margin-bottom: 20px;">
            <div style="color: var(--text-dim); font-size: 0.9em; margin-bottom: 8px;">${i18n.t('dailyWord')}: <strong>${dailyResult.word}</strong></div>
            ${timeLine}
            ${shardsLine}
          </div>
          <hr style="border: none; border-top: 1px solid var(--line); margin: 20px 0;">
          <div style="font-size: 0.95em;">
            <div style="margin: 10px 0;">${i18n.t('dailyStreak')}: <strong>${state.profile.dailyStreak}</strong></div>
            <div style="margin: 10px 0;">${i18n.t('attempts')}: <strong>${dailyResult.attempts}</strong></div>
            <div style="margin: 10px 0;">${i18n.t('dailyComeBack')}</div>
          </div>
        </div>
        <button id="dailyBackBtn" style="background: var(--accent); color: var(--accent-ink); font-weight: 800; border: none; padding: 12px 30px; border-radius: 8px; font-size: 1em; cursor: pointer;">${i18n.t('backToMenu')}</button>
      </div>
    `;
    modal.className = dailyResult.solved ? 'result correct' : 'result incorrect';

    // Add click handler after DOM is updated
    setTimeout(() => {
      const backBtn = document.getElementById('dailyBackBtn');
      if (backBtn) {
        backBtn.addEventListener('click', () => showMenu());
      }
    }, 0);
  }

  function getCurrentDate() {
    return new Date().toISOString().split('T')[0];
  }

  function handleValidButWrongGuess(guess, result, indicator, validityText) {
    AudioFX.incorrect();
    Haptics.fire('error');
    state.run.wrongGuesses.push(guess);
    const outOfAttempts = state.run.wrongGuesses.length >= CONFIG.maxAttempts;
    setTileState('wrong', { stagger: 40, lock: outOfAttempts });
    result.classList.add('incorrect');
    indicator.className = 'validity-indicator invalid';
    const i18n = window.I18n;

    if (state.mode === 'daily') saveDailyProgress();

    if (!outOfAttempts) {
      validityText.textContent = `❌ ${i18n.t('incorrectGuess')} ${attemptsLeftText()}`;
      setTimeout(clearTileState, 900);
      persistProfile();
      ANALYTICS.track('guess_incorrect', { round: state.run.round, guessedValidWord: true });
      return;
    }

    validityText.textContent = `❌ ${i18n.t('outOfAttempts')} ${i18n.t('wordWas')} ${state.run.currentWord}`;
    state.run.streak = 0;
    state.dom.streakValue.textContent = '0';

    persistProfile();
    ANALYTICS.track('guess_incorrect', { round: state.run.round, guessedValidWord: true });

    state.run.isActive = false;
    if (state.mode === 'daily') {
      const dailyResult = recordDailyResult(false, null);
      setTimeout(() => {
        indicator.style.display = 'none';
        showDailyResult(dailyResult, 0);
      }, 3000);
      return;
    }
    setTimeout(() => {
      state.run.round += 1;
      state.run.isActive = true;
      startNewRound();
      indicator.style.display = 'none';
    }, 3000);
  }

  function handleInvalidGuess(result, indicator, validityText) {
    AudioFX.invalid();
    Haptics.fire('warn');
    setTileState('rejected', { stagger: 30 });
    setTimeout(clearTileState, 700);
    result.classList.add('invalid');
    indicator.className = 'validity-indicator invalid';
    const i18n = window.I18n;
    validityText.innerHTML = `❌ ${i18n.t('notAWord')}`;
    ANALYTICS.track('guess_incorrect', { round: state.run.round, guessedValidWord: false });
  }

  function showError(message) {
    const result = state.dom.result;
    state.dom.resultText.textContent = message;
    result.className = 'result empty';
    state.dom.validityIndicator.style.display = 'none';
    result.style.animation = 'shake 0.5s';
    setTimeout(() => { result.style.animation = ''; }, 500);
  }

  function clearInput() {
    clearLetterBoxes();
    clearScribble();
    state.dom.resultText.textContent = promptText();
    state.dom.result.className = 'result empty';
    state.dom.validityIndicator.style.display = 'none';
  }

  // ===========================================================================
  // Stat / UI rendering
  // ===========================================================================
  function updateStatsDisplay() {
    state.dom.correctGuesses.textContent = String(state.profile.correctGuesses);
    state.dom.streakValue.textContent = String(state.run.streak);
    state.dom.bestRoundValue.textContent = String(state.profile.bestRound);
    state.dom.lifetimeCorrectValue.textContent = String(state.profile.correctGuesses);
    const unlockedCount = Object.keys(state.profile.achievements).length;
    state.dom.achievementsCountValue.textContent = `${unlockedCount}/${ACHIEVEMENTS.length}`;
  }

  function updateShardsDisplay() {
    state.dom.shardsValue.textContent = String(state.profile.shards);
  }

  function updateUILanguage() {
    const i18n = window.I18n;

    // Update all static labels
    document.documentElement.lang = i18n.getLanguage();
    document.title = i18n.t('pageTitle');
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = i18n.t(el.dataset.i18n);
    });
    renderDailyMenuState();
    state.dom.languageSelect.value = i18n.getLanguage();
    state.dom.themeSelect.value = i18n.getTheme();

    // Update page title and subtitle
    const h1 = document.querySelector('h1');
    if (h1) h1.textContent = i18n.t('title');
    const subtitle = document.querySelector('.subtitle');
    if (subtitle) subtitle.textContent = i18n.t('subtitle');

    // Update button titles for tooltips (keep emoji, update titles only)
    state.dom.rulesBtn.title = i18n.t('howToPlay');
    state.dom.audioToggleBtn.title = i18n.t('audioToggleBtn');
    state.dom.alphabetToggleBtn.title = i18n.t('alphabetToggleBtn');
    state.dom.languageToggleBtn.title = `${i18n.t('language')}: ${i18n.getLanguage().toUpperCase()}`;
    state.dom.themeToggleBtn.title = `${i18n.t('theme')}: ${i18n.t(i18n.getTheme())}`;
    state.dom.achievementsBtn.title = i18n.t('achievements');
    state.dom.storeBtn.title = i18n.t('store');
    state.dom.settingsBtn.title = i18n.t('settings');
    document.querySelectorAll('.toolbar .icon-btn').forEach((btn) => btn.setAttribute('aria-label', btn.title));

    // Update game stats labels
    document.querySelectorAll('.stat-item').forEach((item, i) => {
      const labels = [i18n.t('round'), i18n.t('correct'), i18n.t('attempts'), i18n.t('streak')];
      const labelEl = item.querySelector('div:last-child');
      if (labelEl && labels[i]) labelEl.textContent = labels[i];
    });

    // Update decode sequence label
    const decodeLabel = document.querySelector('.game-info > div:nth-child(2)');
    if (decodeLabel) decodeLabel.textContent = i18n.t('decodeSequence');

    // Update hints section
    const hintText = document.querySelector('.hint-section .hint-text');
    if (hintText) hintText.textContent = i18n.t('hints');

    // Update scribble area
    const scribbleSpan = document.querySelector('.scribble-header > span');
    if (scribbleSpan) scribbleSpan.textContent = i18n.t('scribbleHeader');
    state.dom.scribblePad.placeholder = i18n.t('scribblePlaceholder');

    const clearCanvasBtn = state.dom.clearCanvasBtn;
    if (clearCanvasBtn) clearCanvasBtn.textContent = i18n.t('clearCanvas');

    // Update input label
    const inputLabel = document.querySelector('.input-group > label');
    if (inputLabel) inputLabel.textContent = i18n.t('enterGuess');

    // Update game control buttons
    state.dom.submitBtn.textContent = i18n.t('submitGuess');
    state.dom.nextWordBtn.textContent = i18n.t('nextWord');
    state.dom.newGameBtn.textContent = i18n.t('newGame');
    state.dom.clearBtn.textContent = i18n.t('clear');

    // Update hint button
    const hintCost = state.dom.hintCost.textContent;
    state.dom.hintBtn.innerHTML = `${i18n.t('hint')} (<span id="hintCost">${hintCost}</span>◆)`;

    // Sidebar labels
    const thisSessionEl = document.querySelector('.session-card-title');
    if (thisSessionEl) thisSessionEl.textContent = i18n.t('thisSession');

    // Update session stats labels
    document.querySelectorAll('.session-row').forEach((row) => {
      const span = row.querySelector('span:first-child');
      if (span) {
        const text = span.textContent.trim();
        if (text === 'Best round' || text === 'Meilleure manche') span.textContent = i18n.t('bestRound');
        if (text === 'Total correct' || text === 'Total correct') span.textContent = i18n.t('totalCorrect');
        if (text === 'Achievements' || text === 'Réalisations') span.textContent = i18n.t('achievements');
      }
    });

    const refGuideEl = document.querySelector('.alphabet-reference strong');
    if (refGuideEl) refGuideEl.textContent = i18n.t('referenceGuide');

    // Update modal titles
    document.querySelectorAll('.modal-header h2').forEach((el) => {
      const modal = el.closest('.modal-overlay');
      if (modal?.id === 'rulesModal') el.textContent = i18n.t('howToPlay');
      if (modal?.id === 'storeModal') el.textContent = i18n.t('store');
      if (modal?.id === 'achievementsModal') el.textContent = i18n.t('achievements');
      if (modal?.id === 'settingsModal') el.textContent = i18n.t('settings');
      if (modal?.id === 'aboutModal') el.textContent = i18n.t('about');
    });

    // Update settings modal labels
    document.querySelectorAll('.settings-row').forEach((row) => {
      const span = row.querySelector('span:first-child');
      if (span) {
        const text = span.textContent.trim();
        if (text === 'Sound effects' || text === 'Effets sonores') span.textContent = i18n.t('soundEffects');
        if (text === 'Ink theme' || text === 'Thème d\'encre') span.textContent = i18n.t('inkTheme');
        if (text === 'Ads' || text === 'Publicités') span.textContent = i18n.t('ads');
        if (text === 'Cloud Save' || text === 'Sauvegarde cloud') span.textContent = i18n.t('cloudSave');
        if (text === 'App version' || text === 'Version de l\'application') span.textContent = i18n.t('appVersion');
        if (text === 'Language' || text === 'Langue') span.textContent = i18n.t('language');
        if (text === 'Theme' || text === 'Thème') span.textContent = i18n.t('theme');
      }
    });

    // Update buttons
    const resetBtn = state.dom.resetProgressBtn;
    if (resetBtn) resetBtn.textContent = i18n.t('resetProgress');

    // Update privacy policy links
    document.querySelectorAll('.footer-link').forEach((link) => {
      if (link.textContent.includes('Privacy') || link.textContent.includes('Politique')) {
        link.textContent = i18n.t('privacyPolicy');
      }
    });

    // Update menu translations
    updateMenuTranslations();

    // Re-render some parts that have dynamic text
    renderAlphabetGrid();
  }

  function renderAlphabetGrid() {
    const grid = state.dom.alphabetGrid;
    grid.innerHTML = '';
    for (let i = 0; i < 26; i++) {
      const item = document.createElement('div');
      item.className = 'alphabet-item';
      item.textContent = `${String.fromCharCode(65 + i)}=${i + 1}`;
      grid.appendChild(item);
    }
  }

  function renderStore() {
    const container = state.dom.storeItems;
    container.innerHTML = '';
    MONETIZATION_CATALOG.forEach((item) => {
      const owned = !item.consumable && state.profile.purchases[item.id];
      const row = document.createElement('div');
      row.className = 'store-item';
      row.innerHTML = `
        <div class="store-item-info">
          <div class="store-item-name">${item.name}</div>
          <div class="store-item-desc">${item.desc}</div>
        </div>
        <button class="store-item-buy" ${owned ? 'disabled' : ''}>${owned ? 'Owned' : item.price}</button>
      `;
      row.querySelector('.store-item-buy').addEventListener('click', () => purchase(item.id));
      container.appendChild(row);
    });
  }

  function purchase(id) {
    const item = MONETIZATION_CATALOG.find((i) => i.id === id);
    if (!item) return;
    if (!item.consumable && state.profile.purchases[id]) return;

    state.profile.purchases[id] = (state.profile.purchases[id] || 0) + 1;
    if (item.grantsShards) state.profile.shards += item.grantsShards;
    if (item.grantsAdsFree) state.profile.settings.adsFree = true;
    if (item.grantsTheme) {
      state.profile.purchasedThemes = state.profile.purchasedThemes || [];
      if (!state.profile.purchasedThemes.includes(item.grantsTheme)) state.profile.purchasedThemes.push(item.grantsTheme);
    }

    console.warn(`[IAP] (sandbox) simulated purchase of "${item.id}" for ${item.price} — no real payment was processed. Wire a real store SDK before shipping.`);
    ANALYTICS.track('iap_purchase', { id, price: item.price, sandbox: true });

    updateShardsDisplay();
    updateAdsStatusLabel();
    persistProfile();
    renderStore();
    showToast(`Purchased: ${item.name} (sandbox)`);
  }

  function updateAdsStatusLabel() {
    state.dom.adsStatusLabel.textContent = state.profile.settings.adsFree ? 'Disabled (ad-free)' : 'Enabled';
  }

  function renderAchievements() {
    const container = state.dom.achievementsList;
    container.innerHTML = '';
    ACHIEVEMENTS.forEach((a) => {
      const unlocked = Boolean(state.profile.achievements[a.id]);
      const row = document.createElement('div');
      row.className = `achievement-item${unlocked ? ' unlocked' : ''}`;
      row.innerHTML = `
        <div class="achievement-icon">${a.icon}</div>
        <div>
          <div class="achievement-name">${a.name}</div>
          <div class="achievement-desc">${a.desc}</div>
        </div>
      `;
      container.appendChild(row);
    });
  }

  function announceAchievements(unlocked) {
    unlocked.forEach((a, i) => {
      setTimeout(() => {
        AudioFX.achievement();
        showToast(`\u{1F3C6} Achievement unlocked: ${a.name}`);
        ANALYTICS.track('achievement_unlocked', { id: a.id });
      }, i * 1400);
    });
    renderAchievements();
  }

  // ===========================================================================
  // Modals / settings
  // ===========================================================================
  // ---- Modals: focus moves in on open, is trapped while open, and returns on close ----
  const modalFocusReturn = [];

  function visibleModals() {
    return Array.from(document.querySelectorAll('.modal-overlay')).filter((m) => !m.hidden);
  }

  function modalFocusables(overlay) {
    return Array.from(overlay.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.disabled && !el.hidden && el.offsetParent !== null);
  }

  function openModal(id) {
    const overlay = state.dom[id];
    modalFocusReturn.push(document.activeElement);
    overlay.hidden = false;
    if (id === 'storeModal') renderStore();
    if (id === 'achievementsModal') renderAchievements();
    if (id === 'rulesModal' && window.Tutorial) window.Tutorial.reset();
    const target = overlay.querySelector('.tut-next:not([hidden])') || modalFocusables(overlay)[0];
    if (target) setTimeout(() => target.focus(), 0);
  }

  function closeModalElement(overlay) {
    if (overlay.hidden) return;
    overlay.hidden = true;
    const back = modalFocusReturn.pop();
    if (back && back !== document.body && back.focus && document.contains(back)) {
      back.focus();
    } else if (!state.dom.gameMenu.classList.contains('hidden')) {
      // Nothing sensible to return to (e.g. the first-visit walkthrough): land on the home screen's main action.
      (state.dom.dailyChallengeBtn.hidden ? state.dom.playBtn : state.dom.dailyChallengeBtn).focus();
    }
  }

  function closeModal(id) { closeModalElement(state.dom[id]); }

  function applySettingsToUi() {
    state.dom.audioToggleCheckbox.checked = state.profile.settings.audioEnabled;
    state.dom.inkThemeSelect.value = state.profile.settings.inkTheme;
    state.dom.cloudSaveToggle.checked = state.profile.settings.cloudSaveEnabled || false;
    state.dom.audioToggleBtn.classList.toggle('muted', !state.profile.settings.audioEnabled);
    state.dom.audioToggleBtn.setAttribute('aria-pressed', String(state.profile.settings.audioEnabled));
    Haptics.enabled = state.profile.settings.hapticsEnabled !== false;
    state.dom.hapticsToggle.checked = Haptics.enabled;
    state.dom.hapticsRow.hidden = !Haptics.supported();
    state.dom.alphabetReference.hidden = !state.profile.settings.showAlphabet;
    state.dom.alphabetToggleBtn.classList.toggle('muted', !state.profile.settings.showAlphabet);
    state.dom.alphabetToggleBtn.setAttribute('aria-pressed', String(state.profile.settings.showAlphabet));
    document.body.classList.remove('theme-default', 'theme-neon', 'theme-gold');
    document.body.classList.add(`theme-${state.profile.settings.inkTheme}`);
    AudioFX.setEnabled(state.profile.settings.audioEnabled);
    applyInkTheme();
    updateAdsStatusLabel();
  }

  function toggleAudio() {
    state.profile.settings.audioEnabled = !state.profile.settings.audioEnabled;
    applySettingsToUi();
    persistProfile();
    AudioFX.click();
  }

  function toggleAlphabet() {
    state.profile.settings.showAlphabet = !state.profile.settings.showAlphabet;
    applySettingsToUi();
    persistProfile();
    AudioFX.click();
  }

  async function resetAllProgress() {
    const confirmed = window.confirm('Reset ALL progress? This clears shards, achievements, and stats. This cannot be undone.');
    if (!confirmed) return;
    const hadSeenRules = state.profile.hasSeenRules;
    state.profile = defaultProfile();
    state.profile.hasSeenRules = hadSeenRules; // resetting progress shouldn't bring the walkthrough back
    state.run.round = 1;
    state.run.streak = 0;
    applySettingsToUi();
    updateShardsDisplay();
    updateStatsDisplay();
    await Persistence.save(state.profile);
    startNewRound();
    closeModal('settingsModal');
    showToast('Progress reset.');
  }

  let saveTimer = null;
  function persistProfile() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => Persistence.save(state.profile), 300);
  }

  // ===========================================================================
  // Game Menu
  // ===========================================================================
  // ---- Home screen ----
  let homeTimer = null;
  let homeDate = null;

  function msToNextUtcMidnight() {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
  }

  function formatCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
  }

  function tickHome() {
    state.dom.dailyCountdown.textContent = formatCountdown(msToNextUtcMidnight());
    if (homeDate && homeDate !== getCurrentDate()) renderDailyMenuState(); // a new day started while the page was open
  }

  function startHomeTimer() {
    stopHomeTimer();
    homeDate = getCurrentDate();
    tickHome();
    homeTimer = setInterval(tickHome, 1000);
  }

  function stopHomeTimer() {
    if (homeTimer) clearInterval(homeTimer);
    homeTimer = null;
  }

  function showMenu() {
    renderDailyMenuState();
    state.dom.gameMenu.classList.remove('hidden');
    document.querySelector('.container').inert = true; // keep Tab inside the home screen
    startHomeTimer();
  }

  function hideMenu() {
    state.dom.gameMenu.classList.add('hidden');
    document.querySelector('.container').inert = false;
    stopHomeTimer();
  }

  /** The streak only counts if the last daily was today or yesterday. */
  function visibleDailyStreak() {
    const last = state.profile.lastDailyPlayDate;
    return last === getCurrentDate() || last === getYesterdayDate() ? (state.profile.dailyStreak || 0) : 0;
  }

  function renderDailyMenuState() {
    const i18n = window.I18n;
    const lang = i18n.getLanguage();
    const played = todaysDailyResult(lang);
    homeDate = getCurrentDate();

    // Language switch + per-language "done today" dots
    [['en', state.dom.enLangBtn], ['fr', state.dom.frLangBtn]].forEach(([code, btn]) => {
      btn.setAttribute('aria-pressed', String(code === lang));
    });
    document.querySelectorAll('[data-daily-lang]').forEach((el) => {
      const result = todaysDailyResult(el.dataset.dailyLang);
      el.className = `lang-dot${result ? (result.solved ? ' done' : ' missed') : ''}`;
    });

    // Daily card
    const btn = state.dom.dailyChallengeBtn;
    btn.hidden = Boolean(played);
    btn.disabled = Boolean(played);
    btn.textContent = `🎯 ${i18n.t('playDaily')}`;
    state.dom.dailyCard.classList.toggle('done', Boolean(played));

    const resultEl = state.dom.dailyResult;
    resultEl.hidden = !played;
    resultEl.textContent = '';
    if (played) {
      resultEl.className = `daily-result ${played.solved ? 'solved' : 'missed'}`;
      const parts = [
        [played.solved ? '✅' : '❌', 'res-icon'],
        [played.word, 'res-word']
      ];
      if (played.solved && played.solveMs != null) parts.push([`${(played.solveMs / 1000).toFixed(1)}s`, 'res-time']);
      parts.forEach(([text, cls]) => {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        resultEl.appendChild(span);
      });
    }

    const streak = visibleDailyStreak();
    state.dom.dailyStreakValue.textContent = String(streak);
    state.dom.dailyStats.classList.toggle('active', streak > 0);
    state.dom.dailyStats.title = `${i18n.t('dailyStreak')}: ${streak}`;
    tickHome();
  }

  function setHomeLanguage(lang) {
    window.I18n.setLanguage(lang);
    state.dom.languageSelect.value = lang;
    updateUILanguage();
    AudioFX.click();
  }

  function selectDifficulty(difficulty) {
    state.difficulty = difficulty;
    document.querySelectorAll('.difficulty-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.difficulty === difficulty);
    });
  }

  function startGame() {
    hideMenu();
    state.mode = 'casual';
    state.run.round = 1;
    state.run.streak = 0;
    state.run.isActive = true;
    updateStatsDisplay();
    startNewRound();
  }

  async function startDailyChallenge() {
    const played = todaysDailyResult(window.I18n.getLanguage());
    if (played) {
      showToast(`${window.I18n.t('dailyWord')}: ${played.word} — ${window.I18n.t('dailyComeBack')}`);
      return;
    }
    hideMenu();
    state.dom.loadingOverlay.hidden = false;
    state.dom.loadingText.textContent = window.I18n.t('loading') + ' Daily Challenge';

    try {
      const language = window.I18n.getLanguage();
      const date = getCurrentDate();
      console.log('Fetching daily challenge for language:', language);

      const word = await SupabaseClient.getDailyChallenge(language, date);
      console.log('Daily word received:', word);

      if (!word) {
        throw new Error(`No daily challenge word found for ${language}. Did you add it to the database?`);
      }

      state.mode = 'daily';
      state.run.round = 1;
      state.run.streak = 0;
      state.run.isActive = true;
      state.run.dailyWord = word;
      state.run.dailyDate = date;
      state.run.dailyLang = language;

      updateStatsDisplay();
      startDailyRound();
    } catch (err) {
      console.error('Daily challenge error:', err.message || err);
      showToast('Daily: ' + (err.message || 'Error loading challenge'));
      state.dom.loadingOverlay.hidden = true;
      showMenu();
    }
  }

  function startDailyRound() {
    showSubmitButton();
    resetRoundUi();
    // Override normal word selection with fixed daily word
    state.run.currentWord = state.run.dailyWord;
    const numbers = wordToNumbers(state.run.currentWord);
    state.run.currentNumbers = numbers.join('-');
    const seed = `${state.run.dailyDate}:${state.run.dailyLang}:${state.run.dailyWord}`;
    state.run.scrambledSequence = scrambleNumbers(numbers, CONSTANTS.seededRandom(seed));
    state.run.attemptsThisRound = 0;
    const progress = state.profile.dailyProgress?.[state.run.dailyLang];
    const saved = progress?.date === state.run.dailyDate ? progress : null;
    state.run.wrongGuesses = saved ? [...saved.wrong] : [];
    // The clock runs from the first time today's puzzle was opened, including time away from it.
    state.run.roundStartTime = saved?.startedAt || Date.now();
    saveDailyProgress();

    const ambiguousMatches = checkForAmbiguity(state.run.scrambledSequence);
    state.run.roundIsAmbiguous = ambiguousMatches.length > 1;
    renderAmbiguity(ambiguousMatches);

    const i18n = window.I18n;
    state.dom.challengeNumbers.textContent = state.run.scrambledSequence;
    state.dom.wordLengthHint.textContent = i18n.t('wordLength').replace('?', state.run.currentWord.length);
    state.dom.difficultyHint.textContent = `Daily Challenge`;
    state.dom.currentRound.textContent = '🎯';
    state.dom.streakValue.textContent = '—';

    createLetterBoxes(state.run.currentWord.length, CONFIG.dailySumHints);

    state.dom.resultText.textContent = promptText();
    state.dom.result.className = 'result empty';
    state.dom.validityIndicator.style.display = 'none';
    state.dom.hintBtn.disabled = true;
    state.dom.newGameBtn.hidden = false;
    state.dom.clearBtn.hidden = false;
    clearInput();
    state.dom.loadingOverlay.hidden = true;
  }

  /** Undo what a finished daily leaves behind: its result screen and the locked hint button. */
  function resetRoundUi() {
    state.dom.result.replaceChildren(state.dom.resultText);
    state.dom.hintBtn.disabled = false;
  }

  function updateMenuTranslations() {
    const i18n = window.I18n;
    document.getElementById('selectDifficultyTitle').textContent = i18n.t('selectDifficulty');

    const playBtn = state.dom.playBtn;
    if (playBtn) playBtn.textContent = i18n.t('play');

    document.querySelectorAll('.difficulty-btn').forEach((btn) => {
      const difficulty = btn.dataset.difficulty;
      const nameEl = btn.querySelector('.difficulty-name');
      const descEl = btn.querySelector('.difficulty-desc');

      if (difficulty === 'easy') {
        if (nameEl) nameEl.textContent = i18n.t('easy');
        if (descEl) descEl.textContent = i18n.t('easyDesc');
      } else if (difficulty === 'medium') {
        if (nameEl) nameEl.textContent = i18n.t('medium');
        if (descEl) descEl.textContent = i18n.t('mediumDesc');
      } else if (difficulty === 'hard') {
        if (nameEl) nameEl.textContent = i18n.t('hard');
        if (descEl) descEl.textContent = i18n.t('hardDesc');
      }
    });
  }

  // ===========================================================================
  // Wiring
  // ===========================================================================
  function wireEvents() {
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      const dialog = overlay.querySelector('.modal');
      const heading = overlay.querySelector('.modal-header h2');
      if (!dialog) return;
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      if (heading) {
        if (!heading.id) heading.id = `${overlay.id}Title`;
        dialog.setAttribute('aria-labelledby', heading.id);
      }
    });

    state.dom.ambiguityToggle.addEventListener('click', () => {
      const open = state.dom.ambiguityWarning.classList.toggle('open');
      state.dom.ambiguityToggle.setAttribute('aria-expanded', String(open));
      if (!open && state.run.previewNumbers) {
        state.run.previewNumbers = null;
        state.dom.parsingOptions.querySelectorAll('.parsing-option').forEach((c) => c.classList.remove('active'));
        updateCipherPreview();
      }
    });
    state.dom.submitBtn.addEventListener('click', submitGuess);
    state.dom.nextWordBtn.addEventListener('click', goToNextWord);
    state.dom.newGameBtn.addEventListener('click', newGame);
    state.dom.clearBtn.addEventListener('click', clearInput);
    state.dom.hintBtn.addEventListener('click', useHint);
    state.dom.clearCanvasBtn.addEventListener('click', clearScribble);

    // Language screen buttons
    state.dom.enLangBtn.addEventListener('click', () => setHomeLanguage('en'));
    state.dom.frLangBtn.addEventListener('click', () => setHomeLanguage('fr'));

    // Menu buttons
    state.dom.easyBtn.addEventListener('click', () => selectDifficulty('easy'));
    state.dom.mediumBtn.addEventListener('click', () => selectDifficulty('medium'));
    state.dom.hardBtn.addEventListener('click', () => selectDifficulty('hard'));
    state.dom.playBtn.addEventListener('click', startGame);
    state.dom.dailyChallengeBtn.addEventListener('click', startDailyChallenge);
    state.dom.menuSettingsBtn.addEventListener('click', () => openModal('settingsModal'));
    state.dom.menuRulesBtn.addEventListener('click', () => openModal('rulesModal'));

    state.dom.rulesBtn.addEventListener('click', () => openModal('rulesModal'));
    state.dom.achievementsBtn.addEventListener('click', () => openModal('achievementsModal'));
    state.dom.storeBtn.addEventListener('click', () => openModal('storeModal'));
    state.dom.settingsBtn.addEventListener('click', () => openModal('settingsModal'));
    state.dom.audioToggleBtn.addEventListener('click', toggleAudio);
    state.dom.alphabetToggleBtn.addEventListener('click', toggleAlphabet);

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModalElement(overlay); });
    });
    document.addEventListener('keydown', (e) => {
      const open = visibleModals();
      if (!open.length) return;
      const top = open[open.length - 1];
      if (e.key === 'Escape') {
        closeModalElement(top);
      } else if (e.key === 'Tab') {
        // Keep keyboard focus inside the open dialog.
        const items = modalFocusables(top);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || !top.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !top.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    });

    state.dom.hapticsToggle.addEventListener('change', () => {
      state.profile.settings.hapticsEnabled = state.dom.hapticsToggle.checked;
      applySettingsToUi();
      persistProfile();
      Haptics.fire('light');
    });
    state.dom.skipToPuzzle.addEventListener('click', () => {
      const first = document.querySelector('#letterContainer .letter-box');
      (first || state.dom.playBtn).focus();
    });
    state.dom.audioToggleCheckbox.addEventListener('change', () => {
      state.profile.settings.audioEnabled = state.dom.audioToggleCheckbox.checked;
      applySettingsToUi();
      persistProfile();
    });
    state.dom.inkThemeSelect.addEventListener('change', () => {
      state.profile.settings.inkTheme = state.dom.inkThemeSelect.value;
      applySettingsToUi();
      persistProfile();
    });

    state.dom.cloudSaveToggle.addEventListener('change', async () => {
      const enabled = state.dom.cloudSaveToggle.checked;
      state.profile.settings.cloudSaveEnabled = enabled;
      if (enabled && typeof window.SupabaseClient !== 'undefined') {
        try {
          await window.SupabaseClient.signInAnonymously();
          // Sync current profile to cloud
          await persistProfile();
          showToast('Cloud save enabled!');
        } catch (err) {
          console.error('Cloud sign-in failed:', err);
          state.dom.cloudSaveToggle.checked = false;
          state.profile.settings.cloudSaveEnabled = false;
          showToast('Cloud save failed. Try again later.');
        }
      } else {
        persistProfile();
      }
    });

    // Language and theme toggle in settings modal
    state.dom.languageSelect.addEventListener('change', () => {
      window.I18n.setLanguage(state.dom.languageSelect.value);
      updateUILanguage();
    });
    state.dom.themeSelect.addEventListener('change', () => {
      window.I18n.setTheme(state.dom.themeSelect.value);
    });

    // Language and theme toggle buttons in top bar
    state.dom.languageToggleBtn.addEventListener('click', () => {
      const current = window.I18n.getLanguage();
      const next = current === 'en' ? 'fr' : 'en';
      window.I18n.setLanguage(next);
      state.dom.languageSelect.value = next;
      updateUILanguage();
    });
    state.dom.themeToggleBtn.addEventListener('click', () => {
      const current = window.I18n.getTheme();
      const next = current === 'light' ? 'dark' : 'light';
      window.I18n.setTheme(next);
      state.dom.themeSelect.value = next;
      updateUILanguage();
    });

    state.dom.resetProgressBtn.addEventListener('click', resetAllProgress);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.target.matches('button, .letter-box, .scribble-pad')) submitGuess();
    });

    window.addEventListener('beforeunload', () => { Persistence.save(state.profile); });

    if (window.electronAPI) {
      window.electronAPI.onNewGame(() => newGame());
      window.electronAPI.onAbout(() => openModal('aboutModal'));
    }
  }

  // ===========================================================================
  // Boot
  // ===========================================================================
  async function boot() {
    cacheDom();
    state.dom.hintCost.textContent = String(CONFIG.hintCostShards);
    renderAlphabetGrid();
    wireEvents();

    const savedProfile = await Persistence.load();
    if (savedProfile) state.profile = Object.assign(defaultProfile(), savedProfile, { settings: Object.assign(defaultProfile().settings, savedProfile.settings || {}) });
    applySettingsToUi();
    updateShardsDisplay();
    updateStatsDisplay();

    let envAnalyticsEnabled = false;
    let version = '1.0.0 (web)';
    if (window.electronAPI) {
      const env = await window.electronAPI.getEnv();
      envAnalyticsEnabled = env.ANALYTICS_ENABLED;
      version = await window.electronAPI.getVersion();
    }
    ANALYTICS.configure({ enabled: envAnalyticsEnabled, debug: !envAnalyticsEnabled });
    state.dom.appVersionLabel.textContent = version;
    state.dom.aboutVersionLabel.textContent = version;
    state.dom.footerVersion.textContent = `v${version.replace(/^v/, '')}`;

    await WORDSDB.init();

    state.dom.loadingOverlay.hidden = true;
    updateUILanguage();
    showMenu();
    selectDifficulty('medium');
    ANALYTICS.track('game_start', { version, wordCount: WORDSDB.wordCount() });

    // The walkthrough opens by itself on a visitor's very first visit only.
    // The flag is saved immediately, so closing the tab mid-way never repeats it;
    // the "?" button (and the home screen link) reopen it on demand.
    if (!state.profile.hasSeenRules) {
      state.profile.hasSeenRules = true;
      persistProfile();
      openModal('rulesModal');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    boot().catch((err) => {
      console.error('Failed to start CodeBreaker:', err);
      const loadingText = q('loadingText');
      if (loadingText) loadingText.textContent = `Failed to load: ${err.message}`;
    });
  });
})();
