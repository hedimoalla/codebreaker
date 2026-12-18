const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');

function loadTranslations() {
  const source = read('i18n.js').replace('window.I18n = new I18n();', 'window.translations = translations;');
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox);
  return sandbox.window.translations;
}

const { en, fr } = loadTranslations();

test('every English string has a French one, and the other way round', () => {
  assert.deepStrictEqual(Object.keys(en).filter((key) => !(key in fr)), []);
  assert.deepStrictEqual(Object.keys(fr).filter((key) => !(key in en)), []);
});

test('placeholders match between the two languages', () => {
  const slots = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
  assert.deepStrictEqual(Object.keys(en).filter((key) => slots(en[key]) !== slots(fr[key])), []);
});

test('every key used by the page and the game exists', () => {
  const page = [...read('index.html').matchAll(/data-i18n(?:-title|-label|-placeholder)?="(\w+)"/g)].map((m) => m[1]);
  const code = [...(read('game.js') + read('tutorial.js') + read('account.js')).matchAll(/\b(?:t|text|button)\('(\w+)'/g)].map((m) => m[1]);
  assert.ok(page.length > 50);
  assert.deepStrictEqual([...page, ...code].filter((key) => !(key in en)), []);
});

test('every achievement and store item has a name and a description', () => {
  const game = read('game.js');
  const ids = (pattern) => [...game.matchAll(pattern)].map((m) => m[1]);
  const keys = [
    ...ids(/\{ id: '(\w+)', icon:/g).flatMap((id) => [`ach_${id}_name`, `ach_${id}_desc`]),
    ...ids(/\{ id: '(\w+)', type:/g).flatMap((id) => [`item_${id}_name`, `item_${id}_desc`])
  ];
  assert.strictEqual(keys.length, (9 + 1) * 2);
  assert.deepStrictEqual(keys.filter((key) => !(key in en)), []);
});

test('the legal and credits pages say as much in French as in English', () => {
  ['privacy.html', 'credits.html', 'terms.html', 'refunds.html', 'pricing.html'].forEach((page) => {
    const [, en, fr] = read(page).split(/<div data-lang="(?:en|fr)"/);
    ['<h2>', '<p>', '<li>', '<a '].forEach((tag) => {
      assert.strictEqual(fr.split(tag).length, en.split(tag).length, `${page}: ${tag}`);
    });
  });
});
