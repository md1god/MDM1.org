/* Free-provider text generation with automatic failover.
 *
 * Keys live only in Worker secrets. Nothing here logs a key, a header or a
 * provider URL that contains one. A provider that returns 401/403/429/5xx or
 * times out is skipped for the rest of the run; the next one is tried.
 *
 * Providers (in default order):
 *   groq, gemini, cerebras, mistral, openrouter, workers-ai, github-models
 * Set AI_ORDER (comma separated) to change the order, and AI_DISABLED to skip.
 */

const TIMEOUT_MS = 20000;

function keyOf(env, name) {
  const v = env && env[name];
  return typeof v === 'string' && v.trim() ? v.trim() : '';
}

async function withTimeout(fn, ms = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function postJson(url, headers, body, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error('provider http ' + res.status);
    err.status = res.status;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('provider returned non-json');
  }
}

function openAiText(data) {
  const c = data && data.choices && data.choices[0];
  const content = c && c.message && c.message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p && p.text) || '').join('');
  return '';
}

const PROVIDERS = {
  async groq(env, prompt, opts) {
    const key = keyOf(env, 'GROQ_API_KEY');
    if (!key) return null;
    const data = await withTimeout((signal) => postJson(
      'https://api.groq.com/openai/v1/chat/completions',
      { authorization: 'Bearer ' + key },
      {
        model: env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: prompt }],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      },
      signal,
    ), opts.timeoutMs);
    return openAiText(data);
  },

  async gemini(env, prompt, opts) {
    const key = keyOf(env, 'GEMINI_API_KEY');
    if (!key) return null;
    const model = env.GEMINI_MODEL || 'gemini-2.0-flash';
    const data = await withTimeout(async (signal) => {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: opts.temperature, maxOutputTokens: opts.maxTokens },
          }),
          signal,
        },
      );
      const text = await res.text();
      if (!res.ok) { const e = new Error('provider http ' + res.status); e.status = res.status; throw e; }
      return JSON.parse(text);
    }, opts.timeoutMs);
    const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    return Array.isArray(parts) ? parts.map((p) => (p && p.text) || '').join('') : '';
  },

  async cerebras(env, prompt, opts) {
    const key = keyOf(env, 'CEREBRAS_API_KEY');
    if (!key) return null;
    const data = await withTimeout((signal) => postJson(
      'https://api.cerebras.ai/v1/chat/completions',
      { authorization: 'Bearer ' + key },
      {
        model: env.CEREBRAS_MODEL || 'llama3.1-8b',
        messages: [{ role: 'user', content: prompt }],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      },
      signal,
    ), opts.timeoutMs);
    return openAiText(data);
  },

  async mistral(env, prompt, opts) {
    const key = keyOf(env, 'MISTRAL_API_KEY');
    if (!key) return null;
    const data = await withTimeout((signal) => postJson(
      'https://api.mistral.ai/v1/chat/completions',
      { authorization: 'Bearer ' + key },
      {
        model: env.MISTRAL_MODEL || 'mistral-small-latest',
        messages: [{ role: 'user', content: prompt }],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      },
      signal,
    ), opts.timeoutMs);
    return openAiText(data);
  },

  async openrouter(env, prompt, opts) {
    const key = keyOf(env, 'OPENROUTER_API_KEY');
    if (!key) return null;
    const model = env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
    const data = await withTimeout((signal) => postJson(
      'https://openrouter.ai/api/v1/chat/completions',
      { authorization: 'Bearer ' + key, 'HTTP-Referer': 'https://mdm1.org', 'X-Title': 'MDM1 shift agent' },
      {
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      },
      signal,
    ), opts.timeoutMs);
    return openAiText(data);
  },

  async 'workers-ai'(env, prompt, opts) {
    if (!env || !env.AI || typeof env.AI.run !== 'function') return null;
    const out = await withTimeout((signal) => env.AI.run(
      env.WORKERS_AI_MODEL || '@cf/meta/llama-3.1-8b-instruct',
      { messages: [{ role: 'user', content: prompt }], max_tokens: opts.maxTokens, temperature: opts.temperature, signal },
    ), opts.timeoutMs);
    return out && typeof out.response === 'string' ? out.response : '';
  },

  async 'github-models'(env, prompt, opts) {
    const key = keyOf(env, 'GITHUB_MODELS_TOKEN') || keyOf(env, 'GITHUB_TOKEN');
    if (!key) return null;
    const data = await withTimeout((signal) => postJson(
      'https://models.github.ai/inference/chat/completions',
      { authorization: 'Bearer ' + key },
      {
        model: env.GITHUB_MODELS_MODEL || 'openai/gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      },
      signal,
    ), opts.timeoutMs);
    return openAiText(data);
  },
};

const DEFAULT_ORDER = ['groq', 'gemini', 'cerebras', 'mistral', 'openrouter', 'workers-ai', 'github-models'];

export function providerOrder(env) {
  const raw = String((env && env.AI_ORDER) || '').trim();
  const disabled = new Set(String((env && env.AI_DISABLED) || '').split(',').map((s) => s.trim()).filter(Boolean));
  const order = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_ORDER;
  return order.filter((name) => PROVIDERS[name] && !disabled.has(name));
}

export function hasAnyProvider(env) {
  if (env && env.AI && typeof env.AI.run === 'function') return true;
  return ['GROQ_API_KEY', 'GEMINI_API_KEY', 'CEREBRAS_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY', 'GITHUB_MODELS_TOKEN', 'GITHUB_TOKEN']
    .some((name) => keyOf(env, name));
}

/* Returns { text, provider } or { text: '', provider: '', errors: [...] }. */
export async function generate(env, prompt, options = {}) {
  const opts = {
    maxTokens: options.maxTokens || 700,
    temperature: options.temperature == null ? 0.4 : options.temperature,
    timeoutMs: options.timeoutMs || TIMEOUT_MS,
  };
  const errors = [];
  for (const name of providerOrder(env)) {
    try {
      const text = await PROVIDERS[name](env, prompt, opts);
      if (typeof text === 'string' && text.trim()) {
        return { text: text.trim(), provider: name, errors };
      }
      // A missing key is not a failure worth reporting.
      if (text !== null) errors.push({ provider: name, error: 'empty reply' });
    } catch (e) {
      errors.push({ provider: name, error: (e && e.name === 'AbortError' ? 'timeout' : (e && e.message) || 'failed').slice(0, 80) });
    }
  }
  return { text: '', provider: '', errors };
}
