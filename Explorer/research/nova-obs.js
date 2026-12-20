/* Explorer ↔ NOVA observation archive (NOVA-OBS).
 * Builds provenance-bearing observation envelopes (NOVA-OBS/0.1) and persists
 * them through ExplorerNovaBridge, so the NOVA lab and the automatic archive
 * share ONE history per project (records of type 'nova-experiment').
 * NOVA-OBS is an observation archive envelope; it is deliberately NOT the
 * executable NOVA Core Graph / NOVA-IR format.
 *
 * Records written before the two layers were unified (type 'nova-observation',
 * format NOVA-OBS/0.1 directly in the reports store) are still listed/exported.
 */
(function (root, factory) {
  'use strict';
  var hasRequire = typeof require === 'function';
  var storeApi = root.MufassirStore || (hasRequire ? require('./store.js') : null);
  var util = root.MufassirUtil || (hasRequire ? require('./util.js') : null);
  var bridgeApi = root.ExplorerNovaBridge || (hasRequire ? require('./nova-bridge.js') : null);
  var api = factory(storeApi, util, bridgeApi);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirNovaBridge = api;
}(typeof self !== 'undefined' ? self : this, function (StoreApi, Util, BridgeApi) {
  'use strict';

  var FORMAT = 'NOVA-OBS/0.1';
  var ARCHIVE_FORMAT = 'NOVA-OBS-ARCHIVE/0.1';
  var MAX_RECORD_BYTES = 1024 * 1024;
  var MAX_DEPTH = 24;
  var storePromise = null;

  function fail(message) { throw new Error(message); }
  function uuid() {
    if (Util && typeof Util.uuid === 'function') return Util.uuid();
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'nova-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }
  function now() { return new Date().toISOString(); }
  function cleanText(value, max, fallback) {
    var text = String(value == null ? '' : value).trim();
    return (text || fallback || '').slice(0, max);
  }

  function copyJson(value, depth) {
    depth = depth || 0;
    if (depth > MAX_DEPTH) fail('عمق البيانات يتجاوز الحد المسموح');
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail('القيم الرقمية يجب أن تكون منتهية');
      return value;
    }
    if (Array.isArray(value)) return value.map(function (item) { return copyJson(item, depth + 1); });
    if (typeof value !== 'object') fail('البيانات يجب أن تكون JSON قابلة للتسلسل');
    var proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) fail('الكائنات الحية والملفات لا تُحفظ داخل سجل الملاحظة؛ استخدم مرجع ملف');
    var out = {};
    Object.keys(value).forEach(function (key) {
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') fail('اسم حقل غير مسموح');
      if (value[key] !== undefined) out[key] = copyJson(value[key], depth + 1);
    });
    return out;
  }

  function encodedSize(value) {
    var json = JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length;
    return unescape(encodeURIComponent(json)).length;
  }

  function getStore() {
    if (!StoreApi || typeof StoreApi.open !== 'function') return Promise.reject(new Error('مخزن Explorer غير متاح'));
    if (!storePromise) storePromise = StoreApi.open().catch(function (error) {
      storePromise = null;
      throw error;
    });
    return storePromise;
  }

  function configureStore(store) {
    if (!store || typeof store.get !== 'function' || typeof store.put !== 'function' || typeof store.byProject !== 'function') {
      fail('كائن مخزن Explorer غير صالح');
    }
    storePromise = Promise.resolve(store);
    return publicApi;
  }

  function activeProjectId(store) {
    return store.get('kv', 'mufassir.currentProjectId').then(function (row) {
      if (!row || row.value == null || String(row.value).trim() === '') fail('اختر مشروع Explorer أولاً أو مرّر projectId');
      return row.value;
    });
  }

  function buildEnvelope(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('بيانات الملاحظة غير صالحة');
    var timestamp = cleanText(input.timestamp || input.observedAt || now(), 80);
    var data = {
      id: 'nova-observation-' + uuid(),
      format: FORMAT,
      kind: cleanText(input.kind, 80, 'observation'),
      modality: Array.isArray(input.modality)
        ? input.modality.slice(0, 20).map(function (x) { return cleanText(x, 40); }).filter(Boolean)
        : [cleanText(input.modality, 40, 'unspecified')],
      title: cleanText(input.title || input.name, 240, 'ملاحظة تجريبية'),
      observedAt: timestamp,
      source: copyJson(input.source || {}),
      conditions: copyJson(input.conditions || {}),
      raw: copyJson(input.raw !== undefined ? input.raw : (input.data !== undefined ? input.data : {})),
      measurements: copyJson(input.measurements || {}),
      hypothesis: copyJson(input.hypothesis || null),
      analysis: copyJson(input.analysis || null),
      references: copyJson(input.references || []),
      tags: Array.isArray(input.tags) ? input.tags.slice(0, 50).map(function (x) { return cleanText(x, 60); }).filter(Boolean) : [],
      limitations: Array.isArray(input.limitations) ? input.limitations.slice(0, 30).map(function (x) { return cleanText(x, 500); }).filter(Boolean) : [],
      provenance: copyJson(input.provenance || {})
    };
    var bytes = encodedSize(data);
    if (bytes > MAX_RECORD_BYTES) fail('حجم سجل الملاحظة يتجاوز 1 MiB؛ خزّن الملف الخام في مساحة المشروع وأرفق مرجعه');
    return { data: data, bytes: bytes };
  }

  function saveObservation(input) {
    return getStore().then(function (store) {
      var requested = input && input.projectId;
      return (requested != null ? Promise.resolve(requested) : activeProjectId(store)).then(function (projectId) {
        return store.get('projects', projectId).then(function (project) {
          if (!project) fail('مشروع Explorer المحدد غير موجود');
          if (!BridgeApi || typeof BridgeApi.create !== 'function') fail('ExplorerNovaBridge غير محمّل');
          var envelope = buildEnvelope(input), data = envelope.data;
          var bridge = BridgeApi.create({ store: store, projectId: projectId });
          return bridge.save({
            kind: 'observation',
            title: data.title,
            source: cleanText(data.source && data.source.type, 100, data.kind),
            status: 'captured',
            metadata: { format: FORMAT, observationKind: data.kind, reviewStatus: 'unreviewed', limitations: data.limitations },
            payload: data
          }).then(function (record) {
            return { id: record.id, projectId: projectId, format: FORMAT, byteLength: envelope.bytes, saved: true };
          });
        });
      });
    });
  }

  /* One normalised row per archived observation, whichever way it was stored. */
  function toRow(row) {
    if (!row || !row.payload) return null;
    if (row.type === 'nova-experiment' && row.metadata && row.metadata.format === FORMAT) {
      return { id: row.id, projectId: row.projectId, title: row.title, created: row.createdAt, status: row.metadata.reviewStatus || 'unreviewed', payload: row.payload, legacy: false };
    }
    if (row.format === FORMAT) {
      return { id: row.id, projectId: row.projectId, title: row.title, created: row.created, status: row.status || 'unreviewed', payload: row.payload, legacy: true };
    }
    return null;
  }

  function listObservations(projectId) {
    if (projectId == null || String(projectId).trim() === '') return Promise.reject(new Error('معرّف المشروع مطلوب'));
    return getStore().then(function (store) {
      return store.byProject('reports', projectId).then(function (rows) {
        return rows.map(toRow).filter(Boolean)
          .sort(function (a, b) { return String(b.created).localeCompare(String(a.created)); });
      });
    });
  }

  function exportProject(projectId) {
    return getStore().then(function (store) {
      return store.get('projects', projectId).then(function (project) {
        if (!project) fail('مشروع Explorer المحدد غير موجود');
        return listObservations(projectId).then(function (rows) {
          return {
            format: ARCHIVE_FORMAT,
            formatVersion: 1,
            producer: { name: 'NOVA', repository: 'https://github.com/md1god/NOVA', adapter: 'Explorer Nova Bridge' },
            project: { id: project.id, name: cleanText(project.name, 240, 'Explorer project') },
            exportedAt: now(),
            recordCount: rows.length,
            observations: rows.map(function (row) { return copyJson(row.payload); }),
            compatibility: {
              novaCoreGraph: false,
              note: 'هذا أرشيف ملاحظات وتجارب، وليس وحدة NOVA-IR قابلة للتنفيذ. لا يحمل الأرقام أو الإشارات معنى ذاتياً.'
            }
          };
        });
      });
    });
  }

  function saveDiscoveryResult(input) {
    input = input || {};
    return saveObservation({
      projectId: input.projectId,
      kind: 'discovery-result',
      modality: input.modality || 'model-output',
      title: input.title || 'نتيجة اكتشاف',
      timestamp: input.timestamp,
      source: input.source || { type: 'model-run' },
      conditions: input.conditions || {},
      raw: input.raw !== undefined ? input.raw : { prompt: input.prompt || null, response: input.response || null },
      measurements: input.measurements || {},
      hypothesis: input.hypothesis || null,
      analysis: input.analysis || null,
      references: input.references || [],
      tags: input.tags || [],
      limitations: input.limitations || [],
      provenance: input.provenance || {}
    });
  }

  var publicApi = {
    FORMAT: FORMAT,
    ARCHIVE_FORMAT: ARCHIVE_FORMAT,
    MAX_RECORD_BYTES: MAX_RECORD_BYTES,
    configureStore: configureStore,
    saveObservation: saveObservation,
    saveDiscoveryResult: saveDiscoveryResult,
    listObservations: listObservations,
    exportProject: exportProject
  };
  return publicApi;
}));
