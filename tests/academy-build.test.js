'use strict';
/* Contract for the MDM1 Academy: a valid curriculum, a deterministic static
 * build, real metadata on every page, and no broken internal links. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const builder = require(path.join(ROOT, 'scripts', 'build-academy.js'));

const catalog = builder.loadCatalog();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'academy-test-'));
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-academy.js'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });

function htmlFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) out.push(p);
    }
  })(dir);
  return out;
}

test('the curriculum is valid and broad', () => {
  assert.deepEqual(builder.validate(catalog), []);
  assert.ok(catalog.tracks.length >= 15, 'at least 15 tracks');
  const courses = catalog.tracks.reduce((n, t) => n + t.courses.length, 0);
  assert.ok(courses >= 15, 'at least 15 courses');
  const audiences = new Set();
  catalog.tracks.forEach((t) => t.courses.forEach((c) => (c.audiences || []).forEach((a) => audiences.add(a))));
  for (const id of ['kids', 'adults', 'men', 'women', 'workers', 'unemployed', 'homemakers', 'businesswomen']) {
    assert.ok(audiences.has(id), 'curriculum must address ' + id);
  }
});

test('every course has real training content', () => {
  for (const track of catalog.tracks) {
    for (const course of track.courses) {
      const lessons = course.modules.reduce((n, m) => n + m.lessons.length, 0);
      assert.ok(course.modules.length >= 3, track.id + '/' + course.id + ': three levels');
      assert.ok(lessons >= 6, track.id + '/' + course.id + ': at least six lessons');
      assert.ok((course.quiz || []).length >= 3, track.id + '/' + course.id + ': quiz');
      assert.ok(course.modules.some((m) => m.level === 'advanced'), track.id + '/' + course.id + ': reaches advanced');
    }
  }
});

test('the build emits the hub, a page per track and per course, and a sitemap', () => {
  const pages = htmlFiles(tmp);
  const expected = 1 + catalog.tracks.length + catalog.tracks.reduce((n, t) => n + t.courses.length, 0) + (catalog.paths.length ? 1 + catalog.paths.length : 0);
  assert.equal(pages.length, expected);
  assert.ok(fs.existsSync(path.join(tmp, 'index.html')));
  assert.ok(fs.existsSync(path.join(tmp, 'academy.css')));
  assert.ok(fs.existsSync(path.join(tmp, 'academy.js')));
  const sitemap = fs.readFileSync(path.join(tmp, 'sitemap-academy.xml'), 'utf8');
  assert.equal((sitemap.match(/<loc>/g) || []).length, expected);
});

test('every generated page has metadata and only working internal links', () => {
  for (const file of htmlFiles(tmp)) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /<title>[^<]{10,}<\/title>/, path.relative(tmp, file) + ' title');
    assert.match(html, /<meta name="description" content="[^"]{20,}"/, path.relative(tmp, file) + ' description');
    assert.match(html, /<link rel="canonical" href="https:\/\/mdm1\.org\/academy\//, path.relative(tmp, file) + ' canonical');
    assert.match(html, /<html lang="ar" dir="rtl">/);
    for (const m of html.matchAll(/(?:href|src)="(\/[^"]+)"/g)) {
      const url = m[1].split('#')[0].split('?')[0];
      if (url.startsWith('/academy/')) {
        const target = path.join(tmp, url.slice('/academy/'.length));
        assert.ok(fs.existsSync(target) || fs.existsSync(path.join(target, 'index.html')), path.relative(tmp, file) + ' -> ' + url);
      }
    }
  }
});

test('the build is deterministic', () => {
  const second = fs.mkdtempSync(path.join(os.tmpdir(), 'academy-test-'));
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-academy.js'), '--out', second], { cwd: ROOT, stdio: 'pipe' });
  for (const file of htmlFiles(tmp)) {
    const rel = path.relative(tmp, file);
    assert.equal(fs.readFileSync(file, 'utf8'), fs.readFileSync(path.join(second, rel), 'utf8'), rel + ' must be deterministic');
  }
});

test('the academy assets escape no user data into HTML', () => {
  const js = fs.readFileSync(path.join(ROOT, 'academy-src', 'academy.js'), 'utf8');
  assert.doesNotMatch(js, /\beval\(|new Function\(|document\.write\(/);
  const builderSource = fs.readFileSync(path.join(ROOT, 'scripts', 'build-academy.js'), 'utf8');
  assert.match(builderSource, /function esc\(/, 'all dynamic text must go through esc()');
});

test('qualification paths reference at least three real courses and render pages', () => {
  assert.ok(catalog.paths.length >= 1);
  const ids = new Set();
  for (const t of catalog.tracks) for (const c of t.courses) ids.add(t.id + '/' + c.id);
  for (const p of catalog.paths) {
    assert.ok(p.courses.filter((r) => ids.has(r)).length >= 3, p.id);
    const html = builder.pathPage(catalog, p);
    assert.match(html, /المشروع الختامي/);
    assert.match(html, /<title>[^<]+<\/title>/);
  }
});
