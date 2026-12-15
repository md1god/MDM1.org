// Renders /pages/index.html from pages-registry.json.
// Tool entries (kind: "tool") are real tool pages linked from this timeline, not numbered project pages.
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));

function generateIndexHTML(pages) {
  const today = new Date().toLocaleDateString('ar-EG', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const items = pages
    .slice()
    .reverse()
    .map(p => {
      const d = new Date(p.date).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
      const isTool = p.kind === 'tool';
      const slug = String(p.slug ?? '');
      const toolSlug = isTool ? slug.split('/').pop().replace(/\.html$/, '') : '';
      const dateLabel = isTool ? 'أداة' : `صفحة #${escapeHtml(p.number)}`;
      const toolAttr = isTool ? ` data-tool="${escapeHtml(toolSlug)}"` : '';
      return `      <li class="tl-item"${toolAttr}>
        <div class="tl-date">${dateLabel}</div>
        <div class="tl-title"><a href="${escapeHtml(slug)}.html" class="glow-gold">${escapeHtml(p.title)}</a></div>
        <div class="tl-text">${d}</div>
      </li>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>كل صفحات MDM1 | خطط المشاريع الرقمية والمحتوى</title>
  <meta name="description" content="فهرس كل صفحات MDM1: خطط مشاريع رقمية كاملة وصفحات المشروع والمجتمع، مرتبة من الأحدث إلى الأقدم لتصل بسرعة إلى ما تبحث عنه.">
  <link rel="canonical" href="https://mdm1.org/pages/index.html">
  <link rel="stylesheet" href="../css/global.css">
  <link rel="stylesheet" href="/css/contact-bar.css">
  <link rel="stylesheet" href="../css/pages.css">
</head>
<body>
  <div id="particles"></div>

  <nav class="navbar">
    <a href="https://mdm1.org/index.html" class="nav-logo">👁️ MDM1</a>
    <a href="https://mdm1.org/index.html" class="nav-back">الرئيسية</a>
  </nav>

  <header class="page-hero reveal">
    <div class="page-label">MDM1 · الأرشيف</div>
    <h1 class="page-title">كل الصفحات</h1>
    <p class="page-sub">آخر تحديث: ${today} · إجمالي الصفحات: ${pages.length}</p>
  </header>

  <main class="page-content">
    <ul class="timeline reveal">
${items}
    </ul>
  </main>

  <footer class="page-footer">
    ✦ MDM1 · إجمالي الصفحات: ${pages.length} ✦
  </footer>
  <nav class="mdm1-contact-bar" data-mdm1-contact-bar aria-label="تواصل معنا"><span class="mdm1-contact-title">تواصل معنا:</span> <a href="mailto:info@mdm1.org" target="_blank" rel="noopener noreferrer" aria-label="بريدنا على MDM1">✉️ info@mdm1.org</a> <a href="mailto:info@md1usd.com" target="_blank" rel="noopener noreferrer" aria-label="بريدنا على MD1USD">✉️ info@md1usd.com</a> <a href="https://x.com/MDm111000000" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على إكس">𝕏 إكس</a> <a href="https://www.facebook.com/profile.php?id=61591437517455" target="_blank" rel="noopener noreferrer" aria-label="صفحتنا على فيسبوك">📘 فيسبوك</a> <a href="https://www.instagram.com/dido5999999/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على إنستجرام">📸 إنستجرام</a> <a href="https://www.threads.com/@dido5999999" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ثريدز">🧵 ثريدز</a> <a href="https://t.me/Mdm111000000" target="_blank" rel="noopener noreferrer" aria-label="قناتنا على تيليجرام">✈️ تيليجرام</a> <a href="https://youtube.com/@md-m1" target="_blank" rel="noopener noreferrer" aria-label="قناتنا على يوتيوب">▶️ يوتيوب</a> <a href="https://www.tiktok.com/@md1usd" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على تيك توك">🎵 تيك توك</a> <a href="https://discord.gg/ZmGBApH48" target="_blank" rel="noopener noreferrer" aria-label="مجتمعنا على ديسكورد">💬 ديسكورد</a> <a href="https://www.pinterest.com/dido599999/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على بنترست">📌 بنترست</a> <a href="https://www.reddit.com/user/mdm111000000/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ريديت">👽 ريديت</a> <a href="https://github.com/md1god/MDM1.org" target="_blank" rel="noopener noreferrer" aria-label="مستودعنا على جيت هب">🐙 جيت هب</a></nav>

  <script src="../js/global.js"></script>
</body>
</html>`;
}

module.exports = { generateIndexHTML };
