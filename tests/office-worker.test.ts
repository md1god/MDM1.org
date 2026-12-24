// Run: deno test --allow-env --allow-net=none tests/office-worker.test.ts   (fetch is faked)
import nodeAssert from 'node:assert/strict';

// Deno-only test suite (Deno.test + Deno.env + Deno.serve). CI runs it with
// `deno test --allow-env`; under Node's test runner it registers no tests
// instead of failing on missing `Deno`.
if (typeof (globalThis as { Deno?: unknown }).Deno !== "undefined") {

const assert = (v: unknown, m?: string) => nodeAssert.ok(v, m);
const assertEquals = (a: unknown, b: unknown) => nodeAssert.deepEqual(a, b);

const URL_ = 'https://x.supabase.co';
Deno.env.set('SUPABASE_URL', URL_);
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-role-test');

type Row = Record<string, any>;
const db = {
  config: [{ id: 1, token: 'tok123', enabled: true, duties_per_day: 3, duty_gap_minutes: 30, tasks_per_tick: 1 }] as Row[],
  keys: [{ user_id: 'u1', keys: { zenKey: 'zen-secret-key-abcdef', groqKey: '', openrouterKey: '' } }] as Row[],
  queue: [] as Row[], state: [] as Row[],
};
let providerMode: 'ok' | 'fail' = 'ok';
const calls: string[] = [];

globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input.url || input); const method = init.method || 'GET';
  const body = init.body ? JSON.parse(init.body) : undefined;
  const J = (v: any, s = 200) => new Response(JSON.stringify(v), { status: s });
  if (url.startsWith('https://mdm1.org/office/data.json'))
    return J({ agents: [{ id: 'a1', name: 'Ann', roleMd: 'role', skillsMd: 'sk' }, { id: 'a2', name: 'Bob', roleMd: 'r', skillsMd: 's' }] });
  if (url.startsWith('https://mdm1.org/llms.txt')) return new Response('MDM1 brief');
  if (url.startsWith('https://opencode.ai/zen/v1/models'))
    return J({ data: [{ id: 'free-chat-free', type: 'chat' }, { id: 'paid', type: 'chat', cost: { input: 1 } }, { id: 'big', type: 'chat', cost: 0 }] });
  if (url.startsWith('https://opencode.ai/zen/v1/chat/completions')) {
    calls.push('chat:' + body.model);
    if (providerMode === 'fail') return new Response('boom sk-AAAAAAAAAAAAAAAAAA', { status: 500 });
    return J({ choices: [{ message: { content: 'مسودة النتيجة' } }] });
  }
  if (url.startsWith('https://text.pollinations.ai/openai')) { calls.push('keyless'); return J({ choices: [{ message: { content: 'مسودة بدون مفتاح' } }] }); }
  if (!url.startsWith(URL_ + '/rest/v1')) throw new Error('unexpected fetch ' + url);
  const p = url.slice((URL_ + '/rest/v1').length);
  if (p.startsWith('/office_worker_config')) return J(db.config);
  if (p.startsWith('/office_user_keys')) return J(db.keys);
  if (p.startsWith('/office_worker_state') && method === 'GET') return J(db.state);
  if (p.startsWith('/office_worker_state')) { db.state = [{ ...(db.state[0] || {}), ...body }]; return new Response(null, { status: 201 }); }
  if (p.startsWith('/rpc/office_ai_task_claim')) {
    const due = db.queue.filter((q) => q.status === 'pending' && Date.parse(q.run_after || 0) <= Date.now()).slice(0, body.p_limit);
    due.forEach((q) => { q.status = 'running'; q.attempts++; });
    return J(due);
  }
  if (p.startsWith('/rpc/office_ai_task_finish')) {
    const q = db.queue.find((x) => x.id === body.p_id && x.status === 'running');
    if (!q) return J(false); q.status = body.p_status; q.result = body.p_result; return J(true);
  }
  if (p.startsWith('/office_ai_task_queue') && method === 'GET') {
    if (p.includes('status=in.(pending,running)')) return J(db.queue.filter((q) => ['pending', 'running'].includes(q.status)).slice(0, 1));
    return J(db.queue.filter((q) => String(q.task_ref).startsWith('srv-')));
  }
  if (p.startsWith('/office_ai_task_queue') && method === 'POST') { db.queue.push({ id: 'id' + (db.queue.length + 1), attempts: 0, ...body }); return new Response(null, { status: 201 }); }
  if (p.startsWith('/office_ai_task_queue') && method === 'PATCH') { const id = p.match(/id=eq\.(\w+)/)![1]; Object.assign(db.queue.find((q) => q.id === id)!, body); return new Response(null, { status: 204 }); }
  throw new Error('unhandled ' + method + ' ' + p);
}) as any;

let handler: (r: Request) => Promise<Response>;
(Deno as any).serve = (h: any) => { handler = h; };
await import('../supabase/functions/office-worker/index.ts');
const tick = async (token = 'tok123') => {
  const r = await handler(new Request('https://w/', { method: 'POST', headers: { 'x-worker-token': token }, body: '{}' }));
  return { status: r.status, body: await r.json() };
};

Deno.test('rejects wrong token and non-POST', async () => {
  assertEquals((await tick('nope')).status, 401);
  assertEquals((await handler(new Request('https://w/'))).status, 405);
});

Deno.test('idle tick creates one duty, answers it as needs_review with a free model, no paid model', async () => {
  const { status, body } = await tick();
  assertEquals(status, 200);
  assertEquals(db.queue.length, 1);
  assert(db.queue[0].task_ref.startsWith('srv-') && db.queue[0].agent_id === 'a1');
  assertEquals(db.queue[0].status, 'done');
  assertEquals(db.queue[0].result.taskStatus, 'needs_review');
  assertEquals(db.queue[0].result.text, 'مسودة النتيجة');
  assert(!calls.includes('chat:paid'));
  assertEquals(body.results[0].done, 1);
});

Deno.test('duty gap prevents a second duty one minute later; rotation advances after the gap', async () => {
  await tick(); assertEquals(db.queue.length, 1);
  db.state[0].last_duty_at = new Date(Date.now() - 40 * 60_000).toISOString();
  await tick(); assertEquals(db.queue.length, 2); assertEquals(db.queue[1].agent_id, 'a2');
});

Deno.test('daily cap stops duties', async () => {
  db.state[0].last_duty_at = new Date(Date.now() - 40 * 60_000).toISOString();
  await tick(); assertEquals(db.queue.length, 3);
  db.state[0].last_duty_at = new Date(Date.now() - 40 * 60_000).toISOString();
  await tick(); assertEquals(db.queue.length, 3); // cap = 3
});

Deno.test('provider failure: retried with backoff, key never stored, final failure after 3 attempts', async () => {
  db.config[0].duties_per_day = 0;
  db.queue.push({ id: 'b1', task_ref: 'tsk-1', agent_id: 'a1', title: 't', description: 'd', status: 'pending', attempts: 0, run_after: new Date(0).toISOString() });
  providerMode = 'fail';
  let r = await tick();
  assertEquals(r.body.results[0].retried, 1);
  const q = db.queue.find((x) => x.id === 'b1')!;
  assertEquals(q.status, 'pending'); assert(Date.parse(q.run_after) > Date.now() + 5 * 60_000);
  assert(!JSON.stringify(q).includes('AAAAAAAAAAAA') && !JSON.stringify(db.state).includes('AAAAAAAAAAAA'));
  q.run_after = new Date(0).toISOString(); await tick();
  q.run_after = new Date(0).toISOString(); r = await tick();
  assertEquals(q.status, 'failed'); assertEquals(r.body.results[0].failed, 1);
});

Deno.test('disabled switch and users without keys do nothing', async () => {
  db.config[0].enabled = false;
  assertEquals((await tick()).body.skipped, 'disabled');
  db.config[0].enabled = true; db.keys[0].keys = {};
  assertEquals((await tick()).body.users, 0);
});

Deno.test('keyless fallback serves server duties only, never user tasks', async () => {
  db.config[0].duties_per_day = 5; db.keys[0].keys = { zenKey: 'zen-secret-key-abcdef' }; providerMode = 'fail';
  db.state[0].last_duty_at = new Date(Date.now() - 999 * 60_000).toISOString();
  db.queue.push({ id: 'u1', task_ref: 'tsk-user', agent_id: 'a1', title: 'user', description: 'private data', status: 'pending', attempts: 0, run_after: new Date(0).toISOString() });
  // first tick claims the user task (older) -> must NOT use keyless
  const before = calls.filter((c) => c === 'keyless').length;
  await tick();
  assertEquals(calls.filter((c) => c === 'keyless').length, before);
  assertEquals(db.queue.find((q) => q.id === 'u1')!.status, 'pending');
  // a server duty -> keyless answers it
  const duty = { id: 'd1', task_ref: 'srv-x', agent_id: 'a2', title: 'duty', description: 'brief', status: 'pending', attempts: 0, run_after: new Date(0).toISOString() };
  db.queue = [duty];
  await tick();
  assertEquals(duty.status, 'done'); assertEquals((duty as any).result.provider, 'pollinations');
});

}
