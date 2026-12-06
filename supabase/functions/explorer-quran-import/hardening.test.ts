import test from "node:test";
import assert from "node:assert/strict";
import {
  assertAuthenticatedUser,
  assertStorageUploaded,
  authUser,
  classifyRpcResponse,
  corpusMatchesArchivedSource,
  extractBearerToken,
  extractSingleHtmlFile,
  findImportedCorpus,
  hasLinkedGoogleIdentity,
  MAX_FILE_BYTES,
  MAX_REQUEST_BYTES,
  parseContentLength,
  QuranImportError,
  readBodyWithLimit,
  readMultipartForm,
  deleteAndVerifyArchivedSource,
  validationMeaning,
} from "./hardening.ts";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const googleUser = {
  id: USER_ID,
  is_anonymous: false,
  app_metadata: { provider: "google", providers: ["google"] },
  identities: [{ provider: "google" }],
  user_metadata: {},
};

function formDataWithFile(file: File, extra?: (fd: FormData) => void): FormData {
  const fd = new FormData();
  fd.append("file", file, file.name);
  extra?.(fd);
  return fd;
}

async function multipartRequest(fd: FormData, headers: Record<string, string> = {}): Promise<Request> {
  const req = new Request("http://local.test/functions/v1/explorer-quran-import", {
    method: "POST",
    body: fd,
    headers,
  });
  // Node Request may add its own content-length; preserve explicit header when provided.
  return req;
}

test("no JWT is rejected", async () => {
  assert.equal(extractBearerToken(""), "");
  assert.equal(extractBearerToken(null), "");
  assert.equal(extractBearerToken("Basic abc"), "");
  assert.equal(extractBearerToken("Bearer "), "");
  await assert.rejects(
    () => authUser("", "http://local.test", "public-key", async () => { throw new Error("must not call"); }),
    (e: unknown) => e instanceof QuranImportError && e.status === 401,
  );
});

test("invalid JWT is rejected", async () => {
  await assert.rejects(
    () => authUser("bad.jwt.token", "http://local.test", "public-key", async () => new Response("no", { status: 401 })),
    (e: unknown) => e instanceof QuranImportError && e.message === "authentication_required" && e.status === 401,
  );
  await assert.rejects(async () => assertAuthenticatedUser(null), QuranImportError);
  await assert.rejects(async () => assertAuthenticatedUser({}), QuranImportError);
});

test("anonymous account is rejected", async () => {
  await assert.rejects(
    async () => assertAuthenticatedUser({ ...googleUser, is_anonymous: true }),
    (e: unknown) => e instanceof QuranImportError && e.status === 401,
  );
  await assert.rejects(
    () => authUser("jwt", "http://local.test", "public-key", async () => new Response(JSON.stringify({ ...googleUser, is_anonymous: true }), { status: 200, headers: { "content-type": "application/json" } })),
    QuranImportError,
  );
});

test("non-Google account is rejected", async () => {
  assert.equal(hasLinkedGoogleIdentity({ ...googleUser, app_metadata: { provider: "email", providers: ["email"] }, identities: [] }), false);
  await assert.rejects(
    async () => assertAuthenticatedUser({ ...googleUser, app_metadata: { provider: "email", providers: ["email"] }, identities: [] }),
    (e: unknown) => e instanceof QuranImportError && e.message === "google_identity_required",
  );
});

test("account with linked Google identity is accepted", async () => {
  assert.equal(hasLinkedGoogleIdentity(googleUser), true);
  assert.equal(hasLinkedGoogleIdentity({ ...googleUser, app_metadata: { provider: "email", providers: ["email", "google"] }, identities: [] }), true);
  assert.equal(hasLinkedGoogleIdentity({ ...googleUser, app_metadata: { provider: "email" }, identities: [{ provider: "google" }] }), true);
  const user = await authUser(
    "jwt",
    "http://local.test",
    "public-key",
    async () => new Response(JSON.stringify(googleUser), { status: 200, headers: { "content-type": "application/json" } }),
  );
  assert.equal(user.id, USER_ID);
});

test("user_metadata does not grant Google identity", () => {
  const fake = {
    id: USER_ID,
    is_anonymous: false,
    app_metadata: { provider: "email", providers: ["email"] },
    identities: [],
    user_metadata: { provider: "google", providers: ["google"], app_metadata: { provider: "google" } },
  };
  assert.equal(hasLinkedGoogleIdentity(fake), false);
  assert.throws(() => assertAuthenticatedUser(fake), QuranImportError);
});

test("Google-linked identity is not claimed to prove current sign-in method", () => {
  // app_metadata/identities prove a linked identity in the trusted Auth object;
  // no reliable current-method signal is required or asserted.
  assert.equal(hasLinkedGoogleIdentity({ ...googleUser, app_metadata: { provider: "email", providers: ["email", "google"] } }), true);
});

test("Content-Length is bounded and untrusted", () => {
  assert.equal(parseContentLength(null, MAX_REQUEST_BYTES), null);
  assert.equal(parseContentLength("100", MAX_REQUEST_BYTES), 100);
  assert.throws(() => parseContentLength("abc", MAX_REQUEST_BYTES), (e: unknown) => e instanceof QuranImportError && e.message === "request_length_invalid");
  assert.throws(() => parseContentLength("-1", MAX_REQUEST_BYTES), QuranImportError);
  assert.throws(() => parseContentLength(String(MAX_REQUEST_BYTES + 1), MAX_REQUEST_BYTES), (e: unknown) => e instanceof QuranImportError && e.message === "request_too_large" && e.status === 413);
});

test("missing Content-Length still reads bounded body", async () => {
  const req = new Request("http://local.test", { method: "POST", body: new Uint8Array([1, 2, 3]) });
  assert.equal(req.headers.get("content-length"), null);
  const bytes = await readBodyWithLimit(req, 3);
  assert.equal(bytes.byteLength, 3);
});

test("body larger than max is rejected during reading", async () => {
  const req = new Request("http://local.test", { method: "POST", body: new Uint8Array(MAX_REQUEST_BYTES + 1) });
  await assert.rejects(() => readBodyWithLimit(req, MAX_REQUEST_BYTES), (e: unknown) => e instanceof QuranImportError && e.message === "request_too_large" && e.status === 413);
});

test("untrusted Content-Length lower than actual is not relied on", async () => {
  assert.equal(parseContentLength("1", MAX_REQUEST_BYTES), 1); // allowed early, actual still bounded below
  const req = new Request("http://local.test", {
    method: "POST",
    headers: { "content-length": "1" },
    body: new Uint8Array(MAX_REQUEST_BYTES + 1),
  });
  await assert.rejects(() => readBodyWithLimit(req, MAX_REQUEST_BYTES), (e: unknown) => e instanceof QuranImportError && e.message === "request_too_large");
});

test("multipart requires multipart/form-data", async () => {
  const req = new Request("http://local.test", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  await assert.rejects(() => readMultipartForm(req, MAX_REQUEST_BYTES), (e: unknown) => e instanceof QuranImportError && e.message === "multipart_form_required");
});

test("multipart allows exactly one file part named file", async () => {
  const file = new File(["<section class=\"surah\"></section>"], "quran.html", { type: "text/html" });
  const req = await multipartRequest(formDataWithFile(file));
  const form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  const got = extractSingleHtmlFile(form);
  assert.equal(got.name, "quran.html");
});

test("multipart extra parts are rejected", async () => {
  const file = new File(["x"], "quran.html", { type: "text/html" });
  const req = await multipartRequest(formDataWithFile(file, (fd) => fd.append("extra", "x")));
  const form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  assert.throws(() => extractSingleHtmlFile(form), (e: unknown) => e instanceof QuranImportError && e.message === "multipart_single_file_required");
});

test("multipart multiple files are rejected", async () => {
  const file = new File(["x"], "quran.html", { type: "text/html" });
  const req = await multipartRequest(formDataWithFile(file, (fd) => fd.append("file", new File(["y"], "other.html", { type: "text/html" }), "other.html")));
  const form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  assert.throws(() => extractSingleHtmlFile(form), QuranImportError);
});

test("multipart missing file is rejected", async () => {
  const fd = new FormData(); fd.append("notfile", "x");
  const req = await multipartRequest(fd);
  const form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  assert.throws(() => extractSingleHtmlFile(form), QuranImportError);
});

test("file larger than 15MB is rejected", async () => {
  const big = new File([new Uint8Array(MAX_FILE_BYTES + 1)], "quran.html", { type: "text/html" });
  const req = await multipartRequest(formDataWithFile(big));
  const form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  assert.throws(() => extractSingleHtmlFile(form), (e: unknown) => e instanceof QuranImportError && e.message === "file_size_invalid");
});

test("file extension and content type are checked", async () => {
  const txt = new File(["x"], "quran.txt", { type: "text/plain" });
  let req = await multipartRequest(formDataWithFile(txt));
  let form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  assert.throws(() => extractSingleHtmlFile(form), (e: unknown) => e instanceof QuranImportError && e.message === "html_file_required");

  const badType = new File(["x"], "quran.html", { type: "text/plain" });
  req = await multipartRequest(formDataWithFile(badType));
  form = await readMultipartForm(req, MAX_REQUEST_BYTES);
  assert.throws(() => extractSingleHtmlFile(form), (e: unknown) => e instanceof QuranImportError && e.message === "html_content_type_invalid");
});

test("storage upload failure is source_archive_failed", () => {
  assert.throws(() => assertStorageUploaded(false, 500), (e: unknown) => e instanceof QuranImportError && e.message === "source_archive_failed" && e.status === 502);
  assert.doesNotThrow(() => assertStorageUploaded(true, 200));
});

test("RPC readable no-commit rejection is confirmed_failure", () => {
  const out = classifyRpcResponse(422, JSON.stringify({ message: "invalid_ayah_payload:1:1", code: "P0001" }), false);
  assert.equal(out.kind, "confirmed_failure");
  const body = classifyRpcResponse(200, JSON.stringify({ ok: false, error: "x" }), false);
  assert.equal(body.kind, "confirmed_failure");
});

test("RPC success + lost response is ambiguous, not confirmed_failure", () => {
  assert.equal(classifyRpcResponse(200, null, false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(null, null, true).kind, "ambiguous");
  assert.equal(classifyRpcResponse(200, "not-json", false).kind, "ambiguous");
});

test("RPC success returns confirmed_success", () => {
  const out = classifyRpcResponse(200, JSON.stringify({ ok: true, status: "validated", corpus_id: "c1" }), false);
  assert.equal(out.kind, "confirmed_success");
});

test("duplicate import is already_imported", () => {
  const out = classifyRpcResponse(200, JSON.stringify({ ok: true, status: "already_imported", corpus_id: "c1" }), false);
  assert.equal(out.kind, "confirmed_success");
  if (out.kind === "confirmed_success") assert.equal(out.result.status, "already_imported");
});

test("RPC status classification follows `023/024` SQL contract", () => {
  // `024` raises exception -> atomic rollback -> readable PostgREST `400` rejection.
  assert.equal(classifyRpcResponse(400, JSON.stringify({ message: "invalid_import_metadata", code: "P0001" }), false).kind, "confirmed_failure");
  // `023 unique(owner_id,source_sha256)` + concurrent duplicate insert -> rolled-back contender `409` `23505`; original needs reconciliation, not confirmed_failure.
  assert.equal(classifyRpcResponse(409, JSON.stringify({ message: "duplicate key value violates unique constraint", code: "23505" }), false).kind, "ambiguous");
  // readable PostgREST `422` rejection before commit; not a 5xx/proxy/unknown `422`.
  assert.equal(classifyRpcResponse(422, JSON.stringify({ message: "not acceptable", code: "23514" }), false).kind, "confirmed_failure");

  // No 5xx proves rollback. A reverse proxy/gateway may return these after DB commit; reconcile; do not delete.
  assert.equal(classifyRpcResponse(500, JSON.stringify({ message: "internal" }), false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(502, JSON.stringify({ message: "bad gateway" }), false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(503, JSON.stringify({ message: "unavailable" }), false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(504, JSON.stringify({ message: "timeout" }), false).kind, "ambiguous");

  // network error / timeout / unknown status / null body / invalid JSON / non-object body => ambiguous
  assert.equal(classifyRpcResponse(null, null, true).kind, "ambiguous");
  assert.equal(classifyRpcResponse(400, null, false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(400, "not-json", false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(200, JSON.stringify("ok"), false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(200, JSON.stringify({ status: "validated" }), false).kind, "ambiguous");
});

test("RPC `422` without readable reliable rejection body is not confirmed_failure", () => {
  assert.equal(classifyRpcResponse(422, null, false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(422, "not-json", false).kind, "ambiguous");
});

test("RPC 409 is not automatic confirmed_failure; SQLSTATE and ok are inspected", () => {
  const duplicate = classifyRpcResponse(409, JSON.stringify({ code: "23505", message: "duplicate key" }), false);
  assert.equal(duplicate.kind, "ambiguous");
  if (duplicate.kind !== "ambiguous") throw new Error("expected ambiguous duplicate outcome");
  assert.equal(duplicate.error, "rpc_unique_violation_23505");
  assert.equal(classifyRpcResponse(409, JSON.stringify({ code: "23503", message: "foreign key" }), false).kind, "confirmed_failure");
  assert.equal(classifyRpcResponse(409, JSON.stringify({ ok: true, code: "23505" }), false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(409, null, false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(409, "", false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(409, "not-json", false).kind, "ambiguous");
  assert.equal(classifyRpcResponse(409, JSON.stringify({ message: "unknown conflict" }), false).kind, "ambiguous");
});

test("corpus matching requires validated source hash and exact source storage path", () => {
  const corpus = { id: "c1", status: "validated", source_sha256: "a".repeat(64), source_storage_path: `${USER_ID}/${"a".repeat(64)}/uuid.html` };
  assert.equal(corpusMatchesArchivedSource(corpus, "a".repeat(64), `${USER_ID}/${"a".repeat(64)}/uuid.html`), true);
  assert.equal(corpusMatchesArchivedSource(corpus, "b".repeat(64), `${USER_ID}/${"a".repeat(64)}/uuid.html`), false);
  assert.equal(corpusMatchesArchivedSource(corpus, "a".repeat(64), `${USER_ID}/${"a".repeat(64)}/other.html`), false);
  assert.equal(corpusMatchesArchivedSource({ ...corpus, status: "draft" }, "a".repeat(64), `${USER_ID}/${"a".repeat(64)}/uuid.html`), false);
});

test("findImportedCorpus checks owner, source hash, and exact source storage path", async () => {
  const sourceStoragePath = `${USER_ID}/${"a".repeat(64)}/uuid.html`;
  const seen: string[] = [];
  const existing = await findImportedCorpus(
    "http://local.test",
    "service-key",
    USER_ID,
    "a".repeat(64),
    sourceStoragePath,
    async (url) => {
      seen.push(String(url));
      return new Response(JSON.stringify([{ id: "c1", status: "validated", source_sha256: "a".repeat(64), source_storage_path: sourceStoragePath, owner_id: USER_ID }]), { status: 200, headers: { "content-type": "application/json" } });
    },
  );
  assert.equal(existing.kind, "record_found");
  assert.equal(existing.kind === "record_found" ? existing.corpus.id : null, "c1");
  assert.equal(corpusMatchesArchivedSource(existing.kind === "record_found" ? existing.corpus : null, "a".repeat(64), sourceStoragePath), true);
  assert.ok(seen[0].includes(`owner_id=eq.${USER_ID}`));
  assert.ok(seen[0].includes("source_sha256=eq.aaaaaaaa"));
  assert.ok(seen[0].includes("source_storage_path=eq."));
});

test("findImportedCorpus distinguishes not_found, schema_unavailable, and query_error", async () => {
  const base = ["http://local.test", "service-key", USER_ID, "a".repeat(64), `${USER_ID}/${"a".repeat(64)}/uuid.html`] as const;
  const notFound = await findImportedCorpus(...base, async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
  assert.equal(notFound.kind, "not_found");
  const schema = await findImportedCorpus(...base, async () => new Response("no schema", { status: 404 }));
  assert.equal(schema.kind, "schema_unavailable");
  const queryError = await findImportedCorpus(...base, async () => new Response("err", { status: 503 }));
  assert.equal(queryError.kind, "query_error");
  const network = await findImportedCorpus(...base, async () => { throw new Error("network"); });
  assert.equal(network.kind, "query_error");
  // No row / no matching row / query error is not `confirmed_failure`.
});

test("RPC ambiguous then first DB read null then later validated record (no delete on first null)", async () => {
  const sourceStoragePath = `${USER_ID}/${"a".repeat(64)}/uuid.html`;
  const sourceSha256 = "a".repeat(64);
  let reads = 0;
  const { findImportedCorpusWithRetry } = await import("./hardening.ts");
  const result = await findImportedCorpusWithRetry(
    "http://local.test",
    "service-key",
    USER_ID,
    sourceSha256,
    sourceStoragePath,
    {
      attempts: 2,
      delayMs: 0,
      sleep: async () => {},
      fetchFn: async () => {
        reads++;
        if (reads === 1) return new Response("[]", { status: 200, headers: { "content-type": "application/json" } }); // first null
        return new Response(JSON.stringify([{
          id: "c1",
          status: "validated",
          source_sha256: sourceSha256,
          source_storage_path: sourceStoragePath,
          owner_id: USER_ID,
        }]), { status: 200, headers: { "content-type": "application/json" } }); // record appears later
      },
    },
  );
  assert.equal(reads, 2);
  assert.equal(result.kind, "record_found");
  assert.equal(corpusMatchesArchivedSource(result.kind === "record_found" ? result.corpus : null, sourceSha256, sourceStoragePath), true);
  // `not_found` first is not `confirmed_failure`; caller keeps archivedPath and `not_before`; no delete.
});

test("cleanup failure is retryable, bounded, and does not throw or hide original error", async () => {
  const verified = async () => ({ verifiedAbsent: true, method: "head_404", status: 404 });
  let calls = 0;
  const ok = await deleteAndVerifyArchivedSource(async () => ({ ok: true, status: 204 }), verified);
  assert.equal(ok.ok, true);
  assert.equal(ok.verified, true);
  assert.equal(ok.verificationMethod, "head_404");

  calls = 0;
  const recovered = await deleteAndVerifyArchivedSource(async () => {
    calls++;
    return calls === 1 ? { ok: false, status: 500 } : { ok: true, status: 204 };
  }, verified);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.attempts, 2);

  calls = 0;
  let verifyCalls = 0;
  const failed = await deleteAndVerifyArchivedSource(
    async () => { calls++; return { ok: false, status: 500 }; },
    async () => { verifyCalls++; return { verifiedAbsent: true, method: "head_404", status: 404 }; },
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.verified, false);
  assert.equal(calls, 3);
  assert.equal(verifyCalls, 0); // failed DELETE never reaches verification-as-proof

  const threw = await deleteAndVerifyArchivedSource(async () => { throw new Error("storage down"); }, verified);
  assert.equal(threw.ok, false);
  assert.equal(threw.attempts, 3);
});

test("delete 404 alone is not cleanup proof; independent absence verification is required", async () => {
  const unverified = await deleteAndVerifyArchivedSource(
    async () => ({ ok: false, status: 404 }),
    async () => ({ verifiedAbsent: false, status: 503 }),
  );
  assert.equal(unverified.ok, false);
  assert.equal(unverified.verified, false);
  assert.equal(unverified.attempts, 3);

  const stillExists = await deleteAndVerifyArchivedSource(
    async () => ({ ok: true, status: 200 }),
    async () => ({ verifiedAbsent: false, status: 200 }),
    1,
  );
  assert.equal(stillExists.ok, false);
  assert.equal(stillExists.verified, false);

  const verifiedAbsent = await deleteAndVerifyArchivedSource(
    async () => ({ ok: false, status: 404 }),
    async () => ({ verifiedAbsent: true, method: "list_absent", status: 200 }),
    1,
  );
  assert.equal(verifiedAbsent.ok, true);
  assert.equal(verifiedAbsent.verified, true);
  assert.equal(verifiedAbsent.verificationMethod, "list_absent");
});

test("status means structure and sequence only, not text, riwayah, license, or scientific verification", () => {
  const v = validationMeaning();
  assert.equal(v.validation_kind, "structure_and_sequence_only");
  assert.equal(v.source_text_verified, false);
  assert.equal(v.riwayah_verified, false);
  assert.equal(v.license_verified, false);
  assert.equal(v.scientific_verification, false);
  assert.equal(v.riwayah_label, "unverified");
  assert.equal(v.license_status, "unverified");
  assert.equal(v.script_label, "unspecified");
});
