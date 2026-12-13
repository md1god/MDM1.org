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

  <script src="../js/global.js"></script>
</body>
</html>`;
}

module.exports = { generateIndexHTML };
