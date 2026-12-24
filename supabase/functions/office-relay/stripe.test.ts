import { stripeSignatureValid } from "./stripe.ts";

// Deno-only test suite (Deno.test). CI runs it with `deno test`; under Node's
// test runner it registers no tests instead of failing on missing `Deno`.
if (typeof (globalThis as { Deno?: unknown }).Deno !== "undefined") {

const encoder = new TextEncoder();
const secret = "whsec_test_only_for_unit_tests";

function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

async function signature(payload: string, timestamp: number, key = secret): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    encoder.encode(`${timestamp}.${payload}`),
  );
  return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.test("accepts a valid Stripe v1 signature", async () => {
  const payload = JSON.stringify({ id: "evt_test", type: "checkout.session.completed" });
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = await signature(payload, timestamp);
  assertEquals(await stripeSignatureValid(payload, `t=${timestamp},v1=${digest}`, secret), true);
});

Deno.test("accepts any valid v1 signature during secret rotation", async () => {
  const payload = '{"id":"evt_rotation"}';
  const timestamp = Math.floor(Date.now() / 1000);
  const valid = await signature(payload, timestamp);
  assertEquals(
    await stripeSignatureValid(payload, `t=${timestamp},v1=${"0".repeat(64)},v1=${valid}`, secret),
    true,
  );
});

Deno.test("rejects a modified payload and a wrong secret", async () => {
  const payload = '{"id":"evt_original"}';
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = await signature(payload, timestamp);
  assertEquals(await stripeSignatureValid('{"id":"evt_modified"}', `t=${timestamp},v1=${digest}`, secret), false);
  assertEquals(await stripeSignatureValid(payload, `t=${timestamp},v1=${digest}`, "wrong-secret"), false);
});

Deno.test("rejects expired, malformed, missing, and non-hex signatures", async () => {
  const payload = '{"id":"evt_invalid"}';
  const now = Math.floor(Date.now() / 1000);
  const expired = await signature(payload, now - 301);
  assertEquals(await stripeSignatureValid(payload, `t=${now - 301},v1=${expired}`, secret), false);
  assertEquals(await stripeSignatureValid(payload, `t=${now}.5,v1=${"a".repeat(64)}`, secret), false);
  assertEquals(await stripeSignatureValid(payload, `t=${now}`, secret), false);
  assertEquals(await stripeSignatureValid(payload, `t=${now},v1=${"z".repeat(64)}`, secret), false);
});

Deno.test("rejects invalid tolerance settings", async () => {
  const payload = '{"id":"evt_tolerance"}';
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = await signature(payload, timestamp);
  assertEquals(await stripeSignatureValid(payload, `t=${timestamp},v1=${digest}`, secret, -1), false);
  assertEquals(await stripeSignatureValid(payload, `t=${timestamp},v1=${digest}`, secret, Number.NaN), false);
});

}
