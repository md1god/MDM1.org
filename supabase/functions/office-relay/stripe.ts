const enc = new TextEncoder();

export function stripeEnv(name: string): string {
  return (Deno.env.get(name) || '').trim();
}

/**
 * Verify Stripe's signed payload with WebCrypto's HMAC verifier.
 * Reject malformed timestamps/signatures before doing any cryptographic work.
 */
export async function stripeSignatureValid(
  payload: string,
  header: string,
  secret: string,
  toleranceSeconds = 300,
): Promise<boolean> {
  if (
    !payload ||
    !header ||
    !secret ||
    !Number.isFinite(toleranceSeconds) ||
    toleranceSeconds < 0
  ) {
    return false;
  }

  const fields = header.split(',').map((part) => {
    const separator = part.indexOf('=');
    return separator < 0
      ? [part.trim(), '']
      : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
  });
  const timestampText = fields.find(([key]) => key === 't')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(timestampText)) return false;

  const timestamp = Number(timestampText);
  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(now - timestamp) > toleranceSeconds
  ) {
    return false;
  }

  const signatures = fields
    .filter(([key]) => key === 'v1')
    .map(([, value]) => value)
    .filter((value) => /^[0-9a-f]{64}$/i.test(value));
  if (signatures.length === 0) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signedPayload = enc.encode(`${timestampText}.${payload}`);

  for (const signature of signatures) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Number.parseInt(signature.slice(i * 2, i * 2 + 2), 16);
    }
    if (await crypto.subtle.verify('HMAC', key, bytes, signedPayload)) {
      return true;
    }
  }
  return false;
}

export async function stripeRequest(path: string, params: Record<string, string>): Promise<any> {
  const key = stripeEnv('STRIPE_SECRET_KEY');
  if (!key) throw new Error('Stripe is not configured on the server');
  const body = new URLSearchParams(params);
  const response = await fetch(`https://api.stripe.com/v1/${path.replace(/^\\//, '')}`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body
  });
  const text = await response.text();
  let data: any = {};
  try { data = JSON.parse(text); } catch (_) { /* handled below */ }
  if (!response.ok) throw new Error(String(data?.error?.message || text).slice(0, 300));
  return data;
}

export function checkoutParams(args: { priceId: string; successUrl: string; cancelUrl: string; userId: string; email: string; productId: string; orderId: string }): Record<string, string> {
  return {
    mode: 'payment', 'line_items[0][price]': args.priceId, 'line_items[0][quantity]': '1',
    success_url: args.successUrl, cancel_url: args.cancelUrl, customer_email: args.email,
    'metadata[user_id]': args.userId, 'metadata[product_id]': args.productId, 'metadata[order_id]': args.orderId,
    submit_type: 'pay', locale: 'auto'
  };
}
