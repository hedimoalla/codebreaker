#!/usr/bin/env node
/**
 * Compiles data/words-source.json into a real SQLite database file at
 * src/data/words.sqlite, queried at runtime by src/words-db.js (via sql.js,
 * a WASM SQLite build that runs identically in Electron, the browser, and
 * Capacitor's mobile WebView — no native module compilation required).
 *
 * Usage: node scripts/build-word-db.js
 * (also runs automatically via `npm run db:build` / after `npm install`)
 */
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

// words-source.json is gitignored — a developer's local/private/licensed word
// list (e.g. a real NASPA/OWL2023 export) that never gets committed. When
// absent, we fall back to the small list committed in words-fallback.json so
// the game still works right after a fresh `git clone && npm install`.
const PRIVATE_SOURCE_PATH = path.join(__dirname, '..', 'data', 'words-source.json');
const FALLBACK_SOURCE_PATH = path.join(__dirname, '..', 'data', 'words-fallback.json');
const FRENCH_SOURCE_PATH = path.join(__dirname, '..', 'data', 'words-french.json');
const LISTS_DIR = path.join(__dirname, '..', 'data', 'lists');
const OUT_DIR = path.join(__dirname, '..', 'src', 'data');
const OUT_PATH = path.join(OUT_DIR, 'words.sqlite');
const WASM_DIR = path.dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));

async function main() {
  const usingPrivateSource = fs.existsSync(PRIVATE_SOURCE_PATH);
  const englishSourcePath = usingPrivateSource ? PRIVATE_SOURCE_PATH : FALLBACK_SOURCE_PATH;
  console.log(`Using English word list: ${path.relative(process.cwd(), englishSourcePath)}${usingPrivateSource ? ' (local, gitignored)' : ' (committed fallback)'}`);

  const SQL = await initSqlJs({ locateFile: (file) => path.join(WASM_DIR, file) });
  const db = new SQL.Database();

  // `words` holds every valid guess; `common = 1` marks the curated subset that
  // puzzle answers are drawn from (and that the ambiguity check uses).
  db.run(`
    CREATE TABLE words (
      lang TEXT NOT NULL,
      word TEXT NOT NULL,
      length INTEGER NOT NULL,
      common INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (lang, word)
    ) WITHOUT ROWID;
    CREATE INDEX idx_words_common ON words(lang, length) WHERE common = 1;
  `);

  // INSERT OR IGNORE then UPDATE so a word listed as common anywhere stays common.
  const insert = db.prepare('INSERT OR IGNORE INTO words (lang, word, length, common) VALUES (?, ?, ?, ?)');
  const promote = db.prepare('UPDATE words SET common = 1 WHERE lang = ? AND word = ?');
  let total = 0;
  let rejected = 0;

  function add(lang, raw, common) {
    const word = String(raw).toUpperCase().trim();
    if (!/^[A-Z]{4,}$/.test(word)) { rejected += 1; return; }
    insert.run([lang, word, word.length, common ? 1 : 0]);
    if (common) promote.run([lang, word]);
    total += 1;
  }

  // data/lists/exclude.<lang>.txt also applies to the private list: excluded words
  // stay valid guesses but are never answers.
  function excluded(lang) {
    const file = path.join(LISTS_DIR, `exclude.${lang}.txt`);
    if (!fs.existsSync(file)) return new Set();
    return new Set(fs.readFileSync(file, 'utf-8').split(/\r?\n/).map((l) => l.trim().toUpperCase()).filter((l) => l && !l.startsWith('#')));
  }

  function addJson(lang, file, common) {
    const skip = excluded(lang);
    const source = JSON.parse(fs.readFileSync(file, 'utf-8'));
    Object.entries(source.words).forEach(([lengthKey, list]) => {
      list.forEach((raw) => {
        if (String(raw).length !== Number(lengthKey)) { rejected += 1; return; }
        add(lang, raw, common && !skip.has(String(raw).toUpperCase()));
      });
    });
  }

  function addList(lang, file, common) {
    fs.readFileSync(file, 'utf-8').split(/\r?\n/).forEach((line) => {
      const w = line.trim();
      if (w && !w.startsWith('#')) add(lang, w, common);
    });
  }

  const hasCurated = (lang) => fs.existsSync(path.join(LISTS_DIR, `${lang}.valid.txt`));

  ['en', 'fr'].forEach((lang) => {
    if (lang === 'en' && usingPrivateSource) {
      // A private licensed list wins for answers; curated valid words still accept guesses.
      addJson('en', englishSourcePath, true);
    }
    if (hasCurated(lang)) {
      console.log(`Using curated ${lang.toUpperCase()} lists from data/lists/`);
      addList(lang, path.join(LISTS_DIR, `${lang}.valid.txt`), false);
      addList(lang, path.join(LISTS_DIR, `${lang}.common.txt`), true);
    } else if (lang === 'en' && !usingPrivateSource) {
      addJson('en', FALLBACK_SOURCE_PATH, true);
    } else if (lang === 'fr' && fs.existsSync(FRENCH_SOURCE_PATH)) {
      addJson('fr', FRENCH_SOURCE_PATH, true);
    }
  });

  insert.free();
  promote.free();

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const bytes = db.export();
  fs.writeFileSync(OUT_PATH, Buffer.from(bytes));
  db.close();

  console.log(`Built ${OUT_PATH}`);
  console.log(`  ${total} words inserted${rejected ? `, ${rejected} rejected` : ''}`);
}

main().catch((err) => {
  console.error('Failed to build word database:', err);
  process.exit(1);
});
