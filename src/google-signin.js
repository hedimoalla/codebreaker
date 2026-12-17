/**
 * google-signin.js — Google's own "Continue with Google" button. Google's script
 * is only loaded when the sign-in window opens. Because the button runs on our
 * page, Google's popup names this site rather than the database behind it.
 */
(function (root) {
  'use strict';

  // Public value, meant to be visible in the page. The same ID is set in Supabase.
  const CLIENT_ID = '761945458525-pnbsfvhc8deb7ftu1g4vkcgel3371ejr.apps.googleusercontent.com';
  const SCRIPT = 'https://accounts.google.com/gsi/client';
  let loading = null;
  let language = null; // the one Google's script was loaded in
  let handler = null;

  /** Google gets the hash of this and Supabase the original, so a stolen token can't be replayed. */
  async function makeNonce() {
    const raw = Array.from(root.crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    const digest = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return { raw, hashed: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') };
  }

  /** The button takes its language from the script, so switching language loads it again. */
  function load(locale) {
    if (loading && locale !== language) {
      loading = null;
      delete root.google;
      root.document.querySelector(`script[src^="${SCRIPT}"]`)?.remove();
    }
    language = locale;
    loading = loading || new Promise((resolve, reject) => {
      const script = root.document.createElement('script');
      script.src = `${SCRIPT}?hl=${locale}`;
      script.onload = async () => {
        const nonce = await makeNonce();
        root.google.accounts.id.initialize({
          client_id: CLIENT_ID,
          nonce: nonce.hashed,
          callback: (response) => handler?.(response.credential, nonce.raw)
        });
        resolve(root.google.accounts.id);
      };
      script.onerror = () => {
        loading = null; // let the next opening try again
        script.remove();
        reject(new Error('Google sign-in did not load'));
      };
      root.document.head.appendChild(script);
    });
    return loading;
  }

  /** Draws the button in `container`; `onToken(idToken, nonce)` runs once Google confirms. */
  async function render(container, { locale, onToken }) {
    const id = await load(locale);
    handler = onToken;
    id.renderButton(container, {
      type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', logo_alignment: 'center',
      width: Math.min(400, container.clientWidth || 320)
    });
  }

  root.GoogleSignIn = { render };
})(typeof window !== 'undefined' ? window : globalThis);
