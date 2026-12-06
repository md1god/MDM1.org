import test from "node:test";
import assert from "node:assert/strict";
import {
  processClaimedOrphan,
  processClaimedOrphans,
  verifyStorageObjectAbsent,
  type ClaimedOrphan,
  type FinalizeArgs,
} from "./core.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const TOKEN = "00000000-0000-4000-8000-000000000002";
const TOKEN2 = "00000000-0000-4000-8000-000000000003";
const PATH = "11111111-1111-4111-8111-111111111111/" + "a".repeat(64) + "/00000000-0000-4000-8000-000000000004.html";

function orphan(token = TOKEN): ClaimedOrphan {
  return {
    id: ID,
    bucket: "explorer-quran-source",
    source_storage_path: PATH,
    claim_token: token,
    status: "orphan_candidate",
    claimed_at: "2026-01-01T00:00:00.000Z",
    lease_until: "2026-01-01T00:05:00.000Z",
  };
}

test("referenced orphan is never deleted and claim is finalized as referenced", async () => {
  let deletes = 0;
  const finals: FinalizeArgs[] = [];
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: false, status: "referenced" }),
    deleteObject: async () => { deletes++; return { ok: true, status: 204 }; },
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async (args) => { finals.push(args); return { ok: true, status: args.status }; },
  });
  assert.equal(out.outcome, "referenced");
  assert.equal(deletes, 0);
  assert.equal(finals[0].status, "referenced");
});

test("waiting orphan is not deleted and its safety delay is not shortened", async () => {
  let deletes = 0;
  let finals = 0;
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: false, status: "waiting" }),
    deleteObject: async () => { deletes++; return { ok: true, status: 204 }; },
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async () => { finals++; return { ok: true }; },
  });
  assert.equal(out.outcome, "waiting");
  assert.equal(deletes, 0);
  assert.equal(finals, 0);
});

test("in-flight import blocks deletion", async () => {
  let deletes = 0;
  const finals: FinalizeArgs[] = [];
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: false, status: "in_flight" }),
    deleteObject: async () => { deletes++; return { ok: true, status: 204 }; },
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async (args) => { finals.push(args); return { ok: true, status: args.status }; },
  });
  assert.equal(out.outcome, "in_flight");
  assert.equal(deletes, 0);
  assert.equal(finals[0].status, "pending");
});

test("deleted is finalized only after DELETE plus independent absence verification", async () => {
  const finals: FinalizeArgs[] = [];
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: true, status: "orphan_candidate" }),
    deleteObject: async () => ({ ok: true, status: 204 }),
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async (args) => { finals.push(args); return { ok: true, status: "deleted" }; },
    now: () => new Date("2026-01-01T00:01:00.000Z"),
  });
  assert.equal(out.outcome, "deleted");
  assert.equal(out.verificationMethod, "head_404");
  assert.equal(finals[0].status, "deleted");
  assert.equal(finals[0].storageVerified, true);
  assert.equal(finals[0].storageVerifiedAt, "2026-01-01T00:01:00.000Z");
  assert.equal(finals[0].storageVerifiedMethod, "head_404");
});

test("DELETE 404 without verified absence becomes delete_failed, never deleted", async () => {
  const finals: FinalizeArgs[] = [];
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: true, status: "orphan_candidate" }),
    deleteObject: async () => ({ ok: false, status: 404 }),
    verifyAbsent: async () => ({ verifiedAbsent: false, status: 503 }),
    finalize: async (args) => { finals.push(args); return { ok: true, status: args.status }; },
    deleteAttempts: 2,
  });
  assert.equal(out.outcome, "delete_failed");
  assert.equal(finals[0].status, "delete_failed");
  assert.equal(finals[0].storageVerified, undefined);
});

test("transient DELETE failure recovers on bounded retry before verification", async () => {
  let deletes = 0;
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: true, status: "pending" }),
    deleteObject: async () => { deletes++; return deletes === 1 ? { ok: false, status: 500 } : { ok: true, status: 204 }; },
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "list_absent", status: 200 }),
    finalize: async (args) => ({ ok: true, status: args.status }),
  });
  assert.equal(out.outcome, "deleted");
  assert.equal(deletes, 2);
  assert.equal(out.verificationMethod, "list_absent");
});

test("crash after DELETE before finalize recovers after reclaim with a new fencing token", async () => {
  let finalizeDeletedCalls = 0;
  const first = await processClaimedOrphan(orphan(TOKEN), {
    reconcile: async () => ({ ok: true, can_delete: true, status: "orphan_candidate" }),
    deleteObject: async () => ({ ok: true, status: 204 }),
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async () => { finalizeDeletedCalls++; throw new Error("worker died"); },
  });
  assert.equal(first.outcome, "finalize_failed");
  assert.equal(finalizeDeletedCalls, 1);

  // Lease expiry + reclaim: same object now deletes as 404, is re-verified,
  // and only the new claim holder may finalize `deleted`.
  const finals: FinalizeArgs[] = [];
  const second = await processClaimedOrphan(orphan(TOKEN2), {
    reconcile: async () => ({ ok: true, can_delete: true, status: "orphan_candidate" }),
    deleteObject: async () => ({ ok: false, status: 404 }),
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async (args) => { finals.push(args); return { ok: true, status: "deleted" }; },
  });
  assert.equal(second.outcome, "deleted");
  assert.equal(finals[0].claimToken, TOKEN2);
});

test("old claim holder cannot finalize after fencing is lost", async () => {
  const out = await processClaimedOrphan(orphan(), {
    reconcile: async () => ({ ok: true, can_delete: true, status: "orphan_candidate" }),
    deleteObject: async () => ({ ok: true, status: 204 }),
    verifyAbsent: async () => ({ verifiedAbsent: true, method: "head_404", status: 404 }),
    finalize: async () => ({ ok: false, status: "claim_mismatch" }),
  });
  assert.equal(out.outcome, "finalize_failed");
  assert.equal(out.status, "claim_mismatch");
});

test("batch processing returns counts without throwing", async () => {
  const result = await processClaimedOrphans([orphan()], {
    reconcile: async () => ({ ok: true, can_delete: false, status: "waiting" }),
    deleteObject: async () => ({ ok: true, status: 204 }),
    verifyAbsent: async () => ({ verifiedAbsent: false, status: 500 }),
    finalize: async () => ({ ok: true }),
  });
  assert.equal(result.outcomes.length, 1);
  assert.equal(result.summary.waiting, 1);
  assert.equal(result.summary.deleted, 0);
});

test("Storage absence: HEAD 404 verifies; HEAD 200 means still present", async () => {
  const absent = await verifyStorageObjectAbsent(
    async () => new Response(null, { status: 404 }),
    "http://local.test",
    "service-key",
    "explorer-quran-source",
    PATH,
  );
  assert.equal(absent.verifiedAbsent, true);
  assert.equal(absent.method, "head_404");

  const present = await verifyStorageObjectAbsent(
    async () => new Response(null, { status: 200 }),
    "http://local.test",
    "service-key",
    "explorer-quran-source",
    PATH,
  );
  assert.equal(present.verifiedAbsent, false);
});

test("Storage absence: inconclusive HEAD falls back to list; exact match means present", async () => {
  const name = PATH.split("/").pop() as string;
  const absent = await verifyStorageObjectAbsent(
    async (url, init) => {
      if (init?.method === "HEAD") return new Response(null, { status: 501 });
      assert.ok(String(url).includes("/storage/v1/object/list/explorer-quran-source"));
      return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } });
    },
    "http://local.test",
    "service-key",
    "explorer-quran-source",
    PATH,
  );
  assert.equal(absent.verifiedAbsent, true);
  assert.equal(absent.method, "list_absent");

  const present = await verifyStorageObjectAbsent(
    async (_url, init) => {
      if (init?.method === "HEAD") return new Response(null, { status: 500 });
      return new Response(JSON.stringify([{ name, id: PATH }]), { status: 200, headers: { "content-type": "application/json" } });
    },
    "http://local.test",
    "service-key",
    "explorer-quran-source",
    PATH,
  );
  assert.equal(present.verifiedAbsent, false);
});

test("Storage absence: list errors and invalid bodies are never verified", async () => {
  const listError = await verifyStorageObjectAbsent(
    async (_url, init) => (init?.method === "HEAD" ? new Response(null, { status: 500 }) : new Response("err", { status: 503 })),
    "http://local.test",
    "service-key",
    "explorer-quran-source",
    PATH,
  );
  assert.equal(listError.verifiedAbsent, false);

  const invalidBody = await verifyStorageObjectAbsent(
    async (_url, init) => (init?.method === "HEAD" ? new Response(null, { status: 500 }) : new Response("not-json", { status: 200 })),
    "http://local.test",
    "service-key",
    "explorer-quran-source",
    PATH,
  );
  assert.equal(invalidBody.verifiedAbsent, false);
});
