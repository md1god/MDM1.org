/* المفسّر — i18n. Arabic default; English toggle; never auto-reverts. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirI18n = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STRINGS = {
    ar: {
      appName: 'مستكشف', appNameEn: 'Explorer', tagline: 'استكشف عجائب القرآن الكريم وافهم آياته بمصادر موثّقة',
      home: 'الرئيسية', projects: 'المشاريع', researchSpace: 'مساحة البحث', sources: 'المصادر والمكتبة', team: 'فريق الباحثين', tasks: 'المهام', reports: 'التقارير', connectors: 'الموصلات والأدوات', settings: 'الإعدادات',
      createProject: 'إنشاء مشروع', openProject: 'فتح مشروع', newProject: 'مشروع بحثي جديد', projectName: 'اسم المشروع', goal: 'هدف المشروع', description: 'الوصف',
      recentProjects: 'المشاريع الأخيرة', noProjects: 'لا توجد مشاريع بعد. أنشئ مشروعاً للبدء.', tasksStatus: 'حالة المهام', recentReports: 'آخر التقارير', sourcesAdded: 'المصادر المضافة', indexingStatus: 'حالة فهرسة المكتبة', modelStatus: 'حالة النماذج والاتصالات',
      linkFolder: 'ربط مجلد محلي', browse: 'استعراض', index: 'فهرسة', reindex: 'إعادة فهرسة', search: 'بحث', searchKb: 'ابحث في المكتبة', askQuestion: 'اكتب سؤالاً بحثياً', runTeam: 'تشغيل فريق الباحثين', generateReport: 'إعداد تقرير', exportMd: 'Markdown', exportTxt: 'TXT', exportPdf: 'PDF', exportDocx: 'DOCX', saveLocal: 'حفظ محلي', download: 'تنزيل',
      language: 'اللغة', arabic: 'العربية', english: 'English', dark: 'داكن', light: 'فاتح',
      verified: 'تم التحقق', notVerified: 'لم يكتمل التحقق', confidence: 'الثقة', sources: 'المصادر', page: 'صفحة', section: 'قسم', openOriginal: 'فتح المصدر الأصلي', findings: 'النتائج',
      offlineNote: 'يعمل دون اتصال للوظائف المحلية. المعالجة والفهرسة محلية؛ لا يُرسل شيء لأطراف خارجية دون موافقة.',
      privacyNote: 'الخصوصية: لا تتبع، لا إعلانات، لا أسرار في المستودع. بيانات كل مشروع معزولة.',
      browserLimits: 'المتصفح لا يصل لكل ملفات الجهاز تلقائياً؛ اختر مجلداً صراحةً. للربط الكامل والتحقق من الروابط الرمزية استخدم الجسر المحلي الآمن.',
      quranNote: 'النص القرآني الأصلي لا يُعدّل أو يُطبّع صامتاً؛ اختر الملف المرجعي للمشروع. أي اختلاف بين نسختين يُظهر.',
      noFabrication: 'لا يُختلق مصدر أو مؤلف أو اقتباس أو رقم صفحة أو درجة حديث. إن لم يوجد دليل يُقال ذلك.',
      notReligiousAuthority: 'مستكشف أداة مساعدة للبحث والتحليل والتوثيق؛ لا يمنح سلطة دينية ولا يصدر فتاوى.',
      confirm: 'تأكيد', cancel: 'إلغاء', delete: 'حذف', archive: 'أرشفة', confirmDelete: 'هل أنت متأكد من الحذف؟ لا يمكن التراجع.', confirmDeleteFile: 'حذف هذا الملف؟', confirmOverwrite: 'الملف موجود؛ الاستبدال؟',
      working: 'جارٍ العمل...', done: 'تم', failed: 'فشل', indexed: 'مفهرس', pending: 'قيد الانتظار',
      modelProvider: 'مزوّد النموذج', testConnection: 'اختبار الاتصال', noProvider: 'لا مزوّد مضبوط — الوضع المحلي المستخرج يعمل دون نموذج.', externalConsent: 'أوافق على إرسال مقتطفات من مصادري إلى هذا المزوّد الخارجي.',
      addSource: 'إضافة مصدر', chooseQuranFile: 'اختيار الملف القرآني المعتمد', conversationsSaved: 'المحادثات محفوظة لكل مشروع.',
      secureBridge: 'جسر ملفات محلي آمن', workspaceStructure: 'بنية مساحة العمل (قابلة للتعديل؛ لا تُفرض)',
      keyword: 'نصي', semantic: 'دلالي', hybrid: 'مختلط', embedderNote: 'التضمينات المحلية المدمجة لغوية لا عصبية؛ البحث الدلالي العصبي يتطلب مزوّد embeddings محلياً/خارجياً.',
      openLegacy: 'فتح النسخة القديمة (أدوات متقدمة)', legacyNote: 'أدوات متقدمة إضافية محفوظة وغير تجارية.'
    },
    en: {
      appName: 'Explorer', appNameEn: 'مستكشف', tagline: 'Explore the wonders of the Quran through documented research and reflection',
      home: 'Home', projects: 'Projects', researchSpace: 'Research space', sources: 'Sources & library', team: 'Research team', tasks: 'Tasks', reports: 'Reports', connectors: 'Connectors & tools', settings: 'Settings',
      createProject: 'Create project', openProject: 'Open project', newProject: 'New research project', projectName: 'Project name', goal: 'Project goal', description: 'Description',
      recentProjects: 'Recent projects', noProjects: 'No projects yet. Create one to start.', tasksStatus: 'Task status', recentReports: 'Recent reports', sourcesAdded: 'Sources added', indexingStatus: 'Library indexing status', modelStatus: 'Models & connections',
      linkFolder: 'Link a local folder', browse: 'Browse', index: 'Index', reindex: 'Re-index', search: 'Search', searchKb: 'Search the library', askQuestion: 'Type a research question', runTeam: 'Run research team', generateReport: 'Generate report', exportMd: 'Markdown', exportTxt: 'TXT', exportPdf: 'PDF', exportDocx: 'DOCX', saveLocal: 'Save locally', download: 'Download',
      language: 'Language', arabic: 'العربية', english: 'English', dark: 'Dark', light: 'Light',
      verified: 'Verified', notVerified: 'Not fully verified', confidence: 'Confidence', sources: 'Sources', page: 'page', section: 'section', openOriginal: 'Open original source', findings: 'Findings',
      offlineNote: 'Works offline for local features. Processing & indexing are local; nothing is sent to third parties without consent.',
      privacyNote: 'Privacy: no tracking, no ads, no secrets in the repo. Each project is isolated.',
      browserLimits: 'The browser cannot access all files automatically; choose a folder explicitly. For full linking & symlink checks use the secure local bridge.',
      quranNote: 'Original Quran text is never silently altered or normalized; choose the project reference file. Differences between copies are shown.',
      noFabrication: 'No source, author, quote, page number, or hadith grade is ever invented. If no evidence exists, it says so.',
      notReligiousAuthority: 'Explorer is a research, analysis & documentation aid; it grants no religious authority and issues no rulings.',
      confirm: 'Confirm', cancel: 'Cancel', delete: 'Delete', archive: 'Archive', confirmDelete: 'Are you sure? This cannot be undone.', confirmDeleteFile: 'Delete this file?', confirmOverwrite: 'File exists; overwrite?',
      working: 'Working...', done: 'Done', failed: 'Failed', indexed: 'indexed', pending: 'pending',
      modelProvider: 'Model provider', testConnection: 'Test connection', noProvider: 'No provider configured — local extractive mode works without a model.', externalConsent: 'I consent to sending snippets from my sources to this external provider.',
      addSource: 'Add source', chooseQuranFile: 'Choose the canonical Quran file', conversationsSaved: 'Conversations are saved per project.',
      secureBridge: 'Secure local file bridge', workspaceStructure: 'Workspace structure (customizable; not forced)',
      keyword: 'keyword', semantic: 'semantic', hybrid: 'hybrid', embedderNote: 'Built-in local embeddings are lexical, not neural; neural semantic search needs a local/remote embeddings provider.',
      openLegacy: 'Open legacy advanced tools', legacyNote: 'Preserved non-commercial advanced tools.'
    }
  };

  var KEY = 'mufassir.lang'; var lang = null;
  function detect() { if (lang) return lang; var saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {} lang = (saved === 'en' || saved === 'ar') ? saved : 'ar'; return lang; }
  function getLang() { return detect(); }
  function setLang(l) { lang = (l === 'en') ? 'en' : 'ar'; try { localStorage.setItem(KEY, lang); } catch (e) {} apply(); return lang; }
  function toggle() { return setLang(detect() === 'ar' ? 'en' : 'ar'); }
  function t(key) { var L = STRINGS[detect()] || STRINGS.ar; return (L && L[key]) != null ? L[key] : (STRINGS.ar[key] != null ? STRINGS.ar[key] : key); }
  function apply() { if (typeof document !== 'undefined') { document.documentElement.lang = detect(); document.documentElement.dir = detect() === 'ar' ? 'rtl' : 'ltr'; } }
  function dir() { return detect() === 'ar' ? 'rtl' : 'ltr'; }

  return { t: t, getLang: getLang, setLang: setLang, toggle: toggle, apply: apply, dir: dir, STRINGS: STRINGS };
}));
