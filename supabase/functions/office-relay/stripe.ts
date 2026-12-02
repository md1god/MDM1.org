const enc = new TextEncoder();

export function stripeEnv(name: string): string {
  return (Deno.env.get(name) || '').trim();
}

export async function stripeSignatureValid(payload: string, header: string, secret: string, toleranceSeconds = 300): Promise<boolean> {
  if (!payload || !header || !secret) return false;
  const parts = header.split(',').map((v) => v.split('='));
  const timestamp = Number(parts.find(([k]) => k === 't')?.[1] || 0);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v || '');
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds || !signatures.length) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const expected = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${payload}`));
  const hex = Array.from(new Uint8Array(expected)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return signatures.some((candidate) => candidate.length === hex.length && candidate.split('').every((c, i) => c === hex[i]));
}

export async function stripeRequest(path: string, params: Record<string, string>): Promise<any> {
  const key = stripeEnv('STRIPE_SECRET_KEY');
  if (!key) throw new Error('Stripe is not configured on the server');
  const body = new URLSearchParams(params);
  const response = await fetch(`https://api.stripe.com/v1/${path.replace(/^\//, '')}`, {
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
