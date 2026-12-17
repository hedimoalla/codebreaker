/** Shows one language on the privacy and credits pages, starting with the game's. */
(function () {
  'use strict';

  function show(lang) {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-lang]').forEach((el) => { el.hidden = el.dataset.lang !== lang; });
    document.querySelectorAll('[data-show-lang]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.showLang === lang));
    });
    document.title = `${document.querySelector(`[data-lang="${lang}"] h1`).textContent} — CodeBreaker`;
  }

  document.querySelectorAll('[data-show-lang]').forEach((button) => {
    button.addEventListener('click', () => show(button.dataset.showLang));
  });
  show(localStorage.getItem('language') === 'fr' ? 'fr' : 'en');
})();
