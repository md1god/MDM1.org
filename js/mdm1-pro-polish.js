/* MDM1 — professional polish layer.
   Injected at deploy time on every web page by scripts/inject_menu_and_card.py.
   Adds a keyboard skip link, marks the current page in site navigation,
   completes missing link/input/button names, and adds a compact site footer
   only to content pages that do not already have one. It never restyles app
   internals and must never throw into the host page. */
(function () {
  'use strict';
  if (window.__mdm1ProPolish) return;
  window.__mdm1ProPolish = true;

  function isArabic() {
    return /^ar/i.test(document.documentElement.getAttribute('lang') || 'ar');
  }

  function normalizePath(pathname) {
    var p = String(pathname || '');
    try { p = decodeURIComponent(p); } catch (e) { /* keep the raw path */ }
    if (p.endsWith('/index.html')) p = p.slice(0, -10) || '/';
    if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    return p;
  }

  function addSkipLink() {
    if (document.querySelector('.mdm1-skip-link') || !document.body) return;
    var target = document.querySelector('main, [role="main"], #app, h1, h2, article');
    if (!target) return;
    if (!target.id) target.id = 'mdm1-main-content';
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    var link = document.createElement('a');
    link.className = 'mdm1-skip-link';
    link.href = '#' + target.id;
    link.textContent = isArabic() ? 'تخطَّ إلى المحتوى الرئيسي' : 'Skip to main content';
    document.body.insertBefore(link, document.body.firstChild);
  }

  function markCurrentPage() {
    var current = normalizePath(window.location.pathname);
    document.querySelectorAll('#mdm1m-panel a, .mdm1-nav__links a, .navbar a, .academy-nav a, .world-links a, .mdm1-home-nav a').forEach(function (link) {
      var href = link.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      var url;
      try { url = new URL(href, window.location.href); } catch (e) { return; }
      if (url.origin !== window.location.origin) return;
      if (normalizePath(url.pathname) === current) {
        link.classList.add('is-current');
        link.setAttribute('aria-current', 'page');
      }
    });
  }

  function completeNames() {
    document.querySelectorAll('a[target="_blank"]').forEach(function (link) {
      var rel = (link.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
      if (rel.indexOf('noopener') === -1) rel.push('noopener');
      if (rel.indexOf('noreferrer') === -1) rel.push('noreferrer');
      link.setAttribute('rel', rel.join(' '));
    });

    document.querySelectorAll('input, select, textarea').forEach(function (field) {
      if (field.getAttribute('aria-label') || field.getAttribute('aria-labelledby')) return;
      var id = field.id || '';
      if (id && /^[A-Za-z0-9_-]+$/.test(id) && document.querySelector('label[for="' + id + '"]')) return;
      if (field.closest && field.closest('label')) return;
      var hint = String(field.getAttribute('placeholder') || '').trim();
      if (hint) field.setAttribute('aria-label', hint);
    });

    document.querySelectorAll('button').forEach(function (button) {
      if (button.getAttribute('aria-label')) return;
      var title = String(button.getAttribute('title') || '').trim();
      var text = String(button.textContent || '').trim();
      if (title && text.length <= 2) button.setAttribute('aria-label', title);
    });

    document.querySelectorAll('img:not([decoding])').forEach(function (img) {
      img.setAttribute('decoding', 'async');
    });
  }

  function addFooter() {
    if (!document.body || document.querySelector('footer, .mdm1-policy-links')) return;
    var path = window.location.pathname || '';
    if (/^\/(office|explorer|world)(\/|$)/i.test(path)) return;
    if (!document.querySelector('main, [role="main"], article')) return;

    var ar = isArabic();
    var footer = document.createElement('footer');
    footer.className = 'mdm1-pro-footer';
    var nav = document.createElement('nav');
    nav.setAttribute('aria-label', ar ? 'روابط الموقع' : 'Site links');
    [
      ['/apps/', ar ? 'التطبيقات' : 'Apps'],
      ['/tools/', ar ? 'الأدوات' : 'Tools'],
      ['/academy/', ar ? 'الأكاديمية' : 'Academy'],
      ['/pages/about.html', ar ? 'من نحن' : 'About'],
      ['/contact.html', ar ? 'اتصل بنا' : 'Contact'],
      ['/privacy.html', ar ? 'الخصوصية' : 'Privacy'],
      ['/terms.html', ar ? 'الشروط' : 'Terms']
    ].forEach(function (item) {
      var a = document.createElement('a');
      a.href = item[0];
      a.textContent = item[1];
      nav.appendChild(a);
    });
    var note = document.createElement('p');
    note.textContent = ar ? '© MDM1.org — تطبيقات وأدوات ودورات مجانية تعمل في متصفحك.' : '© MDM1.org — free apps, tools and courses in your browser.';
    footer.appendChild(nav);
    footer.appendChild(note);
    document.body.appendChild(footer);
  }

  function init() {
    try {
      document.documentElement.classList.add('mdm1-pro-polish');
      addSkipLink();
      markCurrentPage();
      completeNames();
      addFooter();
    } catch (e) { /* the polish layer is optional; never break the host page */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
