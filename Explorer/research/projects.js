/* المفسّر — research project management. Fully separated per-project data. */
(function (root, factory) {
  'use strict';
  var api = factory(root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirProjects = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  util = util || { uuid: function () { return Math.random().toString(36).slice(2); }, now: function () { return new Date().toISOString(); } };

  /* Suggested, customizable workspace structure (NOT forced on existing folders). */
  var DEFAULT_STRUCTURE = ['Quran', 'Tafsir', 'Hadith', 'Linguistics', 'Grammar', 'History',
    'Research-Papers', 'References', 'Research', 'Results', 'Reports', 'Conversations', 'Index', 'Logs'];

  var SENSITIVE_EXPORT_KEY = /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|token|secret|password|authorization|client[_-]?secret|private[_-]?key|service[_-]?role(?:[_-]?key)?|anon[_-]?key|queue[_-]?secret)$/i;
  var UNSAFE_OBJECT_KEY = /^(?:__proto__|prototype|constructor)$/i;
  function cloneSafeData(value, stripSecrets) {
    if (Array.isArray(value)) return value.map(function (item) { return cloneSafeData(item, stripSecrets); });
    if (!value || typeof value !== 'object') return value;
    var out = {};
    Object.keys(value).forEach(function (key) {
      if (UNSAFE_OBJECT_KEY.test(key) || (stripSecrets && SENSITIVE_EXPORT_KEY.test(key))) return;
      out[key] = cloneSafeData(value[key], stripSecrets);
    });
    return out;
  }
  function stripSensitiveExport(value) { return cloneSafeData(value, true); }
  function stripUnsafeImport(value) { return cloneSafeData(value, false); }

  function Projects(store) { this.store = store; }
  var KV_CURRENT = 'mufassir.currentProjectId';

  Projects.prototype.create = function (input) {
    input = input || {};
    var t = util.now();
    var project = {
      id: util.uuid(),
      name: String(input.name || '').trim() || 'مشروع بحثي جديد',
      description: String(input.description || ''),
      goal: String(input.goal || ''),
      created: t, updated: t,
      status: 'active',
      workspace: {
        type: input.workspaceType || (input.localPath ? 'local' : 'inapp'),
        localPath: input.localPath || null,            // absolute path to granted folder (local mode)
        bridgeRoot: input.bridgeRoot || null,          // id of granted root on the secure bridge
        linkedFolders: Array.isArray(input.linkedFolders) ? input.linkedFolders.slice() : []
      },
      structure: Array.isArray(input.structure) ? input.structure.slice() : DEFAULT_STRUCTURE.slice(),
      quranReference: { file: null, note: 'النص القرآني الأصلي محفوظ كما هو؛ أي اختلاف بين نسختين يُظهر ولا يُصلَح تلقائياً.' },
      settings: Object.assign({ model: null, provider: null, language: 'ar', externalConsent: false, concurrency: 2 }, input.settings || {}),
      stats: { sources: 0, indexedChunks: 0, tasks: 0, reports: 0 },
      timeline: []
    };
    this._log(project, 'project.created', { name: project.name });
    var self = this;
    return this.store.put('projects', project).then(function () { return self.setCurrent(project.id).then(function () { return project; }); });
  };

  Projects.prototype.get = function (id) { return this.store.get('projects', id); };
  Projects.prototype.list = function () { return this.store.all('projects').then(function (ps) { return ps.sort(function (a, b) { return String(b.updated).localeCompare(String(a.updated)); }); }); };
  Projects.prototype.active = function () { return this.list().then(function (ps) { return ps.filter(function (p) { return p.status !== 'archived'; }); }); };
  Projects.prototype.recent = function (n) { return this.list().then(function (ps) { return ps.slice(0, n || 8); }); };

  Projects.prototype.update = function (id, patch) {
    var self = this;
    return this.get(id).then(function (p) {
      if (!p) throw new Error('المشروع غير موجود');
      var next = Object.assign({}, p, patch, { id: p.id, updated: util.now() });
      if (patch.workspace) next.workspace = Object.assign({}, p.workspace, patch.workspace);
      if (patch.settings) next.settings = Object.assign({}, p.settings, patch.settings);
      return self.store.put('projects', next).then(function () { return next; });
    });
  };

  Projects.prototype._log = function (project, type, data) {
    project.timeline = project.timeline || [];
    project.timeline.push({ t: util.now(), type: type, data: data || {} });
    if (project.timeline.length > 500) project.timeline = project.timeline.slice(-500);
  };

  Projects.prototype.addLog = function (id, type, data) {
    var self = this;
    return this.get(id).then(function (p) { if (!p) return; self._log(p, type, data); p.updated = util.now(); return self.store.put('projects', p); });
  };

  /* setStatus / archive / restore */
  Projects.prototype.archive = function (id) { return this.update(id, { status: 'archived' }).then(function (p) { return p; }); };
  Projects.prototype.restore = function (id) { return this.update(id, { status: 'active' }); };

  /* Delete requires explicit confirmation flag; purges all per-project data. */
  Projects.prototype.remove = function (id, confirm) {
    if (confirm !== true) return Promise.reject(Object.assign(new Error('الحذف يتطلب تأكيداً صريحاً'), { code: 'CONFIRM_REQUIRED' }));
    var self = this;
    // The store performs one atomic purge across project + dependent records + current selection.
    return this.store.purgeProject(id).then(function () { return { ok: true, id: id }; });
  };

  /* Current selection */
  Projects.prototype.setCurrent = function (id) { return this.store.put('kv', { id: KV_CURRENT, value: id }); };
  Projects.prototype.current = function () { return this.store.get('kv', KV_CURRENT).then(function (r) { return r ? r.value : null; }); };
  Projects.prototype.currentProject = function () { var self = this; return this.current().then(function (id) { return id ? self.get(id) : null; }); };

  /* Export full project bundle (for portability / backup). No secrets, no device-local paths. */
  Projects.prototype.exportBundle = function (id) {
    var self = this; var stores = ['docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];
    return this.get(id).then(function (project) {
      if (!project) throw new Error('المشروع غير موجود');
      var portable = stripSensitiveExport(project); if (portable.settings && typeof portable.settings === 'object') { portable.settings.provider = null; portable.settings.externalConsent = false; } if (portable.workspace) portable.workspace = { type: 'inapp', localPath: null, bridgeRoot: null, linkedFolders: [] };   // no device paths in a bundle
      var bundle = { format: 'mufassir-project', version: 1, exported: util.now(), project: portable, data: {} };
      var chain = Promise.resolve();
      stores.forEach(function (s) { chain = chain.then(function () { return self.store.byProject(s, id).then(function (rows) { bundle.data[s] = rows.map(function (r) {
          if (!r || typeof r !== 'object') return r;
          var c = stripSensitiveExport(r);
          delete c.localPath;
          delete c.sourcePath;
          if (s === 'team') {
            c.provider = null;
            if (c.permissions && typeof c.permissions === 'object') {
              c.permissions = Object.assign({}, c.permissions, {
                externalSend: false, externalPublish: false, write: false, delete: false
              });
            }
          }
          return c;
        }); }); }); });
      return chain.then(function () { return bundle; });
    });
  };

  /* Whole-workspace backup: one JSON with a project bundle per project, and a
     restore that re-imports each bundle as a NEW project id (never overwrites
     kv/projects of the running app). */
  Projects.prototype.exportAll = function () {
    var self = this;
    return this.list().then(function (ps) {
      var out = [];
      var chain = Promise.resolve();
      ps.forEach(function (p) {
        // A backup must be complete or fail visibly; silently skipping a project
        // would produce a valid-looking but incomplete recovery file.
        chain = chain.then(function () { return self.exportBundle(p.id).then(function (bundle) { out.push(bundle); }); });
      });
      return chain.then(function () { return { format: 'mufassir-backup', version: 1, exported: util.now(), projects: out }; });
    });
  };

  Projects.prototype.importAll = function (backup) {
    var self = this;
    if (!backup || backup.format !== 'mufassir-backup' || !Array.isArray(backup.projects)) return Promise.reject(new Error('ملف نسخة احتياطية غير صالح'));
    var out = { imported: 0, failed: [] };
    var chain = Promise.resolve();
    backup.projects.forEach(function (bundle) {
      chain = chain.then(function () {
        return self.importBundle(bundle).then(function () { out.imported++; }, function (e) { out.failed.push(String(e && e.message || e).slice(0, 200)); });
      });
    });
    return chain.then(function () { return out; });
  };

  var IMPORT_STORES = ['docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];

  /* Import a previously exported bundle into a NEW project id (no cross-project mixing).
     Only known project data stores are accepted; kv/projects can never be overwritten. */
  Projects.prototype.importBundle = function (bundle) {
    var self = this;
    if (!bundle || bundle.format !== 'mufassir-project' || !bundle.project || typeof bundle.project !== 'object' ||
        !bundle.data || typeof bundle.data !== 'object' || Array.isArray(bundle.data)) {
      return Promise.reject(new Error('ملف مشروع غير صالح'));
    }
    var src = bundle.project;
    var allowed = IMPORT_STORES;
    var data = bundle.data;
    var projectId = util.uuid();
    var t = util.now();
    var project = {
      id: projectId,
      name: (String(src.name || 'مشروع مستورد').trim() || 'مشروع مستورد') + ' (مستورد)',
      description: String(src.description || ''),
      goal: String(src.goal || ''),
      created: t, updated: t, status: 'active',
      workspace: { type: 'inapp', localPath: null, bridgeRoot: null, linkedFolders: [] },
      structure: Array.isArray(src.structure) ? stripUnsafeImport(src.structure) : DEFAULT_STRUCTURE.slice(),
      quranReference: { file: null, note: 'النص القرآني الأصلي محفوظ كما هو؛ أي اختلاف بين نسختين يُظهر ولا يُصلَح تلقائياً.' },
      settings: { model: null, provider: null, language: 'ar', externalConsent: false, concurrency: 2 },
      stats: { sources: 0, indexedChunks: 0, tasks: 0, reports: 0 },
      timeline: []
    };
    this._log(project, 'project.imported', { sourceProjectId: src.id || null });

    var records = [], docMap = Object.create(null), seen = Object.create(null);
    var sourcePrefix = src.id ? String(src.id) + ':' : '';
    try {
      // Reject malformed known stores rather than silently importing a partial bundle.
      Object.keys(data).forEach(function (store) {
        if (allowed.indexOf(store) >= 0 && !Array.isArray(data[store])) throw new Error('بيانات متجر غير صالحة: ' + store);
      });
      (data.docs || []).forEach(function (doc) {
        if (!doc || doc.id == null) throw new Error('مستند بلا معرّف في ملف الاستيراد');
        var originalId = String(doc.id);
        if (Object.prototype.hasOwnProperty.call(docMap, originalId)) throw new Error('معرّف مستند مكرر في ملف الاستيراد');
        var suffix = sourcePrefix && originalId.indexOf(sourcePrefix) === 0 ? originalId.slice(sourcePrefix.length) : originalId;
        docMap[originalId] = projectId + ':' + suffix;
      });
      allowed.forEach(function (store) {
        (data[store] || []).forEach(function (row) {
          if (!row || typeof row !== 'object' || Array.isArray(row) || row.id == null) throw new Error('سجل غير صالح في متجر ' + store);
          var sourceId = String(row.id);
          var suffix = sourcePrefix && sourceId.indexOf(sourcePrefix) === 0 ? sourceId.slice(sourcePrefix.length) : sourceId;
          var copy = stripUnsafeImport(row);
          copy.id = projectId + ':' + suffix;
          copy.projectId = projectId;
          if (copy.docId != null && Object.prototype.hasOwnProperty.call(docMap, String(copy.docId))) copy.docId = docMap[String(copy.docId)];
          delete copy.localPath;
          delete copy.sourcePath;
          // Project archives are untrusted input. Never import agent credentials,
          // provider endpoints, or authority to send project data externally.
          if (store === 'team') {
            copy.provider = null;
            if (copy.permissions && typeof copy.permissions === 'object') {
              copy.permissions = Object.assign(stripUnsafeImport(copy.permissions), {
                externalSend: false, externalPublish: false, write: false, delete: false
              });
            }
          }
          var key = store + ':' + copy.id;
          if (seen[key]) throw new Error('معرّف سجل مكرر بعد تحويله: ' + key);
          seen[key] = true;
          records.push({ store: store, row: copy });
        });
      });
    } catch (error) {
      return Promise.reject(error);
    }

    // The backend commits project + every record + current selection in one transaction.
    return this.store.commitProjectImport(project, records).then(function () { return project; });
  };

  /* Create suggested folders inside a linked root (never forces overwrite). */
  function planWorkspace(structure) { return (structure || DEFAULT_STRUCTURE).slice(); }

  return { Projects: Projects, DEFAULT_STRUCTURE: DEFAULT_STRUCTURE, planWorkspace: planWorkspace };
}));
