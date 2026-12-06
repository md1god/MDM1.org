// Pure hardening helpers for the Quran import edge function.
// No secrets, JWTs, file contents, or user identifiers are logged here.

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
export const MAX_REQUEST_BYTES = MAX_FILE_BYTES + MULTIPART_OVERHEAD_BYTES;
export const CLEANUP_ATTEMPTS = 3;

export class QuranImportError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "QuranImportError";
    this.status = status;
  }
}

export function fail(message: string, status = 400): never {
  throw new QuranImportError(message, status);
}

export type AuthUser = {
  id?: unknown;
  is_anonymous?: unknown;
  app_metadata?: unknown;
  identities?: unknown;
  user_metadata?: unknown; // intentionally ignored for authorization
};

export type AuthenticatedUser = { id: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
}

/** Product policy: a linked Google identity is required; user_metadata is never used. */
export function extractBearerToken(authorization: string | null): string {
  return authorization?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
}

export function hasLinkedGoogleIdentity(user: AuthUser): boolean {
  if (!isRecord(user)) return false;

  const appMetadata = isRecord(user.app_metadata) ? user.app_metadata : {};
  const identities = Array.isArray(user.identities) ? user.identities : [];

  const appProvider = appMetadata.provider;
  const appProviders = stringArray(appMetadata.providers);
  const identityProviders = identities
    .map((identity) => (isRecord(identity) ? identity.provider : null))
    .filter((provider): provider is string => typeof provider === "string");

  const linked =
    appProvider === "google" ||
    appProviders.includes("google") ||
    identityProviders.includes("google");

  return linked;
}

/**
 * Validate the trusted object returned by Supabase Auth GET /auth/v1/user.
 *
 * Requires a non-anonymous account with a linked Google identity.
 * This proves a linked Google identity, NOT that this session was initiated
 * via Google. The current sign-in method is not asserted unless Supabase
 * provides a reliable trusted signal; this code does not.
 */
export function assertAuthenticatedUser(user: unknown): AuthenticatedUser {
  if (!isRecord(user)) fail("authentication_required", 401);
  const id = user.id;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) fail("authentication_required", 401);
  if (user.is_anonymous === true) fail("authentication_required", 401);
  if (!hasLinkedGoogleIdentity(user)) fail("google_identity_required", 401);
  return { id };
}

export function parseContentLength(raw: string | null, maxBytes: number): number | null {
  if (raw === null) return null; // missing Content-Length is not trusted; body is still bounded
  if (!/^\d+$/.test(raw)) fail("request_length_invalid", 400);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) fail("request_length_invalid", 400);
  if (n > maxBytes) fail("request_too_large", 413);
  return n;
}

export type BoundedReadResult = { bytes: Uint8Array; total: number };

/**
 * Read a request body with a hard maximum. Content-Length is only an early
 * rejection hint; actual streamed bytes are counted and rejected.
 */
export async function readBodyWithLimit(req: Request, maxBytes: number): Promise<Uint8Array> {
  parseContentLength(req.headers.get("content-length"), maxBytes);

  if (!req.body) return new Uint8Array(0);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore cancel error */ }
        fail("request_too_large", 413);
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore release error */ }
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readMultipartForm(req: Request, maxBytes: number): Promise<FormData> {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) fail("multipart_form_required", 400);

  const bytes = await readBodyWithLimit(req, maxBytes);
  const boundedReq = new Request(req.url, {
    method: "POST",
    headers: { "content-type": contentType },
    body: new Uint8Array(bytes),
  });
  return await boundedReq.formData();
}

export function extractSingleHtmlFile(form: FormData): File {
  const entries = Array.from(form.entries());
  if (entries.length !== 1) fail("multipart_single_file_required", 400);
  const [key, value] = entries[0];
  if (key !== "file") fail("multipart_single_file_required", 400);
  if (typeof value === "string" || !(value instanceof File)) fail("html_file_required", 400);
  const file = value;
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) fail("file_size_invalid", 400);
  if (!/\.html?$/i.test(file.name || "")) fail("html_file_required", 400);
  if (file.type && !["text/html", "application/xhtml+xml"].includes(file.type.toLowerCase())) {
    fail("html_content_type_invalid", 400);
  }
  return file;
}

export type RpcOutcome =
  | { kind: "confirmed_success"; result: Record<string, unknown> }
  | { kind: "confirmed_failure"; result?: Record<string, unknown>; error: string }
  | { kind: "ambiguous"; error: string };

export const ORPHAN_RECONCILIATION_DELAY_MS = 5 * 60 * 1000;

// SQL contract in `024_explorer_quran_import.sql`, built on `023`:
//   - `explorer_import_quran_corpus` `raise exception` on invalid metadata/payload; PostgREST rejects;
//   - transaction is atomic `begin`/`commit`; `raise exception` rolls back inserted rows;
//   - success returns `ok:true,status:'validated'`, or `ok:true,status:'already_imported'`;
//   - `explorer_private.quran_corpora unique(owner_id, source_sha256)` (`023`) prevents duplicate validated rows;
//     concurrent duplicate insert may surface PostgREST `409` for a rolled-back contender; original remains referenced;
//   - `raise exception` `quran_validation_failed` rolls back `draft`, `quran_surahs`, `quran_verses` before `source_storage_path` is referenced.
// Confirmed_failure requires readable JSON + no-commit proof. `ok:true` NEVER yields confirmed_failure.
// `httpStatus=400` + SQLSTATE `P0001` (`024 raise exception`, atomic rollback) -> confirmed_failure.
// `409` is NOT automatic `confirmed_failure`; `409` + `23505` duplicate unique -> `ambiguous` + `rpc_unique_violation_23505`
// (duplicate import requires reconciliation of ORIGINAL `quran_corpora`, no delete `path` until unreferenced).
// `409` + known no-commit SQLSTATE (`23503`,`23514`,...) -> confirmed_failure; `409` other/unknown/`ok:true` -> ambiguous.
// `ok:false` on 2xx readable -> confirmed_failure; `200 ok:true` `already_imported` is `confirmed_success`.
// Network/timeout, null, empty, invalid JSON, non-object, unknown SQLSTATE, all 5xx, unknown -> ambiguous.
const CONFIRMED_4XX = new Set([400, 422]); // `409` handled separately by SQLSTATE
const CONFIRMED_SQLSTATE = new Set(["P0001", "23503", "23514", "22P02", "22023", "42501"]);

function sqlState(result: Record<string, unknown>): string {
  return String(result.code ?? result.sqlstate ?? result.SQLSTATE ?? "").toUpperCase();
}

export function classifyRpcResponse(httpStatus: number | null, bodyText: string | null, fetchFailed = false): RpcOutcome {
  if (fetchFailed) return { kind: "ambiguous", error: "rpc_response_lost" };
  if (httpStatus === null) return { kind: "ambiguous", error: "rpc_status_unknown" };
  if (bodyText === null || bodyText === "") return { kind: "ambiguous", error: "rpc_body_missing" };

  let result: unknown;
  try { result = JSON.parse(bodyText); } catch { return { kind: "ambiguous", error: "rpc_body_invalid" }; }
  if (!isRecord(result)) return { kind: "ambiguous", error: "rpc_body_invalid" };

  const httpOk = httpStatus >= 200 && httpStatus < 300;
  const state = sqlState(result);

  if (!httpOk) {
    // A readable `ok:true` on non-2xx cannot prove failure; never confirmed_failure.
    if (result.ok === true) return { kind: "ambiguous", error: `rpc_http_${httpStatus}_ok_true` };

    if (httpStatus === 409) {
      // `023 unique(owner_id,source_sha256)` `23505`: current transaction rolled back; ORIGINAL may exist.
      if (state === "23505") return { kind: "ambiguous", error: "rpc_unique_violation_23505" };
      if (CONFIRMED_SQLSTATE.has(state)) return { kind: "confirmed_failure", result, error: `rpc_http_409_${state}` };
      return { kind: "ambiguous", error: `rpc_http_409_${state || "unknown_sqlstate"}` };
    }

    if (CONFIRMED_4XX.has(httpStatus) && CONFIRMED_SQLSTATE.has(state)) {
      return { kind: "confirmed_failure", result, error: `rpc_http_${httpStatus}_${state}` };
    }
    return { kind: "ambiguous", error: `rpc_http_${httpStatus}_${state || "unknown"}` };
  }

  if (result.ok === true) return { kind: "confirmed_success", result };
  if (result.ok === false) return { kind: "confirmed_failure", result, error: "corpus_import_failed" };
  return { kind: "ambiguous", error: "rpc_result_unknown" };
}

export type ImportedCorpus = {
  id: string;
  status?: string;
  source_sha256?: string;
  source_storage_path?: string | null;
  owner_id?: string;
};

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export async function callSupabaseRpc(
  supabaseUrl: string,
  serviceKey: string,
  name: string,
  body: Record<string, unknown>,
  fetchFn: FetchLike = fetch,
): Promise<Response> {
  return await fetchFn(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

export type FindCorpusResult =
  | { kind: "record_found"; corpus: ImportedCorpus }
  | { kind: "not_found" }
  | { kind: "schema_unavailable"; error: string }
  | { kind: "query_error"; error: string };

/** Supabase Auth verifies JWT at the gateway; this verifies trusted user data + policy. */
export async function authUser(
  accessToken: string,
  supabaseUrl: string,
  publicKey: string,
  fetchFn: FetchLike = fetch,
): Promise<AuthenticatedUser> {
  if (!accessToken) fail("authentication_required", 401);
  const result = await fetchFn(`${supabaseUrl.replace(/\/+$/, "")}/auth/v1/user`, {
    headers: { apikey: publicKey, authorization: `Bearer ${accessToken}` },
  });
  if (!result.ok) fail("authentication_required", 401);
  const user = await result.json();
  return assertAuthenticatedUser(user);
}

export function assertStorageUploaded(ok: boolean, status = 500): void {
  if (!ok) fail("source_archive_failed", 502); // storage status not leaked
}

export async function findImportedCorpus(
  supabaseUrl: string,
  serviceKey: string,
  ownerId: string,
  sourceSha256: string,
  sourceStoragePath: string | null,
  fetchFn: FetchLike = fetch,
): Promise<FindCorpusResult> {
  const params = new URLSearchParams({
    select: "id,status,source_sha256,source_storage_path,owner_id",
    owner_id: `eq.${ownerId}`,
    source_sha256: `eq.${sourceSha256}`,
    status: "eq.validated",
    limit: "1",
  });
  if (sourceStoragePath !== null) params.set("source_storage_path", `eq.${sourceStoragePath}`);
  let result: Response;
  try {
    result = await fetchFn(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/quran_corpora?${params}`, {
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        "accept-profile": "explorer_private",
      },
    });
  } catch {
    return { kind: "query_error", error: "reconciliation_query_failed" };
  }
  if (!result.ok) {
    // `explorer_private` may not be exposed in Supabase Data API; `404` is not proof of no record.
    if (result.status === 404) return { kind: "schema_unavailable", error: "explorer_private_not_exposed_or_table_missing" };
    return { kind: "query_error", error: `reconciliation_http_${result.status}` };
  }
  let rows: unknown;
  try { rows = await result.json(); } catch { return { kind: "query_error", error: "reconciliation_body_invalid" }; }
  if (!Array.isArray(rows)) return { kind: "query_error", error: "reconciliation_body_invalid" };
  if (rows.length === 0) return { kind: "not_found" };
  const row = rows[0];
  if (!isRecord(row) || typeof row.id !== "string") return { kind: "query_error", error: "reconciliation_row_invalid" };
  return {
    kind: "record_found",
    corpus: {
      id: row.id,
      status: typeof row.status === "string" ? row.status : undefined,
      source_sha256: typeof row.source_sha256 === "string" ? row.source_sha256 : undefined,
      source_storage_path: typeof row.source_storage_path === "string" ? row.source_storage_path : null,
      owner_id: typeof row.owner_id === "string" ? row.owner_id : undefined,
    },
  };
}

export const RECONCILIATION_RETRY_ATTEMPTS = 2;
export const RECONCILIATION_RETRY_DELAY_MS = 100;

export async function findImportedCorpusWithRetry(
  supabaseUrl: string,
  serviceKey: string,
  ownerId: string,
  sourceSha256: string,
  sourceStoragePath: string,
  options?: {
    attempts?: number;
    delayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    fetchFn?: FetchLike;
    matchSourceStoragePath?: boolean;
  },
): Promise<FindCorpusResult> {
  const attempts = Math.max(1, options?.attempts ?? RECONCILIATION_RETRY_ATTEMPTS);
  const delayMs = Math.max(0, options?.delayMs ?? RECONCILIATION_RETRY_DELAY_MS);
  const sleep = options?.sleep || ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fetchFn = options?.fetchFn || fetch;

  const matchSourceStoragePath = options?.matchSourceStoragePath ?? true;
  let last: FindCorpusResult = { kind: "not_found" };
  for (let attempt = 0; attempt < attempts; attempt++) {
    last = await findImportedCorpus(
      supabaseUrl,
      serviceKey,
      ownerId,
      sourceSha256,
      matchSourceStoragePath ? sourceStoragePath : null,
      fetchFn,
    );
    // Confirmed record -> success path. `not_found` may be in-flight; retry bounded. schema/query error no delete.
    if (last.kind !== "not_found") return last;
    if (attempt + 1 < attempts) await sleep(delayMs);
  }
  return last; // `not_found` still not proof of rollback; keep file; scheduled reconciliation later.
}

export function corpusMatchesArchivedSource(corpus: ImportedCorpus | null, sourceSha256: string, sourceStoragePath: string): boolean {
  return !!corpus &&
    corpus.status === "validated" &&
    corpus.source_sha256 === sourceSha256 &&
    corpus.source_storage_path === sourceStoragePath;
}

export function corpusMatchesOwnedSource(corpus: ImportedCorpus | null, sourceSha256: string): boolean {
  // Duplicate `23505` / `already_imported`: confirmed ORIGINAL owner+sha `validated`; original never delete.
  return !!corpus &&
    corpus.status === "validated" &&
    corpus.source_sha256 === sourceSha256 &&
    typeof corpus.source_storage_path === "string" &&
    corpus.source_storage_path.length > 0;
}

export function validationMeaning() {
  return {
    validation_kind: "structure_and_sequence_only",
    source_text_verified: false,
    riwayah_verified: false,
    license_verified: false,
    scientific_verification: false,
    riwayah_label: "unverified",
    license_status: "unverified",
    script_label: "unspecified",
  };
}

export type CleanupResult = {
  ok: boolean;
  verified: boolean;
  attempts: number;
  status?: number;
  verificationMethod?: string;
};

export type VerifyAbsentResult = {
  verifiedAbsent: boolean;
  method?: string;
  status?: number;
};

/**
 * Bounded delete + independent absence verification.
 *
 * A DELETE response (including `404`) is never treated as proof by itself.
 * This helper is for the separate reconciliation worker only; the import
 * handler must not call it. It never throws and never hides the last status.
 */
export async function deleteAndVerifyArchivedSource(
  deleteOnce: () => Promise<{ ok: boolean; status: number }>,
  verifyAbsentOnce: () => Promise<VerifyAbsentResult>,
  attempts = CLEANUP_ATTEMPTS,
): Promise<CleanupResult> {
  let lastStatus: number | undefined;
  const totalAttempts = Math.max(1, attempts);
  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    let deleteStatus: number;
    try {
      const r = await deleteOnce();
      deleteStatus = r.status;
      if (!r.ok && r.status !== 404) {
        lastStatus = r.status;
        console.error("source_cleanup_failed", r.status);
        continue;
      }
    } catch {
      console.error("source_cleanup_failed", "fetch_error");
      continue;
    }

    try {
      const verification = await verifyAbsentOnce();
      if (verification.verifiedAbsent && verification.method) {
        return { ok: true, verified: true, attempts: attempt, status: deleteStatus, verificationMethod: verification.method };
      }
      lastStatus = verification.status ?? deleteStatus;
      console.error("source_cleanup_unverified", lastStatus);
    } catch {
      console.error("source_cleanup_unverified", "verify_fetch_error");
    }
  }
  return { ok: false, verified: false, attempts: totalAttempts, status: lastStatus };
}

/*
 * Orphan reconciliation (migration `025` + separate worker function):
 * `explorer_private.quran_source_orphans` is durable. The import handler only
 * records/schedules orphans; it never deletes Storage objects. The separate
 * `explorer-quran-reconcile` worker uses `explorer_claim_source_orphan`
 * -> `explorer_reconcile_source_orphan` -> Storage DELETE -> independent
 * absence verification (HEAD/list) -> `explorer_finalize_source_orphan`
 * with storage-verification proof.
 * Retry unreferenced objects only. Objects referenced by any
 * `quran_corpora.source_storage_path` must never be deleted. On ambiguous RPC,
 * keep file + pending not_before and reconcile DB + storage later.
 * `not_before` safety delay; in-flight `quran_import_attempts` block deletion;
 * `delete_failed` retryable. `orphan_cleanup_pending=true` marks retryable
 * cleanup; `deleted` is recorded only after verified Storage absence plus a
 * valid claimed finalize. A DELETE `404` alone is not proof.
 */
