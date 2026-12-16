/**
 * guard.js — best-effort deterrent against casual peeking with browser devtools.
 * Blocks the right-click menu and the inspect / view-source shortcuts, and:
 *
 * When docked developer tools are detected, the page content is detached from
 * the DOM (so the Elements panel has nothing to show) and a notice is displayed.
 * Closing devtools restores the exact same nodes, so game state and event
 * listeners are untouched.
 *
 * This is NOT real anti-cheat: the browser menu still opens devtools, pop-out
 * (undocked) devtools can't be detected from page size, and any determined
 * player can disable all of it. The daily word is protected by never being sent
 * to the browser (supabase/migrations/20261216000003_server_daily.sql).
 *
 * Disabled on localhost / file:// (development) and on touch devices. Force it
 * on for testing with `?guard=1` or localStorage['cb-guard'] = 'on'.
 */
(function () {
  const host = location.hostname;
  const isDev = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]', ''].includes(host);
  const forced = /[?&]guard=1\b/.test(location.search) || localStorage.getItem('cb-guard') === 'on';
  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if ((isDev && !forced) || isTouch) return;

  window.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => {
    const modified = (event.ctrlKey && event.shiftKey) || (event.metaKey && event.altKey);
    const inspect = modified && ['KeyI', 'KeyJ', 'KeyC'].includes(event.code);
    const viewSource = (event.ctrlKey && event.code === 'KeyU') || (event.metaKey && event.altKey && event.code === 'KeyU');
    if (event.code === 'F12' || inspect || viewSource) event.preventDefault();
  }, true);

  const SIZE_THRESHOLD = 200; // px of "chrome" beyond what toolbars normally take
  const baseDpr = window.devicePixelRatio;
  let hiddenNodes = null;
  let notice = null;

  function devtoolsLikelyOpen() {
    // A zoom change alters innerWidth/outerWidth ratios, so ignore it.
    if (window.devicePixelRatio !== baseDpr) return false;
    return (window.outerWidth - window.innerWidth > SIZE_THRESHOLD)
        || (window.outerHeight - window.innerHeight > SIZE_THRESHOLD);
  }

  function hidePage() {
    if (hiddenNodes) return;
    hiddenNodes = document.createDocumentFragment();
    Array.from(document.body.childNodes).forEach((node) => {
      if (node.nodeName !== 'SCRIPT') hiddenNodes.appendChild(node);
    });
    notice = document.createElement('div');
    notice.setAttribute('role', 'alert');
    notice.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;'
      + 'background:#090d15;color:#e8edf7;font:600 1rem system-ui,sans-serif;text-align:center;padding:24px;z-index:2147483647';
    notice.textContent = 'Developer tools detected — close them to keep playing.';
    document.body.appendChild(notice);
  }

  function showPage() {
    if (!hiddenNodes) return;
    if (notice) notice.remove();
    document.body.insertBefore(hiddenNodes, document.body.firstChild);
    hiddenNodes = null;
    notice = null;
  }

  let strikes = 0;
  function check() {
    // Two consecutive hits avoid flicker from transient resizes.
    if (devtoolsLikelyOpen()) {
      strikes += 1;
      if (strikes >= 2) hidePage();
    } else {
      strikes = 0;
      showPage();
    }
  }

  setInterval(check, 500);
  window.addEventListener('resize', check);
})();
