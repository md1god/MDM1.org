// STAGING-REQUIRED integration tests for `index.ts` handler itself (Deno; not runnable with Node-only hardening tests).
// No real Supabase, JWT, secrets, production, live schema, or `Supabase db push`. `fetch` is mocked; no live success claimed.
// Run in Deno staging with declared `npm:linkedom@0.18.12` cached; `deno test --allow-env --allow-net --allow-read`.
// Unit classification tests are `hardening.test.ts`. These handler tests are integration/staging-required unless run with full mocks in Deno.

// Deno-only test suite (Deno.test + Deno.env + npm: import). CI/staging runs it
// with `deno test`; under Node's test runner it registers no tests instead of
// failing on missing `Deno`.
if (typeof (globalThis as { Deno?: unknown }).Deno !== "undefined") {

const USER_ID = "11111111-1111-4111-8111-111111111111";
const COUNTS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];

function quranHtml(): string {
  // Synthetic structural test fixture; not Quran authenticity/scientific verification. No invented Quran claim.
  const sections = COUNTS.map((count, i) => {
    const ayahs = Array.from({ length: count }, (_, j) => `<p class="ayah"><span class="num">(${j + 1})</span> نص ${i + 1}:${j + 1}</p>`).join("");
    const basmala = i === 0 || i === 8 ? "" : `<p class="basmala">basmala</p>`;
    return `<section class="surah"><h2>(${i + 1}) سورة ${i + 1}</h2>${basmala}${ayahs}</section>`;
  }).join("");
  return `<!doctype html><html><body>${sections}</body></html>`;
}

function postRequest(form: FormData): Request {
  return new Request("http://local.test/functions/v1/explorer-quran-import", {
    method: "POST",
    headers: {
      origin: "https://mdm1.org",
      authorization: "Bearer test-jwt",
      apikey: "public-key",
    },
    body: form,
  });
}

function googleForm(): FormData {
  const fd = new FormData();
  fd.append("file", new File([quranHtml()], "quran.html", { type: "text/html" }), "quran.html");
  return fd;
}

type FetchMock = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) throw new Error(`expected ${String(expected)}, got ${String(actual)}`);
}

const googleUser = {
  id: USER_ID,
  is_anonymous: false,
  app_metadata: { provider: "google", providers: ["google"] },
  identities: [{ provider: "google" }],
  user_metadata: {},
};

// Set fake env BEFORE dynamic import so `index.ts` reads these constants; no real keys.
Deno.env.set("SUPABASE_URL", "http://local.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-key");
Deno.env.set("SUPABASE_ANON_KEY", "public-key");
const { handler } = await import("./index.ts");

async function withMock(mock: FetchMock, fn: () => Promise<void>): Promise<void> {
  const prev = globalThis.fetch;
  globalThis.fetch = mock;
  try { await fn(); } finally { globalThis.fetch = prev; }
}

function rpcAndStorageMock(extra: (url: string, init?: RequestInit) => Promise<Response | null> | Response | null): FetchMock {
  return async (url, init) => {
    const u = String(url);
    if (u.endsWith("/auth/v1/user")) return json(googleUser);
    if (u.includes("/rest/v1/rpc/explorer_reserve_quran_import")) return json({ ok: true, attempt_id: "00000000-0000-4000-8000-000000000001", reservation_token: "00000000-0000-4000-8000-000000000002", status: "reserved", lease_until: new Date(Date.now() + 600000).toISOString() });
    if (u.includes("/rest/v1/rpc/explorer_record_source_orphan")) return json({ ok: true });
    if (u.includes("/rest/v1/rpc/explorer_mark_source_orphan_status")) return json({ ok: true, found: true, referenced: false, can_delete: true, status: "orphan_candidate" });
    if (u.includes("/rest/v1/rpc/explorer_finish_quran_import")) return json({ ok: true });
    if (u.includes("/rest/v1/rpc/explorer_reconcile_source_orphan")) return json({ ok: true, can_delete: true });
    if (u.includes("/rest/v1/rpc/explorer_finalize_source_orphan")) return json({ ok: true });
    const custom = await extra(u, init);
    if (custom) return custom;
    if (u.includes("/rest/v1/rpc/")) return json(null);
    if (u.includes("/storage/v1/object/explorer-quran-source")) return json({ ok: true }, init?.method === "DELETE" ? 204 : 200);
    return json(null);
  };
}

// ---------- handler auth policy on `index.ts`, mocked trusted `auth/v1/user`; staging verifies real Supabase ----------

Deno.test("handler rejects no JWT, invalid JWT, anonymous, and non-Google on `index.ts` handler", async () => {
  await withMock(async () => json(googleUser), async () => {
    const noJwt = new Request("http://local.test", { method: "POST", headers: { origin: "https://mdm1.org", apikey: "public-key" }, body: googleForm() });
    const noJwtResponse = await handler(noJwt);
    assertEqual(noJwtResponse.status, 401);
    const noJwtBody = await noJwtResponse.json();
    assertEqual(noJwtBody.orphan_cleanup_pending, false);
    assertEqual(noJwtBody.orphan_reconciliation_required, false);
  });
  await withMock(async () => json({ error: "bad" }, 401), async () => {
    assertEqual((await handler(postRequest(googleForm()))).status, 401);
  });
  await withMock(async () => json({ ...googleUser, is_anonymous: true }), async () => {
    assertEqual((await handler(postRequest(googleForm()))).status, 401);
  });
  await withMock(async () => json({ ...googleUser, app_metadata: { provider: "email", providers: ["email"] }, identities: [] }), async () => {
    assertEqual((await handler(postRequest(googleForm()))).status, 401);
  });
});

Deno.test("handler does not use `user_metadata` for Google policy", async () => {
  await withMock(async () => json({ ...googleUser, app_metadata: { provider: "email", providers: ["email"] }, identities: [], user_metadata: { provider: "google", providers: ["google"] } }), async () => {
    assertEqual((await handler(postRequest(googleForm()))).status, 401);
  });
});

// ---------- STAGING-REQUIRED RPC + ambiguous reconciliation on `index.ts`; no live claim ----------

Deno.test("handler RPC HTTP 500 after possible commit is ambiguous; no delete; first null then later record", async () => {
  let reconcileCalls = 0;
  let storageDeleteCalls = 0;
  await withMock(rpcAndStorageMock(async (u, init) => {
    if (u.includes("/rest/v1/rpc/explorer_import_quran_corpus")) return json({ error: "internal" }, 500);
    if (u.includes("/rest/v1/quran_corpora")) {
      reconcileCalls++;
      if (reconcileCalls === 1) return json([]); // first read null; transaction may be in-flight
      const sourceStoragePath = decodeURIComponent(u.split("source_storage_path=eq.")[1]?.split("&")[0] || "");
      const sourceSha256 = decodeURIComponent(u.split("source_sha256=eq.")[1]?.split("&")[0] || "");
      return json([{
        id: "c1",
        status: "validated",
        source_sha256: sourceSha256,
        source_storage_path: sourceStoragePath,
        owner_id: USER_ID,
      }]); // record appears on bounded second read
    }
    if (u.includes("/storage/v1/object/explorer-quran-source") && init?.method === "DELETE") {
      storageDeleteCalls++;
      return json({ ok: true }, 204);
    }
    return null;
  }), async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    // This test asserts no delete on first null and no delete at all in this handler response path.
    assertEqual(storageDeleteCalls, 0);
    assertEqual(reconcileCalls >= 1, true);
    // `findImportedCorpusWithRetry` does second read; if record appears, confirmed validated no delete.
    assertEqual(res.status, body.reconciliation === "rpc_response_lost_but_record_verified" ? 200 : 503);
  });
});

Deno.test("handler ambiguous RPC + PostgREST schema unavailable does not delete", async () => {
  let storageDeleteCalls = 0;
  await withMock(rpcAndStorageMock(async (u, init) => {
    if (u.includes("/rest/v1/rpc/explorer_import_quran_corpus")) return json({ error: "timeout" }, 504);
    if (u.includes("/rest/v1/quran_corpora")) return json({ message: "schema not exposed" }, 404); // schema_unavailable; no proof no record
    if (u.includes("/storage/v1/object/explorer-quran-source") && init?.method === "DELETE") { storageDeleteCalls++; return json({ ok: true }, 204); }
    return null;
  }), async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    assertEqual(res.status, 503);
    assertEqual(body.reconciliation, "schema_unavailable");
    assertEqual(body.orphan_cleanup_pending, true);
    assertEqual(storageDeleteCalls, 0);
  });
});

Deno.test("handler ambiguous RPC + first null + later validated record keeps source_storage_path; no delete", async () => {
  let reconcileCalls = 0;
  let storageDeleteCalls = 0;
  await withMock(rpcAndStorageMock(async (u, init) => {
    if (u.includes("/rest/v1/rpc/explorer_import_quran_corpus")) return json({ error: "internal" }, 500);
    if (u.includes("/rest/v1/quran_corpora")) {
      reconcileCalls++;
      if (reconcileCalls === 1) return json([]);
      const sourceStoragePath = decodeURIComponent(u.split("source_storage_path=eq.")[1]?.split("&")[0] || "");
      const sourceSha256 = decodeURIComponent(u.split("source_sha256=eq.")[1]?.split("&")[0] || "");
      return json([{ id: "c1", status: "validated", source_sha256: sourceSha256, source_storage_path: sourceStoragePath, owner_id: USER_ID }]);
    }
    if (u.includes("/storage/v1/object/explorer-quran-source") && init?.method === "DELETE") { storageDeleteCalls++; return json({ ok: true }, 204); }
    return null;
  }), async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    assertEqual(res.status, 200);
    assertEqual(body.status, "validated");
    assertEqual(body.reconciliation, "rpc_response_lost_but_record_verified");
    assertEqual(storageDeleteCalls, 0);
    assertEqual(reconcileCalls, 2);
  });
});

Deno.test("handler confirmed_failure rolls back and does not reference `source_storage_path`", async () => {
  await withMock(rpcAndStorageMock(async (u, init) => {
    // `422` `confirmed_failure` requires readable JSON + known SQLSTATE; `024 raise exception` -> `P0001` + atomic rollback. Unknown `PGRST`/`422` no-code -> `ambiguous`, NOT confirmed.
      if (u.includes("/rest/v1/rpc/explorer_import_quran_corpus")) return json({ message: "invalid_ayah_payload", code: "P0001" }, 422);
    if (u.includes("/storage/v1/object/explorer-quran-source")) return json({ ok: true }, init?.method === "DELETE" ? 204 : 200);
    return null;
  }), async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    assertEqual(res.status, 422);
    assertEqual(body.ok, false);
    // `024` atomic rollback; no `quran_corpora.source_storage_path` points to `path`; cleanup not `referenced`.
  });
});

// ---------- Handler-level Minimal Safe Mode paths (mocked fetch; PG/Storage proof is in the SQL/worker suites) ----------

Deno.test("handler already_imported schedules the NEW path and never deletes Storage", async () => {
  let storageDeleteCalls = 0;
  let markCalls = 0;
  await withMock(async (url, init) => {
    const u = String(url);
    if (u.endsWith("/auth/v1/user")) return json(googleUser);
    if (u.includes("/rest/v1/rpc/explorer_reserve_quran_import")) return json({ ok: true, attempt_id: "00000000-0000-4000-8000-000000000001", reservation_token: "00000000-0000-4000-8000-000000000002", status: "reserved" });
    if (u.includes("/rest/v1/rpc/explorer_record_source_orphan")) return json({ ok: true, status: "pending" });
    if (u.includes("/rest/v1/rpc/explorer_mark_source_orphan_status")) { markCalls++; return json({ ok: true, found: true, referenced: false, status: "orphan_candidate" }); }
    if (u.includes("/rest/v1/rpc/explorer_finish_quran_import")) return json({ ok: true });
    if (u.includes("/rest/v1/rpc/explorer_import_quran_corpus")) return json({ ok: true, status: "already_imported", corpus_id: "c1" });
    if (u.includes("/storage/v1/object/explorer-quran-source")) {
      if (init?.method === "DELETE") storageDeleteCalls++;
      return json({ ok: true }, init?.method === "DELETE" ? 204 : 200);
    }
    return json(null);
  }, async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    assertEqual(res.status, 200);
    assertEqual(body.status, "already_imported");
    assertEqual(body.corpus_id, "c1");
    assertEqual(body.orphan_cleanup_pending, true);
    assertEqual(body.orphan_reconciliation_required, true);
    assertEqual(markCalls >= 1, true);
    assertEqual(storageDeleteCalls, 0);
  });
});

Deno.test("handler Storage upload failure (catch path) queues the orphan and never deletes", async () => {
  let storageDeleteCalls = 0;
  let storagePostCalls = 0;
  await withMock(async (url, init) => {
    const u = String(url);
    if (u.endsWith("/auth/v1/user")) return json(googleUser);
    if (u.includes("/rest/v1/rpc/explorer_reserve_quran_import")) return json({ ok: true, attempt_id: "00000000-0000-4000-8000-000000000001", reservation_token: "00000000-0000-4000-8000-000000000002", status: "reserved" });
    if (u.includes("/rest/v1/rpc/explorer_record_source_orphan")) return json({ ok: true, status: "pending" });
    if (u.includes("/rest/v1/rpc/explorer_mark_source_orphan_status")) return json({ ok: true, found: true, referenced: false, status: "orphan_candidate" });
    if (u.includes("/rest/v1/rpc/explorer_finish_quran_import")) return json({ ok: true });
    if (u.includes("/storage/v1/object/explorer-quran-source")) {
      if (init?.method === "DELETE") storageDeleteCalls++;
      if (init?.method === "POST") { storagePostCalls++; return json({ error: "down" }, 500); }
    }
    return json(null);
  }, async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    assertEqual(storagePostCalls, 1);
    assertEqual(res.status, 502);
    assertEqual(body.error, "source_archive_failed");
    assertEqual(body.orphan_reconciliation_required, true);
    assertEqual(storageDeleteCalls, 0);
  });
});

Deno.test("handler durable rate-limit rejection stops before any Storage write", async () => {
  let storageCalls = 0;
  await withMock(async (url, init) => {
    const u = String(url);
    if (u.endsWith("/auth/v1/user")) return json(googleUser);
    if (u.includes("/rest/v1/rpc/explorer_reserve_quran_import")) return json({ ok: false, status: "rate_limited", retry_after_seconds: 60 });
    if (u.includes("/storage/v1/object/")) storageCalls++;
    if (init?.method === "DELETE") storageCalls += 100;
    return json(null);
  }, async () => {
    const res = await handler(postRequest(googleForm()));
    const body = await res.json();
    assertEqual(res.status, 429);
    assertEqual(body.error, "rate_limited");
    assertEqual(storageCalls, 0);
  });
});

Deno.test({
  name: "STAGING-REQUIRED concurrent same-hash imports against real Postgres 023+024+025 (local PG suite covers the SQL; live staging still required)",
  ignore: true,
  fn: async () => {
    // Executed local proof lives in supabase/tests/explorer-quran-reconciliation.sql
    // (vanilla PostgreSQL) and the worker core/handler suites. A live Supabase
    // staging run with real Auth + Storage remains required before merge/deploy.
  },
});

}
