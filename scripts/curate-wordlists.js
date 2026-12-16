#!/usr/bin/env node
/**
 * Builds the committed word lists in data/lists/ from raw public sources.
 *
 *   node scripts/curate-wordlists.js --src <dir> [--out data/lists]
 *
 * <dir> must contain (see data/lists/CREDITS.md for where each comes from):
 *   enable1.txt        ENABLE word list (public domain)         -> English "valid" words
 *   en_50k.txt         hermitdave/FrequencyWords, English        -> ranks English answers by commonness
 *   Lexique383.tsv     Lexique 3.83 (CC BY-SA 4.0)               -> French valid words + frequencies
 *   bad-en.txt         LDNOOBW English list                      -> excluded from answers
 *   bad-fr.txt         LDNOOBW French list                       -> excluded from answers
 *
 * Outputs (one UPPERCASE ASCII word per line):
 *   <lang>.valid.txt    every accepted guess, lengths 4-11 (big)
 *   <lang>.common.txt   words that may be chosen as puzzle answers, most common first
 *   <lang>.daily.txt    5-letter answers for the daily pool, most common first
 *
 * Hand edits belong in data/lists/exclude.<lang>.txt (one word per line, never
 * overwritten by this script); excluded words are dropped from common/daily.
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const argVal = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const SRC = argVal('--src');
const OUT = path.resolve(argVal('--out', path.join(__dirname, '..', 'data', 'lists')));
if (!SRC) { console.error('usage: node scripts/curate-wordlists.js --src <dir> [--out data/lists]'); process.exit(1); }

const MIN_LEN = 4;
const MAX_LEN = 11;
const DAILY_LEN = 5;
const DAILY_TARGET = Number(argVal('--daily', 2600)); // upper bound on the daily pool
const EN_MAX_RANK = Number(argVal('--en-max-rank', 30000)); // ignore the noisy tail of the subtitle frequency list

// Max puzzle answers kept per word length (most common first). Every level draws from
// these, so they stop well before the rare words at the tail of the frequency lists.
const COMMON_CAP = {
  en: { 4: 800, 5: 1100, 6: 1200, 7: 1200, 8: 1000, 9: 900, 10: 600, 11: 400 },
  fr: { 4: 500, 5: 900, 6: 1200, 7: 1300, 8: 1200, 9: 900, 10: 600, 11: 400 }
};

const read = (name) => fs.readFileSync(path.join(SRC, name), 'utf8');
const lines = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

function fold(raw) {
  // Strip accents/ligatures so FR words fit the A=1..Z=26 cipher (é -> E, œ -> OE, ç -> C).
  return String(raw)
    .replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase();
}
const isWord = (w) => /^[A-Z]+$/.test(w) && w.length >= MIN_LEN && w.length <= MAX_LEN;

function loadExclusions(lang, badFile) {
  const set = new Set();
  // Single words only: splitting phrases apart would ban innocent words (PLAY, DREAM, FILLE).
  lines(read(badFile)).forEach((l) => { const w = fold(l); if (/^[A-Z]+$/.test(w)) set.add(w); });
  const manual = path.join(OUT, `exclude.${lang}.txt`);
  if (fs.existsSync(manual)) {
    lines(fs.readFileSync(manual, 'utf8')).filter((l) => !l.startsWith('#')).forEach((l) => set.add(fold(l)));
  }
  return set;
}

function writeList(name, words) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), words.join('\n') + '\n');
  console.log(`  ${name.padEnd(18)} ${String(words.length).padStart(7)} words`);
}

function takeTopPerLength(ranked, lang) {
  const kept = [];
  const counts = {};
  ranked.forEach((w) => {
    const cap = COMMON_CAP[lang][w.length] || 0;
    counts[w.length] = counts[w.length] || 0;
    if (counts[w.length] < cap) { counts[w.length] += 1; kept.push(w); }
  });
  return { kept, counts };
}

// ---------------------------------------------------------------- English
function curateEnglish() {
  console.log('English');
  const valid = new Set(lines(read('enable1.txt')).map((w) => w.toUpperCase()).filter(isWord));
  const allEnable = new Set(lines(read('enable1.txt')).map((w) => w.toUpperCase()));
  const bad = loadExclusions('en', 'bad-en.txt');

  // Rank by frequency; keep only words ENABLE knows (drops names, slang, typos, subtitle noise).
  const ranked = [];
  const seen = new Set();
  lines(read('en_50k.txt')).slice(0, EN_MAX_RANK).forEach((line) => {
    const word = line.split(/\s+/)[0].toUpperCase();
    if (!isWord(word) || !valid.has(word) || seen.has(word)) return;
    seen.add(word);
    ranked.push(word);
  });

  const has = (w) => allEnable.has(w);
  function isInflection(w) {
    const n = w.length;
    if (w.endsWith('IES') && has(w.slice(0, -3) + 'Y')) return true;                       // CITIES
    if (w.endsWith('ES') && !w.endsWith('SES') && w.slice(0, -2).length >= 3 && has(w.slice(0, -2))) return true; // BOXES
    if (w.endsWith('S') && !/(SS|US|IS)$/.test(w) && w.slice(0, -1).length >= 3 && has(w.slice(0, -1))) return true; // CATS
    if (w.endsWith('ING') && n >= 6) {                                                       // WALKING, MAKING, RUNNING
      const stem = w.slice(0, -3);
      if (has(stem) || has(stem + 'E') || (stem.length > 3 && stem.at(-1) === stem.at(-2) && has(stem.slice(0, -1)))) return true;
    }
    if (w.endsWith('ED') && n >= 5) {                                                        // WALKED, LIKED, STOPPED
      const stem = w.slice(0, -2);
      if (has(stem) || (w.slice(0, -1).length >= 4 && has(w.slice(0, -1))) ||
          (stem.length > 3 && stem.at(-1) === stem.at(-2) && has(stem.slice(0, -1)))) return true;
    }
    return false;
  }

  const answers = ranked.filter((w) => !bad.has(w) && !isInflection(w));
  const { kept, counts } = takeTopPerLength(answers, 'en');
  const daily = kept.filter((w) => w.length === DAILY_LEN).slice(0, DAILY_TARGET);

  writeList('en.valid.txt', [...valid].sort());
  writeList('en.common.txt', kept);
  writeList('en.daily.txt', daily);
  console.log('  common by length:', JSON.stringify(counts));
}

// ---------------------------------------------------------------- French
function curateFrench() {
  console.log('French');
  const rows = lines(read('Lexique383.tsv'));
  const header = rows.shift().split('\t');
  const col = (name) => header.indexOf(name);
  const C = { ortho: col('ortho'), lemme: col('lemme'), cgram: col('cgram'), islem: col('islem'),
    lemFilms: col('freqlemfilms2'), lemLivres: col('freqlemlivres') };

  const valid = new Set();
  const score = new Map(); // folded lemma form -> { films, books } per-million frequencies
  const GOOD_COMMON = new Set(['NOM', 'ADJ', 'VER', 'ADV']);

  rows.forEach((line) => {
    const f = line.split('\t');
    const ortho = f[C.ortho];
    if (!ortho || /[^A-Za-zÀ-ÿœŒæÆ]/.test(ortho)) return; // skip hyphens, apostrophes, spaces
    const word = fold(ortho);
    if (!isWord(word)) return;
    if (f[C.cgram] !== 'ONO') valid.add(word);
    if (f[C.islem] === '1' && GOOD_COMMON.has(f[C.cgram])) {
      const prev = score.get(word) || { films: 0, books: 0 };
      score.set(word, {
        films: Math.max(prev.films, parseFloat(f[C.lemFilms]) || 0),
        books: Math.max(prev.books, parseFloat(f[C.lemLivres]) || 0)
      });
    }
  });

  const bad = loadExclusions('fr', 'bad-fr.txt');
  // Common = attested in BOTH corpora (films and books) — that drops names and slang that
  // only occur in one — or very frequent in either one.
  const ranked = [...score.entries()]
    .filter(([w, s]) => !bad.has(w) && ((s.films >= 0.1 && s.books >= 0.1) || s.films >= 2 || s.books >= 2))
    .sort((a, b) => (b[1].films + b[1].books) - (a[1].films + a[1].books))
    .map(([w]) => w);
  const { kept, counts } = takeTopPerLength(ranked, 'fr');
  const daily = kept.filter((w) => w.length === DAILY_LEN).slice(0, DAILY_TARGET);

  writeList('fr.valid.txt', [...valid].sort());
  writeList('fr.common.txt', kept);
  writeList('fr.daily.txt', daily);
  console.log('  common by length:', JSON.stringify(counts));
}

fs.mkdirSync(OUT, { recursive: true });
curateEnglish();
curateFrench();
