// Separate orphan-reconciliation worker core for Explorer Quran imports.
//
// Safety contract:
// - This code is never called by the import handler.
// - A claimed orphan is rechecked in Postgres (`explorer_reconcile_source_orphan`)
//   before any Storage DELETE.
// - A DELETE response (including 404) is never proof. `deleted` is finalized
//   only after an independent Storage absence check (HEAD, then list fallback)
//   succeeds, and Postgres `explorer_finalize_source_orphan` revalidates the
//   claim/lease plus post-claim verification proof.
// - If this worker dies after DELETE/verification but before finalize, the
//   lease expires, a later claim fences out the old token, DELETE is retried
//   (404 is expected), absence is re-verified, and finalize succeeds then.

export const RECONCILE_BUCKET = "explorer-quran-source";
export const DEFAULT_DELETE_ATTEMPTS = 2;

export type StorageVerificationMethod = "head_404" | "list_absent" | "info_404";

export type ClaimedOrphan = {
  id: string;
  bucket?: string | null;
  source_storage_path: string;
  claim_token: string;
  status?: string | null;
  claimed_at?: string | null;
  lease_until?: string | null;
  not_before?: string | null;
};

export type ReconcileResult = {
  ok: boolean;
  can_delete?: boolean;
  status?: string;
  claimed_at?: string | null;
  lease_until?: string | null;
};

export type FinalizeResult = {
  ok: boolean;
  status?: string;
};

export type FinalizeArgs = {
  id: string;
  claimToken: string;
  status: "deleted" | "delete_failed" | "pending" | "orphan_candidate" | "conflict" | "referenced";
  reason: string;
  retryAfterSeconds?: number;
  storageVerified?: boolean;
  storageVerifiedAt?: string;
  storageVerifiedMethod?: StorageVerificationMethod;
};

export type StorageOperationResult = { ok: boolean; status: number };

export type VerifyAbsentResult = {
  verifiedAbsent: boolean;
  method?: StorageVerificationMethod;
  status?: number;
};

export type ReconcileDeps = {
  reconcile: (sourceStoragePath: string, claimToken: string) => Promise<ReconcileResult>;
  deleteObject: (bucket: string, sourceStoragePath: string) => Promise<StorageOperationResult>;
  verifyAbsent: (bucket: string, sourceStoragePath: string) => Promise<VerifyAbsentResult>;
  finalize: (args: FinalizeArgs) => Promise<FinalizeResult>;
  now?: () => Date;
  deleteAttempts?: number;
};

export type OrphanOutcomeKind =
  | "deleted"
  | "delete_failed"
  | "referenced"
  | "waiting"
  | "in_flight"
  | "not_deleted"
  | "finalize_failed"
  | "error";

export type OrphanOutcome = {
  outcome: OrphanOutcomeKind;
  status?: string;
  verificationMethod?: StorageVerificationMethod;
};

function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

async function safeFinalize(deps: ReconcileDeps, args: FinalizeArgs): Promise<FinalizeResult> {
  try {
    return await deps.finalize(args);
  } catch {
    return { ok: false, status: "finalize_error" };
  }
}

export async function processClaimedOrphan(orphan: ClaimedOrphan, deps: ReconcileDeps): Promise<OrphanOutcome> {
  const bucket = typeof orphan.bucket === "string" && orphan.bucket.length > 0 ? orphan.bucket : RECONCILE_BUCKET;
  if (
    !isUuid(orphan.id) ||
    !isUuid(orphan.claim_token) ||
    typeof orphan.source_storage_path !== "string" ||
    orphan.source_storage_path.trim().length === 0 ||
    bucket !== RECONCILE_BUCKET
  ) {
    return { outcome: "error", status: "invalid_claim" };
  }

  const path = orphan.source_storage_path;
  const token = orphan.claim_token;
  const now = deps.now || (() => new Date());

  let recon: ReconcileResult;
  try {
    recon = await deps.reconcile(path, token);
  } catch {
    const fin = await safeFinalize(deps, {
      id: orphan.id,
      claimToken: token,
      status: "delete_failed",
      reason: "reconcile_failed",
      retryAfterSeconds: 300,
    });
    return fin.ok ? { outcome: "delete_failed", status: "reconcile_failed" } : { outcome: "finalize_failed", status: "reconcile_failed" };
  }

  if (!recon || recon.ok !== true) {
    const fin = await safeFinalize(deps, {
      id: orphan.id,
      claimToken: token,
      status: "delete_failed",
      reason: "reconcile_not_ok",
      retryAfterSeconds: 300,
    });
    return fin.ok ? { outcome: "delete_failed", status: "reconcile_not_ok" } : { outcome: "finalize_failed", status: "reconcile_not_ok" };
  }

  if (recon.can_delete !== true) {
    const status = recon.status || "not_deleted";
    if (status === "referenced") {
      const fin = await safeFinalize(deps, {
        id: orphan.id,
        claimToken: token,
        status: "referenced",
        reason: "referenced_by_quran_corpora",
      });
      return fin.ok
        ? { outcome: "referenced", status: fin.status || status }
        : { outcome: "finalize_failed", status };
    }
    if (status === "waiting") {
      // Do not shorten the safety delay. Leave the claim to its lease; a later
      // claim after `not_before` will recheck from scratch.
      return { outcome: "waiting", status };
    }
    if (status === "in_flight") {
      const fin = await safeFinalize(deps, {
        id: orphan.id,
        claimToken: token,
        status: "pending",
        reason: "import_in_flight",
        retryAfterSeconds: 60,
      });
      return fin.ok ? { outcome: "in_flight", status } : { outcome: "finalize_failed", status };
    }
    return { outcome: "not_deleted", status };
  }

  const attempts = Math.max(1, deps.deleteAttempts ?? DEFAULT_DELETE_ATTEMPTS);
  let lastStatus: number | undefined;
  let verification: VerifyAbsentResult | null = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    let del: StorageOperationResult;
    try {
      del = await deps.deleteObject(bucket, path);
    } catch {
      continue;
    }
    if (!del.ok && del.status !== 404) {
      lastStatus = del.status;
      continue;
    }

    let ver: VerifyAbsentResult;
    try {
      ver = await deps.verifyAbsent(bucket, path);
    } catch {
      lastStatus = del.status;
      continue;
    }
    if (ver.verifiedAbsent && ver.method) {
      verification = ver;
      lastStatus = del.status;
      break;
    }
    lastStatus = ver.status ?? del.status;
  }

  if (!verification || !verification.method) {
    const fin = await safeFinalize(deps, {
      id: orphan.id,
      claimToken: token,
      status: "delete_failed",
      reason: "storage_not_verified_absent",
      retryAfterSeconds: 300,
    });
    return fin.ok
      ? { outcome: "delete_failed", status: lastStatus !== undefined ? `storage_status_${lastStatus}` : "storage_not_verified_absent" }
      : { outcome: "finalize_failed", status: "storage_not_verified_absent" };
  }

  const fin = await safeFinalize(deps, {
    id: orphan.id,
    claimToken: token,
    status: "deleted",
    reason: "storage_absent_verified",
    storageVerified: true,
    storageVerifiedAt: now().toISOString(),
    storageVerifiedMethod: verification.method,
  });

  if (fin.ok && fin.status !== "referenced") {
    // Postgres revalidates reference/in-flight/proof timing. Only a `deleted`
    // (or unspecified-ok legacy) final status counts as deleted here.
    if (!fin.status || fin.status === "deleted") {
      return { outcome: "deleted", status: "deleted", verificationMethod: verification.method };
    }
  }
  if (fin.ok && fin.status === "referenced") {
    return { outcome: "referenced", status: "referenced", verificationMethod: verification.method };
  }
  return { outcome: "finalize_failed", status: fin.status || "finalize_failed", verificationMethod: verification.method };
}

export async function processClaimedOrphans(
  orphans: ClaimedOrphan[],
  deps: ReconcileDeps,
): Promise<{ outcomes: OrphanOutcome[]; summary: Record<OrphanOutcomeKind, number> }> {
  const summary: Record<OrphanOutcomeKind, number> = {
    deleted: 0,
    delete_failed: 0,
    referenced: 0,
    waiting: 0,
    in_flight: 0,
    not_deleted: 0,
    finalize_failed: 0,
    error: 0,
  };
  const outcomes: OrphanOutcome[] = [];
  for (const orphan of orphans) {
    let outcome: OrphanOutcome;
    try {
      outcome = await processClaimedOrphan(orphan, deps);
    } catch {
      outcome = { outcome: "error", status: "unexpected_error" };
    }
    outcomes.push(outcome);
    summary[outcome.outcome] += 1;
  }
  return { outcomes, summary };
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function storageBase(supabaseUrl: string): string {
  return supabaseUrl.replace(/\/+$/, "");
}

export function storageObjectUrl(supabaseUrl: string, bucket: string, sourceStoragePath: string): string {
  const encodedPath = sourceStoragePath.split("/").map(encodeURIComponent).join("/");
  return `${storageBase(supabaseUrl)}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
}

function authHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
  };
}

export async function deleteStorageObject(
  fetchFn: FetchLike,
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  sourceStoragePath: string,
): Promise<StorageOperationResult> {
  try {
    const res = await fetchFn(storageObjectUrl(supabaseUrl, bucket, sourceStoragePath), {
      method: "DELETE",
      headers: authHeaders(serviceKey),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

function listItemMatches(item: unknown, prefix: string, name: string, fullPath: string): boolean {
  if (!item || typeof item !== "object") return false;
  const rec = item as Record<string, unknown>;
  const itemName = typeof rec.name === "string" ? rec.name : "";
  const itemId = typeof rec.id === "string" ? rec.id : "";
  if (itemName === fullPath || itemId === fullPath) return true;
  if (itemName === name) return true;
  if (prefix.length > 0 && `${prefix}/${itemName}` === fullPath) return true;
  return false;
}

/**
 * Independent absence check. Primary: HEAD object -> 404.
 * Fallback: list the parent prefix and require a successful array with no
 * exact match. Any auth/throttling/5xx/invalid response is NOT verified.
 */
export async function verifyStorageObjectAbsent(
  fetchFn: FetchLike,
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  sourceStoragePath: string,
): Promise<VerifyAbsentResult> {
  try {
    const head = await fetchFn(storageObjectUrl(supabaseUrl, bucket, sourceStoragePath), {
      method: "HEAD",
      headers: authHeaders(serviceKey),
    });
    if (head.status === 404) return { verifiedAbsent: true, method: "head_404", status: 404 };
    if (head.ok) return { verifiedAbsent: false, status: head.status };
    // Fall through only for inconclusive HEAD results (405/501/5xx/etc.).
    if (head.status === 401 || head.status === 403) return { verifiedAbsent: false, status: head.status };
  } catch {
    // Network failure on HEAD is inconclusive; list fallback below still must succeed cleanly.
  }

  const parts = sourceStoragePath.split("/");
  const name = parts[parts.length - 1] || "";
  const prefix = parts.slice(0, -1).join("/");
  try {
    const res = await fetchFn(`${storageBase(supabaseUrl)}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: "POST",
      headers: { ...authHeaders(serviceKey), "content-type": "application/json" },
      body: JSON.stringify({
        prefix,
        limit: 100,
        offset: 0,
        search: name,
        sortBy: { column: "name", order: "asc" },
      }),
    });
    if (!res.ok) return { verifiedAbsent: false, status: res.status };
    let rows: unknown;
    try {
      rows = await res.json();
    } catch {
      return { verifiedAbsent: false, status: res.status };
    }
    if (!Array.isArray(rows)) return { verifiedAbsent: false, status: res.status };
    const exists = rows.some((row) => listItemMatches(row, prefix, name, sourceStoragePath));
    return exists
      ? { verifiedAbsent: false, status: res.status }
      : { verifiedAbsent: true, method: "list_absent", status: res.status };
  } catch {
    return { verifiedAbsent: false, status: 0 };
  }
}
