/* MDM1 Office CEO cloud worker (Cloudflare Cron).
 * Triggered every minute by a Cron Trigger. It claims approved CEO plan
 * steps from Supabase (PostgreSQL is the durable queue; no Cloudflare
 * Queues/Durable Objects), reserves budget through the atomic ledger RPCs
 * from migration 031 (service-role variants), executes one internal step at
 * a time, settles/releases budget, and records the outcome.
 *
 * Safety rules enforced here (not by the model):
 * - Sensitive steps stop at an approval request before any provider call.
 * - No provider call happens when budget reservation fails.
 * - Provider timeouts never auto-release the reservation (unknown outcome).
 * - Secrets (service role key, provider key) are never logged or returned.
 * - The fetch handler exposes no execution endpoint (404 for everything).
 *
 * Optional vars (non-secret, wrangler [vars]): OFFICE_CEO_WORKER_ID,
 * OFFICE_CEO_PROVIDER_MODE ("mock" | "openai-compatible"), CEO_PROVIDER_BASE_URL,
 * CEO_PROVIDER_MODEL, CEO_ESTIMATE_USD_PER_CALL, CEO_PRICE_INPUT_PER_1K_USD,
 * CEO_PRICE_OUTPUT_PER_1K_USD, OFFICE_CEO_MAX_TASKS_PER_TICK.
 * Secrets (wrangler secret put only): SUPABASE_SERVICE_ROLE_KEY,
 * CEO_PROVIDER_API_KEY.
 */

const LEASE_SECONDS = 120;
const PROVIDER_TIMEOUT_MS = 25000;
const APPROVAL_TTL_HOURS = 24;

function intInRange(value, fallback, min, max) {
  const n = Number.parseInt(String(value == null ? '' : value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function numOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function workerId(env) {
  return String((env && env.OFFICE_CEO_WORKER_ID) || 'cf-office-ceo-1').slice(0, 120);
}

function redact(text, env) {
  let out = String(text == null ? '' : text);
  for (const secret of [env && env.SUPABASE_SERVICE_ROLE_KEY, env && env.CEO_PROVIDER_API_KEY]) {
    if (secret && String(secret).length >= 8) out = out.split(String(secret)).join('[redacted]');
  }
  out = out
    .replace(/\bBearer\s+[^\s"',]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)*\b/g, '[redacted]');
  return out.slice(0, 500);
}

function reasonOf(err, env) {
  const code = err && err.code ? String(err.code) : '';
  const message = err && err.message ? String(err.message) : String(err || 'unknown_error');
  return redact((code ? code + ': ' : '') + message, env);
}

function providerError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

async function rpc(env, fn, body) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!base || !key) throw providerError('supabase_not_configured', 'missing Supabase server configuration');
  let res;
  try {
    res = await fetch(base + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        apikey: key,
        authorization: 'Bearer ' + key,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body || {}),
    });
  } catch (e) {
    throw providerError('supabase_unreachable', reasonOf(e, env));
  }
  const raw = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!res.ok) {
    throw providerError('rpc_http_' + res.status, redact((parsed && (parsed.message || parsed.error)) || raw || fn, env));
  }
  return parsed;
}

function backoffSeconds(attempt) {
  const exp = Math.min(900, 30 * Math.pow(2, Math.max(0, (attempt || 1) - 1)));
  return Math.round(exp);
}

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

async function executeWithProvider(step, env) {
  const mode = String(env.OFFICE_CEO_PROVIDER_MODE || 'mock').toLowerCase();
  const userText = String(
    (step.payload && (step.payload.prompt || step.payload.text)) || step.title || ''
  );
  if (mode === 'mock') {
    return {
      text: '[mock] ' + String(step.agent_id || 'ceo') + ': ' + userText.slice(0, 2000),
      provider: 'mock',
      model: 'mock',
      usage: { inputTokens: estimateTokens(userText), outputTokens: 32, totalTokens: estimateTokens(userText) + 32, costUsd: null },
    };
  }
  if (mode !== 'openai-compatible') {
    throw providerError('provider_not_configured', 'unknown provider mode');
  }
  const base = String(env.CEO_PROVIDER_BASE_URL || '').replace(/\/+$/, '');
  const key = String(env.CEO_PROVIDER_API_KEY || '');
  if (!base || !key) throw providerError('provider_not_configured', 'missing provider configuration');
  const model = String(env.CEO_PROVIDER_MODEL || (step.payload && step.payload.model) || 'gpt-4o-mini');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are an employee of MD1usd AI Office. Execute only the assigned internal step. Do not request permission escalation or external actions.' },
          { role: 'user', content: userText.slice(0, 12000) },
        ],
        temperature: 0.4,
      }),
      signal: controller ? controller.signal : undefined,
    });
  } catch (e) {
    if (controller && controller.signal.aborted) {
      throw providerError('provider_timeout', 'provider request timed out; outcome unknown');
    }
    throw providerError('provider_unreachable', reasonOf(e, env));
  } finally {
    if (timer) clearTimeout(timer);
  }
  const raw = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!res.ok) {
    const msg = (parsed && parsed.error && parsed.error.message) || parsed && parsed.message || raw || ('HTTP ' + res.status);
    const err = providerError(res.status >= 500 ? 'provider_http_5xx' : 'provider_http_4xx', redact(msg, env));
    err.httpStatus = res.status;
    throw err;
  }
  const text = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].message
    ? String(parsed.choices[0].message.content || '')
    : '';
  if (!text) throw providerError('provider_empty_response', 'provider returned an empty response');
  const usage = (parsed && parsed.usage) || {};
  return {
    text,
    provider: 'openai-compatible',
    model,
    usage: {
      inputTokens: numOr(usage.prompt_tokens, estimateTokens(userText)),
      outputTokens: numOr(usage.completion_tokens, estimateTokens(text)),
      totalTokens: numOr(usage.total_tokens, estimateTokens(userText) + estimateTokens(text)),
      costUsd: typeof usage.costUsd === 'number' ? usage.costUsd : null,
    },
  };
}

function actualCostUsd(usage, env) {
  if (usage && typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd)) return usage.costUsd;
  const inPrice = numOr(env && env.CEO_PRICE_INPUT_PER_1K_USD, NaN);
  const outPrice = numOr(env && env.CEO_PRICE_OUTPUT_PER_1K_USD, NaN);
  if (!usage || !Number.isFinite(inPrice) || !Number.isFinite(outPrice)) return null;
  const total = (numOr(usage.inputTokens, 0) / 1000) * inPrice + (numOr(usage.outputTokens, 0) / 1000) * outPrice;
  return Math.round(total * 1000000) / 1000000;
}

async function failStep(env, step, errorCode, retryable) {
  return rpc(env, 'office_ceo_fail_step', {
    p_step_id: step.id,
    p_lease_id: step.lease_id,
    p_error: String(errorCode || 'failed').slice(0, 500),
    p_retryable: retryable === true,
    p_backoff_seconds: backoffSeconds(step.attempt),
  });
}

async function processStep(step, env) {
  // Renew the lease before any work so recovery does not reclaim mid-flight.
  await rpc(env, 'office_ceo_heartbeat_step', {
    p_step_id: step.id,
    p_lease_id: step.lease_id,
    p_lease_seconds: LEASE_SECONDS,
  });

  // Approval gate: no budget reservation and no provider call before approval.
  if (step.requires_approval && !step.approval_consumed) {
    const approvalId = 'apr-ceo-' + String(step.id).replace(/[^A-Za-z0-9_-]/g, '-');
    const nonce = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2);
    const expiresAt = new Date(Date.now() + APPROVAL_TTL_HOURS * 3600 * 1000).toISOString();
    const waited = await rpc(env, 'office_ceo_wait_approval', {
      p_step_id: step.id,
      p_lease_id: step.lease_id,
      p_approval_id: approvalId,
      p_payload_hash: String(step.payload_hash || ''),
      p_nonce: nonce,
      p_expires_at: expiresAt,
      p_target_account: step.payload && step.payload.target_account ? String(step.payload.target_account) : null,
      p_recipient: step.payload && step.payload.recipient ? String(step.payload.recipient) : null,
    });
    return { stepId: step.id, outcome: waited && waited.ok ? 'waiting_approval' : 'wait_approval_failed' };
  }

  const estimateUsd = Math.max(0, numOr(env.CEO_ESTIMATE_USD_PER_CALL, 0.01));
  const reservationId = 'ceo:' + step.id + ':attempt:' + String(step.attempt || 1);
  step.reservation_id = reservationId;

  let reserve;
  try {
    reserve = await rpc(env, 'office_reserve_budget_service', {
      p_tenant_id: step.tenant_id,
      p_reservation_id: reservationId,
      p_amount_usd: estimateUsd,
      p_monthly_limit_usd: numOr(step.monthly_limit_usd, 0),
      p_daily_limit_usd: numOr(step.daily_limit_usd, 0),
      p_plan_id: step.plan_id || null,
      p_task_id: step.id,
      p_provider: String(env.OFFICE_CEO_PROVIDER_MODE || 'mock'),
      p_model: String(env.CEO_PROVIDER_MODEL || ''),
      p_meta: { source: 'cf-office-ceo-worker', attempt: step.attempt || 1 },
    });
  } catch (e) {
    await failStep(env, step, 'budget_reserve_failed:' + reasonOf(e, env), true);
    return { stepId: step.id, outcome: 'reserve_failed' };
  }

  if (!reserve || reserve.ok !== true) {
    const code = reserve && reserve.error ? String(reserve.error) : 'budget_reserve_failed';
    const retryable = !(code.indexOf('budget_exceeded') !== -1 || code.indexOf('insufficient') !== -1);
    await failStep(env, step, code, retryable);
    return { stepId: step.id, outcome: 'budget_blocked' };
  }
  if (reserve.status && reserve.status !== 'reserved') {
    // Already settled/released for this attempt: stop for human reconciliation.
    await failStep(env, step, 'budget_already_' + String(reserve.status) + '_requires_review', false);
    return { stepId: step.id, outcome: 'budget_conflict' };
  }

  let out;
  try {
    out = await executeWithProvider(step, env);
  } catch (e) {
    const code = e && e.code ? String(e.code) : 'provider_failed';
    if (code === 'provider_timeout') {
      // Unknown outcome: keep the reservation for reconciliation, do not retry blindly.
      await failStep(env, step, 'provider_timeout_unknown_outcome', false);
      return { stepId: step.id, outcome: 'timeout_unknown' };
    }
    try {
      await rpc(env, 'office_release_budget_service', {
        p_tenant_id: step.tenant_id,
        p_reservation_id: reservationId,
        p_reason: code,
      });
    } catch { /* release is best-effort on a definite provider failure */ }
    const retryable = code !== 'provider_not_configured';
    await failStep(env, step, code + ':' + reasonOf(e, env), retryable);
    return { stepId: step.id, outcome: 'provider_failed' };
  }

  const actual = actualCostUsd(out.usage, env);
  const settleUsd = actual == null ? estimateUsd : actual;
  try {
    const settled = await rpc(env, 'office_settle_budget_service', {
      p_tenant_id: step.tenant_id,
      p_reservation_id: reservationId,
      p_actual_usd: settleUsd,
      p_meta: {
        estimated: actual == null,
        provider: out.provider,
        model: out.model,
        input_tokens: numOr(out.usage && out.usage.inputTokens, 0),
        output_tokens: numOr(out.usage && out.usage.outputTokens, 0),
      },
    });
    if (!settled || settled.ok !== true) throw providerError('settle_failed', 'budget settlement rejected');
  } catch (e) {
    await failStep(env, step, 'settle_failed_requires_review:' + reasonOf(e, env), false);
    return { stepId: step.id, outcome: 'settle_failed' };
  }

  const completed = await rpc(env, 'office_ceo_complete_step', {
    p_step_id: step.id,
    p_lease_id: step.lease_id,
    p_output: String(out.text || '').slice(0, 12000),
  });
  return { stepId: step.id, outcome: completed && completed.ok ? 'completed' : 'complete_rejected' };
}

async function runTick(env) {
  const summary = { claimed: 0, outcomes: {} };
  await rpc(env, 'office_ceo_worker_heartbeat', {
    p_worker_id: workerId(env),
    p_status: 'running',
    p_meta: { source: 'cron' },
  });
  await rpc(env, 'office_ceo_recover_expired', { p_limit: 50 });
  const limit = intInRange(env.OFFICE_CEO_MAX_TASKS_PER_TICK, 3, 1, 5);
  const claimed = await rpc(env, 'office_ceo_claim_steps', {
    p_worker_id: workerId(env),
    p_limit: limit,
    p_lease_seconds: LEASE_SECONDS,
  });
  const steps = Array.isArray(claimed) ? claimed : [];
  summary.claimed = steps.length;
  for (const step of steps) {
    let outcome;
    try {
      outcome = (await processStep(step, env)).outcome;
    } catch (e) {
      try { await failStep(env, step, 'worker_error:' + reasonOf(e, env), true); } catch { /* lease may be gone */ }
      outcome = 'worker_error';
    }
    summary.outcomes[outcome] = (summary.outcomes[outcome] || 0) + 1;
  }
  try {
    await rpc(env, 'office_ceo_worker_heartbeat', {
      p_worker_id: workerId(env),
      p_status: 'healthy',
      p_meta: { claimed: summary.claimed, outcomes: summary.outcomes },
    });
  } catch { /* heartbeat is diagnostic only */ }
  return summary;
}

export default {
  async scheduled(event, env, ctx) {
    const task = (async () => {
      if (!env || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
        console.error('office-ceo worker: Supabase server configuration missing');
        return { claimed: 0, outcomes: { not_configured: 1 } };
      }
      try {
        return await runTick(env);
      } catch (e) {
        console.error('office-ceo worker tick failed: ' + redact(e && e.message ? e.message : e, env));
        return { claimed: 0, outcomes: { tick_failed: 1 } };
      }
    })();
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task);
    return task;
  },

  // No public execution endpoint. Diagnostics happen through cron logs and
  // the office_ceo_workers heartbeat table; everything else is 404.
  async fetch() {
    return new Response(JSON.stringify({ error: 'not_found' }), {
      status: 404,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  },
};
