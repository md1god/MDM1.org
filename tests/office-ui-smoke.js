#!/usr/bin/env node
/* MDM1 Office UI smoke test (headless Chromium, mocked API).
 *
 * Loads the real office/index.html + app.js + styles.css with the runtime
 * loader and /api/* replaced by fixtures built from office/data.json, then checks:
 *   - the office floor renders and no 3D tilt covers the content below it
 *   - hostile agent names / ids / bubbles are rendered as text (no XSS)
 *   - all tabs open without JS errors or horizontal overflow (desktop + phone)
 *   - the staff search filters the floor
 *   - the Content-Security-Policy is present and nothing in the page violates it
 *
 *   node tests/office-ui-smoke.js        (needs: npm i playwright && npx playwright install chromium)
 */
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.jfif': 'image/jpeg' };

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      const file = path.normalize(path.join(ROOT, u.endsWith('/') ? u + 'index.html' : u));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}

function fixture() {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'office', 'data.json'), 'utf8'));
  const hostile = {
    id: "x');window.__pwn=1;('", name: '<img src=x onerror="window.__pwn=2">', englishName: 'Hostile',
    avatar: '<b onmouseover="window.__pwn=3">', department: '"><script>window.__pwn=4</script>',
    zone: 'legal', status: 'working', bubble: '<img src=x onerror=window.__pwn=5>'
  };
  const zones = base.agents.map((a) => a.zone);
  const agents = base.agents.concat([hostile]).map((a, i) => ({
    ...a, status: a.status === 'available' && i % 3 === 1 ? 'working' : a.status,
    bubble: a.bubble || (i % 2 ? 'جاري العمل على تقرير تحليل الموقع ونقاط القوة والضعف' : ''),
    memoryCount: i * 3, gamification: { points: 40 + i * 10, rankTitle: 'موظف تنفيذي', level: 1, badges: [] },
    allowedTools: a.allowedTools || [], requiresApprovalFor: a.requiresApprovalFor || [], roleMd: a.roleMd || '', skillsMd: a.skillsMd || ''
  }));
  const longTitle = 'تقرير تحليل الموقع يشمل نقاط القوة والضعف والفرص والتهديدات (SWOT) مع توصيات تفصيلية لكل قسم';
  const longDesc = 'إعداد جدول متابعة وتلخيص الحالة للمدير. السبب: تنسيق عام ومتابعة التنفيذ مع كل الأقسام المعنية في الشركة';
  return {
    agents, zones, providerConfig: { provider: 'cloud', model: 'big-pickle', hasKey: true }, providerStatus: {},
    knowledgeFiles: base.knowledge || [], exports: [], auditLog: [], sandboxFiles: [], playbooks: base.playbooks || [], snapshots: [],
    memoryStats: { totalMemories: 14, byAgent: {} }, outgoingWebhooks: {}, telegramEnabled: false,
    state: {
      directChats: {}, teamChat: [], tasks: agents.slice(0, 6).map((a, i) => ({ id: 't' + i, agentId: a.id, title: longTitle, description: longDesc, status: 'working' })),
      approvals: [{ id: 'a1', status: 'pending', risk: 'low', agentName: 'x', actionType: 'y', title: 't', details: 'd' }],
      webhooks: [], usageStats: { totalTokens: 3968, totalCostUsd: 0, byAgent: {} }, meetingActive: false, meetingAttendees: [],
      internalMemos: [{ id: 'm1', read: false, subject: 's', body: 'b', fromName: 'f', toName: 't', fromAvatar: '', toAvatar: '' }],
      kpiReviews: [], financialLedger: [], schedules: [], gamification: {}, customers: [], votes: [], emergencyMode: false, incidents: [], simulations: [], requestLedger: []
    }
  };
}

const STRIP = /<script src="(?:https:\/\/mdm1\.org\/js\/lang\.js|office-config\.js|office-auth\.js|pwa\.js|standalone\.js)[^"]*"><\/script>/g;
async function openOfficeTab(page, mobile) {
  if (mobile) {
    await page.click('#mobileBottomNav [data-mbn-more]');
    await page.waitForSelector('#mobileMoreGrid [data-mbn-tab="office"]', { timeout: 30000 });
    await page.click('#mobileMoreGrid [data-mbn-tab="office"]');
  } else {
    // The simplified navigation keeps legacy tabs inside a collapsed details drawer.
    const advanced = page.locator('.office-advanced-nav');
    if (await advanced.count()) {
      const isOpen = await advanced.evaluate((el) => el.open);
      if (!isOpen) await advanced.locator('summary').click();
    }
    await page.waitForSelector('.nav-item[data-tab="office"]', { timeout: 30000 });
    await page.evaluate(() => window.switchTab('office'));
  }
}

function installApiSpy(page) {
  return page.addInitScript(() => {
    window.__apiCalls = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (String(url).includes('/api/')) {
        let body = null;
        try { body = init && init.body ? JSON.parse(init.body) : null; } catch (error) {}
        window.__apiCalls.push({ url: String(url), method: (init && init.method) || 'GET', body });
      }
      return nativeFetch(input, init);
    };
  });
}
function routeMockApi(page, data) {
  return page.route('**/api/**', (route) => {
    const url = route.request().url();
    const body = url.includes('/api/bootstrap') ? data : {};
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) });
  });
}

function mockedIndex(html, data, autofillValue) {
  /* Optionally emulate Chrome restoring an old form value after boot: the
     input event has no user focus, exactly like the reported bug. */
  const autofill = autofillValue
    ? 'var n=0,t=setInterval(function(){n++;var i=document.getElementById("staffSearchInput");' +
      'if(i&&document.querySelector(".desk-card")){clearInterval(t);i.value=' + JSON.stringify(String(autofillValue)) +
      ';i.dispatchEvent(new Event("input",{bubbles:true}));}else if(n>100)clearInterval(t);},10);'
    : '';
  const stub = '<script>(function(){var D=' + JSON.stringify(data).replace(/</g, '\\u003c') + ';' +
    'window.__apiCalls=[];' +
    'window.fetch=function(u,o){var s=String(u),opts=o||{},body=s.indexOf("/api/bootstrap")>=0?D:{};' +
    'var sent=null;try{sent=opts.body?JSON.parse(opts.body):null}catch(e){};' +
    'window.__apiCalls.push({url:s,method:opts.method||"GET",body:sent});' +
    'return Promise.resolve({ok:true,status:200,json:function(){return Promise.resolve(body)},text:function(){return Promise.resolve("")}})};' +
    'window.MDM1OfficeReady=Promise.resolve();window.MDM1Office={ready:Promise.resolve(),showToast:function(){},openConnectionPanel:function(){}};' +
    'window.__csp=[];document.addEventListener("securitypolicyviolation",function(e){window.__csp.push(e.violatedDirective+" "+e.blockedURI)});' + autofill + '})();</script>';
  return html.replace(STRIP, '').replace('<body>', '<body>' + stub);
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch (e) { console.error('playwright is not installed: npm i playwright && npx playwright install chromium'); process.exit(2); }
  const srv = await startServer();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const html = fs.readFileSync(path.join(ROOT, 'office', 'index.html'), 'utf8');
  const data = fixture();
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] });
  const failures = [];
  const fail = (m) => { failures.push(m); console.error('  ✗ ' + m); };
  const ok = (m) => console.log('  ✓ ' + m);

  /* Exercise the real runtime loader before the UI-only tests stub it out. */
  console.log('real standalone runtime loader');
  const runtimePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const runtimeErrors = [];
  const runtimeResponses = [];
  runtimePage.on('pageerror', (e) => runtimeErrors.push(e.message));
  runtimePage.on('response', (r) => {
    if (/standalone-(?:bundle|core\.part|model\.part|api\.part|ui\.part)\.js/.test(r.url())) {
      runtimeResponses.push({ url: r.url(), status: r.status() });
    }
  });
  await runtimePage.goto(base + '/office/index.html');
  const runtimeCreated = await runtimePage.waitForFunction(() =>
    !!window.MDM1Office && !!window.MDM1Office.ready &&
    !!window.MDM1OfficeReady && typeof window.MDM1Office.openConnectionPanel === 'function',
    { timeout: 20000 }
  ).then(() => true).catch(() => false);
  const runtimeInfo = await runtimePage.evaluate(() => ({
    resources: performance.getEntriesByType('resource').map(x => x.name),
    startupError: document.getElementById('officeStartupFailure')?.textContent || null
  }));
  const bundleLoaded = runtimeInfo.resources.some(x => /standalone-bundle\.js/.test(x));
  const fragmentsLoadedSeparately = runtimeInfo.resources.some(x => /standalone-(?:core|model|api|ui)\.part\.js/.test(x));
  if (!runtimeCreated) fail('real runtime loader did not create window.MDM1Office' +
    (runtimeInfo.startupError ? ': ' + runtimeInfo.startupError : '') +
    (runtimeErrors.length ? ' (' + runtimeErrors[0] + ')' : ''));
  else ok('real runtime loader created window.MDM1Office');
  if (!bundleLoaded) fail('real runtime did not request standalone-bundle.js');
  else ok('real runtime loaded standalone-bundle.js');
  if (fragmentsLoadedSeparately) fail('runtime fragments were loaded as separate script files');
  else ok('runtime fragments were not loaded separately');
  if (runtimeErrors.length) fail('real runtime emitted browser errors: ' + runtimeErrors.slice(0, 3).join(' | '));
  if (runtimeResponses.some(x => x.status >= 400)) fail('standalone runtime resource returned HTTP error: ' + JSON.stringify(runtimeResponses));
  await runtimePage.close();

  if (!/Content-Security-Policy/.test(html)) fail('office/index.html has no Content-Security-Policy meta');
  // Private Office pages must never permit Google Translate to receive workspace/client content.
  for (const f of ['index.html', 'portal.html']) {
    const src = fs.readFileSync(path.join(ROOT, 'office', f), 'utf8');
    if (/script-src[^;]*https:\/\/translate\.google\.com/.test(src) ||
        /script-src[^;]*https:\/\/translate\.googleapis\.com/.test(src) ||
        /frame-src[^;]*https:\/\/translate\.google\.com/.test(src) ||
        /fonts\.googleapis\.com|fonts\.gstatic\.com/.test(src)) {
      fail('office/' + f + ': private-page CSP must block Google Translate and Google Fonts');
    }
  }
  const officeCsp = fs.readFileSync(path.join(ROOT, 'office', 'index.html'), 'utf8');
  const portalCsp = fs.readFileSync(path.join(ROOT, 'office', 'portal.html'), 'utf8');
  if (!/img-src 'self' data: blob:;/.test(officeCsp)) fail('office/index.html: remote images must be blocked in private Office CSP');
  if (!/frame-src 'none';/.test(officeCsp) || !/frame-src 'none';/.test(portalCsp)) fail('private Office pages must block third-party frames');
  if (!/connect-src 'self' https:\/\/fksjltytevcmpjxzamhp\.supabase\.co;/.test(portalCsp)) fail('office/portal.html: connect-src must be limited to the required Supabase relay');
  const langSource = fs.readFileSync(path.join(ROOT, 'js', 'lang.js'), 'utf8');
  if (/translate_a|translate\.google/.test(langSource)) fail('js/lang.js: machine translation was removed and must not return');
  if (!/<title>Core CEO/.test(html)) fail('office/index.html: <title> must start with "Core CEO"');
  if (!/Core CEO/.test(fs.readFileSync(path.join(ROOT, 'office', 'manifest.webmanifest'), 'utf8'))) fail('office/manifest.webmanifest: name must be Core CEO');


  for (const [label, w, h] of [['desktop', 1440, 900], ['tablet', 768, 1024], ['phone', 390, 844]]) {
    console.log(label + ' ' + w + 'x' + h);
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('dialog', (d) => d.dismiss());
    await page.route('**/office/index.html*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: mockedIndex(html, data) }));
    await installApiSpy(page);
    await routeMockApi(page, data);
    await page.goto(base + '/office/index.html');
    /* The default landing page is the Today command center. Open the visual
       office explicitly before asserting its employee desks. */
    await openOfficeTab(page, w <= 900);
    const rendered = await page.waitForSelector('.desk-card', { timeout: 30000 }).then(() => true).catch(() => false);
    if (!rendered) { fail(label + ': office floor did not render' + (errs.length ? ' (' + errs[0] + ')' : '')); await page.close(); continue; }
    await page.waitForTimeout(300);
    ok('office employee list rendered');
    await page.evaluate(() => window.switchTab('today'));
    await page.waitForSelector('#workspaceCommandForm');
    const workspaceA11y = await page.evaluate(() => ({
      inputLabel: document.getElementById('workspaceCommandInput')?.getAttribute('aria-label'),
      quickButtons: [...document.querySelectorAll('.workspace-quick')].map((b) => ({
        type: b.type, name: (b.innerText || '').trim(), tabIndex: b.tabIndex
      })),
      reducedRule: matchMedia('(prefers-reduced-motion: reduce)').matches
    }));
    if (workspaceA11y.inputLabel !== 'طلب مساحة العمل' || workspaceA11y.quickButtons.length !== 6 ||
        workspaceA11y.quickButtons.some((b) => b.type !== 'button' || !b.name || b.tabIndex < 0)) {
      fail(label + ': workspace controls are not keyboard-accessible (' + JSON.stringify(workspaceA11y) + ')');
    } else ok('workspace controls have accessible names and safe button types');
    const actionTrace = await page.evaluate(() => {
      const before = window.__apiCalls.length;
      document.querySelector('[data-workspace-prompt]')?.click();
      document.querySelector('[data-workspace-modal="taskModal"]')?.click();
      document.querySelector('[data-workspace-modal="workflowModal"]')?.click();
      const result = { before, after: window.__apiCalls.length, activeTab: document.querySelector('.nav-item.active')?.dataset.tab };
      document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
      return result;
    });
    if (actionTrace.after !== actionTrace.before || !['chat', 'today'].includes(actionTrace.activeTab)) {
      fail(label + ': workspace shortcuts triggered an unexpected API call or navigation (' + JSON.stringify(actionTrace) + ')');
    } else ok('workspace shortcuts remain local and do not bypass execution or approvals');
    await page.evaluate(() => window.switchTab('office'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reduced = await page.evaluate(() => ({ transition: getComputedStyle(document.querySelector('.workspace-quick')).transitionDuration }));
    if (reduced.transition !== '0s') fail(label + ': reduced-motion mode did not disable workspace animation (' + reduced.transition + ')');
    else ok('reduced-motion mode disables workspace animation');
    /* The 3D scene populates employees/tasks asynchronously after the first
       frames. Wait for that hydration (bounded) instead of sampling once,
       which flaked on slower runners/viewports. Assertions below still
       require the populated, non-idle scene. */
    const sceneReadyForFixture = await page.waitForFunction(() => {
      try {
        const api = window.MDM1Office3D && window.MDM1Office3D.status();
        const idle = document.getElementById('office3dIdlePrompt');
        return Boolean(api && api.employees > 0 && api.activeTasks > 0 && idle && idle.hidden && document.querySelectorAll('#office3dNameplates button').length > 0);
      } catch (e) { return false; }
    }, undefined, { timeout: 30000, polling: 250 }).then(() => true).catch(() => false);
    const sceneDiagnostic = await page.evaluate(() => {
      let data = null;
      try { data = typeof D !== 'undefined' ? { agents: D.agents?.length || 0, tasks: D.state?.tasks?.length || 0 } : null; } catch (_) {}
      return {
        status: window.MDM1Office3D?.status?.() || null,
        idleHidden: document.getElementById('office3dIdlePrompt')?.hidden ?? null,
        fallback: document.getElementById('office3dFallbackMessage')?.textContent || '',
        canvas: (() => { const c = document.getElementById('office3dCanvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { width: r.width, height: r.height }; })(),
        officeActive: document.getElementById('tab-office')?.classList.contains('active') || false,
        data
      };
    });
    if (!sceneReadyForFixture) fail(label + ': 3D office did not sync fixture employees/tasks before the idle prompt check (' + JSON.stringify(sceneDiagnostic) + ')');
    const idleHidden = await page.evaluate(() => document.getElementById('office3dIdlePrompt')?.hidden);
    if (!idleHidden) fail(label + ': idle-work prompt appears despite open tasks in the fixture');
    else ok('idle-work prompt stays hidden while real tasks are open');
    const scene = await page.waitForFunction(() => {
      try {
        const api = window.MDM1Office3D && window.MDM1Office3D.status();
        return Boolean(api && api.framesRendered > 0 && api.employees > 0 && document.getElementById('office3dCanvas'));
      } catch (e) { return false; }
    }, undefined, { timeout: 30000, polling: 250 }).then(() => true).catch(() => false);
    if (!scene) fail(label + ': 3D office viewer did not load');
    else {
      const info = await page.evaluate(() => ({ canvas: !!document.querySelector('#office3dShell canvas'), names: document.querySelectorAll('#office3dNameplates button').length, controls: !!document.getElementById('office3dReset'), api: window.MDM1Office3D.status() }));
      if (!info.canvas || !info.controls || info.names < 1) fail(label + ': 3D scene shell is incomplete (' + JSON.stringify(info) + ')');
      else ok('3D office shell and employee controls loaded (' + info.api.employees + ' employees; WebGL=' + info.api.webgl + ')');
    }

    // Every department room must show real employees on a clean load
    const initialRooms = await page.evaluate(() => Array.from(document.querySelectorAll('.office-room')).map((r) => ({
      title: r.querySelector('.room-title')?.textContent || '',
      desks: r.querySelectorAll('.desk-card').length,
      empty: /لا يوجد موظفون/.test(r.textContent)
    })));
    if (initialRooms.length !== 6 || initialRooms.some((r) => r.desks < 1 || r.empty)) fail(label + ': six rooms did not show employees (' + JSON.stringify(initialRooms) + ')');
    else ok('six department rooms show employees');

    // XSS payloads must stay inert text
    const xss = await page.evaluate(() => ({ pwn: window.__pwn || 0, injected: !!document.querySelector('.office-rooms img[src="x"], .office-rooms b[onmouseover], .office-rooms script, #tasksGrid img[src="x"]') }));
    if (xss.pwn || xss.injected) fail(label + ': hostile agent data was executed or injected as HTML (' + JSON.stringify(xss) + ')'); else ok('hostile agent data stays inert');

    // No 3D tilt / overlap between the floor and the section after it
    const geo = await page.evaluate(() => {
      const r = document.getElementById('officeRooms'), t = document.querySelector('.tasks-strip');
      return { transform: getComputedStyle(r).transform, perspective: getComputedStyle(r.parentElement).perspective, roomsBottom: r.getBoundingClientRect().bottom, tasksTop: t ? t.getBoundingClientRect().top : null };
    });
    if (geo.transform !== 'none' || geo.perspective !== 'none') fail(label + ': office floor is 3D-transformed (' + geo.transform + ' / ' + geo.perspective + ')');
    else if (geo.tasksTop !== null && geo.tasksTop < geo.roomsBottom - 1) fail(label + ': tasks section overlaps the office floor');
    else ok('no 3D tilt, no overlap');

    // Every tab: no horizontal overflow, no new JS errors
    const tabs = await page.$$eval('.nav-item', (els) => els.map((e) => e.dataset.tab));
    const overflow = [];
    for (const t of tabs) {
      // switchTab() is what both the sidebar and the phone bottom bar call
      await page.evaluate((tab) => window.switchTab(tab), t);
      await page.waitForTimeout(60);
      const over = await page.evaluate(() => { const c = document.querySelector('.content-area'); return c.scrollWidth > c.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth; });
      if (over) overflow.push(t);
    }
    if (overflow.length) fail(label + ': horizontal overflow in tabs: ' + overflow.join(', ')); else ok(tabs.length + ' tabs open without horizontal overflow');
    await page.evaluate(() => window.switchTab('office'));

    // Navigation: sidebar on desktop, bottom bar on phones
    const navVisible = await page.evaluate((phone) => {
      const el = document.querySelector(phone ? '#mobileBottomNav' : '.sidebar');
      return !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
    }, w <= 900);
    if (!navVisible) fail(label + ': navigation (' + (w <= 900 ? 'bottom bar' : 'sidebar') + ') is not visible'); else ok('navigation visible');

    // Staff search
    const input = await page.$('#staffSearchInput');
    if (!input) fail(label + ': #staffSearchInput missing');
    else {
      const total = await page.$$eval('.desk-card', (e) => e.length);
      await input.fill('zzzz-no-such-agent');
      await page.waitForTimeout(120);
      const none = await page.$$eval('.desk-card', (e) => e.length);
      await input.fill('');
      await page.waitForTimeout(120);
      const back = await page.$$eval('.desk-card', (e) => e.length);
      if (none !== 0 || back !== total) fail(label + ': staff search did not filter (' + total + ' -> ' + none + ' -> ' + back + ')'); else ok('staff search filters and resets');
    }

    if (process.env.SMOKE_SHOTS) { fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SMOKE_SHOTS, label + '.png') }); }
    // Backup reminder (fixture has data but no snapshots) can be snoozed
    const remShown = await page.evaluate(() => { const e = document.getElementById('backupReminder'); return !!e && !e.classList.contains('hidden') && e.textContent.length > 20; });
    if (!remShown) fail(label + ': backup reminder is not shown');
    else {
      await page.click('#backupLaterBtn');
      const remHidden = await page.evaluate(() => document.getElementById('backupReminder').classList.contains('hidden'));
      if (!remHidden) fail(label + ': backup reminder was not snoozed'); else ok('backup reminder shows and snoozes');
    }
    if (w > 900) {
      const toggle = await page.evaluate(() => { const t = document.getElementById('approvalSoundToggle'); return !!t && t.checked; });
      if (!toggle) fail(label + ': approval sound toggle missing'); else ok('approval sound toggle present');
    }

    // Customisation: Adjust/Reset settings, assistant-applied settings, custom section + task button, work sections
    const cz = await page.evaluate(async () => {
      const out = {}; const CS = window.CoreSettings; const q = (s) => document.querySelector(s);
      out.buttons = !!q('#coreGearBtn') && !!q('#tab-today') && !!q('#topbarActions') && !q('#coreAdjustBtn') && !q('#coreResetBtn');
      out.revenue = !!q('#quickRevenueBtn') && /ماكينة الإيرادات/.test(q('#quickRevenueBtn').textContent || '');
      out.topOrder = [...document.querySelectorAll('.topbar-primary > button')].map((b) => b.id).slice(0, 2).join(',');
      const r = CS.interpret('أنا مسوق، اخفي التصويت والهيكل، وأريد ثيم فاتح وخط أكبر ومضغوط');
      CS.apply(r.patch);
      out.hidden = q('.nav-item[data-tab="votes"]').classList.contains('hidden') && q('.nav-item[data-tab="org"]').classList.contains('hidden');
      out.pinned = !!q('.nav-list .pin-title') && q('.nav-list .pin-title').nextElementSibling.dataset.tab === 'projects';
      out.theme = document.documentElement.classList.contains('ui-invert') && document.documentElement.classList.contains('ui-compact') && getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom').trim() === '1.2';
      CS.reset(); CS.applyAll();
      out.reset = !q('.nav-item[data-tab="votes"]').classList.contains('hidden') && !q('.nav-list .pin-title') && !document.documentElement.classList.contains('ui-invert') && !document.documentElement.style.getPropertyValue('--bg');
      // custom section + custom task button
      const st = CS.get(); localStorage.setItem('office.ui.v1', JSON.stringify(Object.assign(st, { sections: [{ id: 'abc1', name: 'حجوزات <b>x</b>', icon: '📅' }], customButtons: [{ id: 'c1', label: 'منشور اليوم', icon: '✍️', type: 'task', target: '', prompt: 'اكتب منشورًا' }, { id: 'c2', label: 'bad', icon: '', type: 'url', target: 'javascript:alert(1)' }] })));
      return out;
    });
    const csOk = Object.keys(cz).filter((k) => cz[k] !== true && k !== 'topOrder');
    if (csOk.length || cz.topOrder !== 'quickRevenueBtn,openTaskModalBtn') fail(label + ': customisation checks failed: ' + JSON.stringify(cz)); else ok('settings: assistant applies, themes, pin/hide, reset, revenue button');
    await page.reload();
    await openOfficeTab(page, w <= 900);
    await page.waitForSelector('.desk-card', { timeout: 30000 }); await page.waitForTimeout(300);
    const cz2 = await page.evaluate(() => {
      const out = {}; const q = (s) => document.querySelector(s);
      const nav = q('.nav-item[data-tab="cs-abc1"]'); out.section = !!nav && !!document.getElementById('tab-cs-abc1') && !q('#tab-cs-abc1 b') && nav.textContent.indexOf('<b>') >= 0;
      nav.click(); out.active = document.getElementById('tab-cs-abc1').classList.contains('active');
      const b = [...document.querySelectorAll('.quick-custom')]; out.btns = b.length === 2;
      b[0].click(); out.prefill = !document.getElementById('taskModal').classList.contains('hidden') && document.getElementById('taskTitleInput').value === 'منشور اليوم' && document.getElementById('taskDescInput').value === 'اكتب منشورًا';
      document.getElementById('taskModal').classList.add('hidden');
      const opened = []; const wo = window.open; window.open = (u) => opened.push(u); b[1].click(); window.open = wo; out.noJsUrl = opened.length === 0;
      return out;
    });
    const c2 = Object.keys(cz2).filter((k) => cz2[k] !== true);
    if (c2.length) fail(label + ': custom section/buttons failed: ' + c2.join(',')); else ok('custom section + task button work, bad URL ignored');
    const wk = await page.evaluate(async () => {
      const out = {}; const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const q = (s, r) => (r || document).querySelector(s);
      window.switchTab('projects'); await wait(80);
      const p = q('#tab-projects'); const ins = p.querySelectorAll('.cs-add input');
      ins[0].value = 'تصميم لوجو'; ins[1].value = 'شركة <i>س</i>'; ins[2].value = '500'; ins[3].value = '2020-01-01';
      p.querySelector('.cs-add .btn-primary').click(); await wait(50);
      out.proj = p.querySelectorAll('.cm-item').length === 1 && !p.querySelector('i') && !!p.querySelector('.cm-item.late');
      [...p.querySelectorAll('.cm-btns .btn-secondary')][0].click(); await wait(50);
      out.moved = p.querySelectorAll('.cm-col')[1].querySelectorAll('.cm-item').length === 1;
      window.switchTab('support'); await wait(80);
      const sp = q('#tab-support'); const si = sp.querySelectorAll('.cs-add input'); si[0].value = 'سارة'; si[1].value = 'استفسار'; sp.querySelector('.cs-add textarea').value = 'كم السعر؟'; sp.querySelector('.cs-add select').value = 'high';
      sp.querySelector('.cs-add .btn-primary').click(); await wait(50);
      out.ticket = sp.querySelectorAll('.cm-item').length === 1;
      window.switchTab('notifications'); await wait(80);
      out.notif = document.querySelectorAll('#tab-notifications .cm-notif').length >= 2;
      window.switchTab('changelog'); await wait(80);
      out.log = document.querySelectorAll('#tab-changelog .cm-notif').length >= 1;
      return out;
    });
    const wkBad = Object.keys(wk).filter((k) => wk[k] !== true);
    if (wkBad.length) fail(label + ': work sections failed: ' + wkBad.join(',')); else ok('orders, support, notifications, change log work');
    await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });

    const csp = await page.evaluate(() => window.__csp || []);
    if (csp.length) fail(label + ': CSP violations: ' + csp.join('; ')); else ok('no CSP violations');
    if (errs.length) fail(label + ': JS errors: ' + errs.slice(0, 3).join(' | '));
    await page.close();
  }

  // Regression: a browser-restored/autofilled search value must never empty
  // the six rooms, while genuine searches must still filter honestly.
  console.log('staff search autofill regression');
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.route('**/office/index.html*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: mockedIndex(html, data, 'MD1office') }));
    await installApiSpy(page);
    await routeMockApi(page, data);
    await page.goto(base + '/office/index.html');
    await openOfficeTab(page, false);
    const roomsReady = await page.waitForSelector('.office-room', { timeout: 30000 }).then(() => true).catch(() => false);
    if (!roomsReady) fail('autofill regression: office rooms did not render');
    await page.waitForTimeout(400); // let the simulated post-boot autofill land
    const restored = await page.evaluate(() => ({
      value: document.getElementById('staffSearchInput').value,
      query: typeof staffQuery !== 'undefined' ? staffQuery : null,
      rooms: Array.from(document.querySelectorAll('.office-room')).map((r) => ({
        title: r.querySelector('.room-title')?.textContent || '',
        desks: r.querySelectorAll('.desk-card').length,
        empty: /لا يوجد موظفون/.test(r.textContent)
      }))
    }));
    if (restored.value !== '' || restored.query !== '') fail('autofilled staff search was not cleared (' + JSON.stringify(restored) + ')');
    else ok('autofilled staff search is ignored');
    if (restored.rooms.length !== 6 || restored.rooms.some((r) => r.desks < 1 || r.empty)) fail('six rooms did not show employees after autofill (' + JSON.stringify(restored.rooms) + ')');
    else ok('all six rooms show employees after autofill');

    await page.fill('#staffSearchInput', 'zzzz-no-such-agent');
    await page.waitForTimeout(120);
    const none = await page.evaluate(() => ({
      desks: document.querySelectorAll('.desk-card').length,
      emptyRooms: Array.from(document.querySelectorAll('.office-room')).filter((r) => /لا يوجد موظفون/.test(r.textContent)).length
    }));
    if (none.desks !== 0 || none.emptyRooms !== 6) fail('no-match message is not limited to real zero-result rooms (' + JSON.stringify(none) + ')');
    else ok('no-match message appears only for a real zero-result query');

    await page.fill('#staffSearchInput', 'المحاسبة');
    await page.waitForTimeout(120);
    const valid = await page.evaluate(() => ({
      desks: document.querySelectorAll('.desk-card').length,
      ids: Array.from(document.querySelectorAll('.desk-card')).map((d) => d.dataset.agentId),
      emptyRooms: Array.from(document.querySelectorAll('.office-room')).filter((r) => /لا يوجد موظفون/.test(r.textContent)).length
    }));
    if (!valid.ids.includes('accountant') || valid.emptyRooms !== 5) fail('valid staff search did not show the matching employee (' + JSON.stringify(valid) + ')');
    else ok('valid staff search shows the matching employee and no-match only in empty rooms');

    if (errs.length) fail('autofill regression JS errors: ' + errs.slice(0, 3).join(' | '));
    await page.close();
  }


  // Graceful degradation: simulate a browser/device with no WebGL support.
  const fallbackPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const fallbackErrors = [];
  fallbackPage.on('pageerror', (e) => fallbackErrors.push(e.message));
  await fallbackPage.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      if (kind === 'webgl' || kind === 'experimental-webgl') return null;
      return original.call(this, kind, ...args);
    };
  });
  await fallbackPage.route('**/office/index.html*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: mockedIndex(html, data) }));
    await installApiSpy(fallbackPage);
    await routeMockApi(fallbackPage, data);
  await fallbackPage.goto(base + '/office/index.html');
  await openOfficeTab(fallbackPage, false);
  const fallbackReady = await fallbackPage.waitForFunction(() => {
    try {
      return !!window.MDM1Office3D && !!document.getElementById('office3dFallbackMessage') &&
        !document.getElementById('office3dFallbackMessage').hidden;
    } catch (e) { return false; }
  }, undefined, { timeout: 30000, polling: 250 }
  ).then(() => true).catch(() => false);
  const fallbackState = await fallbackPage.evaluate(() => ({
    status: window.MDM1Office3D ? window.MDM1Office3D.status() : null,
    noticeVisible: !!document.getElementById('office3dFallbackMessage') && !document.getElementById('office3dFallbackMessage').hidden,
    nameplatesHidden: !!document.getElementById('office3dNameplates')?.hidden,
    roomLabelsHidden: !!document.getElementById('office3dRoomLabels')?.hidden,
    staffListVisible: !!document.querySelector('.office-list-fallback .office-room')
  }));
  if (!fallbackReady || !fallbackState.status || fallbackState.status.webgl || !fallbackState.noticeVisible ||
      !fallbackState.nameplatesHidden || !fallbackState.roomLabelsHidden || !fallbackState.staffListVisible) {
    fail('WebGL fallback did not degrade cleanly (' + JSON.stringify(fallbackState) + ')');
  } else ok('no-WebGL fallback hides scene labels and keeps the six-room staff list available');
  if (fallbackErrors.length) fail('no-WebGL fallback JS errors: ' + fallbackErrors.slice(0, 3).join(' | '));
  await fallbackPage.close();

  // Empty company task state: one guided entry point should prepare a plan
  // for the General Manager without sending it or creating tasks automatically.
  const idlePage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const idleErrors = [];
  idlePage.on('pageerror', (e) => idleErrors.push(e.message));
  const idleData = JSON.parse(JSON.stringify(data));
  idleData.state.tasks = [];
  idleData.state.approvals = [];
  await idlePage.route('**/office/index.html*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: mockedIndex(html, idleData) }));
    await installApiSpy(idlePage);
    await routeMockApi(idlePage, idleData);
  await idlePage.goto(base + '/office/index.html');
  await openOfficeTab(idlePage, false);
  await idlePage.waitForFunction(() => {
    const p = document.getElementById('office3dIdlePrompt');
    return !!p && !p.hidden && !!document.getElementById('office3dStartWork');
  }, { timeout: 30000 });
  const beforeStart = await idlePage.evaluate(() => ({
    visible: !document.getElementById('office3dIdlePrompt').hidden,
    activeTasks: window.MDM1Office3D.status().activeTasks,
    storedTasks: typeof D !== 'undefined' ? D.state.tasks.length : -1
  }));
  if (!beforeStart.visible || beforeStart.activeTasks !== 0 || beforeStart.storedTasks !== 0) {
    fail('idle-work prompt should be visible without auto-creating tasks (' + JSON.stringify(beforeStart) + ')');
  } else ok('idle-work prompt offers one explicit start action and creates no work by itself');
  await idlePage.click('#office3dStartWork');
  await idlePage.waitForFunction(() => window.__apiCalls.some(c => c.url.indexOf('/api/assistant/start') >= 0), { timeout: 5000 }).catch(() => {});
  const preparedPlan = await idlePage.evaluate(() => {
    const call = window.__apiCalls.find(c => c.url.indexOf('/api/assistant/start') >= 0);
    return {
      tab: document.querySelector('.nav-item.active')?.dataset.tab,
      mode: document.querySelector('.mode-btn.active')?.dataset.chatmode,
      request: call && call.body && call.body.message || '',
      starts: window.__apiCalls.filter(c => c.url.indexOf('/api/assistant/start') >= 0).length,
      executions: window.__apiCalls.filter(c => c.url.indexOf('/api/assistant/execute') >= 0 || c.url.indexOf('/api/assistant/confirm') >= 0).length,
      storedTasks: typeof D !== 'undefined' ? D.state.tasks.length : -1
    };
  });
  if (preparedPlan.tab !== 'chat' || preparedPlan.mode !== 'assistant' ||
      !/يا مدير عام/.test(preparedPlan.request) || preparedPlan.starts !== 1 ||
      preparedPlan.executions !== 0 || preparedPlan.storedTasks !== 0) {
    fail('start action did not submit exactly one safe GM planning request (' + JSON.stringify(preparedPlan) + ')');
  } else ok('start button submits the GM planning request; no tasks or execution actions are created');
  if (idleErrors.length) fail('idle-work prompt JS errors: ' + idleErrors.slice(0, 3).join(' | '));
  await idlePage.close();

  {
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (!/core-nav\.js/.test(read('office/index.html')) || !/core-nav\.js/.test(read('office/sw.js'))) fail('core-nav.js (back button / close) is not loaded and cached');
    else ok('back-button/close layer is loaded and cached');
    if (!/providerConfigured\(order\[i\]\)\) return order\[i\]/.test(read('office/standalone-model.part.js'))) fail('currentMode lost the configured-key fallback');
    else ok('a configured key never falls back to the add-API state');
    if (/آخر 24 ساعة/.test(read('office/app.js').split('function renderTodayHome')[1].split('window.addEventListener')[0])) fail('Home still shows a 24-hour window');
    else ok('Home shows no day window');
    const appSrc = read('office/app.js');
    if (/const toolCount\s*=\s*31\s*;/.test(appSrc)) fail('Today home still hardcodes toolCount=31');
    else if (!/allowedTools\|\|\[\]\)\.forEach/.test(appSrc) || !/return set\.size/.test(appSrc)) fail('Today home tool count is not derived from allowedTools');
    else ok('Today home derives the tool count from the real roster');
    if (!/security-auditor\.js\?v=' \+ VERSION/.test(read('office/sw.js'))) fail('security-auditor.js is not in the service-worker precache');
    else ok('security-auditor.js is cached for offline use');
    const connectionUi = read('office/standalone-ui.part.js');
    const quickStore = connectionUi.split('function store(field, label, value)')[1]?.split("q('ccGoogleBtn').onclick")[0] || '';
    if (!/return write\.then\(function \(result\)/.test(quickStore) ||
        !/return persistSecrets\(\)/.test(quickStore) ||
        !/result\.ok !== true/.test(quickStore) ||
        /(?:^|[;{}])\s*persistSecrets\(\);\s*say\('✅ تم حفظ مفتاح/.test(quickStore)) {
      fail('Quick connection center must await encrypted vault commit before showing API-key success');
    } else ok('API-key save success is shown only after encrypted vault commit');
  }
  await browser.close();
  srv.close();
  if (failures.length) { console.error('\n' + failures.length + ' check(s) failed.'); process.exit(1); }
  console.log('\nOffice UI smoke test passed.');
})().catch((e) => { console.error(e); process.exit(1); });
