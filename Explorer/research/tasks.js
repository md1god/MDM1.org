/* المفسّر — task ledger. No fake success; retries bounded; no duplicate runs. */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var api = factory(util);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTasks = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  util = util || {};

  var STATUS = { QUEUED: 'queued', RUNNING: 'running', SUCCEEDED: 'succeeded', NOT_EXECUTED: 'not_executed', FAILED: 'failed', CANCELLED: 'cancelled', NEEDS_APPROVAL: 'needs_approval', BLOCKED: 'blocked' };

  function Tasks(store) { this.store = store; this._running = new Set(); this._cancelled = new Set(); }

  Tasks.prototype.create = function (input) {
    input = input || {};
    var task = {
      id: 'task-' + (util.uuid ? util.uuid() : Date.now()),
      projectId: input.projectId, agent: input.agent || null,
      title: input.title || input.task || '', inputs: input.inputs || {}, outputs: null,
      status: STATUS.QUEUED, error: null, retries: 0, maxRetries: input.maxRetries != null ? input.maxRetries : 1,
      created: util.now(), updated: util.now(), started: null, finished: null, attempts: [], finalResult: null,
      requiresApproval: !!input.requiresApproval, history: [{ t: util.now(), status: STATUS.QUEUED }]
    };
    var self = this; return this.store.put('tasks', task).then(function () { return task; });
  };

  Tasks.prototype.list = function (projectId) { return this.store.byProject('tasks', projectId); };
  Tasks.prototype.get = function (id) { return this.store.get('tasks', id); };

  Tasks.prototype._set = function (task, patch) {
    Object.assign(task, patch, { updated: util.now() }); task.history.push({ t: util.now(), status: task.status, note: patch.note || null });
    return this.store.put('tasks', task).then(function () { return task; });
  };

  /* Run a task with bounded retries; never marks success without a result.
     Atomic per task id (no parallel duplicate run) and cancellation-aware. */
  Tasks.prototype.run = async function (id, worker, options) {
    options = options || {}; var task = await this.get(id); if (!task) throw new Error('المهمة غير موجودة');
    if (task.requiresApproval && !options.approved) {
      if (task.status !== STATUS.NEEDS_APPROVAL) { task.status = STATUS.NEEDS_APPROVAL; await this._set(task, { status: STATUS.NEEDS_APPROVAL, note: 'approval required' }); }
      return task;
    }
    if (task.status === STATUS.SUCCEEDED && !options.force) return task;                 // no duplicate unnecessary run
    if (this._running.has(id)) return task;                                              // atomic: one run at a time (even with force)
    if (this._cancelled.has(id) && !options.force) return task;
    if (options.force) this._cancelled.delete(id);
    // force = a fresh run budget; historical attempts must not exhaust it.
    if (options.force) { task.attempts = []; task.retries = 0; task.error = null; }
    var maxAttempts = 1 + ((options.maxRetries != null ? options.maxRetries : task.maxRetries) || 0);
    var used = 0;
    this._running.add(id);
    try {
      while (used < maxAttempts) {
        if (this._cancelled.has(id)) { task.status = STATUS.CANCELLED; task.finished = util.now(); await this._set(task, { status: STATUS.CANCELLED, finished: task.finished, note: 'cancelled' }); return task; }
        used++;
        task.status = STATUS.RUNNING; task.started = util.now(); task.error = null;
        await this._set(task, { status: STATUS.RUNNING, note: 'attempt ' + (task.attempts.length + 1) });
        try {
          var output = await worker(task);
          if (this._cancelled.has(id)) { task.status = STATUS.CANCELLED; task.finished = util.now(); await this._set(task, { status: STATUS.CANCELLED, finished: task.finished, note: 'cancelled' }); return task; }
          task.outputs = output == null ? null : output;
          if (output && (output.status === STATUS.NOT_EXECUTED || output.status === STATUS.NEEDS_APPROVAL)) {
            var nextStatus = output.status;
            task.attempts.push({ t: util.now(), ok: nextStatus === STATUS.NEEDS_APPROVAL, skipped: nextStatus === STATUS.NOT_EXECUTED, reason: output.reason || nextStatus });
            task.status = nextStatus; task.finished = util.now(); task.finalResult = output;
            await this._set(task, { status: nextStatus, outputs: task.outputs, finalResult: task.finalResult, finished: task.finished, note: output.note || nextStatus });
            return task;
          }
          task.attempts.push({ t: util.now(), ok: true });
          task.status = STATUS.SUCCEEDED; task.finished = util.now(); task.finalResult = output == null ? null : output;
          await this._set(task, { status: STATUS.SUCCEEDED, outputs: task.outputs, finalResult: task.finalResult, finished: task.finished, note: 'succeeded' });
          return task;
        } catch (e) {
          task.error = e && e.message ? e.message : String(e); task.retries = task.attempts.length; task.attempts.push({ t: util.now(), ok: false, error: task.error });
          // change approach before retrying: caller may supply onRetry
          if (options.onRetry && used < maxAttempts) { try { await options.onRetry(task, e); } catch (e2) {} }
        }
      }
      task.status = STATUS.FAILED; task.finished = util.now();                               // failed stays failed; NOT fake success
      await this._set(task, { status: STATUS.FAILED, error: task.error, finished: task.finished, note: 'failed after ' + task.attempts.length + ' attempts' });
      return task;
    } finally {
      this._running.delete(id);
      this._cancelled.delete(id);
    }
  };

  Tasks.prototype.cancel = function (id) {
    var self = this; this._cancelled.add(id);                 // stops a run in flight
    return this.get(id).then(function (t) { if (!t) return null; return self._set(t, { status: STATUS.CANCELLED, note: 'cancelled' }); });
  };

  return { Tasks: Tasks, STATUS: STATUS };
}));
