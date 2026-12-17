// Paddle calls this after a payment, refund or chargeback, and it records the
// result in the `purchases` table. It is the only thing that unlocks the archive.
//
// In the Supabase dashboard: "Verify JWT" must be OFF for this function (Paddle
// has no Supabase login; its signature is the check), and the secret
// PADDLE_WEBHOOK_SECRET must be set.

const ARCHIVE_PRICE_ID = 'pri_01ma0xxkqgq0ajwj029qy25vk7'; // sandbox; override with PADDLE_PRICE_ID
const TOLERANCE_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Paddle-Signature header is "ts=…;h1=…", an HMAC of "ts:body". */
export async function isSignedByPaddle(header, body, secret, now = Date.now()) {
  if (!header || !secret) return false;
  const parts = header.split(';').map((part) => part.split('='));
  const ts = parts.find(([key]) => key === 'ts')?.[1];
  if (!ts || !(Math.abs(now / 1000 - Number(ts)) <= TOLERANCE_SECONDS)) return false;

  const encode = (text) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [name, hex] of parts) {
    if (name !== 'h1' || !/^[0-9a-f]{64}$/i.test(hex || '')) continue;
    const signature = Uint8Array.from(hex.match(/../g), (byte) => parseInt(byte, 16));
    if (await crypto.subtle.verify('HMAC', key, signature, encode(`${ts}:${body}`))) return true;
  }
  return false;
}

/** The change to `purchases` that an event calls for, or null. */
export function rowFor(event, priceId) {
  const type = event?.event_type;
  const data = event?.data;

  if (type === 'transaction.completed') {
    if (!data.items?.some((item) => item.price?.id === priceId)) return null;
    const userId = data.custom_data?.user_id; // set by the game when it opens checkout
    return UUID.test(userId || '') ? { transaction_id: data.id, user_id: userId } : null;
  }

  if ((type === 'adjustment.created' || type === 'adjustment.updated') && data.status === 'approved') {
    // A partial refund leaves the player with the archive.
    if ((data.action === 'refund' && data.type === 'full') || data.action === 'chargeback') {
      return { transaction_id: data.transaction_id, refunded_at: event.occurred_at };
    }
    if (data.action === 'chargeback_reverse') return { transaction_id: data.transaction_id, refunded_at: null };
  }
  return null;
}

export async function handle(request, env, fetcher = fetch) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await request.text();
  if (!(await isSignedByPaddle(request.headers.get('Paddle-Signature'), body, env.secret))) {
    return new Response('Bad signature', { status: 401 });
  }
  const row = rowFor(JSON.parse(body), env.priceId);
  if (!row) return new Response('Ignored');

  const headers = {
    apikey: env.key,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal' // only the columns sent are changed
  };
  if (env.key.startsWith('eyJ')) headers.Authorization = `Bearer ${env.key}`;
  const reply = await fetcher(`${env.url}/rest/v1/purchases?on_conflict=transaction_id`, {
    method: 'POST', headers, body: JSON.stringify(row)
  });
  if (reply.ok) return new Response('Saved');

  const problem = await reply.text();
  // 23503: the player deleted their account after paying, so retrying can't help.
  if (problem.includes('23503')) return new Response('No such account');
  console.error('Could not save the purchase:', reply.status, problem);
  return new Response('Try again', { status: 500 }); // Paddle sends it again later
}

if (typeof Deno !== 'undefined') {
  Deno.serve((request) => handle(request, {
    url: Deno.env.get('SUPABASE_URL'),
    key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
      || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default,
    secret: Deno.env.get('PADDLE_WEBHOOK_SECRET'),
    priceId: Deno.env.get('PADDLE_PRICE_ID') || ARCHIVE_PRICE_ID
  }));
}
