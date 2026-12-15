#!/usr/bin/env node
'use strict';
/* MDM1 Academy page builder.
 *
 * Input :  data/academy/*.json   (curriculum files, merged in name order)
 *          academy-src/academy.css, academy-src/academy.js  (shared assets)
 * Output:  academy/index.html, academy/<track>/index.html,
 *          academy/<track>/<course>.html, academy/academy.css,
 *          academy/academy.js, academy/sitemap-academy.xml
 *
 * Every page is plain static HTML with a real title, description, canonical
 * and Open Graph tags, so the deploy-time menu/share-card injector can extend
 * it and the steward can check it like any other page.
 *
 * Usage: node scripts/build-academy.js [--out DIR] [--check]
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://mdm1.org';
const args = process.argv.slice(2);
const OUT_ARG = args.indexOf('--out');
const OUT = path.resolve(OUT_ARG !== -1 ? args[OUT_ARG + 1] : path.join(ROOT, 'academy'));
const CHECK = args.includes('--check');

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}
function readDir(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
}
function loadCatalog() {
  const dir = path.join(ROOT, 'data', 'academy');
  const files = readDir(dir);
  if (!files.length) throw new Error('no curriculum files in data/academy');
  const base = { version: 1, audiences: [], levels: [], tracks: [], paths: [] };
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (data.audiences) base.audiences.push(...data.audiences);
    if (data.levels) base.levels.push(...data.levels);
    if (Array.isArray(data.paths)) base.paths.push(...data.paths);
    if (Array.isArray(data.tracks)) {
      for (const t of data.tracks) {
        // A later file may add courses to a track an earlier file defined (same id): merge them instead of duplicating the track.
        const existing = base.tracks.find((x) => x.id === t.id);
        if (existing) existing.courses = (existing.courses || []).concat(t.courses || []);
        else base.tracks.push(Object.assign({ file }, t, { courses: (t.courses || []).slice() }));
      }
    }
  }
  const byId = (list) => { const m = new Map(); for (const x of list) if (!m.has(x.id)) m.set(x.id, x); return m; };
  base.audienceById = byId(base.audiences);
  base.levelById = byId(base.levels);
  return base;
}
function validate(catalog) {
  const problems = [];
  const trackIds = new Set();
  const courseIds = new Set();
  for (const track of catalog.tracks) {
    if (!track.id || !/^[a-z][a-z0-9-]+$/.test(track.id)) problems.push('track id invalid: ' + track.id);
    if (trackIds.has(track.id)) problems.push('duplicate track id: ' + track.id);
    trackIds.add(track.id);
    if (!track.title || !track.summary) problems.push(track.id + ': title and summary are required');
    if (!Array.isArray(track.courses) || !track.courses.length) problems.push(track.id + ': no courses');
    for (const course of track.courses || []) {
      const key = track.id + '/' + course.id;
      if (!course.id || !/^[a-z][a-z0-9-]+$/.test(course.id)) problems.push(key + ': course id invalid');
      if (courseIds.has(key)) problems.push('duplicate course: ' + key);
      courseIds.add(key);
      if (!course.title || !course.summary) problems.push(key + ': title and summary are required');
      for (const a of course.audiences || []) if (!catalog.audienceById.has(a)) problems.push(key + ': unknown audience ' + a);
      for (const m of course.modules || []) {
        if (!m.title) problems.push(key + ': module without title');
        for (const l of m.lessons || []) {
          if (!l.title || !(Array.isArray(l.body) ? l.body.length : l.body)) problems.push(key + ': lesson needs a title and body');
        }
      }
      for (const q of course.quiz || []) {
        if (!q.q || !Array.isArray(q.options) || q.options.length < 2) problems.push(key + ': malformed quiz question');
        else if (!(q.answer >= 0 && q.answer < q.options.length)) problems.push(key + ': quiz answer out of range');
      }
    }
  }
  const pathIds = new Set();
  for (const p of catalog.paths || []) {
    if (!p.id || !/^[a-z][a-z0-9-]+$/.test(p.id)) problems.push('path id invalid: ' + p.id);
    if (pathIds.has(p.id)) problems.push('duplicate path: ' + p.id);
    pathIds.add(p.id);
    if (!p.title || !p.summary || !p.capstone) problems.push('path ' + p.id + ': title, summary and capstone are required');
    const found = (p.courses || []).filter((ref) => courseIds.has(ref));
    if (found.length < 3) problems.push('path ' + p.id + ': needs at least 3 existing courses (track/course)');
  }
  return problems;
}

const CSS = fs.existsSync(path.join(ROOT, 'academy-src', 'academy.css')) ? fs.readFileSync(path.join(ROOT, 'academy-src', 'academy.css'), 'utf8') : '';
const JS = fs.existsSync(path.join(ROOT, 'academy-src', 'academy.js')) ? fs.readFileSync(path.join(ROOT, 'academy-src', 'academy.js'), 'utf8') : '';

function layout(opts) {
  const canonical = opts.path;
  return '<!doctype html>\n<html lang="ar" dir="rtl">\n<head>\n' +
    '  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '  <title>' + esc(opts.title) + '</title>\n' +
    '  <meta name="description" content="' + esc(opts.description) + '">\n' +
    '  <link rel="canonical" href="' + canonical + '">\n' +
    '  <meta property="og:title" content="' + esc(opts.title) + '">\n' +
    '  <meta property="og:description" content="' + esc(opts.description) + '">\n' +
    '  <meta property="og:type" content="website">\n  <meta property="og:site_name" content="MDM1.org">\n' +
    '  <meta property="og:locale" content="ar_AR">\n  <meta name="twitter:card" content="summary_large_image">\n' +
    '  <link rel="icon" href="/images/favicon.ico" sizes="any">\n  <link rel="icon" type="image/png" href="/images/favicon-32x32.png" sizes="32x32">\n' +
    '  <link rel="stylesheet" href="/css/global.css">\n  <link rel="stylesheet" href="/css/contact-bar.css">\n  <link rel="stylesheet" href="/css/pages.css">\n  <link rel="stylesheet" href="/css/fonts.css">\n' +
    '  <link rel="stylesheet" href="/academy/academy.css">\n' +
    '  <script src="/academy/academy.js" defer></script>\n' +
    '</head>\n<body class="academy-page">\n' +
    '  <div id="particles"></div>\n' +
    '  <nav class="navbar academy-nav">\n' +
    '    <a href="/" class="nav-logo">🦅 MDM1</a>\n' +
    '    <span class="academy-links"><a href="/academy/">🎓 الدورات</a><a href="/academy/#tracks">المسارات</a><a href="/academy/paths/">التأهيل</a><a href="/academy/#how">كيف تتعلم</a></span>\n' +
    '    <a href="https://md1usd.com" class="nav-md1" target="_blank" rel="noopener">MD1$</a>\n' +
    '    <a href="/" class="nav-back">← العودة للموقع</a>\n' +
    '  </nav>\n' +
    (opts.body || '') + '\n' +
    '  <footer class="academy-footer">\n' +
    '    <div class="academy-social" aria-label="تابعنا">\n' +
    '      <a href="https://t.me/Mdm111000000" target="_blank" rel="noopener noreferrer">✈️ Telegram</a>\n' +
    '      <a href="https://x.com/MDm111000000" target="_blank" rel="noopener noreferrer">𝕏 Twitter / X</a>\n' +
    '      <a href="https://discord.gg/ZmGBApH48" target="_blank" rel="noopener noreferrer">💬 Discord</a>\n' +
    '      <a href="https://youtube.com/@md-m1" target="_blank" rel="noopener noreferrer">▶️ YouTube</a>\n' +
    '    </div>\n' +
    '    <div class="academy-foot-links"><span>🎓 MDM1 أكاديمي</span><a href="/academy/">كل الدورات</a><a href="/pages/about.html">من نحن</a><a href="/privacy.html">الخصوصية</a><span>مجانًا للجميع</span></div>\n' +
    '  </footer>\n' +
    '  <nav class="mdm1-contact-bar" data-mdm1-contact-bar aria-label="تواصل معنا"><span class="mdm1-contact-title">تواصل معنا:</span> <a href="mailto:info@mdm1.org" target="_blank" rel="noopener noreferrer" aria-label="بريدنا على MDM1">✉️ info@mdm1.org</a> <a href="mailto:info@md1usd.com" target="_blank" rel="noopener noreferrer" aria-label="بريدنا على MD1USD">✉️ info@md1usd.com</a> <a href="https://x.com/MDm111000000" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على إكس">𝕏 إكس</a> <a href="https://www.facebook.com/profile.php?id=61591437517455" target="_blank" rel="noopener noreferrer" aria-label="صفحتنا على فيسبوك">📘 فيسبوك</a> <a href="https://www.instagram.com/dido5999999/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على إنستجرام">📸 إنستجرام</a> <a href="https://www.threads.com/@dido5999999" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ثريدز">🧵 ثريدز</a> <a href="https://t.me/Mdm111000000" target="_blank" rel="noopener noreferrer" aria-label="قناتنا على تيليجرام">✈️ تيليجرام</a> <a href="https://youtube.com/@md-m1" target="_blank" rel="noopener noreferrer" aria-label="قناتنا على يوتيوب">▶️ يوتيوب</a> <a href="https://www.tiktok.com/@md1usd" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على تيك توك">🎵 تيك توك</a> <a href="https://discord.gg/ZmGBApH48" target="_blank" rel="noopener noreferrer" aria-label="مجتمعنا على ديسكورد">💬 ديسكورد</a> <a href="https://www.pinterest.com/dido599999/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على بنترست">📌 بنترست</a> <a href="https://www.reddit.com/user/mdm111000000/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ريديت">👽 ريديت</a> <a href="https://github.com/md1god/MDM1.org" target="_blank" rel="noopener noreferrer" aria-label="مستودعنا على جيت هب">🐙 جيت هب</a></nav>\n' +
    '  <script src="/js/global.js"></script>\n' +
    '</body>\n</html>\n';
}

function audienceChips(catalog, ids) {
  return (ids || []).map((id) => {
    const a = catalog.audienceById.get(id);
    return a ? '<span class="chip">' + esc(a.icon ? a.icon + ' ' : '') + esc(a.label) + '</span>' : '';
  }).join('');
}

function lessonCount(course) {
  return (course.modules || []).reduce((n, m) => n + (m.lessons || []).length, 0);
}

function hubPage(catalog) {
  const cards = [];
  for (const track of catalog.tracks) {
    for (const course of track.courses || []) {
      cards.push(
        '<article class="course-card" data-track="' + esc(track.id) + '" data-level="' + esc(course.level || 'beginner') + '"' +
        ' data-audiences="' + esc((course.audiences || []).join(' ')) + '"' +
        ' data-search="' + esc((track.title + ' ' + course.title + ' ' + course.summary + ' ' + (course.tags || []).join(' ')).toLowerCase()) + '">' +
        '<div class="course-top"><span class="course-icon">' + esc(track.icon || '🎓') + '</span><span class="course-track">' + esc(track.title) + '</span></div>' +
        '<h3><a href="/academy/' + esc(track.id) + '/' + esc(course.id) + '.html">' + esc(course.title) + '</a></h3>' +
        '<p>' + esc(course.summary) + '</p>' +
        '<div class="course-meta"><span>📚 ' + lessonCount(course) + ' درسًا</span><span>⏱️ ' + esc(course.hours || '—') + ' ساعات</span>' +
        '<span class="level level-' + esc(course.level || 'beginner') + '">' + esc((catalog.levelById.get(course.level || 'beginner') || {}).label || 'مبتدئ') + '</span></div>' +
        '<div class="course-chips">' + audienceChips(catalog, course.audiences) + '</div>' +
        '</article>');
    }
  }
  const tracksNav = catalog.tracks.map((t) =>
    '<a class="track-pill" href="/academy/' + esc(t.id) + '/">' + esc(t.icon || '🎓') + ' ' + esc(t.title) + '</a>').join('');
  const levelOptions = catalog.levels.map((l) => '<option value="' + esc(l.id) + '">' + esc(l.label) + '</option>').join('');
  const audienceOptions = catalog.audiences.map((a) => '<option value="' + esc(a.id) + '">' + esc((a.icon ? a.icon + ' ' : '') + a.label) + '</option>').join('');
  const body =
    '  <main class="academy-wrap">\n' +
    '    <section class="academy-hero">\n' +
    '      <p class="kicker">MDM1 ACADEMY · FREE FOR EVERYONE</p>\n' +
    '      <h1>تعلّم كل شيء، من أي مكان، مجانًا</h1>\n' +
    '      <p>دورات وتدريب لكل الأعمار والفئات: الأطفال والكبار، الرجال والنساء، العامل والباحث عن عمل، ربة المنزل وسيدة الأعمال. محتوى عربي كامل بمستويات من البداية حتى التأهيل الشامل.</p>\n' +
    '      <div class="hero-stats"><span>📚 ' + cards.length + ' دورة</span><span>🧭 ' + catalog.tracks.length + ' مسارًا</span><span>🆓 بلا تسجيل أو دفع</span></div>\n' +
    '    </section>\n' +
    '    <section id="tracks" class="tracks-nav">' + tracksNav + '</section>\n' +
    '    <section class="course-filters" aria-label="تصفية الدورات">\n' +
    '      <input id="academy-search" type="search" placeholder="ابحث عن دورة أو موضوع…" aria-label="ابحث عن دورة">\n' +
    '      <select id="academy-level" aria-label="المستوى"><option value="">كل المستويات</option>' + levelOptions + '</select>\n' +
    '      <select id="academy-audience" aria-label="الفئة"><option value="">كل الفئات</option>' + audienceOptions + '</select>\n' +
    '    </section>\n' +
    '    <p id="academy-count" class="academy-count" aria-live="polite"></p>\n' +
    '    <section class="course-grid" id="course-grid">' + cards.join('\n') + '</section>\n' +
    '    <section id="how" class="how-card">\n' +
    '      <h2>كيف تتعلم هنا؟</h2>\n' +
    '      <ol><li>اختر دورة تناسب هدفك وفئتك.</li><li>اقرأ الدروس مرتّبة بالمستوى: مبتدئ ← متوسط ← متقدم.</li><li>نفّذ التمرين العملي بعد كل درس.</li><li>اختبر نفسك في الاختبار القصير.</li><li>أكمل كل الدروس والاختبار لتحصل على شهادة إتمام مطبوعة.</li></ol>\n' +
    '      <p>تقدمك يُحفظ في متصفحك وحده (بلا حساب ولا إرسال بيانات).</p>\n' +
    '    </section>\n' +
    '  </main>';
  return layout({ title: 'MDM1 أكاديمي — كورسات ودورات مجانية في جميع المجالات', description: 'منصة MDM1 أكاديمي: دورات وتدريب مجاني لكل الأعمار والفئات في البرمجة والذكاء الاصطناعي والتصميم والتسويق والمال واللغات والعلوم والصحة والحياة المنزلية والمزيد، بمستويات من المبتدئ إلى المتقدم.', path: SITE + '/academy/', body });
}

function trackPage(catalog, track) {
  const courses = (track.courses || []).map((course) =>
    '<article class="course-card"><h3><a href="/academy/' + esc(track.id) + '/' + esc(course.id) + '.html">' + esc(course.title) + '</a></h3>' +
    '<p>' + esc(course.summary) + '</p><div class="course-meta"><span>📚 ' + lessonCount(course) + ' درسًا</span>' +
    '<span class="level level-' + esc(course.level || 'beginner') + '">' + esc((catalog.levelById.get(course.level || 'beginner') || {}).label || 'مبتدئ') + '</span></div>' +
    '<div class="course-chips">' + audienceChips(catalog, course.audiences) + '</div></article>').join('\n');
  const body =
    '  <main class="academy-wrap">\n' +
    '    <nav class="breadcrumb" aria-label="مسار"><a href="/academy/">أكاديمي</a> ← <span>' + esc(track.title) + '</span></nav>\n' +
    '    <section class="track-head"><span class="track-icon">' + esc(track.icon || '🎓') + '</span><div><h1>' + esc(track.title) + '</h1><p>' + esc(track.summary) + '</p></div></section>\n' +
    '    <section class="course-grid">' + courses + '</section>\n' +
    '  </main>';
  return layout({ title: track.title + ' — دورات MDM1 أكاديمي', description: track.summary, path: SITE + '/academy/' + track.id + '/', body });
}

function coursePage(catalog, track, course) {
  const level = catalog.levelById.get(course.level || 'beginner') || { label: 'مبتدئ' };
  const modules = (course.modules || []).map((m, mi) => {
    const lessons = (m.lessons || []).map((l, li) => {
      const body = Array.isArray(l.body) ? l.body : [l.body];
      return '<details class="lesson" id="lesson-' + mi + '-' + li + '" data-lesson="' + esc(track.id + '/' + course.id + '/' + mi + '-' + li) + '">' +
        '<summary><span class="lesson-num">' + (li + 1) + '</span><span class="lesson-title">' + esc(l.title) + '</span><span class="lesson-check" aria-hidden="true">○</span></summary>' +
        '<div class="lesson-body">' +
        body.map((p) => '<p>' + esc(p) + '</p>').join('') +
        (Array.isArray(l.bullets) && l.bullets.length ? '<ul>' + l.bullets.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul>' : '') +
        (l.code ? '<pre dir="ltr"><code>' + esc(l.code) + '</code></pre>' : '') +
        (l.exercise ? '<div class="exercise"><strong>🛠️ تمرين عملي</strong><p>' + esc(l.exercise) + '</p></div>' : '') +
        '<button type="button" class="btn-done" data-done="' + esc(track.id + '/' + course.id + '/' + mi + '-' + li) + '">✓ أتممت هذا الدرس</button>' +
        '</div></details>';
    }).join('\n');
    return '<section class="module"><h2><span>' + esc(m.level ? ((catalog.levelById.get(m.level) || {}).label || '') : '') + '</span> ' + esc(m.title) + '</h2>' + lessons + '</section>';
  }).join('\n');
  const quiz = (course.quiz || []).map((q, qi) =>
    '<fieldset class="quiz-q" data-q="' + qi + '" data-answer="' + q.answer + '">' +
    '<legend>' + (qi + 1) + '. ' + esc(q.q) + '</legend>' +
    q.options.map((o, oi) => '<label><input type="radio" name="q' + qi + '" value="' + oi + '"> <span>' + esc(o) + '</span></label>').join('') +
    (q.why ? '<p class="quiz-why" hidden>' + esc(q.why) + '</p>' : '') +
    '</fieldset>').join('\n');
  const outcomes = (course.outcomes || []).map((o) => '<li>' + esc(o) + '</li>').join('');
  const body =
    '  <main class="academy-wrap">\n' +
    '    <nav class="breadcrumb" aria-label="مسار"><a href="/academy/">أكاديمي</a> ← <a href="/academy/' + esc(track.id) + '/">' + esc(track.title) + '</a> ← <span>' + esc(course.title) + '</span></nav>\n' +
    '    <header class="course-head">\n' +
    '      <p class="kicker">' + esc(track.icon || '🎓') + ' ' + esc(track.title) + ' · ' + esc(level.label) + '</p>\n' +
    '      <h1>' + esc(course.title) + '</h1>\n' +
    '      <p class="course-lead">' + esc(course.summary) + '</p>\n' +
    '      <div class="course-meta"><span>📚 ' + lessonCount(course) + ' درسًا</span><span>⏱️ ' + esc(course.hours || '—') + ' ساعات</span><span>🆓 مجانًا</span></div>\n' +
    '      <div class="course-chips">' + audienceChips(catalog, course.audiences) + '</div>\n' +
    '      <div class="progress-box" aria-live="polite"><div class="progress-bar"><i id="progress-fill"></i></div><span id="progress-text">0% مكتمل</span></div>\n' +
    '    </header>\n' +
    (outcomes ? '    <section class="outcomes"><h2>ماذا ستتعلم؟</h2><ul>' + outcomes + '</ul></section>\n' : '') +
    '    <section class="modules" id="modules">\n' + modules + '\n    </section>\n' +
    (quiz ? '    <section class="quiz" id="quiz"><h2>اختبر نفسك</h2>' + quiz + '<button type="button" id="quiz-check" class="btn-primary">تحقق من إجاباتي</button><p id="quiz-result" class="quiz-result" aria-live="polite"></p></section>\n' : '') +
    '    <section class="certificate" id="certificate" hidden>\n' +
    '      <h2>🎓 شهادة إتمام</h2>\n' +
    '      <div class="certificate-card" id="certificate-card"><p class="cert-brand">MDM1 أكاديمي</p><p>تشهد بأن</p><p class="cert-name" id="cert-name">—</p><p>أتم/ت دورة</p><p class="cert-course">' + esc(course.title) + '</p><p class="cert-date" id="cert-date"></p></div>\n' +
    '      <label class="cert-label">اسمك للشهادة <input id="cert-input" type="text" maxlength="60" placeholder="اكتب اسمك"></label>\n' +
    '      <button type="button" class="btn-primary" id="cert-print">🖨️ طباعة الشهادة</button>\n' +
    '    </section>\n' +
    '    <p class="privacy-line">تقدمك محفوظ في متصفحك فقط، ولا يُرسل إلى أي خادم.</p>\n' +
    '  </main>';
  return layout({ title: course.title + ' — دورة مجانية | MDM1 أكاديمي', description: course.summary, path: SITE + '/academy/' + track.id + '/' + course.id + '.html', body });
}

function pathCourses(catalog, p) {
  const map = new Map();
  for (const t of catalog.tracks) for (const c of t.courses || []) map.set(t.id + '/' + c.id, { track: t, course: c });
  return (p.courses || []).map((ref) => ({ ref, hit: map.get(ref) || null }));
}

function pathsIndexPage(catalog) {
  const cards = catalog.paths.map((p) => {
    const steps = pathCourses(catalog, p);
    const live = steps.filter((x) => x.hit).length;
    return '<article class="course-card"><div class="course-top"><span class="course-icon">' + esc(p.icon || '🧭') + '</span><span class="course-track">مسار تأهيل</span></div>' +
      '<h3><a href="/academy/paths/' + esc(p.id) + '.html">' + esc(p.title) + '</a></h3><p>' + esc(p.summary) + '</p>' +
      '<div class="course-meta"><span>📚 ' + steps.length + ' دورات (' + live + ' متاحة الآن)</span><span>⏱️ ' + esc(p.hours || '—') + ' ساعة</span></div></article>';
  }).join('\n');
  const body = '  <main class="academy-wrap">\n    <nav class="breadcrumb" aria-label="مسار"><a href="/academy/">أكاديمي</a> ← <span>مسارات التأهيل</span></nav>\n' +
    '    <section class="track-head"><span class="track-icon">🧭</span><div><h1>مسارات التأهيل</h1><p>تسلسل دورات منظّم لهدف مهني واضح، ينتهي بمشروع تطبيقي تقيّم به نفسك. المسار تدريب تعليمي ذاتي، وليس شهادة معتمدة من جهة رسمية.</p></div></section>\n' +
    '    <section class="course-grid">' + cards + '</section>\n  </main>';
  return layout({ title: 'مسارات التأهيل المجانية — MDM1 أكاديمي', description: 'مسارات تأهيل مجانية تجمع دورات مرتبة ومشروعًا تطبيقيًا لكل هدف مهني: تطوير الويب، التسويق، المكتب، المشاريع الصغيرة، تحليل البيانات.', path: SITE + '/academy/paths/', body });
}

function pathPage(catalog, p) {
  const steps = pathCourses(catalog, p).map((x, i) => x.hit
    ? '<li class="path-step"><strong>' + (i + 1) + '.</strong> <a href="/academy/' + esc(x.hit.track.id) + '/' + esc(x.hit.course.id) + '.html">' + esc(x.hit.course.title) + '</a> <small>(' + lessonCount(x.hit.course) + ' درسًا)</small></li>'
    : '<li class="path-step"><strong>' + (i + 1) + '.</strong> <span>قريبًا: ' + esc(x.ref.split('/')[1].replace(/-/g, ' ')) + '</span></li>').join('\n');
  const check = (p.checklist || []).map((c) => '<li>' + esc(c) + '</li>').join('');
  const body = '  <main class="academy-wrap">\n    <nav class="breadcrumb" aria-label="مسار"><a href="/academy/">أكاديمي</a> ← <a href="/academy/paths/">مسارات التأهيل</a> ← <span>' + esc(p.title) + '</span></nav>\n' +
    '    <section class="track-head"><span class="track-icon">' + esc(p.icon || '🧭') + '</span><div><h1>' + esc(p.title) + '</h1><p>' + esc(p.summary) + '</p></div></section>\n' +
    '    <section class="outcomes"><h2>خطوات المسار بالترتيب</h2><ol class="path-steps">' + steps + '</ol></section>\n' +
    '    <section class="outcomes"><h2>المشروع الختامي</h2><p>' + esc(p.capstone) + '</p>' + (check ? '<h3>قائمة تقييم ذاتي</h3><ul>' + check + '</ul>' : '') + '</section>\n' +
    '    <p class="privacy-line">هذا المسار تدريب تعليمي ذاتي مجاني ومحتواه بمساعدة الذكاء الاصطناعي؛ لا يمثل شهادة معتمدة من جهة رسمية.</p>\n  </main>';
  return layout({ title: p.title + ' — مسار تأهيل مجاني | MDM1 أكاديمي', description: p.summary, path: SITE + '/academy/paths/' + p.id + '.html', body });
}

function write(rel, content) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (CHECK) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (current !== content) throw new Error('academy output is stale: ' + rel + ' (run node scripts/build-academy.js)');
    return;
  }
  fs.writeFileSync(file, content);
}

function main() {
  const catalog = loadCatalog();
  const problems = validate(catalog);
  if (problems.length) {
    console.error('Curriculum problems:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  write('index.html', hubPage(catalog));
  write('academy.css', CSS);
  write('academy.js', JS);
  const urls = [SITE + '/academy/'];
  if ((catalog.paths || []).length) {
    write(path.join('paths', 'index.html'), pathsIndexPage(catalog));
    urls.push(SITE + '/academy/paths/');
    for (const p of catalog.paths) { write(path.join('paths', p.id + '.html'), pathPage(catalog, p)); urls.push(SITE + '/academy/paths/' + p.id + '.html'); }
  }
  for (const track of catalog.tracks) {
    write(path.join(track.id, 'index.html'), trackPage(catalog, track));
    urls.push(SITE + '/academy/' + track.id + '/');
    for (const course of track.courses || []) {
      write(path.join(track.id, course.id + '.html'), coursePage(catalog, track, course));
      urls.push(SITE + '/academy/' + track.id + '/' + course.id + '.html');
    }
  }
  write('sitemap-academy.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => '  <url><loc>' + u + '</loc></url>').join('\n') + '\n</urlset>\n');
  const courses = catalog.tracks.reduce((n, t) => n + (t.courses || []).length, 0);
  console.log('academy: ' + catalog.tracks.length + ' tracks, ' + courses + ' courses, ' + urls.length + ' pages -> ' + OUT);
}

if (require.main === module) main();
module.exports = { loadCatalog, validate, hubPage, trackPage, coursePage, pathPage, pathsIndexPage };
