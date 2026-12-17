// Cloud save against an in-memory stand-in for the Supabase endpoints it uses.
const test = require('node:test');
const assert = require('node:assert');
const Client = require('../src/supabase-client.js');
const CloudSync = require('../src/cloud-sync.js');

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};

let rows, signups, log, down, expiresIn;
function reset() {
  store.clear();
  rows = new Map(); signups = 0; log = []; down = false; expiresIn = 3600;
}
const reply = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status });
const token = (id) => ({ access_token: `access-${id}`, refresh_token: `refresh-${id}`, expires_in: expiresIn, user: { id } });

globalThis.fetch = async (url, options = {}) => {
  const { pathname, search } = new URL(url);
  const method = options.method || 'GET';
  log.push(`${method} ${pathname}`);
  if (pathname === '/auth/v1/signup') return reply(200, token(`user${++signups}`));
  if (pathname === '/auth/v1/token') return reply(200, token(JSON.parse(options.body).refresh_token.replace('refresh-', '')));
  if (pathname === '/rest/v1/rpc/delete_my_data') {
    if (down) return reply(503, { message: 'unavailable' });
    rows.delete((options.headers.Authorization || '').replace('Bearer access-', ''));
    return new Response(null, { status: 204 });
  }
  if (pathname === '/rest/v1/profiles') {
    if (down) return reply(503, { message: 'unavailable' });
    const id = (options.headers.Authorization || '').replace('Bearer access-', '');
    if (!id) return reply(401, { message: 'not signed in' });
    if (method === 'GET') return reply(200, rows.has(id) ? [rows.get(id)] : []);
    const row = JSON.parse(options.body);
    const upsert = (options.headers.Prefer || '').includes('resolution=merge-duplicates');
    if (rows.has(row.id) && !upsert) return reply(409, { message: 'duplicate key' });
    rows.set(row.id, { ...rows.get(row.id), ...row });
    return reply(201, [rows.get(row.id)]);
  }
  throw new Error(`unexpected request ${pathname}${search}`);
};

const profile = (extra = {}) => ({
  shards: 50, correctGuesses: 0, totalAttempts: 0, bestRound: 0, bestStreak: 0, fastestSolveMs: null,
  solvedAmbiguousCount: 0, hasSeenRules: true, achievements: {}, purchases: {}, settings: {},
  dailyStreak: 0, dailyBestRound: 0, lastDailyPlayDate: null, ...extra
});
const syncFor = (local) => CloudSync.create({ client: Client, getProfile: () => local, onChange() {} });

// The client keeps its session in memory too, so each test starts signed out.
async function fresh() { await Client.signOut(); reset(); }

test('saves repeatedly under one anonymous account', async () => {
  await fresh();
  const local = profile({ achievements: { first_blood: true } });
  const cloud = syncFor(local);
  await cloud.sync();
  local.shards = 80;
  await cloud.sync();
  assert.strictEqual(signups, 1);
  assert.strictEqual(rows.get('user1').shards, 80);
  assert.deepStrictEqual(rows.get('user1').achievements, { first_blood: true });
});

test('restores from the cloud and keeps achievements from both sides', async () => {
  await fresh();
  await syncFor(profile({ totalAttempts: 40, shards: 10, bestStreak: 7, fastestSolveMs: 9000, achievements: { streak_5: true } })).sync();
  const local = profile({ totalAttempts: 1, shards: 60, fastestSolveMs: 4000, achievements: { first_blood: true } });
  await syncFor(local).sync(); // a later session on the same account
  assert.deepStrictEqual(local.achievements, { streak_5: true, first_blood: true });
  assert.strictEqual(local.bestStreak, 7);
  assert.strictEqual(local.fastestSolveMs, 4000);
  assert.strictEqual(local.shards, 10);
});

test('never uploads over a profile it could not download', async () => {
  await fresh();
  await syncFor(profile({ achievements: { streak_5: true } })).sync();
  down = true;
  const cloud = syncFor(profile());
  await assert.rejects(cloud.sync(), /unavailable/);
  assert.strictEqual(log.filter((l) => l === 'POST /rest/v1/profiles').length, 1);
  down = false;
  await cloud.sync();
  assert.deepStrictEqual(rows.get('user1').achievements, { streak_5: true });
});

test('a progress reset replaces the cloud copy', async () => {
  await fresh();
  await syncFor(profile({ bestStreak: 7, achievements: { streak_5: true } })).sync();
  const local = profile({ replaceCloud: true });
  await syncFor(local).sync();
  assert.deepStrictEqual(rows.get('user1').achievements, {});
  assert.strictEqual(rows.get('user1').best_streak, 0);
  assert.strictEqual(local.replaceCloud, undefined);
});

test('an expired login is renewed instead of creating a second account', async () => {
  await fresh();
  expiresIn = 0;
  const cloud = syncFor(profile());
  await cloud.sync();
  await cloud.sync();
  assert.strictEqual(signups, 1);
  assert.ok(log.includes('POST /auth/v1/token'));
});

test('deleting online data erases the row and forgets the login', async () => {
  await fresh();
  await syncFor(profile()).sync();
  down = true;
  await assert.rejects(Client.deleteMyData());
  assert.ok(await Client.getSession(), 'a failed delete keeps the login, so it can be retried');
  down = false;
  assert.strictEqual(await Client.deleteMyData(), true);
  assert.strictEqual(rows.size, 0);
  assert.strictEqual(await Client.getSession(), null);
  assert.strictEqual(await Client.deleteMyData(), false);
});

test('signing in to another account merges its cloud copy before uploading', async () => {
  await fresh();
  await syncFor(profile({ achievements: { streak_5: true } })).sync();
  const local = profile({ achievements: { first_blood: true } });
  let id = 'someone-new';
  const cloud = CloudSync.create({
    client: {
      ensureSession: async () => ({ user: { id } }),
      fetchProfile: async () => (id === 'user1' ? rows.get('user1') : null),
      upsertProfile: async () => {}
    },
    getProfile: () => local,
    onChange() {}
  });
  await cloud.sync();
  assert.deepStrictEqual(local.achievements, { first_blood: true });
  id = 'user1'; // signed in
  await cloud.sync();
  assert.deepStrictEqual(local.achievements, { streak_5: true, first_blood: true });
});
