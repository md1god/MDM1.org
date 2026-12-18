// Explorer Quran import endpoint.
// Authenticates a non-anonymous Supabase user with a linked Google identity,
// hashes exact HTML bytes, parses independently on server, archives privately,
// then atomically imports validated structure through restricted RPC.
// No secrets, JWTs, file contents, user identifiers, or source paths are logged.

import { parseHTML } from "npm:linkedom@0.18.12";

// Minimal structural type for the linkedom DOM nodes `extractCorpus` uses (no `any`, no suppression, no disabling).
type QuranElement = {
  textContent: string | null;
  querySelector(selectors: string): QuranElement | null;
  querySelectorAll(selectors: string): QuranElement[];
  cloneNode(deep: boolean): QuranElement;
  remove(): void;
};


import {
  assertStorageUploaded,
  authUser,
  callSupabaseRpc,
  classifyRpcResponse,
  corpusMatchesArchivedSource,
  corpusMatchesOwnedSource,
  extractBearerToken,
  extractSingleHtmlFile,
  fail,
  findImportedCorpusWithRetry,
  MAX_FILE_BYTES,
  MAX_REQUEST_BYTES,
  ORPHAN_RECONCILIATION_DELAY_MS,
  QuranImportError,
  readMultipartForm,
  type RpcOutcome,
  validationMeaning,
} from "./hardening.ts";

const BUCKET = "explorer-quran-source";
const EXPECTED_AYAH_COUNTS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];

const env = (name: string): string => (Deno.env.get(name) || "").trim();
const SUPABASE_URL = env("SUPABASE_URL").replace(/\/+$/, "");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const PUBLIC_KEY = env("OFFICE_PUBLISHABLE_KEY") || env("SUPABASE_ANON_KEY");

const ALLOWED_ORIGINS = new Set(["https://mdm1.org", "https://www.mdm1.org"]);

function response(body: unknown, status: number, origin: string | null): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "vary": "Origin",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-headers", "authorization, apikey, content-type, x-client-info");
    headers.set("access-control-allow-methods", "POST, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function sha256Hex(bytes: Uint8Array): Promise<string> {
  return crypto.subtle.digest("SHA-256", new Uint8Array(bytes)).then((digest) =>
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
  );
}

function parseArabicDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

export function extractCorpus(html: string): { surahs: Record<string, unknown>[]; ayahCount: number } {
  const win = parseHTML(html);
  const document = (win as unknown as { document: { querySelectorAll(selectors: string): QuranElement[] } }).document;
  const sections = Array.from(document.querySelectorAll("section.surah"));
  if (sections.length !== 114) fail("surah_count_invalid");

  let total = 0;
  let basmalaCount = 0;
  const surahs = sections.map((section, index) => {
    const heading = section.querySelector("h2")?.textContent?.trim() || "";
    const match = heading.match(/\((\d+)\)\s*(.*)/);
    if (!match || Number(match[1]) !== index + 1 || !match[2]) {
      fail(`surah_heading_invalid:${index + 1}`);
    }

    const ayahNodes = Array.from(section.querySelectorAll("p.ayah"));
    const expected = EXPECTED_AYAH_COUNTS[index];
    if (ayahNodes.length !== expected) fail(`surah_ayah_count_invalid:${index + 1}`);

    const ayahs = ayahNodes.map((paragraph, ayahIndex) => {
      const marker = paragraph.querySelector(".num");
      const digits = parseArabicDigits((marker?.textContent || "").replace(/[^0-9٠-٩]/g, ""));
      const number = Number(digits);
      const clone = paragraph.cloneNode(true) ;
      clone.querySelector(".num")?.remove();
      const text = (clone.textContent || "").replace(/^\s+/, "").trim();
      if (number !== ayahIndex + 1 || !text) fail(`ayah_invalid:${index + 1}:${ayahIndex + 1}`);
      total++;
      return { number, text };
    });

    const basmala = section.querySelector("p.basmala");
    if (basmala) basmalaCount++;
    return {
      number: index + 1,
      name: match[2],
      ayah_count: ayahs.length,
      basmala_display: Boolean(basmala),
      basmala_text: basmala?.textContent?.trim() || null,
      ayahs,
    };
  });

  if (total !== 6236 || basmalaCount !== 112) fail("corpus_totals_invalid");
  return { surahs, ayahCount: total };
}

/* ---------------- durable orphan + rate-limit RPCs (migration 025 local only) ---------------- */

type SafeRpcResult = { ok: boolean; value: unknown };
type OrphanMarkResult = { ok: boolean; found: boolean; referenced: boolean; status: string };
type ReservedAttempt = { attemptId: string; reservationToken: string; ownerId: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function safeRpc(name: string, body: Record<string, unknown>, errorLabel: string): Promise<SafeRpcResult> {
  try {
    const r = await callSupabaseRpc(SUPABASE_URL, SERVICE_KEY, name, body);
    if (!r.ok) {
      console.error(errorLabel, r.status); // no path, secret, JWT, user id, content
      return { ok: false, value: null };
    }
    let value: unknown;
    try { value = await r.json(); } catch { return { ok: false, value: null }; }
    return { ok: value !== null, value };
  } catch {
    console.error(errorLabel, "fetch_error");
    return { ok: false, value: null };
  }
}

function orphanNotBefore(): string {
  return new Date(Date.now() + ORPHAN_RECONCILIATION_DELAY_MS).toISOString();
}

async function recordOrphan(args: {
  ownerId: string;
  sourceStoragePath: string;
  sourceSha256: string;
  sourceBytes: number;
  status: string;
  reason: string;
  notBefore?: string;
}): Promise<boolean> {
  const out = await safeRpc("explorer_record_source_orphan", {
    p_owner_id: args.ownerId,
    p_bucket: BUCKET,
    p_source_storage_path: args.sourceStoragePath,
    p_source_sha256: args.sourceSha256,
    p_source_bytes: args.sourceBytes,
    p_status: args.status,
    p_reason: args.reason,
    p_not_before: args.notBefore || orphanNotBefore(),
  }, "orphan_record_failed");
  const value = isRecord(out.value) ? out.value : {};
  return out.ok && value.ok === true;
}

async function markOrphan(args: {
  sourceStoragePath: string;
  status: string;
  reason?: string | null;
  notBefore?: string;
}): Promise<OrphanMarkResult> {
  const out = await safeRpc("explorer_mark_source_orphan_status", {
    p_source_storage_path: args.sourceStoragePath,
    p_status: args.status,
    p_reason: args.reason || null,
    p_not_before: args.notBefore || orphanNotBefore(),
  }, "orphan_mark_failed");
  const value = isRecord(out.value) ? out.value : {};
  return {
    ok: out.ok && value.ok === true,
    found: value.found === true,
    referenced: value.referenced === true,
    status: typeof value.status === "string" ? value.status : "unknown",
  };
}

/* ---------------- rate limiting (durable Postgres; not Edge memory) ---------------- */

async function reserveImportSlot(args: {
  ownerId: string;
  sourceSha256: string;
  sourceBytes: number;
  sourceStoragePath: string;
}): Promise<ReservedAttempt> {
  const out = await safeRpc("explorer_reserve_quran_import", {
    p_owner_id: args.ownerId,
    p_source_sha256: args.sourceSha256,
    p_request_bytes: args.sourceBytes,
    p_source_storage_path: args.sourceStoragePath,
  }, "rate_limit_check_failed");
  const result = isRecord(out.value) ? out.value : {};
  if (
    out.ok &&
    result.ok === true &&
    typeof result.attempt_id === "string" &&
    typeof result.reservation_token === "string"
  ) {
    return { attemptId: result.attempt_id, reservationToken: result.reservation_token, ownerId: args.ownerId };
  }
  if (result.status === "rate_limited") throw new QuranImportError("rate_limited", 429);
  if (result.status === "storage_quota_exceeded") throw new QuranImportError("storage_quota_exceeded", 429);
  throw new QuranImportError("rate_limit_check_failed", 503);
}

async function finishImportAttempt(attempt: ReservedAttempt | null, status: string, referencedSourceStoragePath: string | null = null): Promise<boolean> {
  if (!attempt) return true;
  const out = await safeRpc("explorer_finish_quran_import", {
    p_attempt_id: attempt.attemptId,
    p_owner_id: attempt.ownerId,
    p_reservation_token: attempt.reservationToken,
    p_status: status,
    p_referenced_source_storage_path: referencedSourceStoragePath,
  }, "attempt_finalize_failed");
  const value = isRecord(out.value) ? out.value : {};
  return out.ok && value.ok === true;
}

/* ---------------- durable orphan handling; NO Storage DELETE in `index.ts` ---------------- */

async function queueOrphanCandidate(path: string, reason: string): Promise<void> {
  // Only schedule `orphan_candidate` + `not_before`. This handler never deletes Storage objects.
  // The separate `explorer-quran-reconcile` worker must: `explorer_claim_source_orphan`
  //   -> `explorer_reconcile_source_orphan` (`not_before`, valid `claim_token`/`lease_until`, no `quran_corpora`, no in-flight `reserved`, shared per-source advisory lock)
  //   -> Storage DELETE -> independent absence verification (HEAD/list) -> `explorer_finalize_source_orphan` with storage-verification proof.
  // Scheduling/transport for that worker is external to this handler; no scheduler availability is assumed here.
  await markOrphan({
    sourceStoragePath: path,
    status: "orphan_candidate",
    reason,
    notBefore: orphanNotBefore(),
  });
}

/* ---------------- Edge handler ---------------- */

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return response({ error: "origin_not_allowed" }, 403, null);
    return response({ ok: true }, 200, origin);
  }
  if (req.method !== "POST") return response({ error: "method_not_allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return response({ error: "origin_not_allowed" }, 403, null);
  if (!SUPABASE_URL || !SERVICE_KEY || !PUBLIC_KEY) {
    return response({ error: "server_not_configured" }, 503, origin);
  }

  let archivedPath: string | null = null;
  let sourceSha256 = "";
  let sourceBytes = 0;
  let attempt: ReservedAttempt | null = null;

  try {
    const authorization = req.headers.get("authorization") || "";
    const token = extractBearerToken(authorization);
    if (!token) fail("authentication_required", 401);
    const user = await authUser(token, SUPABASE_URL, PUBLIC_KEY);

    const form = await readMultipartForm(req, MAX_REQUEST_BYTES);
    const file = extractSingleHtmlFile(form);

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength <= 0 || bytes.byteLength > MAX_FILE_BYTES) fail("file_size_invalid", 400);
    sourceBytes = bytes.byteLength;
    sourceSha256 = await sha256Hex(bytes);

    const html = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const corpus = extractCorpus(html);

    const path = `${user.id}/${sourceSha256}/${crypto.randomUUID()}.html`;

    // Rate limiting is durable in Postgres and protects against concurrent workers.
    attempt = await reserveImportSlot({ ownerId: user.id, sourceSha256, sourceBytes, sourceStoragePath: path });

    // Durable orphan record before Storage upload. If recording fails, do not upload; scheduled worker can retry.
    const recorded = await recordOrphan({
      ownerId: user.id,
      sourceStoragePath: path,
      sourceSha256,
      sourceBytes,
      status: "pending",
      reason: "before_storage_upload",
      notBefore: orphanNotBefore(),
    });
    if (!recorded) throw new QuranImportError("orphan_record_failed", 503);
    archivedPath = path;

    const upload = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST",
      headers: {
        apikey: SERVICE_KEY,
        authorization: `Bearer ${SERVICE_KEY}`,
        "content-type": "text/html",
        "x-upsert": "false",
      },
      body: bytes,
    });
    assertStorageUploaded(upload.ok, upload.status);

    let outcome: RpcOutcome;
    try {
      const rpc = await callSupabaseRpc(SUPABASE_URL, SERVICE_KEY, "explorer_import_quran_corpus", {
        p_owner_id: user.id,
        p_source_file_name: (file.name || "quran.html").replaceAll("/", "_").replaceAll("\\", "_").replace(/[\u0000-\u001f]/g, "_").slice(0, 180),
        p_source_sha256: sourceSha256,
        p_source_bytes: bytes.byteLength,
        p_source_storage_path: path,
        p_surahs: corpus.surahs,
      });
      let rpcText: string | null = null;
      try { rpcText = await rpc.text(); } catch { rpcText = null; }
      outcome = classifyRpcResponse(rpc.status, rpcText, false);
    } catch {
      // Network error/timeout: transaction may have committed. NOT confirmed_failure.
      outcome = classifyRpcResponse(null, null, true);
    }

    if (outcome.kind === "confirmed_success") {
      const result = outcome.result;
      const status = result.status === "already_imported" ? "already_imported" : "validated";

      if (status === "already_imported") {
        // `024` duplicate: original `quran_corpora.source_storage_path` is not `path`.
        // NEVER delete original. No direct Storage DELETE. Only schedule new `path`.
        await queueOrphanCandidate(path, "already_imported");
      } else {
        // `024` committed `quran_corpora.source_storage_path=path`; mark `referenced`; never delete `path`.
        await markOrphan({ sourceStoragePath: path, status: "referenced", reason: "quran_corpora.source_storage_path" });
      }

      archivedPath = null;
      await finishImportAttempt(attempt, status, status === "validated" ? path : null);
      attempt = null;
      return response({
        ok: true,
        status,
        corpus_id: result.corpus_id,
        source_sha256: sourceSha256,
        source_bytes: bytes.byteLength,
        validation: result.validation || null,
        provenance: "user_supplied_html; source lineage, riwayah and license remain unverified",
        ...validationMeaning(),
        orphan_cleanup_pending: status === "already_imported",
        orphan_reconciliation_required: status === "already_imported",
      }, 200, origin);
    }

    if (outcome.kind === "confirmed_failure") {
      // Only known no-commit `024` rejection. `path` not referenced. Unified worker does actual delete.
      await queueOrphanCandidate(path, outcome.error || "corpus_import_failed");
      archivedPath = null;
      await finishImportAttempt(attempt, "failed", null);
      attempt = null;
      return response({
        ok: false,
        error: outcome.error || "corpus_import_failed",
        original_error: outcome.error || "corpus_import_failed",
        orphan_cleanup_pending: true,
        orphan_reconciliation_required: true,
      }, 422, origin);
    }

    // Ambiguous RPC (incl `500`, `502`, `503`, `504`, timeout, invalid/empty body, `23505`):
    // transaction may have committed. No delete on first null. Keep file; schedule reconciliation.
    const originalSource = outcome.error === "rpc_unique_violation_23505";
    await markOrphan({ sourceStoragePath: path, status: "pending", reason: originalSource ? "rpc_unique_violation_23505" : "rpc_ambiguous", notBefore: orphanNotBefore() });
    // `owner+sha` first; `path` exact second. No original source delete. `not_found` not rollback proof.
    const recon = await findImportedCorpusWithRetry(SUPABASE_URL, SERVICE_KEY, user.id, sourceSha256, path, { matchSourceStoragePath: !originalSource });

    const confirmedOnPath = recon.kind === "record_found" && corpusMatchesArchivedSource(recon.corpus, sourceSha256, path);
    const confirmedOriginal = recon.kind === "record_found" && corpusMatchesOwnedSource(recon.corpus, sourceSha256);

    if (confirmedOnPath || confirmedOriginal) {
      if (confirmedOnPath) {
        // Confirmed record references `path`; mark referenced; do NOT delete.
        await markOrphan({ sourceStoragePath: path, status: "referenced", reason: "rpc_response_lost_but_record_verified" });
      } else {
        // Duplicate `23505`: confirmed ORIGINAL; `path` is unreferenced; schedule `path`, NOT original.
        await markOrphan({ sourceStoragePath: path, status: "orphan_candidate", reason: "duplicate_original_reconciled", notBefore: orphanNotBefore() });
      }
      archivedPath = null;
      await finishImportAttempt(attempt, confirmedOnPath ? "validated" : "already_imported", confirmedOnPath ? path : null);
      attempt = null;
      return response({
        ok: true,
        status: confirmedOnPath ? "validated" : "already_imported",
        corpus_id: recon.kind === "record_found" ? recon.corpus.id : undefined,
        source_sha256: sourceSha256,
        source_bytes: bytes.byteLength,
        provenance: "user_supplied_html; source lineage, riwayah and license remain unverified",
        ...validationMeaning(),
        reconciliation: confirmedOnPath ? "rpc_response_lost_but_record_verified" : "duplicate_original_reconciled",
        original_source_preserved: true,
        orphan_cleanup_pending: confirmedOriginal,
        orphan_reconciliation_required: confirmedOriginal,
      }, 200, origin);
    }

    // `not_found`, `schema_unavailable`, `query_error`, `record_found` not matching, in-flight transaction:
    // none prove rollback. Keep file + durable pending `not_before`; scheduled worker reconciles later.
    const reconciliationKind = recon.kind;
    await markOrphan({ sourceStoragePath: path, status: "pending", reason: "reconciliation_required", notBefore: orphanNotBefore() });
    archivedPath = null;
    await finishImportAttempt(attempt, "ambiguous", null);
    attempt = null;
    return response({
      ok: false,
      error: "corpus_import_ambiguous",
      original_error: outcome.error,
      reconciliation: reconciliationKind,
      reconciliation_required: true,
      orphan_cleanup_pending: true,
      orphan_reconciliation_required: true,
      retry_after_ms: ORPHAN_RECONCILIATION_DELAY_MS,
    }, 503, origin);
  } catch (error) {
    const originalMessage = error instanceof Error ? error.message : "import_failed";
    const orphanCleanupPending = archivedPath !== null;

    // `source_archive_failed`, network/Storage error before RPC, etc. No direct delete; unified worker reconciles.
    if (archivedPath) {
      try { await queueOrphanCandidate(archivedPath, originalMessage); } catch { /* `safeRpc` no throw; keep durable `pending` */ }
      archivedPath = null;
    }
    await finishImportAttempt(attempt, "failed", null);
    attempt = null;

    const status = error instanceof QuranImportError ? error.status : 400;
    return response({
      ok: false,
      error: originalMessage,
      original_error: originalMessage,
      orphan_reconciliation_required: orphanCleanupPending,
      orphan_cleanup_pending: orphanCleanupPending,
    }, status, origin);
  }
}

if (import.meta.main) Deno.serve(handler);
