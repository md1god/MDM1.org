// office-worker — always-on, text-only Office worker running inside Supabase.
//
// Triggered every minute by pg_cron/pg_net (see migration 012). It:
//   1. creates a rotating "standing duty" draft for the owner when idle
//      (bounded by office_worker_config.duties_per_day / duty_gap_minutes);
//   2. claims queued AI tasks (browser-created or duties) and answers them with
//      the owner's own provider keys from office_user_keys, free models only,
//      in the order OpenCode Zen -> Groq -> OpenRouter;
//   3. writes every result back as `needs_review` so the CEO approves it in
//      Office. It never uses tools, never sends messages, never spends money.
//
// Auth: header `x-worker-token` must equal office_worker_config.token (random,
// service-role-only, never leaves the database except in the cron call).
// Keys, task text and model output are never logged; only counts are.

const env = (name: string): string => (Deno.env.get(name) || '').trim();
const SITE = 'https://mdm1.org';
const MAX_TEXT = 12000;

type Json = Record<string, any>;

function backend(): { url: string; key: string } | null {
  const url = env('SUPABASE_URL').replace(/\/+$/, '');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  return url && key ? { url, key } : null;
}

async function db(path: string, opts: { method?: string; body?: unknown; prefer?: string } = {}): Promise<Response> {
  const b = backend();
  if (!b) throw new Error('backend not configured');
  const headers: Record<string, string> = {
    apikey: b.key, Authorization: `Bearer ${b.key}`, 'Content-Type': 'application/json'
  };
  if (opts.prefer) headers.Prefer = opts.prefer;
  return fetch(`${b.url}/rest/v1${path}`, {
    method: opts.method || 'GET', headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
  });
}

async function rows(path: string): Promise<any[]> {
  const res = await db(path);
  if (!res.ok) throw new Error('db read failed: ' + (await res.text()).slice(0, 160));
  return await res.json();
}

async function rpc(name: string, args: Json): Promise<{ ok: boolean; data: any; error: string }> {
  const res = await db(`/rpc/${name}`, { method: 'POST', body: args });
  const text = await res.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch (_) { /* non-json */ }
  return { ok: res.ok, data, error: res.ok ? '' : String((data && (data.message || data.error)) || text).slice(0, 200) };
}

function secretEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function redact(value: unknown, limit = 300): string {
  return String(value ?? '')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bgsk_[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._~-]{16,}/gi, 'Bearer [REDACTED]')
    .slice(0, limit);
}

/* ── cached public context (fixed allowlisted URLs only; no SSRF surface) ── */
const cache = new Map<string, { at: number; value: any }>();
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function loadAgents(): Promise<{ id: string; name: string; role: string; skills: string }[]> {
  return await cached('agents', 3600_000, async () => {
    try {
      const res = await fetch(`${SITE}/office/data.json`, { signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      const list = Array.isArray(data?.agents) ? data.agents : [];
      return list.filter((a: any) => a && a.id).map((a: any) => ({
        id: String(a.id).slice(0, 60),
        name: String(a.name || a.id).slice(0, 100),
        role: String(a.roleMd || '').slice(0, 7000),
        skills: String(a.skillsMd || '').slice(0, 5000)
      }));
    } catch (_) { return []; }
  });
}

async function siteBrief(): Promise<string> {
  return await cached('brief', 3600_000, async () => {
    try {
      const res = await fetch(`${SITE}/llms.txt`, { signal: AbortSignal.timeout(15000) });
      return (await res.text()).replace(/\s+\n/g, '\n').slice(0, 1500);
    } catch (_) { return ''; }
  });
}

/* ── providers: free models only, same rules as scripts/office_ai_worker.py ── */
const BASES: Record<string, string> = {
  zen: 'https://opencode.ai/zen/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1'
};
const GROQ_FREE = new Set(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']);

function headersFor(provider: string, key: string): Record<string, string> {
  const h: Record<string, string> = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  if (provider === 'openrouter') { h['HTTP-Referer'] = SITE; h['X-Title'] = 'MDM1 Office'; }
  return h;
}

function priceNumbers(v: any): number[] {
  if (v === null || v === undefined || typeof v === 'boolean') return [];
  if (typeof v === 'number') return [v];
  if (typeof v === 'string') { const n = Number(v.trim().replace('$', '')); return Number.isFinite(n) ? [n] : []; }
  if (Array.isArray(v)) return v.flatMap(priceNumbers);
  if (typeof v === 'object') return Object.values(v).flatMap(priceNumbers);
  return [];
}

function isFree(m: any, provider: string): boolean {
  let price = provider === 'zen' ? m.cost : m.pricing;
  if ((price === undefined || price === null) && provider === 'zen') price = m.pricing;
  const nums = priceNumbers(price);
  if (nums.length) return nums.every((n) => n === 0);
  return provider === 'zen' && String(m.id || '').endsWith('-free');
}

function selectModels(provider: string, payload: any): string[] {
  const list: any[] = (Array.isArray(payload) ? payload : payload?.data || []).filter((m: any) => m && m.id);
  let picked: any[] = [];
  if (provider === 'zen') {
    picked = list.filter((m) => (!m.type || m.type === 'chat') && isFree(m, 'zen'));
  } else if (provider === 'groq') {
    picked = list.filter((m) => GROQ_FREE.has(String(m.id)));
  } else {
    picked = list.filter((m) => {
      const out = m.architecture?.output_modalities;
      const textOnly = !out || (out.length === 1 && out[0] === 'text');
      return isFree(m, 'openrouter') && textOnly && !/guard|embed|moderation|batch/i.test(String(m.id));
    }).sort((a, b) => Number(b.context_length || 0) - Number(a.context_length || 0));
  }
  return picked.slice(0, 2).map((m) => String(m.id));
}

async function catalogue(provider: string, key: string): Promise<string[]> {
  return await cached('models:' + provider + ':' + key.slice(-6), 1800_000, async () => {
    const res = await fetch(BASES[provider] + '/models', { headers: headersFor(provider, key), signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return selectModels(provider, await res.json());
  });
}

function extractText(payload: any): string {
  const c = payload?.choices?.[0]?.message?.content;
  if (typeof c === 'string') return c.trim();
  if (Array.isArray(c)) return c.filter((p: any) => p && (p.type === 'text' || p.type === 'output_text')).map((p: any) => String(p.text || '')).join('\n').trim();
  return '';
}

function buildPrompt(task: Json, agent: { name: string; role: string; skills: string } | undefined): { system: string; user: string } {
  const system =
    'أنت موظف مساعد داخل Office لشركة صغيرة. أنجز مخرجاً نصياً واحداً قابلاً للمراجعة بناءً على وصف المهمة ' +
    'والدور الوظيفي أدناه فقط. لا تدّعِ امتلاك بيانات CRM أو الدفاتر أو الملفات أو الحسابات ما لم تكن موجودة ' +
    'حرفياً في وصف المهمة. لا تخترع أرقاماً أو مصادر أو أسعاراً أو نتائج. اذكر ما ينقصك بوضوح. لا تستخدم أدوات ' +
    'ولا تنفذ أو تدّعِ إرسال رسائل أو نشر محتوى أو دفع أموال أو حذف بيانات أو تغيير إعدادات أو التواصل مع أطراف ' +
    'خارجية. أنشئ مسودة/تحليلاً داخلياً فقط؛ النتيجة ستنتظر مراجعة المدير.' +
    '\n\nالدور الوظيفي:\n' + (agent?.role || 'مساعد عام') +
    '\n\nالمهارات:\n' + (agent?.skills || 'تنظيم وتحليل وكتابة');
  const user =
    'اسم الموظف: ' + (agent?.name || task.agent_id || 'موظف Office') +
    '\nعنوان المهمة: ' + String(task.title || '').slice(0, 180) +
    '\nتفاصيل المهمة:\n' + String(task.description || '').slice(0, 6000) +
    '\n\nقدّم المخرج المطلوب، ثم قسم «ما تم التحقق منه» وقسم «ما يحتاج بيانات أو موافقة». ' +
    'عند غياب الأدلة، اذكر ذلك بدلاً من ملء الفراغ بالتخمين.';
  return { system, user };
}

/* Keyless last resort (anonymous, free, no account): used ONLY for server-created
   standing duties, whose prompt holds just the public site brief. Tasks written by the
   user in Office may contain business data and are never sent to it. */
async function keylessAnswer(system: string, user: string): Promise<{ text: string; provider: string; model: string }> {
  const res = await fetch('https://text.pollinations.ai/openai', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(70000),
    body: JSON.stringify({ model: 'openai', max_tokens: 1800, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
  });
  if (!res.ok) throw new Error('pollinations HTTP ' + res.status + ' ' + redact(await res.text(), 160));
  const text = extractText(await res.json());
  if (!text) throw new Error('pollinations: empty answer');
  return { text: redact(text, MAX_TEXT), provider: 'pollinations', model: 'openai' };
}

async function answer(keys: Json, system: string, user: string, allowKeyless = false): Promise<{ text: string; provider: string; model: string; fallbackWhy?: string }> {
  const order: [string, string][] = [
    // Zen's free models answer 429 FreeUsageLimitError to any caller outside the OpenCode app,
    // so it goes last on the server.
    ['groq', String(keys.groqKey || '').trim()],
    ['openrouter', String(keys.openrouterKey || '').trim()],
    ['zen', String(keys.zenKey || '').trim()]
  ];
  const errors: string[] = [];
  for (const [provider, key] of order) {
    if (!key) continue;
    let models: string[] = [];
    try { models = await catalogue(provider, key); } catch (e) { errors.push(provider + ' catalogue: ' + redact((e as Error).message, 120)); continue; }
    if (!models.length) { errors.push(provider + ': no free chat models'); continue; }
    for (const model of models) {
      try {
        const res = await fetch(BASES[provider] + '/chat/completions', {
          method: 'POST', headers: headersFor(provider, key), signal: AbortSignal.timeout(70000),
          body: JSON.stringify({
            model, temperature: 0.25, max_tokens: 1800,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
          })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + redact(await res.text(), 260));
        const text = extractText(await res.json());
        if (!text) throw new Error('empty answer');
        return { text: redact(text, MAX_TEXT), provider, model, fallbackWhy: errors.join(' | ').slice(0, 500) };
      } catch (e) { errors.push(provider + '/' + model + ': ' + redact((e as Error).message, 140)); }
    }
  }
  if (allowKeyless) {
    try { const k = await keylessAnswer(system, user); return { ...k, fallbackWhy: errors.join(' | ').slice(0, 500) }; } catch (e) { errors.push(redact((e as Error).message, 200)); }
  }
  throw new Error(errors.slice(-5).join(' | ') || 'لم تُضبط مفاتيح مزودات النماذج.');
}

/* ── per-user work ─────────────────────────────────────────────────────── */
async function maybeCreateDuty(userId: string, cfg: Json): Promise<boolean> {
  const dutiesPerDay = Number(cfg.duties_per_day) || 0;
  if (dutiesPerDay <= 0) return false;
  const busy = await rows(`/office_ai_task_queue?user_id=eq.${userId}&status=in.(pending,running)&select=id&limit=1`);
  if (busy.length) return false;
  const stateRows = await rows(`/office_worker_state?user_id=eq.${userId}&select=duty_cursor,last_duty_at&limit=1`);
  const st = stateRows[0] || { duty_cursor: 0, last_duty_at: null };
  const gapMs = (Number(cfg.duty_gap_minutes) || 30) * 60_000;
  if (st.last_duty_at && Date.now() - Date.parse(st.last_duty_at) < gapMs) return false;
  const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
  const today = await rows(`/office_ai_task_queue?user_id=eq.${userId}&task_ref=like.srv-*&created_at=gte.${dayStart.toISOString()}&select=id&limit=${dutiesPerDay}`);
  if (today.length >= dutiesPerDay) return false;
  const agents = await loadAgents();
  if (!agents.length) return false;
  const agent = agents[(Number(st.duty_cursor) || 0) % agents.length];
  const brief = await siteBrief();
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 12);
  const ref = `srv-${stamp}-${agent.id}`.slice(0, 80);
  const description =
    'دورة عمل دورية تلقائية من الخادم. اكتب تقريراً قصيراً (حتى 6 نقاط) بصفتك صاحب هذا الدور عن أهم ما تقترح ' +
    'فعله اليوم لمشروع mdm1.org ضمن اختصاصك، مبنياً فقط على نبذة الموقع التالية. حدّد بوضوح ما ينقصك من بيانات.' +
    (brief ? '\n\nنبذة الموقع:\n' + brief : '');
  const ins = await db('/office_ai_task_queue', {
    method: 'POST', prefer: 'return=minimal',
    body: { user_id: userId, task_ref: ref, agent_id: agent.id, title: ('الدورة الدورية — ' + agent.name).slice(0, 180), description, status: 'pending', attempts: 0 }
  });
  if (!ins.ok && ins.status !== 409) return false;
  await db('/office_worker_state?on_conflict=user_id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: { user_id: userId, duty_cursor: (Number(st.duty_cursor) || 0) + 1, last_duty_at: now.toISOString(), updated_at: now.toISOString() }
  });
  return true;
}

async function processUser(userId: string, keys: Json, cfg: Json): Promise<Json> {
  const out = { duty: false, claimed: 0, done: 0, failed: 0, retried: 0 };
  out.duty = await maybeCreateDuty(userId, cfg);
  const claim = await rpc('office_ai_task_claim', { p_user_id: userId, p_limit: Math.max(1, Math.min(Number(cfg.tasks_per_tick) || 1, 3)) });
  if (!claim.ok || !Array.isArray(claim.data)) throw new Error('claim failed: ' + claim.error);
  const agents = await loadAgents();
  for (const task of claim.data) {
    out.claimed++;
    const agent = agents.find((a) => a.id === task.agent_id);
    const { system, user } = buildPrompt(task, agent);
    try {
      const r = await answer(keys, system, user, String(task.task_ref || '').startsWith('srv-'));
      const fin = await rpc('office_ai_task_finish', {
        p_id: task.id, p_user_id: userId, p_status: 'done',
        p_result: { taskStatus: 'needs_review', provider: r.provider, model: r.model, text: r.text, error: '', completedAt: new Date().toISOString(), note: 'office-worker (server)' + (r.fallbackWhy ? ' — fallback: ' + r.fallbackWhy : '') }
      });
      if (fin.ok && fin.data === true) out.done++;
    } catch (e) {
      const message = redact((e as Error).message, 600);
      const finalFail = Number(task.attempts) >= 3;
      await rpc('office_ai_task_finish', {
        p_id: task.id, p_user_id: userId, p_status: finalFail ? 'failed' : 'pending',
        p_result: { taskStatus: 'failed', provider: '', model: '', text: '', error: message, completedAt: new Date().toISOString(), note: 'office-worker (server)' }
      });
      if (finalFail) out.failed++;
      else {
        // Back off 10 minutes so a provider outage is not hammered every minute.
        await db(`/office_ai_task_queue?id=eq.${task.id}`, {
          method: 'PATCH', prefer: 'return=minimal',
          body: { run_after: new Date(Date.now() + 10 * 60_000).toISOString() }
        });
        out.retried++;
      }
      await db('/office_worker_state?on_conflict=user_id', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { user_id: userId, last_error: message.slice(0, 400), updated_at: new Date().toISOString() }
      });
    }
  }
  await db('/office_worker_state?on_conflict=user_id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: { user_id: userId, last_tick_at: new Date().toISOString(), updated_at: new Date().toISOString() }
  });
  return out;
}

Deno.serve(async (req) => {
  const json = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405);
  if (!backend()) return json({ ok: false, error: 'backend not configured' }, 503);
  try {
    const cfgRows = await rows('/office_worker_config?id=eq.1&select=token,enabled,duties_per_day,duty_gap_minutes,tasks_per_tick&limit=1');
    const cfg = cfgRows[0];
    if (!cfg || !secretEquals(req.headers.get('x-worker-token') || '', String(cfg.token || ''))) {
      return json({ ok: false, error: 'unauthorized' }, 401);
    }
    if (!cfg.enabled) return json({ ok: true, skipped: 'disabled' });
    const users = await rows('/office_user_keys?select=user_id,keys&limit=5');
    const results: Json[] = [];
    for (const u of users) {
      const keys = u.keys || {};
      if (!keys.zenKey && !keys.groqKey && !keys.openrouterKey) continue;
      try { results.push(await processUser(String(u.user_id), keys, cfg)); }
      catch (e) { results.push({ error: redact((e as Error).message, 160) }); }
    }
    // Counts only: never keys, task text or model output.
    console.log(JSON.stringify({ evt: 'office_worker_tick', users: results.length, results }));
    return json({ ok: true, users: results.length, results });
  } catch (e) {
    return json({ ok: false, error: redact((e as Error).message, 200) }, 500);
  }
});
