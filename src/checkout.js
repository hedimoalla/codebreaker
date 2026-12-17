/**
 * checkout.js — opens Paddle's checkout over the game. Paddle.js is only loaded
 * when someone actually buys, so other players never contact Paddle.
 */
(function (root) {
  'use strict';

  // Public values, meant to be visible in the page. Going live: see the README.
  const CONFIG = {
    environment: 'sandbox',
    token: 'test_2aec1031ac77076de346dc346b6',
    priceId: 'pri_01ma0xxkqgq0ajwj029qy25vk7',
    price: '$4.99'
  };
  const SCRIPT = 'https://cdn.paddle.com/paddle/v2/paddle.js';
  let loading = null;
  let handlers = {};

  /** Sign-in links and checkout both need a normal web page, not a packaged app. */
  function onWeb() {
    return /^https?:$/.test(root.location.protocol) && !root.Capacitor?.isNativePlatform?.();
  }

  /** Test payments are free to make, so they are only offered on a developer's own computer. */
  function available() {
    return onWeb() && (CONFIG.environment !== 'sandbox'
      || ['localhost', '127.0.0.1', '[::1]'].includes(root.location.hostname));
  }

  function load() {
    loading = loading || new Promise((resolve, reject) => {
      const script = root.document.createElement('script');
      script.src = SCRIPT;
      script.onload = () => {
        if (CONFIG.environment === 'sandbox') root.Paddle.Environment.set('sandbox');
        root.Paddle.Initialize({ token: CONFIG.token, eventCallback: (event) => handlers[event.name]?.() });
        resolve(root.Paddle);
      };
      script.onerror = () => {
        loading = null; // let the next click try again
        script.remove();
        reject(new Error('Paddle.js did not load'));
      };
      root.document.head.appendChild(script);
    });
    return loading;
  }

  async function open({ userId, email, locale, theme, onCompleted, onClosed }) {
    const paddle = await load();
    handlers = { 'checkout.completed': onCompleted, 'checkout.closed': onClosed };
    paddle.Checkout.open({
      items: [{ priceId: CONFIG.priceId, quantity: 1 }],
      customer: { email },
      customData: { user_id: userId }, // how the webhook knows whom to unlock
      settings: { displayMode: 'overlay', locale, theme, allowLogout: false }
    });
  }

  root.Checkout = { price: CONFIG.price, onWeb, available, open };
})(typeof window !== 'undefined' ? window : globalThis);
