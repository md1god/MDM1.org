// Explorer server relay — fixed upstream allowlist, user JWT auth, no client API secrets.
// Deploy to the mdm1-explorer-staging Supabase project. Never deploy this function with
// verify_jwt=true: it validates the existing production Explorer session itself.
const AUTH_URL = "https://fksjltytevcmpjxzamhp.supabase.co";
const AUTH_PUBLISHABLE_KEY = "sb_publishable_fFnLwsu5bB3w-WRSsYoPWw_M3iLhDS-";
const MAX_BODY = 64_000;
const MAX_PROMPT = 40_000;
const MAX_REQUESTS_PER_MINUTE = 180;
const buckets = new Map<string, { start: number; count: number }>();

const env = (name: string) => (Deno.env.get(name) || "").trim();
const json = (req: Request, value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...cors(req), "content-type": "application/json", "cache-control": "no-store" }
});
function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowed = /^https:\/\/(www\.)?mdm1\.org$/.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "https://mdm1.org",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-office-jwt",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}
function redact(value: unknown, limit = 300) {
  return String(value ?? "").replace(/\bsk-[A-Za-z0-9_-]{12,}/g, "[REDACTED]")
    .replace(/\bgsk_[A-Za-z0-9_-]{12,}/g, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~-]{16,}/gi, "Bearer [REDACTED]").slice(0, limit);
}
class RelayError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
async function authenticate(req: Request, enforceAllowlist = true) {
  const header = req.headers.get("x-office-jwt") || req.headers.get("authorization") || "";
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  if (!token) throw new RelayError(401, "تسجيل الدخول إلى Explorer مطلوب.");
  let response: Response;
  try {
    response = await fetch(AUTH_URL + "/auth/v1/user", {
      headers: { apikey: AUTH_PUBLISHABLE_KEY, Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(12_000)
    });
  } catch { throw new RelayError(502, "تعذر التحقق من جلسة Supabase Auth."); }
  if (!response.ok) throw new RelayError(401, "جلسة Explorer غير صالحة أو انتهت.");
  const user = await response.json();
  const email = String(user?.email || "").trim().toLowerCase();
  const providers = Array.isArray(user?.app_metadata?.providers) ? user.app_metadata.providers.map((x: unknown) => String(x).toLowerCase()) : [String(user?.app_metadata?.provider || '').toLowerCase()];
  if (!email || !(user?.email_confirmed_at || user?.confirmed_at) || !providers.includes("google"))
    throw new RelayError(403, "يلزم حساب Google موثق.");
  const allow = env("EXPLORER_ALLOWED_EMAILS").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const allowed = allow.includes(email);
  if (enforceAllowlist && !allow.length) throw new RelayError(503, "أضف بريد حساب Google إلى سر EXPLORER_ALLOWED_EMAILS في إعدادات Edge Functions.");
  if (enforceAllowlist && !allowed) throw new RelayError(403, "هذا الحساب غير موجود في EXPLORER_ALLOWED_EMAILS.");
  return { id: String(user.id || ""), email, allowed };
}
function rateLimit(userId: string) {
  const now = Date.now(), current = buckets.get(userId);
  if (!current || now - current.start >= 60_000) { buckets.set(userId, { start: now, count: 1 }); return; }
  current.count++;
  if (current.count > MAX_REQUESTS_PER_MINUTE) throw new RelayError(429, "تم تجاوز حد طلبات Explorer (" + MAX_REQUESTS_PER_MINUTE + "/دقيقة)؛ انتظر دقيقة.");
}
async function readBody(req: Request) {
  const text = await req.text();
  if (text.length > MAX_BODY) throw new RelayError(413, "حجم الطلب أكبر من الحد المسموح.");
  try { const value = text ? JSON.parse(text) : {}; if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('shape'); return value; } catch { throw new RelayError(400, "JSON غير صالح أو ليس كائناً."); }
}
async function upstream(url: string, init: RequestInit = {}) {
  let response: Response;
  try { response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(25_000) }); }
  catch { throw new RelayError(502, "تعذر الوصول إلى واجهة المزود من الخادم."); }
  const text = await response.text();
  if (text.length > 4_000_000) throw new RelayError(502, "استجابة المزود تجاوزت الحد الآمن للحجم.");
  let data: any = null;
  try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
  if (!response.ok) {
    const status = response.status === 401 ? 401 : response.status === 403 ? 403 : response.status === 429 ? 429 : response.status >= 500 ? 502 : 400;
    const reason = response.status === 401 ? "مفتاح API مرفوض أو منتهي" : response.status === 403 ? "الحساب أو التوكن لا يملك الصلاحية المطلوبة" : response.status === 429 ? "تجاوزت حصة الطلبات" : "رفض المزود الطلب";
    throw new RelayError(status, reason + " (HTTP " + response.status + ").");
  }
  if (!data || typeof data !== "object") throw new RelayError(502, "استجابة المزود ليست JSON صالحاً.");
  return data;
}
function needSecret(name: string) { const value = env(name); if (!value) throw new RelayError(503, "مفتاح الخادم غير مضبوط: " + name); return value; }

async function tavily(query: string, maxResults = 6, depth = "advanced") {
  const key = needSecret("TAVILY_API_KEY");
  return await upstream("https://api.tavily.com/search", {
    method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ query: query.slice(0, 400), search_depth: depth === "basic" ? "basic" : "advanced",
      max_results: Math.max(1, Math.min(10, Number(maxResults) || 6)), include_answer: false, include_raw_content: true })
  });
}
async function dorar(query: string, limit = 8) {
  const token = needSecret("DORAR_API_TOKEN");
  const url = "https://dorar.net/api/v1/hadith/search?q=" + encodeURIComponent(query.slice(0, 200)) + "&limit=" + Math.max(1, Math.min(10, Number(limit) || 8));
  return await upstream(url, { headers: { Authorization: "Bearer " + token, Accept: "application/json" } });
}
async function sunnah(reference: string) {
  const key = needSecret("SUNNAH_API_KEY");
  const match = /^([a-z0-9-]+):([0-9]+)$/i.exec(reference.trim());
  if (!match) throw new RelayError(400, "صيغة المرجع يجب أن تكون collection:number.");
  const url = "https://api.sunnah.com/v1/hadiths/refs?refs=" + encodeURIComponent(match[1] + ":" + match[2]);
  return await upstream(url, { headers: { "X-API-Key": key, Accept: "application/json" } });
}
const PROVIDERS: Record<string, { base: string; secret: string; kind: string }> = {
  openai: { base: "https://api.openai.com/v1", secret: "OPENAI_API_KEY", kind: "openai" },
  anthropic: { base: "https://api.anthropic.com", secret: "ANTHROPIC_API_KEY", kind: "anthropic" },
  google: { base: "https://generativelanguage.googleapis.com", secret: "GOOGLE_API_KEY", kind: "google" },
  groq: { base: "https://api.groq.com/openai/v1", secret: "GROQ_API_KEY", kind: "openai" },
  openrouter: { base: "https://openrouter.ai/api/v1", secret: "OPENROUTER_API_KEY", kind: "openai" },
  opencode: { base: "https://opencode.ai/zen/v1", secret: "OPENCODE_ZEN_API_KEY", kind: "openai" }
};
function providerName(value: unknown) {
  const name = String(value || "").toLowerCase();
  if (name === "openai-compatible") return "openai";
  if (!PROVIDERS[name]) throw new RelayError(400, "مزود النموذج غير مدعوم في الوسيط الآمن.");
  return name;
}
async function modelRequest(providerInput: unknown, modelInput: unknown, systemInput: unknown, promptInput: unknown, maxTokensInput: unknown, testOnly = false) {
  const name = providerName(providerInput), cfg = PROVIDERS[name], key = needSecret(cfg.secret);
  const model = String(modelInput || "").trim().slice(0, 200);
  if (!model) throw new RelayError(400, "معرّف النموذج مطلوب.");
  const system = testOnly ? "Respond only with OK." : String(systemInput || "");
  const prompt = testOnly ? "ping" : String(promptInput || "");
  if (system.length > 8_000) throw new RelayError(413, "تعليمات النظام تجاوزت حد 8000 حرف؛ لم يتم اقتطاعها بصمت.");
  if (prompt.length > MAX_PROMPT) throw new RelayError(413, "موجه البحث تجاوز حد " + MAX_PROMPT + " حرفاً؛ قسّم المهمة بدلاً من حذف الأدلة تلقائياً.");
  const maxTokens = testOnly ? 8 : Math.max(1, Math.min(4096, Number(maxTokensInput) || 1200));
  const started = Date.now();
  if (cfg.kind === "anthropic") {
    const data = await upstream(cfg.base + "/v1/messages", {
      method: "POST", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: prompt }] })
    });
    const text = Array.isArray(data.content) ? data.content.filter((x: any) => x.type === "text").map((x: any) => x.text || "").join("\n") : "";
    if (!text.trim()) throw new RelayError(502, "أعاد مزود النموذج إجابة فارغة.");
    return { text, provider: name, model, usage: data.usage || null, latencyMs: Date.now() - started };
  }
  if (cfg.kind === "google") {
    const data = await upstream(cfg.base + "/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: (system ? system + "\n\n" : "") + prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens } })
    });
    const text = data.candidates?.[0]?.content?.parts?.map((x: any) => x.text || "").join("\n") || "";
    if (!text.trim()) throw new RelayError(502, "أعاد مزود النموذج إجابة فارغة.");
    return { text, provider: name, model, usage: data.usageMetadata || null, latencyMs: Date.now() - started };
  }
  const headers: Record<string, string> = { "content-type": "application/json", Authorization: "Bearer " + key };
  if (name === "openrouter") { headers["HTTP-Referer"] = "https://mdm1.org"; headers["X-Title"] = "MDM1 Explorer"; }
  const data = await upstream(cfg.base + "/chat/completions", {
    method: "POST", headers,
    body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      temperature: testOnly ? 0 : 0.2, [name === "groq" ? "max_completion_tokens" : "max_tokens"]: maxTokens })
  });
  const content = data.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((x: any) => x.text || "").join("\n") : "";
  if (!text.trim()) throw new RelayError(502, "أعاد مزود النموذج إجابة فارغة.");
  return { text, provider: name, model, usage: data.usage || null, latencyMs: Date.now() - started };
}
async function listModels(providerInput: unknown) {
  const name = providerName(providerInput), cfg = PROVIDERS[name], key = needSecret(cfg.secret);
  if (name === "google") {
    const data = await upstream(cfg.base + "/v1beta/models?pageSize=1000", { headers: { "x-goog-api-key": key } });
    return (data.models || []).filter((m: any) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"))
      .map((m: any) => String(m.name || "").replace(/^models\//, "")).filter(Boolean);
  }
  const headers: Record<string, string> = { Authorization: "Bearer " + key };
  let url = cfg.base + "/models";
  if (name === "anthropic") { headers["x-api-key"] = key; headers["anthropic-version"] = "2023-06-01"; url = cfg.base + "/v1/models?limit=1000"; }
  const data = await upstream(url, { headers });
  return (Array.isArray(data.data) ? data.data : []).map((m: any) => String(m.id || "")).filter(Boolean);
}
async function testSource(source: string) {
  const started = Date.now();
  if (source === "tavily") { const d = await tavily("Explorer API connectivity check", 1, "basic"); if (!Array.isArray(d.results)) throw new RelayError(502, "مخطط استجابة Tavily غير متوقع."); return { source, ok: true, resultCount: d.results.length, latencyMs: Date.now() - started }; }
  if (source === "dorar") { const d = await dorar("الله", 1); if (!Array.isArray(d.data) && !Array.isArray(d.results)) throw new RelayError(502, "مخطط استجابة الدرر غير متوقع."); return { source, ok: true, resultCount: (d.data || d.results).length, latencyMs: Date.now() - started }; }
  if (source === "sunnah") { const key = needSecret("SUNNAH_API_KEY"); const d = await upstream("https://api.sunnah.com/v1/collections?limit=1", { headers: { "X-API-Key": key, Accept: "application/json" } }); if (!Array.isArray(d.data)) throw new RelayError(502, "مخطط استجابة Sunnah.com غير متوقع."); return { source, ok: true, resultCount: d.data.length, latencyMs: Date.now() - started }; }
  throw new RelayError(400, "مصدر غير معروف.");
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "method not allowed" }, 405);
  try {
    const user = await authenticate(req, false);
    rateLimit(user.id);
    const body = await readBody(req);
    const action = String(body.action || "");
    if (action === "whoami") {
      const allow = env("EXPLORER_ALLOWED_EMAILS").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
      return json(req, { ok: true, email: user.email, allowed: allow.includes(user.email), allowlistConfigured: allow.length > 0 });
    }
    if (!user.allowed) {
      const allow = env("EXPLORER_ALLOWED_EMAILS").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
      if (!allow.length) throw new RelayError(503, "أضف بريد حساب Google إلى سر EXPLORER_ALLOWED_EMAILS في إعدادات Edge Functions.");
      throw new RelayError(403, "هذا الحساب غير موجود في EXPLORER_ALLOWED_EMAILS.");
    }
    if (action === "health") return json(req, { ok: true, sources: {
      tavily: !!env("TAVILY_API_KEY"), dorar: !!env("DORAR_API_TOKEN"), sunnah: !!env("SUNNAH_API_KEY")
    }, providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, !!env(v.secret)])) });
    if (action === "test_source") return json(req, await testSource(String(body.source || "")));
    if (action === "search_web") {
      if (body.consent !== true) throw new RelayError(403, "موافقة البحث الخارجي مطلوبة قبل إرسال نص السؤال.");
      const d = await tavily(String(body.query || ""), Number(body.maxResults) || 6, String(body.depth || "advanced"));
      return json(req, { results: Array.isArray(d.results) ? d.results : [] });
    }
    if (action === "search_dorar") {
      if (body.consent !== true) throw new RelayError(403, "موافقة البحث الحديثي الخارجي مطلوبة.");
      const d = await dorar(String(body.query || ""), Number(body.limit) || 8);
      return json(req, { data: Array.isArray(d.data) ? d.data : (Array.isArray(d.results) ? d.results : []) });
    }
    if (action === "fetch_sunnah") {
      if (body.consent !== true) throw new RelayError(403, "موافقة استرجاع الحديث الخارجي مطلوبة.");
      const d = await sunnah(String(body.reference || ""));
      return json(req, { data: Array.isArray(d.data) ? d.data : [] });
    }
    if (action === "test_model_provider") {
      const result = await modelRequest(body.provider, body.model, "", "ping", 8, true);
      return json(req, { ok: true, provider: result.provider, model: result.model, latencyMs: result.latencyMs });
    }
    if (action === "list_models") return json(req, { models: await listModels(body.provider) });
    if (action === "generate_model") {
      if (body.consentSendData !== true) throw new RelayError(403, "موافقة إرسال السؤال والمقتطفات إلى مزود النموذج مطلوبة.");
      const result = await modelRequest(body.provider, body.model, body.system, body.prompt, body.maxTokens, false);
      return json(req, result);
    }
    throw new RelayError(400, "إجراء غير معروف.");
  } catch (error) {
    const status = error instanceof RelayError ? error.status : 500;
    return json(req, { ok: false, error: redact(error instanceof Error ? error.message : error) }, status);
  }
});
