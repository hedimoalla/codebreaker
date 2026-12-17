const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// The function is written for Supabase (Deno), so load its source as a module here.
const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'paddle-webhook', 'index.ts'), 'utf8');
const webhook = import(`data:text/javascript,${encodeURIComponent(source)}`);

const PRICE = 'pri_archive';
const USER = '11111111-2222-3333-4444-555555555555';
const env = { url: 'https://db.test', key: 'eyJkey', secret: 'whsec', priceId: PRICE };

function signed(event, { secret = env.secret, at = Date.now() } = {}) {
  const body = JSON.stringify(event);
  const ts = Math.floor(at / 1000);
  const h1 = crypto.createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex');
  return new Request('https://fn.test', { method: 'POST', body, headers: { 'Paddle-Signature': `ts=${ts};h1=${h1}` } });
}

const paid = (priceId = PRICE, userId = USER) => ({
  event_type: 'transaction.completed',
  data: { id: 'txn_1', custom_data: { user_id: userId }, items: [{ price: { id: priceId } }] }
});
const adjusted = (action, type = 'full', status = 'approved') => ({
  event_type: 'adjustment.updated',
  occurred_at: '2026-12-18T10:00:00Z',
  data: { action, type, status, transaction_id: 'txn_1' }
});

async function send(request, reply = new Response(null, { status: 201 })) {
  const { handle } = await webhook;
  const saved = [];
  const response = await handle(request, env, async (url, options) => {
    saved.push(JSON.parse(options.body));
    return reply;
  });
  return { status: response.status, saved };
}

test('a signed payment for the archive is recorded for the buyer', async () => {
  assert.deepStrictEqual(await send(signed(paid())), { status: 200, saved: [{ transaction_id: 'txn_1', user_id: USER }] });
});

test('nothing is recorded without a valid, fresh Paddle signature', async () => {
  const unsigned = new Request('https://fn.test', { method: 'POST', body: JSON.stringify(paid()) });
  for (const request of [unsigned, signed(paid(), { secret: 'wrong' }), signed(paid(), { at: Date.now() - 3600000 })]) {
    assert.deepStrictEqual(await send(request), { status: 401, saved: [] });
  }
});

test('other products and payments without a player are ignored', async () => {
  for (const event of [paid('pri_other'), paid(PRICE, 'not-an-id'), { event_type: 'customer.created', data: {} }]) {
    assert.deepStrictEqual(await send(signed(event)), { status: 200, saved: [] });
  }
});

test('an approved full refund or a chargeback removes access, and a reversal returns it', async () => {
  const gone = [{ transaction_id: 'txn_1', refunded_at: '2026-12-18T10:00:00Z' }];
  assert.deepStrictEqual((await send(signed(adjusted('refund')))).saved, gone);
  assert.deepStrictEqual((await send(signed(adjusted('chargeback', 'partial')))).saved, gone);
  assert.deepStrictEqual((await send(signed(adjusted('chargeback_reverse')))).saved, [{ transaction_id: 'txn_1', refunded_at: null }]);
  assert.deepStrictEqual((await send(signed(adjusted('refund', 'partial')))).saved, []);
  assert.deepStrictEqual((await send(signed(adjusted('refund', 'full', 'pending_approval')))).saved, []);
});

test('Paddle is asked to retry only when saving could still work', async () => {
  assert.strictEqual((await send(signed(paid()), new Response('database down', { status: 503 }))).status, 500);
  assert.strictEqual((await send(signed(paid()), new Response('{"code":"23503"}', { status: 409 }))).status, 200);
});
