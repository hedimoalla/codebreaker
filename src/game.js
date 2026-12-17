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
  // Taken once at load, so replacing window.CONSTANTS later doesn't open a level.
  const { LEVEL_UNLOCKS, readLevels, isUnlocked, addLevelSolve } = CONSTANTS;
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
    if (!WORDSDB.isValidWord(guess, state.run.lang)) return false;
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
    async saveLocal(profile) {
      if (window.electronAPI) return window.electronAPI.storage.set(profile);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
      } catch {
        // Storage unavailable (private browsing, quota) — progress just won't persist.
      }
    },
    async save(profile) {
      await this.saveLocal(profile);
      // Not awaited: the game never waits on the network.
      if (profile.settings?.cloudSaveEnabled) syncToCloud();
    }
  };

  /** Failures are only logged: the local save already succeeded and the next one retries. */
  function syncToCloud() {
    cloud.sync().catch((err) => console.warn('Cloud sync failed:', err.message));
  }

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
      settings: { audioEnabled: true, hapticsEnabled: true, inkTheme: 'default', showAlphabet: true },
      dailyStreak: 0,
      dailyBestRound: 0,
      lastDailyPlayDate: null,
      dailyResults: {}
    };
  }

  // ===========================================================================
  // Monetization
  // ===========================================================================
  // The Daily Word Archive is the only paid item; everything else is free, and
  // there are no ads. Buying is in account.js and checkout.js; the server decides
  // who owns it (archive_allowed() in the database).
  const MONETIZATION_CATALOG = [
    { id: 'archive', type: 'unlock' } // the price lives in checkout.js
  ];

  const ACHIEVEMENTS = [
    { id: 'first_blood', icon: '\u{1F3AF}', check: (p) => p.correctGuesses >= 1 },
    { id: 'ten_correct', icon: '\u{1F51F}', check: (p) => p.correctGuesses >= 10 },
    { id: 'fifty_correct', icon: '\u{1F3C5}', check: (p) => p.correctGuesses >= 50 },
    { id: 'century', icon: '\u{1F4AF}', check: (p) => p.correctGuesses >= 100 },
    { id: 'streak_5', icon: '\u{1F525}', check: (p) => p.bestStreak >= 5 },
    { id: 'streak_10', icon: '⚡', check: (p) => p.bestStreak >= 10 },
    { id: 'quick_thinker', icon: '\u{1F9E0}', check: (p) => p.fastestSolveMs != null && p.fastestSolveMs < CONFIG.quickThinkerMs },
    { id: 'ambiguity_master', icon: '\u{1F9E9}', check: (p) => p.solvedAmbiguousCount >= 1 },
    { id: 'grandmaster', icon: '\u{1F451}', check: (p) => p.bestRound >= 16 }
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
    difficulty: 'easy',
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
      'dailyResultModal', 'dailyResultTitle', 'dailyResultBody', 'dailyBackBtn',
      'shardsValue', 'audioToggleBtn', 'achievementsBtn', 'storeBtn', 'settingsBtn', 'rulesBtn', 'rulesModal',
      'homeBtn', 'languageToggleBtn', 'themeToggleBtn', 'alphabetToggleBtn', 'alphabetReference',
      'bestRoundValue', 'lifetimeCorrectValue', 'achievementsCountValue', 'alphabetGrid',
      'storeModal', 'storeItems', 'achievementsModal', 'achievementsList',
      'settingsModal', 'audioToggleCheckbox', 'hapticsToggle', 'hapticsRow', 'skipToPuzzle', 'inkThemeSelect', 'cloudSaveToggle',
      'appVersionValue', 'aboutVersionLabel', 'aboutModal', 'resetProgressBtn', 'deleteOnlineBtn', 'archiveBtn', 'archiveModal', 'archiveList',
      'accountModal', 'accountBody', 'accountRow', 'accountEmail', 'accountBtn', 'homeAccountBtn',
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

  const account = window.Account.create({
    client: window.SupabaseClient,
    checkout: window.Checkout,
    google: window.GoogleSignIn,
    ui: {
      get accountBody() { return state.dom.accountBody; },
      accountOpen: () => !state.dom.accountModal.hidden,
      openAccount: () => { if (state.dom.accountModal.hidden) openModal('accountModal'); },
      closeAccount: () => closeModal('accountModal'),
      closeModals: () => ['accountModal', 'storeModal', 'archiveModal', 'settingsModal'].forEach(closeModal),
      openArchive: () => openArchive(),
      unlocked: () => { if (!state.dom.archiveModal.hidden) loadArchive(); },
      // Signing in turns cloud save on, so progress follows the account. It also
      // syncs, since a sign-in can switch to an account with a cloud copy.
      signedIn: () => {
        state.profile.settings.cloudSaveEnabled = true;
        applySettingsToUi();
        Persistence.save(state.profile);
      },
      beforeSignOut: async () => {
        // An upload after signing out would start a new anonymous account.
        clearTimeout(cloudTimer);
        state.profile.settings.cloudSaveEnabled = false;
        applySettingsToUi();
        await Persistence.saveLocal(state.profile);
        await cloud.idle();
      },
      render: () => renderAccount(),
      toast: (message) => showToast(message)
    }
  });

  const cloud = window.CloudSync.create({
    client: window.SupabaseClient,
    getProfile: () => state.profile,
    onChange: () => {
      Persistence.saveLocal(state.profile);
      renderLevelLocks();
      applySettingsToUi();
      updateShardsDisplay();
      updateStatsDisplay();
      renderDailyMenuState();
    }
  });

  // ===========================================================================
  // Letter boxes
  // ===========================================================================
  /** `serverSums` (tile position -> running total) is given for the daily, whose word the browser doesn't have. */
  function createLetterBoxes(wordLength, sumHints, serverSums) {
    const container = state.dom.letterContainer;
    container.innerHTML = '';

    const checkpoints = serverSums
      ? new Set(Object.keys(serverSums).map(Number))
      : pickSumCheckpoints(wordLength, sumHints);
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

      cumulative = serverSums ? serverSums[i] : cumulative + numbers[i];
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
        sumDisplay.title = i === 0 ? i18nTiles.t('sumTitleOne') : i18nTiles.t('sumTitle', { n: i + 1 });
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
      showToast(window.I18n.t('hintTooExpensive', { cost }));
      return;
    }
    const boxes = Array.from(state.dom.letterContainer.querySelectorAll('.letter-box'));
    const emptyBox = boxes.find((b) => !b.value);
    if (!emptyBox) {
      showToast(window.I18n.t('noEmptyBoxes'));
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
    // Whatever asked for this round, a locked level is never dealt.
    if (!levelOpen(state.difficulty)) selectDifficulty('easy');
    showSubmitButton();
    resetRoundUi();
    clearScribble(); // notes belong to the previous puzzle
    state.run.lang = window.I18n.getLanguage();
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

    state.dom.challengeNumbers.textContent = state.run.scrambledSequence;
    renderRoundHints();
    state.dom.currentRound.textContent = String(state.run.round);
    state.dom.streakValue.textContent = String(state.run.streak);

    createLetterBoxes(state.run.currentWord.length, tier.sumHints);

    state.dom.resultText.textContent = promptText();
    state.dom.result.className = 'result empty';
    state.dom.validityIndicator.style.display = 'none';

    ANALYTICS.track('round_start', { round: state.run.round, wordLength: state.run.currentWord.length, ambiguous: state.run.roundIsAmbiguous });
  }

  function renderRoundHints() {
    if (!state.run.currentWord) return;
    const i18n = window.I18n;
    state.dom.wordLengthHint.textContent = i18n.t('wordLength').replace('?', state.run.currentWord.length);
    state.dom.difficultyHint.textContent = state.mode === 'daily'
      ? i18n.t('dailyChallenge')
      : state.mode === 'archive'
      ? `${i18n.t('archive')} · ${formatPuzzleDate(state.run.dailyDate)}`
      : `${i18n.t('difficulty').replace('—', i18n.t(state.difficulty))} (${i18n.t('round')} ${state.run.round})${unlockProgressText()}`;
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
      return showError(window.I18n.t('fillAllBoxes'));
    }
    if (!/^[A-Z]+$/.test(guess)) {
      return showError(window.I18n.t('lettersOnly'));
    }

    state.run.attemptsThisRound += 1;
    state.profile.totalAttempts += 1;
    state.dom.totalAttempts.textContent = String(state.profile.totalAttempts);
    persistProfile();

    const indicator = state.dom.validityIndicator;
    const validityText = state.dom.validityText;
    indicator.style.display = 'block';
    indicator.className = 'validity-indicator checking';
    validityText.innerHTML = `${window.I18n.t('checking')}<span class="loading-dots">...</span>`;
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

  /** The daily and the Daily Word Archive: the server holds the word and judges the guesses. */
  function onServerPuzzle() {
    return state.mode === 'daily' || state.mode === 'archive';
  }

  function resolveGuess(guess) {
    if (onServerPuzzle()) return resolveDailyGuess(guess);
    state.run.checking = false;
    const indicator = state.dom.validityIndicator;
    const validityText = state.dom.validityText;
    const result = state.dom.result;

    const isValidWordGuess = WORDSDB.isValidWord(guess, state.run.lang);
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

  /** Non-words and repeats are settled here; anything else is judged by the server. */
  async function resolveDailyGuess(guess) {
    const indicator = state.dom.validityIndicator;
    const validityText = state.dom.validityText;
    const result = state.dom.result;
    const run = state.run;
    const puzzle = run.dailyPuzzle;
    const mode = state.mode;
    state.dom.resultText.textContent = wordToNumbers(guess).join('-');
    result.className = 'result';

    // Already played out in another tab: show that result rather than score it twice.
    const done = mode === 'daily' && state.profile.dailyResults?.[run.dailyLang];
    if (done?.date === run.dailyDate) {
      run.checking = false;
      run.isActive = false;
      state.profile.totalAttempts -= 1;
      state.dom.totalAttempts.textContent = String(state.profile.totalAttempts);
      persistProfile();
      clearTileState();
      indicator.style.display = 'none';
      showMenu();
      showDailyResult(done, 0);
      return;
    }

    if (run.wrongGuesses.includes(guess)) {
      run.checking = false;
      clearTileState();
      indicator.style.display = 'none';
      showError(`${window.I18n.t('alreadyTried')} ${attemptsLeftText()}`);
      return;
    }
    if (!WORDSDB.isValidWord(guess, run.dailyLang)) {
      run.checking = false;
      handleInvalidGuess(result, indicator, validityText);
      return;
    }

    let answer;
    try {
      const send = mode === 'archive' ? SupabaseClient.guessArchive : SupabaseClient.guessDaily;
      answer = await send(run.dailyLang, run.dailyDate, guess);
    } catch (err) {
      console.warn('Daily guess failed:', err.message);
      run.checking = false;
      if (state.mode !== mode || run.dailyPuzzle !== puzzle) return;
      // Nothing was judged, so it doesn't count as an attempt.
      run.attemptsThisRound -= 1;
      state.profile.totalAttempts -= 1;
      state.dom.totalAttempts.textContent = String(state.profile.totalAttempts);
      persistProfile();
      clearTileState();
      indicator.style.display = 'none';
      showError(window.I18n.t('dailyOffline'));
      return;
    }
    run.checking = false;
    // The player may have left the puzzle while the request was on its way.
    if (state.mode !== mode || run.dailyPuzzle !== puzzle) return;

    if (answer.finished) {
      run.dailyWord = answer.word;
      run.currentWord = answer.solved ? guess : answer.word;
    }
    run.wrongGuesses = answer.wrong.filter((word) => word !== guess);
    if (answer.solved) {
      handleCorrectGuess(result, indicator, validityText, answer.elapsed_ms);
    } else {
      handleValidButWrongGuess(guess, result, indicator, validityText);
    }
  }

  function awardShardsForRound() {
    let shards = CONFIG.shardsPerCorrect;
    if (state.run.attemptsThisRound === 1) shards += CONFIG.shardsBonusNoMistakes;
    if (state.run.roundIsAmbiguous) shards += CONFIG.shardsBonusAmbiguousSolve;
    return shards;
  }

  function handleCorrectGuess(result, indicator, validityText, solveMs = Date.now() - state.run.roundStartTime) {
    AudioFX.correct();
    Haptics.fire('success');
    setTileState('solved', { stagger: 110, lock: true });
    setTimeout(burstConfetti, 150 + state.run.currentWord.length * 110);
    result.classList.add('correct');
    indicator.className = 'validity-indicator valid';

    const shardsEarned = awardShardsForRound();

    state.profile.correctGuesses += 1;
    state.profile.shards += shardsEarned;
    state.run.streak += 1;
    state.profile.bestStreak = Math.max(state.profile.bestStreak, state.run.streak);
    state.profile.bestRound = Math.max(state.profile.bestRound, state.run.round);
    // A past word can be resumed days later, so its clock doesn't count.
    const timed = state.mode !== 'archive';
    if (timed && (state.profile.fastestSolveMs == null || solveMs < state.profile.fastestSolveMs)) {
      state.profile.fastestSolveMs = solveMs;
    }
    if (state.run.roundIsAmbiguous) state.profile.solvedAmbiguousCount += 1;
    const opened = state.mode === 'casual' ? countLevelSolve() : null;

    const i18n = window.I18n;
    const openedText = opened ? i18n.t('levelUnlocked', { level: i18n.t(opened) }) : '';
    validityText.innerHTML = `🎉 ${i18n.t('correctGuess')} +${shardsEarned}◆${timed ? ` &nbsp; (${formatDuration(solveMs)})` : ''}${openedText ? `<br>${openedText}` : ''}`;

    const unlocked = checkAchievements(state.profile);

    updateShardsDisplay();
    updateStatsDisplay();
    persistProfile();
    ANALYTICS.track('guess_correct', { round: state.run.round, attempts: state.run.attemptsThisRound, solveMs, shardsEarned });

    if (unlocked.length) announceAchievements(unlocked);
    // After any achievement messages, so neither hides the other.
    if (openedText) setTimeout(() => showToast(openedText), unlocked.length * 1400);
    renderRoundHints();

    state.run.isActive = false;

    if (state.mode === 'daily') {
      const dailyResult = recordDailyResult(true, solveMs);
      setTimeout(() => {
        indicator.style.display = 'none';
        showDailyResult(dailyResult, shardsEarned);
      }, 2200);
    } else if (state.mode === 'archive') {
      returnToArchive(2200);
    } else {
      state.dom.submitBtn.hidden = true;
      state.dom.nextWordBtn.hidden = false;
    }
  }

  function todaysDailyResult(lang) {
    const result = state.profile.dailyResults?.[lang];
    return result && result.date === getCurrentDate() ? result : null;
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

    // `lastDailyPlayDate` is the last day with a solve; a miss leaves the stored streak alone.
    if (solved) {
      const next = CONSTANTS.streakAfterSolve(state.profile.dailyStreak, state.profile.lastDailyPlayDate, date);
      state.profile.dailyStreak = next.streak;
      state.profile.lastDailyPlayDate = next.lastSolved;
    }
    state.profile.dailyBestRound = Math.max(state.profile.dailyBestRound || 0, 1);

    persistProfile();
    renderDailyMenuState();
    return result;
  }

  function showDailyResult(dailyResult, shardsEarned) {
    const i18n = window.I18n;
    const timeLine = dailyResult.solved
      ? `<div>${i18n.t('dailyTime')}: <strong>${formatDuration(dailyResult.solveMs)}</strong></div>`
      : '';
    const shardsLine = shardsEarned ? `<div class="daily-shards">+${shardsEarned}◆</div>` : '';

    state.dom.dailyResultTitle.textContent = dailyResult.solved ? i18n.t('dailyComplete') : i18n.t('dailyMissed');
    state.dom.dailyResultBody.innerHTML = `
      <div class="daily-word">${i18n.t('dailyWord')}: <strong>${dailyResult.word}</strong></div>
      ${shardsLine}
      <div class="daily-facts">
        ${timeLine}
        <div>${i18n.t('dailyStreak')}: <strong>${visibleDailyStreak()}</strong></div>
        <div>${i18n.t('attempts')}: <strong>${dailyResult.attempts}</strong></div>
        <div>${i18n.t('dailyComeBack')}</div>
      </div>
    `;
    state.dom.dailyBackBtn.textContent = i18n.t('backToMenu');
    openModal('dailyResultModal');
    setTimeout(() => state.dom.dailyBackBtn.focus(), 0);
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
    if (state.mode === 'archive') {
      returnToArchive(3000);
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
    state.dom.totalAttempts.textContent = String(state.profile.totalAttempts);
    state.dom.streakValue.textContent = onServerPuzzle() ? '—' : String(state.run.streak);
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

    document.documentElement.lang = i18n.getLanguage();
    document.title = i18n.t('pageTitle');
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = i18n.t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = i18n.t(el.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', i18n.t(el.dataset.i18nLabel)); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = i18n.t(el.dataset.i18nPlaceholder); });
    renderDailyMenuState();
    renderLevelLocks();
    renderAccount();
    state.dom.languageSelect.value = i18n.getLanguage();
    state.dom.themeSelect.value = i18n.getTheme();

    // Update button titles for tooltips (keep emoji, update titles only)
    state.dom.homeBtn.title = i18n.t('home');
    state.dom.rulesBtn.title = i18n.t('howToPlay');
    state.dom.audioToggleBtn.title = i18n.t('audioToggleBtn');
    state.dom.alphabetToggleBtn.title = i18n.t('alphabetToggleBtn');
    state.dom.languageToggleBtn.title = `${i18n.t('language')}: ${i18n.getLanguage().toUpperCase()}`;
    state.dom.themeToggleBtn.title = `${i18n.t('theme')}: ${i18n.t(i18n.getTheme())}`;
    state.dom.achievementsBtn.title = i18n.t('achievements');
    state.dom.storeBtn.title = i18n.t('store');
    state.dom.settingsBtn.title = i18n.t('settings');
    document.querySelectorAll('.toolbar .icon-btn').forEach((btn) => btn.setAttribute('aria-label', btn.title));

    // Text built in code
    renderRoundHints();
    if (state.run.currentWord && state.dom.result.classList.contains('empty')) state.dom.resultText.textContent = promptText();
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
      const row = document.createElement('div');
      row.className = 'store-item';
      row.innerHTML = `
        <div class="store-item-info">
          <div class="store-item-name">${window.I18n.t(`item_${item.id}_name`)}</div>
          <div class="store-item-desc">${window.I18n.t(`item_${item.id}_desc`, { price: window.Checkout.price })}</div>
        </div>
        <button class="store-item-buy"></button>
      `;
      const button = row.querySelector('.store-item-buy');
      const available = window.Checkout.available();
      button.textContent = window.I18n.t(account.owns() ? 'owned' : available ? 'buy' : 'comingSoon');
      button.disabled = account.owns() || !available;
      button.addEventListener('click', account.buy);
      container.appendChild(row);
    });
  }

  /** The parts of the page that depend on who is signed in. */
  function renderAccount() {
    const email = account.email();
    state.dom.accountRow.hidden = !window.Checkout.onWeb();
    state.dom.accountEmail.textContent = email || '';
    state.dom.accountBtn.textContent = window.I18n.t(email ? 'signOut' : 'signIn');
    state.dom.homeAccountBtn.hidden = state.dom.accountRow.hidden;
    state.dom.homeAccountBtn.textContent = state.dom.accountBtn.textContent;
    state.dom.homeAccountBtn.title = email || ''; // who is signed in
    if (!state.dom.storeModal.hidden) renderStore();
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
          <div class="achievement-name">${window.I18n.t(`ach_${a.id}_name`)}</div>
          <div class="achievement-desc">${window.I18n.t(`ach_${a.id}_desc`)}</div>
        </div>
      `;
      container.appendChild(row);
    });
  }

  function announceAchievements(unlocked) {
    unlocked.forEach((a, i) => {
      setTimeout(() => {
        AudioFX.achievement();
        showToast(`\u{1F3C6} ${window.I18n.t('achievementUnlocked', { name: window.I18n.t(`ach_${a.id}_name`) })}`);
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
    if (id === 'storeModal' || id === 'settingsModal') account.refresh();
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
    const confirmed = window.confirm(window.I18n.t('resetConfirm'));
    if (!confirmed) return;
    const { hasSeenRules: hadSeenRules, settings: { cloudSaveEnabled } } = state.profile;
    state.profile = defaultProfile();
    state.profile.settings.cloudSaveEnabled = cloudSaveEnabled;
    state.profile.replaceCloud = true; // or the next sync would merge the old progress back
    state.profile.hasSeenRules = hadSeenRules; // resetting progress shouldn't bring the walkthrough back
    state.run.round = 1;
    state.run.streak = 0;
    applySettingsToUi();
    updateShardsDisplay();
    updateStatsDisplay();
    renderLevelLocks();
    await Persistence.save(state.profile);
    startNewRound();
    closeModal('settingsModal');
    showToast(window.I18n.t('progressReset'));
  }

  async function deleteOnlineData() {
    if (!window.confirm(window.I18n.t('deleteOnlineConfirm'))) return;
    const button = state.dom.deleteOnlineBtn;
    button.disabled = true;
    // Nothing may upload again while, or after, the data is being deleted.
    const wasEnabled = Boolean(state.profile.settings.cloudSaveEnabled);
    const setCloudSave = async (enabled) => {
      state.profile.settings.cloudSaveEnabled = enabled;
      applySettingsToUi();
      await Persistence.saveLocal(state.profile);
    };
    clearTimeout(cloudTimer);
    try {
      await setCloudSave(false);
      await cloud.idle();
      const deleted = await SupabaseClient.deleteMyData();
      // A daily in progress belonged to the deleted account.
      if (deleted && onServerPuzzle() && state.run.isActive) showMenu();
      showToast(window.I18n.t(deleted ? 'deleteOnlineDone' : 'deleteOnlineNone'));
      account.refresh();
    } catch (err) {
      console.warn('Deleting online data failed:', err.message);
      await setCloudSave(wasEnabled);
      showToast(window.I18n.t('deleteOnlineFailed'));
    } finally {
      button.disabled = false;
    }
  }

  let cloudTimer = null;
  function persistProfile() {
    // Saved at once, so another tab never builds on an older copy. Only the upload waits.
    Persistence.saveLocal(state.profile);
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(uploadProfile, 300);
  }

  function uploadProfile() {
    clearTimeout(cloudTimer);
    cloudTimer = null;
    if (state.profile.settings.cloudSaveEnabled) syncToCloud();
  }

  function withDefaults(saved) {
    const defaults = defaultProfile();
    return Object.assign(defaults, saved, { settings: Object.assign(defaults.settings, saved.settings || {}) });
  }

  /** Another tab saved: carry on from its copy instead of overwriting it with ours later. */
  function adoptProfile(saved) {
    if (!saved) return;
    state.profile = withDefaults(saved);
    applySettingsToUi();
    updateShardsDisplay();
    updateStatsDisplay();
    renderDailyMenuState();
    renderLevelLocks();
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
    renderLevelLocks();
    // Animated tiles left on the board can bleed through the home screen. Every round rebuilds them.
    state.dom.letterContainer.innerHTML = '';
    state.dom.gameMenu.classList.remove('hidden');
    document.querySelector('.container').inert = true; // keep Tab inside the home screen
    startHomeTimer();
  }

  function hideMenu() {
    state.dom.gameMenu.classList.add('hidden');
    document.querySelector('.container').inert = false;
    stopHomeTimer();
  }

  function visibleDailyStreak() {
    const missedToday = ['en', 'fr'].some((lang) => todaysDailyResult(lang)?.solved === false);
    return CONSTANTS.shownStreak(state.profile.dailyStreak, state.profile.lastDailyPlayDate, getCurrentDate(), missedToday);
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
      if (played.solved && played.solveMs != null) parts.push([formatDuration(played.solveMs), 'res-time']);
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

  // ---- Level locks ----
  const levelOpen = (level) => isUnlocked(state.profile.settings.levelProgress, level);

  /** "Solve 5 Easy words to unlock · 3/5" */
  function lockText(level, key) {
    const { after, solves } = LEVEL_UNLOCKS[level];
    const done = readLevels(state.profile.settings.levelProgress)[after];
    return window.I18n.t(key, { level: window.I18n.t(after), target: window.I18n.t(level), n: solves, left: solves - done, done });
  }

  /** Shown during a round while the next level is still locked. */
  function unlockProgressText() {
    const next = Object.keys(LEVEL_UNLOCKS).find((level) => LEVEL_UNLOCKS[level].after === state.difficulty);
    return next && !levelOpen(next) ? ` · 🔒 ${lockText(next, 'levelProgressHint')}` : '';
  }

  /** Counts a practice solve. Returns the level it just unlocked, if any. */
  function countLevelSolve() {
    const locked = Object.keys(LEVEL_UNLOCKS).filter((level) => !levelOpen(level));
    state.profile.settings.levelProgress = addLevelSolve(state.profile.settings.levelProgress, state.difficulty);
    return locked.find(levelOpen) || null;
  }

  function renderLevelLocks() {
    document.querySelectorAll('.difficulty-btn').forEach((btn) => {
      const level = btn.dataset.difficulty;
      const locked = !levelOpen(level);
      const icon = btn.querySelector('.difficulty-icon');
      if (!icon.dataset.icon) icon.dataset.icon = icon.textContent;
      icon.textContent = locked ? '🔒' : icon.dataset.icon;
      btn.classList.toggle('locked', locked);
      btn.setAttribute('aria-disabled', String(locked)); // still clickable, to say how to unlock it
      btn.querySelector('.difficulty-desc').textContent = locked ? lockText(level, 'levelLocked') : window.I18n.t(`${level}Desc`);
    });
    if (!levelOpen(state.difficulty)) selectDifficulty('easy');
  }

  function selectDifficulty(difficulty) {
    if (!levelOpen(difficulty)) {
      showToast(lockText(difficulty, 'levelLockedToast'));
      return;
    }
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
    state.dom.loadingText.textContent = window.I18n.t('loadingDaily');

    try {
      const language = window.I18n.getLanguage();
      const puzzle = await SupabaseClient.startDaily(language);

      setServerPuzzle('daily', puzzle, language);

      // Already finished with this account, but the local record is gone.
      if (puzzle.finished) {
        const dailyResult = recordDailyResult(puzzle.solved, puzzle.elapsed_ms);
        state.dom.loadingOverlay.hidden = true;
        showMenu();
        showDailyResult(dailyResult, 0);
        return;
      }

      updateStatsDisplay();
      startDailyRound(puzzle);
    } catch (err) {
      console.error('Daily challenge error:', err.message || err);
      showToast(window.I18n.t('dailyOffline'));
      state.dom.loadingOverlay.hidden = true;
      showMenu();
    }
  }

  function setServerPuzzle(mode, puzzle, language) {
    state.mode = mode;
    state.run.round = 1;
    state.run.streak = 0;
    state.run.isActive = true;
    state.run.dailyPuzzle = puzzle;
    state.run.dailyWord = puzzle.word;
    state.run.dailyDate = puzzle.date;
    state.run.dailyLang = language;
    state.run.wrongGuesses = [...puzzle.wrong];
    state.run.checking = false;
  }

  // ---- Daily Word Archive ----
  function formatPuzzleDate(date) {
    return new Date(`${date}T00:00:00Z`).toLocaleDateString(window.I18n.getLanguage(), {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
    });
  }

  let archiveRequest = 0;
  function openArchive() {
    if (state.dom.archiveModal.hidden) openModal('archiveModal');
    return loadArchive();
  }

  async function loadArchive() {
    const list = state.dom.archiveList;
    const language = window.I18n.getLanguage();
    const request = ++archiveRequest; // a slow earlier reply must not replace a newer list
    list.textContent = window.I18n.t('archiveLoading');
    try {
      const entries = await SupabaseClient.listArchive(language);
      if (request !== archiveRequest) return;
      list.textContent = entries.length ? '' : window.I18n.t('archiveEmpty');
      entries.forEach((entry) => list.appendChild(archiveRow(entry, language)));
    } catch (err) {
      if (request !== archiveRequest) return;
      if (err.message === 'The archive is locked') { // not bought (the server's answer)
        await account.refresh();
        if (request === archiveRequest) account.renderPaywall(list);
        return;
      }
      console.warn('Daily Word Archive failed to load:', err.message);
      list.textContent = window.I18n.t('dailyOffline');
    }
  }

  function archiveRow({ date, status, word }, language) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `archive-row ${status}`;
    row.disabled = status === 'solved' || status === 'missed';
    const action = status === 'playing' ? window.I18n.t('archiveResume') : window.I18n.t('play');
    const outcome = status === 'solved' ? `✅ ${word}` : status === 'missed' ? `❌ ${word}` : action;
    [[formatPuzzleDate(date), 'archive-date'], [outcome, 'archive-outcome']].forEach(([text, cls]) => {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      row.appendChild(span);
    });
    row.addEventListener('click', () => startArchivePuzzle(date, language));
    return row;
  }

  async function startArchivePuzzle(date, language) {
    closeModal('archiveModal');
    hideMenu();
    state.dom.loadingOverlay.hidden = false;
    state.dom.loadingText.textContent = window.I18n.t('archiveLoading');
    try {
      const puzzle = await SupabaseClient.startArchive(language, date);
      // Finished somewhere else since the list was drawn.
      if (puzzle.finished) {
        state.dom.loadingOverlay.hidden = true;
        showMenu();
        openArchive();
        return;
      }
      setServerPuzzle('archive', puzzle, language);
      updateStatsDisplay();
      startDailyRound(puzzle);
    } catch (err) {
      console.warn('Archived word failed to open:', err.message);
      showToast(window.I18n.t('dailyOffline'));
      state.dom.loadingOverlay.hidden = true;
      showMenu();
    }
  }

  /** Back to the list once the player has seen how the puzzle ended. */
  function returnToArchive(delay) {
    const puzzle = state.run.dailyPuzzle;
    setTimeout(() => {
      // Not if they have already gone home or started something else.
      const left = state.mode !== 'archive' || state.run.dailyPuzzle !== puzzle
        || !state.dom.gameMenu.classList.contains('hidden');
      if (left) return;
      state.dom.validityIndicator.style.display = 'none';
      showMenu();
      openArchive();
    }, delay);
  }

  function startDailyRound(puzzle) {
    showSubmitButton();
    resetRoundUi();
    // The browser only learns the length; placeholders stand in for the letters.
    state.run.currentWord = '?'.repeat(puzzle.length);
    state.run.currentNumbers = '';
    state.run.scrambledSequence = puzzle.sequence;
    state.run.attemptsThisRound = 0;
    // The server's clock runs from the first time today's puzzle was opened.
    state.run.roundStartTime = Date.now() - puzzle.elapsed_ms;

    const ambiguousMatches = checkForAmbiguity(state.run.scrambledSequence);
    state.run.roundIsAmbiguous = ambiguousMatches.length > 1;
    renderAmbiguity(ambiguousMatches);

    state.run.lang = state.run.dailyLang;
    state.dom.challengeNumbers.textContent = state.run.scrambledSequence;
    renderRoundHints();
    state.dom.currentRound.textContent = state.mode === 'archive' ? '📚' : '🎯';
    state.dom.streakValue.textContent = '—';

    createLetterBoxes(puzzle.length, 0, puzzle.sums);

    state.dom.resultText.textContent = promptText();
    state.dom.result.className = 'result empty';
    state.dom.validityIndicator.style.display = 'none';
    state.dom.hintBtn.disabled = true;
    state.dom.newGameBtn.hidden = false;
    state.dom.clearBtn.hidden = false;
    clearInput();
    state.dom.loadingOverlay.hidden = true;
  }

  /** The daily locks the hint button; give it back to the next round. */
  function resetRoundUi() {
    state.dom.hintBtn.disabled = false;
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
    state.dom.dailyBackBtn.addEventListener('click', () => {
      closeModal('dailyResultModal');
      showMenu();
    });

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

    state.dom.homeBtn.addEventListener('click', newGame);
    state.dom.rulesBtn.addEventListener('click', () => openModal('rulesModal'));
    state.dom.achievementsBtn.addEventListener('click', () => openModal('achievementsModal'));
    state.dom.storeBtn.addEventListener('click', () => openModal('storeModal'));
    [state.dom.accountBtn, state.dom.homeAccountBtn].forEach((button) => {
      button.addEventListener('click', () => (account.email() ? account.signOut() : account.signIn()));
    });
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
      if (enabled) {
        try {
          await cloud.sync();
          await Persistence.saveLocal(state.profile);
          showToast(window.I18n.t('cloudEnabled'));
        } catch (err) {
          console.error('Cloud sign-in failed:', err);
          state.dom.cloudSaveToggle.checked = false;
          state.profile.settings.cloudSaveEnabled = false;
          persistProfile();
          showToast(window.I18n.t('cloudFailed'));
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
    state.dom.deleteOnlineBtn.addEventListener('click', deleteOnlineData);
    state.dom.archiveBtn.addEventListener('click', openArchive);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.target.matches('button, .letter-box, .scribble-pad')) submitGuess();
    });

    // Everything is already saved locally. Writing it again on the way out would
    // let a tab that has fallen behind undo newer progress.
    window.addEventListener('beforeunload', () => { if (cloudTimer) uploadProfile(); });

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
    const loadingLabel = state.dom.loadingText.querySelector('[data-i18n]');
    if (loadingLabel) loadingLabel.textContent = window.I18n.t('loadingWords');
    state.dom.hintCost.textContent = String(CONFIG.hintCostShards);
    renderAlphabetGrid();
    wireEvents();

    const savedProfile = await Persistence.load();
    if (savedProfile) state.profile = withDefaults(savedProfile);
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY && e.newValue) adoptProfile(JSON.parse(e.newValue));
    });
    // A page brought back by the Back button missed whatever was saved meanwhile.
    window.addEventListener('pageshow', async (e) => {
      if (e.persisted) adoptProfile(await Persistence.load());
    });
    applySettingsToUi();
    updateShardsDisplay();
    updateStatsDisplay();
    // Before the first cloud sync, so it runs under the right account.
    const signIn = await account.completeFromUrl();
    if (state.profile.settings.cloudSaveEnabled) syncToCloud();

    let envAnalyticsEnabled = false;
    let version = '1.0.0 (web)';
    if (window.electronAPI) {
      const env = await window.electronAPI.getEnv();
      envAnalyticsEnabled = env.ANALYTICS_ENABLED;
      version = await window.electronAPI.getVersion();
    }
    ANALYTICS.configure({ enabled: envAnalyticsEnabled, debug: !envAnalyticsEnabled });
    state.dom.appVersionValue.textContent = version;
    state.dom.aboutVersionLabel.textContent = version;
    state.dom.footerVersion.textContent = `v${version.replace(/^v/, '')}`;

    await WORDSDB.init();

    state.dom.loadingOverlay.hidden = true;
    updateUILanguage();
    showMenu();
    renderLevelLocks();
    selectDifficulty(levelOpen('medium') ? 'medium' : 'easy');
    ANALYTICS.track('game_start', { version, wordCount: WORDSDB.wordCount() });
    // Signing in or out in another tab.
    window.addEventListener('storage', (e) => { if (e.key === 'supabase_session') account.refresh(); });
    account.welcome(signIn);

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
      if (loadingText) loadingText.textContent = window.I18n.t('loadFailed', { error: err.message });
    });
  });
})();
