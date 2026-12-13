/**
 * tutorial.js — the interactive "How to Play" walkthrough.
 *
 * Four short steps built around the word CAKE:
 *   1. tap letters to reveal their numbers
 *   2. shuffle the numbers and glue them into the puzzle string
 *   3. split the digit string back into letters
 *   4. tap tiles to reveal the running totals
 *
 * game.js opens the modal (automatically on a visitor's first visit only, and
 * whenever the "?" button is pressed) and calls Tutorial.reset() each time.
 */
(function () {
  const WORD = 'CAKE';
  const NUMBERS = [3, 1, 11, 5];
  const TOTALS = [3, 4, 15, 20];
  const GLUED_DIGITS = ['1', '1', '3', '1', '5']; // "11315": one shuffle of 11, 3, 1, 5
  const STEPS = 4;

  let step = 0;
  let splits = null; // splits[i] === true means "cut between digit i and i+1"
  let revealedTotals = null;
  let els = null;

  const t = (key) => (window.I18n ? window.I18n.t(key) : key);
  const $ = (id) => document.getElementById(id);
  const letterOf = (n) => String.fromCharCode(64 + n);

  function makeBtn(className, label, text) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    if (label) b.setAttribute('aria-label', label);
    if (text != null) b.textContent = text;
    return b;
  }

  // ---- Step 1: tap a letter to flip it to its number ----
  function renderLetters() {
    els.letters.textContent = '';
    WORD.split('').forEach((ch, i) => {
      const tile = makeBtn('tut-tile', `${ch} = ${NUMBERS[i]}`, ch);
      tile.addEventListener('click', () => {
        const flipped = tile.classList.toggle('flipped');
        tile.textContent = flipped ? String(NUMBERS[i]) : ch;
      });
      els.letters.appendChild(tile);
    });
  }

  // ---- Step 2: shuffle the numbers and glue them ----
  function shuffleNumbers() {
    const arr = [...NUMBERS];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function renderShuffle(order) {
    els.numbers.textContent = '';
    order.forEach((n) => {
      const chip = document.createElement('span');
      chip.className = 'tut-chip';
      chip.textContent = String(n);
      els.numbers.appendChild(chip);
    });
    els.glued.textContent = order.join('');
  }

  // ---- Step 3: cut the digit string into letters ----
  function currentChunks() {
    const chunks = [];
    let cur = GLUED_DIGITS[0];
    for (let i = 0; i < splits.length; i++) {
      if (splits[i]) { chunks.push(cur); cur = GLUED_DIGITS[i + 1]; } else { cur += GLUED_DIGITS[i + 1]; }
    }
    chunks.push(cur);
    return chunks;
  }

  function renderSplit(focusGap) {
    els.split.textContent = '';
    GLUED_DIGITS.forEach((d, i) => {
      const digit = document.createElement('span');
      digit.className = 'tut-digit';
      digit.textContent = d;
      els.split.appendChild(digit);
      if (i < splits.length) {
        const gap = makeBtn('tut-gap', `${d} | ${GLUED_DIGITS[i + 1]}`);
        gap.setAttribute('aria-pressed', String(splits[i]));
        gap.classList.toggle('cut', splits[i]);
        gap.addEventListener('click', () => { splits[i] = !splits[i]; renderSplit(i); });
        els.split.appendChild(gap);
      }
    });

    if (focusGap != null) {
      const again = els.split.querySelectorAll('.tut-gap')[focusGap];
      if (again) again.focus(); // keep the keyboard user's place after the re-render
    }

    const chunks = currentChunks();
    const valid = chunks.every((c) => Number(c) >= 1 && Number(c) <= 26);
    const letters = valid ? chunks.map((c) => letterOf(Number(c))) : null;
    const isWin = valid && chunks.join('-') === '11-3-1-5';

    els.reading.className = 'tut-reading' + (isWin ? ' win' : '');
    if (!valid) {
      els.reading.textContent = `${chunks.join(' · ')} — ?`;
    } else if (isWin) {
      els.reading.textContent = t('tutSplitWin');
    } else {
      els.reading.textContent = `${t('tutReadsAs')} ${chunks.join(' · ')} = ${letters.join(' ')}. ${t('tutTryAgain')}`;
    }
  }

  // ---- Step 4: reveal running totals ----
  function renderTotals() {
    els.totals.textContent = '';
    WORD.split('').forEach((ch, i) => {
      const wrap = document.createElement('div');
      wrap.className = 'tut-total-wrap';
      const tile = makeBtn('tut-tile', `${ch}: ${t('tutTotalsTap')}`, ch);
      const badge = document.createElement('span');
      badge.className = 'tut-badge';
      badge.textContent = revealedTotals[i] ? String(TOTALS[i]) : '?';
      badge.classList.toggle('shown', revealedTotals[i]);
      tile.addEventListener('click', () => {
        revealedTotals[i] = true;
        badge.textContent = String(TOTALS[i]);
        badge.classList.add('shown');
        tile.classList.add('flipped');
        if (revealedTotals.every(Boolean)) els.totalsNote.textContent = t('tutTotalsNote');
      });
      wrap.append(tile, badge);
      els.totals.appendChild(wrap);
    });
    els.totalsNote.textContent = revealedTotals.every(Boolean) ? t('tutTotalsNote') : t('tutTotalsTap');
  }

  // ---- Navigation ----
  function show(i) {
    step = Math.max(0, Math.min(STEPS - 1, i));
    document.querySelectorAll('#tutorial .tut-step').forEach((el) => {
      el.hidden = Number(el.dataset.step) !== step;
    });
    document.querySelectorAll('#tutorial .tut-dots li').forEach((li, idx) => {
      li.classList.toggle('on', idx === step);
      li.classList.toggle('done', idx < step);
    });
    els.count.textContent = `${step + 1} / ${STEPS}`;
    els.back.style.visibility = step === 0 ? 'hidden' : 'visible';
    const last = step === STEPS - 1;
    els.next.textContent = last ? t('tutDone') : t('tutNext');
    els.next.dataset.i18n = last ? 'tutDone' : 'tutNext';
    els.skip.hidden = last;
    if (step === 2) renderSplit();
    if (step === 3) renderTotals();
  }

  function close() {
    const closeBtn = document.querySelector('#rulesModal .modal-close');
    if (closeBtn) closeBtn.click();
  }

  function reset() {
    if (!els) return;
    splits = GLUED_DIGITS.slice(0, -1).map(() => true); // start fully cut: 1·1·3·1·5
    revealedTotals = [false, false, false, false];
    renderLetters();
    renderShuffle(NUMBERS);
    show(0);
  }

  function init() {
    if (!$('tutorial')) return;
    els = {
      letters: $('tutLetters'), numbers: $('tutNumbers'), glued: $('tutGlued'),
      split: $('tutSplit'), reading: $('tutReading'), totals: $('tutTotals'), totalsNote: $('tutTotalsNote'),
      count: $('tutCount'), back: $('tutBack'), next: $('tutNext'), skip: $('tutSkip')
    };
    $('tutShuffle').addEventListener('click', () => renderShuffle(shuffleNumbers()));
    els.back.addEventListener('click', () => show(step - 1));
    els.next.addEventListener('click', () => (step === STEPS - 1 ? close() : show(step + 1)));
    els.skip.addEventListener('click', close);
    reset();
  }

  window.Tutorial = { init, reset };
  document.addEventListener('DOMContentLoaded', init);
})();
