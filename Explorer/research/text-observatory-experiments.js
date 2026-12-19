'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirExperimentRegistry = api;
}(typeof self !== 'undefined' ? self : this, function () {
  const SCHEMA = 'explorer-experiment-v1';
  const STORAGE_PREFIX = 'explorer:experiment:v1:';

  function canonical(value) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError('Non-finite numbers are not allowed');
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') {
      const keys = Object.keys(value).filter(key => value[key] !== undefined).sort();
      return '{' + keys.map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
    }
    throw new TypeError('Unsupported value in experiment record');
  }

  function requireObject(value, name) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(name + ' must be an object');
    return value;
  }

  function requireText(value, name) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required');
    return value.trim();
  }

  function requireCrypto(cryptoApi) {
    const api = cryptoApi || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (!api || !api.subtle || typeof api.subtle.digest !== 'function') {
      throw new Error('SHA-256 is unavailable in this environment');
    }
    return api;
  }

  async function sha256(value, cryptoApi) {
    const api = requireCrypto(cryptoApi);
    const bytes = new TextEncoder().encode(typeof value === 'string' ? value : canonical(value));
    const digest = await api.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function pickPlan(plan) {
    const p = requireObject(plan, 'plan');
    return {
      engineId: requireText(p.engineId, 'plan.engineId'),
      engineVersion: requireText(p.engineVersion, 'plan.engineVersion'),
      testId: requireText(p.testId, 'plan.testId'),
      hypothesis: requireText(p.hypothesis, 'plan.hypothesis'),
      nullHypothesis: requireText(p.nullHypothesis, 'plan.nullHypothesis'),
      alternativeHypothesis: requireText(p.alternativeHypothesis, 'plan.alternativeHypothesis'),
      parameters: requireObject(p.parameters || {}, 'plan.parameters'),
      seed: p.seed === undefined ? null : p.seed,
      repetitions: Number.isInteger(p.repetitions) && p.repetitions > 0 ? p.repetitions : 1,
      selection: requireObject(p.selection || {}, 'plan.selection'),
      normalization: requireObject(p.normalization || {}, 'plan.normalization'),
      multiplicity: requireObject(p.multiplicity || {}, 'plan.multiplicity'),
      unitOfAnalysis: requireText(p.unitOfAnalysis, 'plan.unitOfAnalysis')
    };
  }

  async function createRecord(input, cryptoApi) {
    const data = requireObject(input, 'input');
    const corpusSnapshot = requireObject(data.corpusSnapshot, 'corpusSnapshot');
    const result = requireObject(data.result, 'result');
    const plan = pickPlan(data.plan);
    const createdAt = data.createdAt || new Date().toISOString();
    if (Number.isNaN(Date.parse(createdAt))) throw new TypeError('createdAt must be an ISO date');
    const corpusFingerprint = await sha256(corpusSnapshot, cryptoApi);
    const planFingerprint = await sha256(plan, cryptoApi);
    const resultFingerprint = await sha256(result, cryptoApi);
    const core = {
      schema: SCHEMA,
      createdAt: createdAt,
      parentRecordId: data.parentRecordId || null,
      corpus: {
        id: requireText(data.corpusId, 'corpusId'),
        version: requireText(data.corpusVersion, 'corpusVersion'),
        fingerprint: corpusFingerprint
      },
      plan: plan,
      planFingerprint: planFingerprint,
      result: result,
      resultFingerprint: resultFingerprint,
      provenance: {
        appVersion: requireText(data.appVersion, 'appVersion'),
        source: data.source || 'local'
      }
    };
    const recordFingerprint = await sha256(core, cryptoApi);
    return Object.freeze(Object.assign({}, core, {
      id: 'exp-' + recordFingerprint.slice(0, 24),
      recordFingerprint: recordFingerprint
    }));
  }

  async function validateRecord(record, cryptoApi) {
    try {
      requireObject(record, 'record');
      if (record.schema !== SCHEMA) return { valid: false, reason: 'unsupported_schema' };
      if (!/^exp-[a-f0-9]{24}$/.test(record.id || '') ||
          !/^[a-f0-9]{64}$/.test(record.recordFingerprint || '') ||
          !/^[a-f0-9]{64}$/.test(record.corpus && record.corpus.fingerprint || '') ||
          !/^[a-f0-9]{64}$/.test(record.planFingerprint || '') ||
          !/^[a-f0-9]{64}$/.test(record.resultFingerprint || '')) {
        return { valid: false, reason: 'invalid_fingerprint_format' };
      }
      const planFingerprint = await sha256(record.plan, cryptoApi);
      if (planFingerprint !== record.planFingerprint) return { valid: false, reason: 'plan_fingerprint_mismatch' };
      const resultFingerprint = await sha256(record.result, cryptoApi);
      if (resultFingerprint !== record.resultFingerprint) return { valid: false, reason: 'result_fingerprint_mismatch' };
      const core = {
        schema: record.schema,
        createdAt: record.createdAt,
        parentRecordId: record.parentRecordId || null,
        corpus: record.corpus,
        plan: record.plan,
        planFingerprint: record.planFingerprint,
        result: record.result,
        resultFingerprint: record.resultFingerprint,
        provenance: record.provenance
      };
      const recordFingerprint = await sha256(core, cryptoApi);
      if (recordFingerprint !== record.recordFingerprint || record.id !== 'exp-' + recordFingerprint.slice(0, 24)) {
        return { valid: false, reason: 'record_fingerprint_mismatch' };
      }
      return { valid: true, reason: null, recordFingerprint: recordFingerprint };
    } catch (error) {
      return { valid: false, reason: 'invalid_record', message: error.message };
    }
  }

  async function verifyCorpus(record, corpusSnapshot, cryptoApi) {
    requireObject(record, 'record');
    requireObject(corpusSnapshot, 'corpusSnapshot');
    const actual = await sha256(corpusSnapshot, cryptoApi);
    return { matches: actual === (record.corpus && record.corpus.fingerprint),
      expectedFingerprint: record.corpus && record.corpus.fingerprint, actualFingerprint: actual };
  }

  function comparablePlan(record) {
    return {
      corpusFingerprint: record.corpus && record.corpus.fingerprint,
      planFingerprint: record.planFingerprint,
      engineId: record.plan && record.plan.engineId,
      engineVersion: record.plan && record.plan.engineVersion
    };
  }

  function compareRecords(left, right) {
    requireObject(left, 'left');
    requireObject(right, 'right');
    const a = comparablePlan(left), b = comparablePlan(right);
    const differences = Object.keys(a).filter(key => a[key] !== b[key]).map(key => ({
      field: key, left: a[key] === undefined ? null : a[key], right: b[key] === undefined ? null : b[key]
    }));
    return {
      sameSetup: differences.length === 0,
      replayCompatible: differences.length === 0,
      differences: differences,
      resultChanged: left.resultFingerprint !== right.resultFingerprint,
      recordIds: [left.id || null, right.id || null]
    };
  }

  async function replay(record, corpusSnapshot, executor, metadata, cryptoApi) {
    const integrity = await validateRecord(record, cryptoApi);
    if (!integrity.valid) throw new Error('Experiment replay rejected: ' + integrity.reason);
    const corpusCheck = await verifyCorpus(record, corpusSnapshot, cryptoApi);
    if (!corpusCheck.matches) throw new Error('Experiment replay rejected: corpus fingerprint mismatch');
    if (typeof executor !== 'function') throw new TypeError('A replay executor is required');
    const details = requireObject(metadata || {}, 'metadata');
    const plan = JSON.parse(canonical(record.plan));
    const result = requireObject(await executor(plan, record), 'replay result');
    return createRecord({
      corpusId: record.corpus.id, corpusVersion: record.corpus.version,
      corpusSnapshot: corpusSnapshot, plan: plan, result: result,
      parentRecordId: record.id,
      appVersion: requireText(details.appVersion, 'metadata.appVersion'),
      source: details.source || 'replay', createdAt: details.createdAt
    }, cryptoApi);
  }

  function serialize(record) {
    return JSON.stringify(record, null, 2);
  }

  async function importRecord(text, cryptoApi) {
    if (typeof text !== 'string') throw new TypeError('Import content must be text');
    const parsed = JSON.parse(text);
    const check = await validateRecord(parsed, cryptoApi);
    if (!check.valid) throw new Error('Experiment import rejected: ' + check.reason);
    return parsed;
  }

  function createStore(storage) {
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function' ||
        typeof storage.key !== 'function' || typeof storage.length !== 'number') {
      throw new TypeError('A Storage-compatible object is required');
    }
    function keyFor(id) { return STORAGE_PREFIX + id; }
    const store = {
      save: async function (record, cryptoApi) {
        const check = await validateRecord(record, cryptoApi);
        if (!check.valid) throw new Error('Invalid experiment record: ' + check.reason);
        const key = keyFor(record.id);
        if (storage.getItem(key) !== null) throw new Error('Experiment records are immutable; create a new record instead');
        storage.setItem(key, serialize(record));
        return record.id;
      },
      get: async function (id, cryptoApi) {
        const raw = storage.getItem(keyFor(id));
        if (raw === null) return null;
        return importRecord(raw, cryptoApi);
      },
      list: function () {
        const records = [];
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (!key || key.indexOf(STORAGE_PREFIX) !== 0) continue;
          try {
            const item = JSON.parse(storage.getItem(key));
            records.push({ id: item.id, createdAt: item.createdAt, corpusId: item.corpus && item.corpus.id,
              hypothesis: item.plan && item.plan.hypothesis, engineVersion: item.plan && item.plan.engineVersion });
          } catch (_) { /* corrupted entries are omitted from the index, not silently repaired */ }
        }
        return records.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      },
      import: async function (text, cryptoApi) {
        const record = await importRecord(text, cryptoApi);
        return store.save(record, cryptoApi);
      }
    };
    return store;
  }

  return {
    SCHEMA: SCHEMA,
    canonical: canonical,
    sha256: sha256,
    createRecord: createRecord,
    validateRecord: validateRecord,
    verifyCorpus: verifyCorpus,
    compareRecords: compareRecords,
    replay: replay,
    serialize: serialize,
    importRecord: importRecord,
    createStore: createStore
  };
}));
