// Explorer Quran orphan-reconciliation worker (separate from the import handler).
//
// Trigger this function from an external scheduler only. It claims durable
// orphans in Postgres, rechecks them, deletes only verified-unreferenced
// Storage objects, independently verifies absence, then finalizes in Postgres
// with storage-verification proof. It is never invoked by the import handler.
//
// Auth: fail closed. Callers must present either the service-role key as a
// Bearer token or the dedicated `x-reconcile-secret` header configured as
// `EXPLORER_RECONCILE_SECRET`. No paths, secrets, or file contents are logged
// or returned; responses contain counts only.

import {
  deleteStorageObject,
  processClaimedOrphans,
  RECONCILE_BUCKET,
  verifyStorageObjectAbsent,
  type ClaimedOrphan,
  type FetchLike,
  type FinalizeArgs,
} from "./core.ts";

const env = (name: string): string => (Deno.env.get(name) || "").trim();
const SUPABASE_URL = env("SUPABASE_URL").replace(/\/+$/, "");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const RECONCILE_SECRET = env("EXPLORER_RECONCILE_SECRET");

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;
const MAX_BODY_BYTES = 64 * 1024;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function secretEquals(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false;
  const [a, b] = await Promise.all([sha256Hex(provided), sha256Hex(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function isAuthorized(req: Request): Promise<boolean> {
  if (!SERVICE_KEY) return false;
  const authorization = req.headers.get("authorization") || "";
  const bearer = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (bearer && (await secretEquals(bearer, SERVICE_KEY))) return true;
  const secretHeader = req.headers.get("x-reconcile-secret") || "";
  if (RECONCILE_SECRET && secretHeader && (await secretEquals(secretHeader, RECONCILE_SECRET))) return true;
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function rpc(name: string, body: Record<string, unknown>, fetchFn: FetchLike = fetch): Promise<unknown> {
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`rpc_${name}_failed_${res.status}`);
  return await res.json();
}

function parseClaimedOrphans(value: unknown): ClaimedOrphan[] {
  if (!Array.isArray(value)) return [];
  const out: ClaimedOrphan[] = [];
  for (const row of value) {
    if (!isRecord(row)) continue;
    if (typeof row.id !== "string" || typeof row.source_storage_path !== "string" || typeof row.claim_token !== "string") continue;
    out.push({
      id: row.id,
      bucket: typeof row.bucket === "string" ? row.bucket : RECONCILE_BUCKET,
      source_storage_path: row.source_storage_path,
      claim_token: row.claim_token,
      status: typeof row.status === "string" ? row.status : null,
      claimed_at: typeof row.claimed_at === "string" ? row.claimed_at : null,
      lease_until: typeof row.lease_until === "string" ? row.lease_until : null,
      not_before: typeof row.not_before === "string" ? row.not_before : null,
    });
  }
  return out;
}

async function readLimit(req: Request): Promise<number> {
  const header = req.headers.get("content-length");
  if (header !== null && /^\d+$/.test(header) && Number(header) > MAX_BODY_BYTES) {
    throw new Error("request_too_large");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new Error("request_too_large");
  if (!text.trim()) return DEFAULT_LIMIT;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid_json_body");
  }
  if (!isRecord(parsed)) throw new Error("invalid_json_body");
  const rawLimit = parsed.limit;
  if (rawLimit === undefined) return DEFAULT_LIMIT;
  if (typeof rawLimit !== "number" || !Number.isFinite(rawLimit)) throw new Error("invalid_limit");
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(rawLimit)));
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return jsonResponse({ ok: false, error: "worker_not_configured" }, 503);
  if (!(await isAuthorized(req))) return jsonResponse({ ok: false, error: "unauthorized" }, 401);

  let limit: number;
  try {
    limit = await readLimit(req);
  } catch (e) {
    const message = e instanceof Error ? e.message : "invalid_request";
    return jsonResponse({ ok: false, error: message }, message === "request_too_large" ? 413 : 400);
  }

  try {
    const claimedRaw = await rpc("explorer_claim_source_orphan", { p_limit: limit });
    const claimed = parseClaimedOrphans(claimedRaw);

    const { summary } = await processClaimedOrphans(claimed, {
      reconcile: async (sourceStoragePath, claimToken) => {
        const value = await rpc("explorer_reconcile_source_orphan", {
          p_source_storage_path: sourceStoragePath,
          p_claim_token: claimToken,
        });
        const rec = isRecord(value) ? value : {};
        return {
          ok: rec.ok === true,
          can_delete: rec.can_delete === true,
          status: typeof rec.status === "string" ? rec.status : undefined,
          claimed_at: typeof rec.claimed_at === "string" ? rec.claimed_at : null,
          lease_until: typeof rec.lease_until === "string" ? rec.lease_until : null,
        };
      },
      deleteObject: (bucket, sourceStoragePath) =>
        deleteStorageObject(fetch, SUPABASE_URL, SERVICE_KEY, bucket, sourceStoragePath),
      verifyAbsent: (bucket, sourceStoragePath) =>
        verifyStorageObjectAbsent(fetch, SUPABASE_URL, SERVICE_KEY, bucket, sourceStoragePath),
      finalize: async (args: FinalizeArgs) => {
        const value = await rpc("explorer_finalize_source_orphan", {
          p_id: args.id,
          p_claim_token: args.claimToken,
          p_status: args.status,
          p_reason: args.reason,
          p_retry_after: `${args.retryAfterSeconds ?? 300} seconds`,
          p_storage_verified: args.storageVerified === true,
          p_storage_verified_at: args.storageVerifiedAt || null,
          p_storage_verified_method: args.storageVerifiedMethod || null,
        });
        const rec = isRecord(value) ? value : {};
        return {
          ok: rec.ok === true,
          status: typeof rec.status === "string" ? rec.status : undefined,
        };
      },
    });

    return jsonResponse({ ok: true, claimed: claimed.length, ...summary }, 200);
  } catch (e) {
    // Do not leak RPC/Storage details, paths, or secrets. Claimed rows recover
    // by lease expiry on a later run.
    console.error("explorer_quran_reconcile_failed", e instanceof Error ? e.message : "unknown_error");
    return jsonResponse({ ok: false, error: "reconcile_failed" }, 502);
  }
}

if (import.meta.main) Deno.serve(handler);
