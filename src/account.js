/**
 * account.js — signing in with Google or an emailed link, buying the Daily Word Archive, and
 * showing what the player owns. The server decides who may open the archive;
 * nothing here grants access.
 */
(function (root) {
  'use strict';

  const POLL_MS = 4000;
  const UNLOCK_TRIES = 30;
  const UNLOCK_WAIT_MS = 2000;

  /**
   * @param client   SupabaseClient
   * @param checkout Checkout
   * @param google   GoogleSignIn
   * @param ui       the pieces of the page this module needs (see game.js)
   */
  function create({ client, checkout, google, ui }) {
    let email = null;
    let owns = false;
    let poll = null;

    const t = (key, vars) => root.I18n.t(key, vars);
    const el = (tag, props) => Object.assign(root.document.createElement(tag), props);
    const button = (key, onClick, className = 'menu-btn play-btn', vars) => {
      const node = el('button', { type: 'button', className, textContent: t(key, vars) });
      node.addEventListener('click', onClick);
      return node;
    };
    const text = (key, vars) => el('p', { textContent: t(key, vars) });

    async function refresh() {
      try {
        const user = await client.getUser();
        email = user?.email || null;
        owns = user ? await client.ownsArchive() : false;
      } catch (err) {
        console.warn('Could not check the account:', err.message); // offline: keep what we knew
      }
      ui.render();
    }

    // ---- Signing in ----
    function show(...nodes) {
      ui.accountBody.textContent = '';
      ui.accountBody.append(...nodes);
      ui.openAccount();
    }

    function stopPolling() {
      clearInterval(poll);
      poll = null;
    }

    function emailView(buy) {
      stopPolling();
      const input = el('input', { type: 'email', required: true, autocomplete: 'email', className: 'email-input' });
      input.setAttribute('aria-label', t('emailLabel'));
      input.placeholder = t('emailLabel');
      const send = el('button', { type: 'submit', className: 'menu-btn play-btn', textContent: t('sendLink') });
      const problem = el('p', { className: 'form-problem' });
      problem.setAttribute('role', 'alert');
      const form = el('form', { className: 'email-form' });
      form.append(input, send, problem);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const address = input.value.trim().toLowerCase();
        send.disabled = true;
        problem.textContent = '';
        try {
          await client.requestEmailSignIn(address, root.location.origin + root.location.pathname, buy);
          sentView(address, buy);
        } catch (err) {
          console.warn('Sign-in email failed:', err.message);
          send.disabled = false;
          const key = err.status === 429 ? 'emailWait'
            : err.code === 'email_address_not_authorized' ? 'emailNotAllowed' : 'signInFailed';
          problem.textContent = t(key);
        }
      });
      const slot = el('div', { className: 'google-slot' });
      show(text('signInIntro'), slot, Object.assign(text('orEmail'), { className: 'or-divider' }), form);
      googleButton(slot, buy, problem);
      input.focus();
    }

    async function googleButton(slot, buy, problem) {
      const failed = (err) => {
        console.warn('Google sign-in failed:', err.message);
        problem.textContent = t('googleFailed');
      };
      try {
        await google.render(slot, {
          locale: root.I18n.getLanguage(),
          onToken: async (idToken, nonce) => {
            problem.textContent = '';
            try {
              const result = await client.signInWithGoogle(idToken, nonce);
              await signedIn(result.email, buy);
            } catch (err) {
              failed(err);
            }
          }
        });
      } catch (err) {
        failed(err); // the email link still works
      }
    }

    function sentView(address, buy) {
      show(text('linkSent', { email: address }), text('linkSpam'), button('otherEmail', () => emailView(buy), 'link-btn'));
      stopPolling();
      // The link may be opened in another tab; this one notices and carries on.
      poll = setInterval(async () => {
        if (!ui.accountOpen()) return stopPolling();
        try {
          const user = await client.getUser();
          if (user?.email?.toLowerCase() === address) signedIn(user.email, buy);
        } catch (err) {
          console.warn('Still waiting for sign-in:', err.message);
        }
      }, POLL_MS);
    }

    async function signedIn(address, buy) {
      stopPolling();
      await refresh();
      ui.signedIn();
      ui.toast(t('signedInAs', { email: address }));
      if (buy && !owns && checkout.available()) {
        show(text('signedInAs', { email: address }), button('buyFor', startCheckout, undefined, { price: checkout.price }));
      } else {
        ui.closeAccount();
      }
    }

    /** Reads the tokens an emailed link leaves in the address bar, then removes them. */
    async function completeFromUrl() {
      const hash = root.location.hash;
      if (!/(access_token|error)=/.test(hash)) return null;
      root.history.replaceState(null, '', root.location.pathname + root.location.search);
      try {
        return await client.completeSignIn(hash);
      } catch (err) {
        console.warn('Sign-in link failed:', err.message);
        return { error: true };
      }
    }

    /** After the page has loaded from an emailed link. */
    async function welcome(result) {
      if (result?.error) ui.toast(t('linkInvalid'));
      else if (result) await signedIn(result.email, result.buy);
      else await refresh();
    }

    async function signOut() {
      await ui.beforeSignOut();
      await client.signOutHere();
      email = null;
      owns = false;
      ui.render();
      ui.toast(t('signedOut'));
    }

    // ---- Buying ----
    async function buy() {
      await refresh();
      if (owns) return ui.toast(t('alreadyOwned'));
      if (!checkout.available()) return ui.toast(t('buyOnWeb'));
      return email ? startCheckout() : emailView(true);
    }

    async function startCheckout() {
      const session = await client.getSession();
      if (!session || !email) return emailView(true);
      ui.closeModals(); // our dialogs would keep the keyboard from reaching Paddle's
      let paid = false;
      try {
        await checkout.open({
          userId: session.user.id,
          email,
          locale: root.I18n.getLanguage(),
          theme: root.I18n.getTheme(),
          onCompleted: () => { paid = true; waitForPurchase(); },
          onClosed: () => { if (paid) ui.openArchive(); }
        });
      } catch (err) {
        console.warn('Checkout failed to open:', err.message);
        ui.toast(t('checkoutFailed'));
      }
    }

    /** Paddle tells the server, not the page, so wait for the server to know. */
    async function waitForPurchase() {
      ui.toast(t('paymentReceived'));
      for (let i = 0; i < UNLOCK_TRIES; i++) {
        await new Promise((resolve) => setTimeout(resolve, UNLOCK_WAIT_MS));
        if (await client.ownsArchive()) {
          owns = true;
          ui.render();
          ui.unlocked();
          return ui.toast(t('archiveUnlocked'));
        }
      }
      return ui.toast(t('unlockSlow'));
    }

    /** Shown in the archive window instead of the list. */
    function renderPaywall(container) {
      container.textContent = '';
      const buyButton = checkout.available()
        ? button('buyFor', buy, undefined, { price: checkout.price })
        : Object.assign(button('comingSoon', () => {}), { disabled: true });
      container.append(text('archiveLocked', { price: checkout.price }), buyButton);
      if (checkout.onWeb()) {
        container.append(email
          ? text('signedInAs', { email })
          : button('haveBought', () => emailView(false), 'link-btn'));
      }
    }

    return {
      refresh,
      buy,
      signIn: () => emailView(false),
      signOut,
      completeFromUrl,
      welcome,
      renderPaywall,
      email: () => email,
      owns: () => owns
    };
  }

  root.Account = { create };
})(typeof window !== 'undefined' ? window : globalThis);
