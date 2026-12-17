const test = require('node:test');
const assert = require('node:assert');

const storage = new Map();
global.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k)
};

const taken = 'owner@example.com'; // an address that already has an account
let calls = [];
let linkUser = null;
let linkRefusal = null; // error code when the Google login can't join this account
const reply = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status });

global.fetch = async (url, options = {}) => {
  const { pathname, searchParams } = new URL(url);
  const body = options.body ? JSON.parse(options.body) : null;
  calls.push({ method: options.method || 'GET', pathname, body, redirect: searchParams.get('redirect_to'), auth: options.headers?.Authorization });
  if (pathname === '/auth/v1/token') {
    if (body.link_identity && linkRefusal) return reply(422, { error_code: linkRefusal, msg: 'taken' });
    const id = body.link_identity ? 'anon-1' : 'owner-1';
    return reply(200, { access_token: 'g-token', refresh_token: 'r3', expires_in: 3600, user: { id, email: 'g@example.com' } });
  }
  if (pathname === '/auth/v1/signup') {
    return reply(200, { access_token: 'anon-token', refresh_token: 'r1', expires_in: 3600, user: { id: 'anon-1' } });
  }
  if (pathname === '/auth/v1/user' && options.method === 'PUT') {
    return body.email === taken ? reply(422, { error_code: 'email_exists', msg: 'registered' }) : reply(200, { id: 'anon-1' });
  }
  if (pathname === '/auth/v1/user') return reply(200, linkUser);
  if (pathname === '/auth/v1/otp') return reply(200, {});
  throw new Error(`unexpected request ${pathname}`);
};

const Client = require('../src/supabase-client');

async function fresh() {
  await Client.signOutHere().catch(() => {});
  storage.clear();
  calls = [];
}

const link = '#access_token=new-token&refresh_token=r2&expires_in=3600&type=magiclink';
const sent = () => calls.map((c) => `${c.method} ${c.pathname}`);

test('a new address is added to the anonymous account, keeping its progress', async () => {
  await fresh();
  await Client.requestEmailSignIn(' New@Example.com ', 'https://game.test/', true);
  assert.deepStrictEqual(sent(), ['POST /auth/v1/signup', 'PUT /auth/v1/user']);
  assert.deepStrictEqual(calls[1].body, { email: 'new@example.com' });
  assert.strictEqual(calls[1].redirect, 'https://game.test/');
});

test('a known address gets a sign-in link instead, without creating an account', async () => {
  await fresh();
  await Client.requestEmailSignIn(taken, 'https://game.test/');
  assert.deepStrictEqual(sent(), ['POST /auth/v1/signup', 'PUT /auth/v1/user', 'POST /auth/v1/otp']);
  assert.deepStrictEqual(calls[2].body, { email: taken, create_user: false });
});

test('the emailed link signs in only the address this browser asked about', async () => {
  await fresh();
  await Client.requestEmailSignIn(taken, 'https://game.test/', true);
  linkUser = { id: 'owner-1', email: 'someone-else@example.com' };
  assert.deepStrictEqual(await Client.completeSignIn(link), { error: true });

  linkUser = { id: 'owner-1', email: taken };
  assert.deepStrictEqual(await Client.completeSignIn(link), { email: taken, buy: true });
  assert.strictEqual((await Client.getSession()).user.id, 'owner-1');
});

test('a link nobody asked for, or an expired one, changes nothing', async () => {
  await fresh();
  linkUser = { id: 'intruder', email: 'intruder@example.com' };
  assert.deepStrictEqual(await Client.completeSignIn(link), { error: true });
  assert.deepStrictEqual(await Client.completeSignIn('#error=access_denied&error_code=otp_expired'), { error: true });
  assert.strictEqual(await Client.getSession(), null);
});

test('Google is added to the anonymous account, keeping its progress', async () => {
  await fresh();
  linkRefusal = null;
  assert.deepStrictEqual(await Client.signInWithGoogle('id-token', 'raw-nonce'), { email: 'g@example.com' });
  assert.deepStrictEqual(sent(), ['POST /auth/v1/signup', 'POST /auth/v1/token']);
  assert.deepStrictEqual(calls[1].body, { provider: 'google', id_token: 'id-token', nonce: 'raw-nonce', link_identity: true });
  assert.strictEqual(calls[1].auth, 'Bearer anon-token');
  assert.strictEqual((await Client.getSession()).user.id, 'anon-1');
});

test('a Google login that already has an account signs in to it', async () => {
  for (const code of ['identity_already_exists', 'email_exists']) {
    await fresh();
    linkRefusal = code;
    await Client.signInWithGoogle('id-token', 'raw-nonce');
    assert.strictEqual(calls.at(-1).body.link_identity, undefined);
    assert.strictEqual(calls.at(-1).auth, undefined);
    assert.strictEqual((await Client.getSession()).user.id, 'owner-1');
  }
});

test('any other refusal from the server is reported, not worked around', async () => {
  await fresh();
  linkRefusal = 'manual_linking_disabled';
  await assert.rejects(Client.signInWithGoogle('id-token', 'raw-nonce'));
  assert.strictEqual(sent().filter((call) => call === 'POST /auth/v1/token').length, 1);
});
