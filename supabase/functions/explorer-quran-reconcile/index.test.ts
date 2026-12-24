// Deno handler tests for the separate reconciliation worker.
// Fetch is mocked; no live Supabase/Storage proof is claimed here.

// Deno-only test suite (Deno.test + Deno.env). CI/staging runs it with
// `deno test`; under Node's test runner it registers no tests instead of
// failing on missing `Deno`.
if (typeof (globalThis as { Deno?: unknown }).Deno !== "undefined") {

const ID = "00000000-0000-4000-8000-000000000001";
const TOKEN = "00000000-0000-4000-8000-000000000002";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const SHA = "a".repeat(64);
const PATH = `${USER_ID}/${SHA}/00000000-0000-4000-8000-000000000004.html`;

Deno.env.set("SUPABASE_URL", "http://local.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-key");
Deno.env.set("EXPLORER_RECONCILE_SECRET", "");

const { handler } = await import("./index.ts");

type FetchMock = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) throw new Error(`expected ${String(expected)}, got ${String(actual)}`);
}

async function withMock(mock: FetchMock, fn: () => Promise<void>): Promise<void> {
  const prev = globalThis.fetch;
  globalThis.fetch = mock;
  try { await fn(); } finally { globalThis.fetch = prev; }
}

function request(headers: Record<string, string> = {}, body = "{}"): Request {
  return new Request("http://local.test/functions/v1/explorer-quran-reconcile", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

Deno.test("worker rejects unauthenticated calls and non-POST methods", async () => {
  let rpcCalls = 0;
  await withMock(async () => { rpcCalls++; return json({}); }, async () => {
    assertEqual((await handler(request())).status, 401);
    assertEqual((await handler(new Request("http://local.test", { method: "GET" }))).status, 405);
    assertEqual(rpcCalls, 0);
  });
});

Deno.test("worker claims, deletes, verifies absence, and finalizes with proof", async () => {
  let finalizeBody: Record<string, unknown> | null = null;
  let deletes = 0;
  await withMock(async (url, init) => {
    const u = String(url);
    if (u.includes("/rest/v1/rpc/explorer_claim_source_orphan")) {
      return json([{
        id: ID,
        bucket: "explorer-quran-source",
        source_storage_path: PATH,
        source_sha256: SHA,
        status: "orphan_candidate",
        claim_token: TOKEN,
        claimed_at: new Date().toISOString(),
        lease_until: new Date(Date.now() + 300000).toISOString(),
      }]);
    }
    if (u.includes("/rest/v1/rpc/explorer_reconcile_source_orphan")) {
      return json({ ok: true, can_delete: true, status: "orphan_candidate" });
    }
    if (u.includes("/rest/v1/rpc/explorer_finalize_source_orphan")) {
      finalizeBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      return json({ ok: true, status: "deleted" });
    }
    if (u.includes("/storage/v1/object/explorer-quran-source")) {
      if (init?.method === "DELETE") { deletes++; return new Response(null, { status: 204 }); }
      if (init?.method === "HEAD") return new Response(null, { status: 404 });
    }
    return json({ error: "unexpected" }, 500);
  }, async () => {
    const res = await handler(request({ authorization: "Bearer service-key" }));
    const body = await res.json() as Record<string, unknown>;
    assertEqual(res.status, 200);
    assertEqual(body.claimed, 1);
    assertEqual(body.deleted, 1);
    assertEqual(deletes, 1);
    assertEqual(finalizeBody?.p_status, "deleted");
    assertEqual(finalizeBody?.p_storage_verified, true);
    assertEqual(finalizeBody?.p_storage_verified_method, "head_404");
    assertEqual(typeof finalizeBody?.p_storage_verified_at, "string");
  });
});

Deno.test("worker never finalizes deleted when absence verification fails", async () => {
  const finalizedStatuses: string[] = [];
  await withMock(async (url, init) => {
    const u = String(url);
    if (u.includes("/rest/v1/rpc/explorer_claim_source_orphan")) {
      return json([{
        id: ID,
        bucket: "explorer-quran-source",
        source_storage_path: PATH,
        claim_token: TOKEN,
        status: "orphan_candidate",
      }]);
    }
    if (u.includes("/rest/v1/rpc/explorer_reconcile_source_orphan")) {
      return json({ ok: true, can_delete: true, status: "orphan_candidate" });
    }
    if (u.includes("/rest/v1/rpc/explorer_finalize_source_orphan")) {
      const parsed = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      finalizedStatuses.push(String(parsed.p_status));
      return json({ ok: true, status: String(parsed.p_status) });
    }
    if (u.includes("/storage/v1/object/explorer-quran-source")) {
      if (init?.method === "DELETE") return new Response(null, { status: 404 });
      if (init?.method === "HEAD") return new Response(null, { status: 500 });
      if (init?.method === "POST") return new Response("down", { status: 503 });
    }
    return json({ error: "unexpected" }, 500);
  }, async () => {
    const res = await handler(request({ authorization: "Bearer service-key" }));
    const body = await res.json() as Record<string, unknown>;
    assertEqual(res.status, 200);
    assertEqual(body.deleted, 0);
    assertEqual(body.delete_failed, 1);
    assertEqual(finalizedStatuses.join(","), "delete_failed");
  });
});

}
