// Explorer Quran import endpoint.
// Authenticates the Supabase user, hashes the exact uploaded HTML bytes,
// parses the source independently on the server, archives it privately,
// then atomically imports and validates all 6,236 ayahs through a restricted RPC.

import { parseHTML } from "npm:linkedom@0.18.12";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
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

function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

function sha256Hex(bytes: Uint8Array): Promise<string> {
  return crypto.subtle.digest("SHA-256", bytes).then((digest) =>
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
  );
}

function parseArabicDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

function extractCorpus(html: string): { surahs: Record<string, unknown>[]; ayahCount: number } {
  const { document } = parseHTML(html);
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
      const clone = paragraph.cloneNode(true) as Element;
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

async function authUser(accessToken: string): Promise<{ id: string }> {
  const result = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: PUBLIC_KEY, authorization: `Bearer ${accessToken}` },
  });
  if (!result.ok) fail("authentication_required", 401);
  const user = await result.json();
  if (!user || typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id)) {
    fail("authentication_required", 401);
  }
  return { id: user.id };
}

async function deleteArchivedSource(path: string): Promise<void> {
  const result = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: "DELETE",
    headers: { apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!result.ok && result.status !== 404) {
    // Do not log credentials, file contents, or user identifiers.
    console.error("source_cleanup_failed", result.status);
  }
}

Deno.serve(async (req: Request) => {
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
  try {
    const authorization = req.headers.get("authorization") || "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    if (!token) fail("authentication_required", 401);
    const user = await authUser(token);

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) fail("multipart_form_required");
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) fail("html_file_required");
    if (file.size <= 0 || file.size > MAX_FILE_BYTES) fail("file_size_invalid");
    if (!/\.html?$/i.test(file.name || "")) fail("html_file_required");
    if (file.type && !["text/html", "application/xhtml+xml"].includes(file.type.toLowerCase())) {
      fail("html_content_type_invalid");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const sourceHash = await sha256Hex(bytes);
    const html = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const corpus = extractCorpus(html);

    const path = `${user.id}/${sourceHash}/${crypto.randomUUID()}.html`;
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
    if (!upload.ok) fail("source_archive_failed", 502);

    const rpc = await fetch(`${SUPABASE_URL}/rest/v1/rpc/explorer_import_quran_corpus`, {
      method: "POST",
      headers: {
        apikey: SERVICE_KEY,
        authorization: `Bearer ${SERVICE_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_owner_id: user.id,
        p_source_file_name: (file.name || "quran.html").replaceAll("/", "_").replaceAll("\\", "_").replace(/[\u0000-\u001f]/g, "_").slice(0, 180),
        p_source_sha256: sourceHash,
        p_source_bytes: bytes.byteLength,
        p_source_storage_path: path,
        p_surahs: corpus.surahs,
      }),
    });
    const rpcText = await rpc.text();
    let result: Record<string, unknown> = {};
    try { result = JSON.parse(rpcText); } catch { /* handled below */ }
    if (!rpc.ok || result.ok !== true) fail("corpus_import_failed", 422);

    if (result.status === "already_imported") {
      await deleteArchivedSource(path);
    }
    archivedPath = null;
    return response({
      ok: true,
      status: result.status,
      corpus_id: result.corpus_id,
      source_sha256: sourceHash,
      source_bytes: bytes.byteLength,
      validation: result.validation || null,
      provenance: "user_supplied_html; source lineage, riwayah and license remain unverified",
    }, 200, origin);
  } catch (error) {
    if (archivedPath) await deleteArchivedSource(archivedPath);
    const status = Number((error as { status?: number }).status) || 400;
    const message = error instanceof Error ? error.message : "import_failed";
    return response({ ok: false, error: message }, status, origin);
  }
});
