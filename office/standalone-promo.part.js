  /* ==========================================================================
     Daily promotion ("النشر اليومي")
     --------------------------------------------------------------------------
     A GitHub Actions workflow builds one ready-to-post pack per day (even while
     this app and the phone are off) and saves it to data/daily-promo.json.
     Here the owner sees it with one-tap publish buttons for every platform.
     Nothing is posted by the app on its own: each button opens the platform with
     the text ready (or the device share sheet), so no account is ever connected
     or handed over. Platforms without a text-share link (TikTok, Instagram)
     get the caption copied and their upload page opened.
     ========================================================================== */
  var PROMO_URL = '../data/daily-promo.json';
  var PROMO_PLATFORMS = [
    { id: 'x', name: '𝕏 (تويتر)', icon: '𝕏' },
    { id: 'tiktok', name: 'تيك توك', icon: '🎵' },
    { id: 'linkedin', name: 'لينكدإن', icon: '💼' },
    { id: 'facebook', name: 'فيسبوك', icon: '📘' },
    { id: 'instagram', name: 'إنستجرام', icon: '📸' },
    { id: 'telegram', name: 'تليجرام', icon: '✈️' },
    { id: 'whatsapp', name: 'واتساب', icon: '🟢' }
  ];
  var PROMO_MORE = [
    { id: 'youtube', name: 'يوتيوب (Shorts/فيديو)', icon: '▶️' },
    { id: 'discord', name: 'ديسكورد (Webhook)', icon: '🎮' },
    { id: 'hackernews', name: 'Hacker News', icon: '🟧' },
    { id: 'reddit', name: 'ريديت', icon: '👽' },
    { id: 'bluesky', name: 'Bluesky', icon: '🦋' },
    { id: 'threads', name: 'Threads', icon: '🧵' },
    { id: 'mastodon', name: 'Mastodon', icon: '🐘' },
    { id: 'devto', name: 'DEV.to', icon: '👩‍💻' },
    { id: 'github', name: 'GitHub — Pull Requests', icon: '🐙' },
    { id: 'pinterest', name: 'Pinterest', icon: '📌' },
    { id: 'snapchat', name: 'سناب شات', icon: '👻' },
    { id: 'tumblr', name: 'Tumblr', icon: '📝' },
    { id: 'email', name: 'بريد إلكتروني', icon: '✉️' }
  ];

  /* ── Office-owned fourth daily post: the games portal ─────────────────────
     Separate from the three automated packs in data/daily-promo.json: the
     office builds this one itself every day (rotating hook per day), so the
     games page is promoted daily whatever the automated pack contains.
     Done-tracking uses a games- key prefix so it never collides with the
     automated packs' per-platform keys for the same day. */
  var GAMES_PROMO_URL = 'https://mdm1.org/games.html';
  var GAMES_PROMO_HOOKS = [
    { name: 'لعبة اليوم بانتظارك', desc: 'ألعاب مجانية أونلاين في تصنيفات متعددة مع بحث وقوائم الأكثر لعباً والأعلى تقييماً وبدون تثبيت.',
      x: '🎮 وقت اللعب وصل! جرّب بوابة ألعاب MDM1 المجانية: أكشن وسباقات وألغاز ورياضة، وبدون تثبيت أي شيء.',
      facebook: '🎮 جاهز تلعب؟ بوابة ألعاب MDM1 فيها ألعاب مجانية أونلاين من كل الأنواع: أكشن، سباقات، ألغاز، رياضة وغيرها — مع بحث سريع وقوائم الأكثر لعباً والأعلى تقييماً، وكل ده بدون تثبيت. ادخل والعب فوراً 👇',
      linkedin: 'لأوقات الفراغ القصيرة والاستراحات: بوابة ألعاب MDM1 تجمع ألعاباً مجانية أونلاين في تصنيفات متعددة (أكشن، سباقات، ألغاز، رياضة) مع بحث وقوائم الأكثر لعباً والأعلى تقييماً — تعمل مباشرة في المتصفح دون تثبيت.',
      telegram: '🎮 بوابة ألعاب MDM1\n\nألعاب مجانية أونلاين من كل الأنواع: أكشن · سباقات · ألغاز · رياضة\n🔎 بحث سريع وقوائم الأكثر لعباً والأعلى تقييماً\n🚀 بدون تثبيت — العب فوراً من المتصفح',
      instagram: 'وقت اللعب صار أسهل 🎮\nألعاب مجانية أونلاين من MDM1: أكشن وسباقات وألغاز ورياضة، بلا تثبيت وبلا حساب.\n#ألعاب #MDM1 #العاب_اونلاين',
      tiktok: 'دقيقة واحدة كفاية لتختار لعبتك من بوابة ألعاب MDM1 المجانية وتلعب فوراً بدون تثبيت.',
      hashtags: ['#ألعاب', '#MDM1', '#gaming'],
      script: 'افتتاحية: زهقان وعايز تلعب بسرعة؟\n1) افتح بوابة ألعاب MDM1.\n2) تصفّح التصنيفات أو ابحث عن نوع لعبتك المفضل.\n3) اختر من الأكثر لعباً أو الأعلى تقييماً والعب فوراً — بدون تثبيت.\nدعوة: جرّبها الآن وشاركنا لعبتك المفضلة.' },
    { name: 'يوم الألغاز والذكاء', desc: 'ألعاب ألغاز وتفكير مجانية أونلاين ضمن تصنيفات بوابة ألعاب MDM1 مع بحث وقوائم الأعلى تقييماً.',
      x: '🧩 عشاق الألغاز: تحدَّ عقلك مع ألعاب ذكاء وتفكير مجانية أونلاين في بوابة ألعاب MDM1 — بدون تثبيت.',
      facebook: '🧩 يوم الألغاز وصل! لو بتحب التفكير والتحديات، بوابة ألعاب MDM1 فيها ألعاب ألغاز وذكاء مجانية أونلاين تقدر تلعبها فوراً من المتصفح بدون تثبيت.',
      linkedin: 'لمن يفضّل تحديات العقل على السرعة: قسم الألغاز في بوابة ألعاب MDM1 يضم ألعاب تفكير مجانية تعمل أونلاين مباشرة في المتصفح، مع بحث وقوائم الأعلى تقييماً لتصل إلى اللعبة المناسبة بسرعة.',
      telegram: '🧩 ألعاب ألغاز وذكاء مجانية\n\nتحديات تفكير أونلاين من بوابة ألعاب MDM1 — بدون تثبيت، والعب فوراً من متصفحك.',
      instagram: 'يوم الألغاز 🧩\nألعاب تفكير وذكاء مجانية أونلاين من بوابة ألعاب MDM1.\n#ألغاز #MDM1',
      tiktok: 'لعبة ألغاز سريعة؟ بوابة ألعاب MDM1 فيها ألعاب ذكاء مجانية أونلاين بدون تثبيت.',
      hashtags: ['#ألغاز', '#MDM1', '#ذكاء'],
      script: 'افتتاحية: عقلك محتاج تمرين؟\n1) افتح بوابة ألعاب MDM1 واختر تصنيف الألغاز.\n2) ابدأ بلعبة قصيرة من الأعلى تقييماً.\n3) ارفع المستوى كل يوم.\nدعوة: جرّب لعبة اليوم.' },
    { name: 'سرعة وأكشن', desc: 'ألعاب سباقات وأكشن مجانية أونلاين في بوابة ألعاب MDM1 مع قوائم الأكثر لعباً وبدون تثبيت.',
      x: '🏎️ محبو السرعة والأكشن: ألعاب سباقات وأكشن مجانية أونلاين في بوابة ألعاب MDM1 — انطلق فوراً بدون تثبيت.',
      facebook: '🏎️ جاهز للانطلاق؟ في بوابة ألعاب MDM1 هتلاقي ألعاب سباقات وأكشن مجانية أونلاين من كل الأنواع، اختر لعبتك والعب فوراً بدون تثبيت.',
      linkedin: 'عشاق الإثارة والسرعة: بوابة ألعاب MDM1 تضم ألعاب سباقات وأكشن مجانية تعمل أونلاين في المتصفح مباشرة، مع قوائم الأكثر لعباً لاكتشاف ما يلعبه الآخرون الآن.',
      telegram: '🏎️ سباقات وأكشن مجاناً أونلاين\n\nمن بوابة ألعاب MDM1: العب فوراً من المتصفح بدون أي تثبيت.',
      instagram: 'سرعة × أكشن 🏎️\nألعاب سباقات وأكشن مجانية أونلاين من MDM1.\n#سباقات #ألعاب #MDM1',
      tiktok: 'نفسك في سباق سريع؟ ألعاب سباقات وأكشن مجانية أونلاين في بوابة ألعاب MDM1 بدون تثبيت.',
      hashtags: ['#سباقات', '#ألعاب', '#MDM1'],
      script: 'افتتاحية: نفسك في جرعة سرعة؟\n1) افتح بوابة ألعاب MDM1 واختر السباقات أو الأكشن.\n2) رشّح لعبة من الأكثر لعباً.\n3) انطلق فوراً — بدون تثبيت.\nدعوة: جرّبها الآن.' },
    { name: 'روح الرياضة', desc: 'ألعاب رياضة مجانية أونلاين ضمن تصنيفات بوابة ألعاب MDM1 مع بحث وقوائم الأعلى تقييماً.',
      x: '⚽ روح الرياضة: ألعاب رياضية مجانية أونلاين في بوابة ألعاب MDM1 — العب مباراتك القادمة فوراً بدون تثبيت.',
      facebook: '⚽ محبو الرياضة؟ بوابة ألعاب MDM1 فيها ألعاب رياضة مجانية أونلاين تقدر تلعبها فوراً من المتصفح بدون تثبيت، مع بحث وقوائم لأفضل ما يلعبه الناس.',
      linkedin: 'لمحبي المنافسة الرياضية: بوابة ألعاب MDM1 تضم ألعاب رياضة مجانية تعمل أونلاين مباشرة في المتصفح دون تثبيت، مع قوائم الأكثر لعباً والأعلى تقييماً.',
      telegram: '⚽ ألعاب رياضة مجانية أونلاين\n\nمن بوابة ألعاب MDM1 — العب فوراً من متصفحك بدون تثبيت.',
      instagram: 'روح الرياضة ⚽\nألعاب رياضة مجانية أونلاين من بوابة ألعاب MDM1.\n#رياضة #ألعاب #MDM1',
      tiktok: 'ماتش سريع؟ ألعاب رياضة مجانية أونلاين في بوابة ألعاب MDM1 بدون تثبيت.',
      hashtags: ['#رياضة', '#ألعاب', '#MDM1'],
      script: 'افتتاحية: ماتش سريع قبل الماتش الكبير؟\n1) افتح بوابة ألعاب MDM1 واختر تصنيف الرياضة.\n2) اختر لعبة من الأعلى تقييماً.\n3) العب فوراً بدون تثبيت.\nدعوة: جرّبها الآن.' },
    { name: 'الأكثر لعباً الآن', desc: 'قوائم الأكثر لعباً والأعلى تقييماً في بوابة ألعاب MDM1 تساعدك تختار لعبتك المجانية القادمة بسرعة.',
      x: '🔥 إيه اللي الناس بتلعبه دلوقتي؟ قوائم الأكثر لعباً في بوابة ألعاب MDM1 ترشح لك ألعاباً مجانية أونلاين — العب فوراً.',
      facebook: '🔥 الأكثر لعباً الآن في مكان واحد! بوابة ألعاب MDM1 ترتّب لك الألعاب المجانية حسب الأكثر لعباً والأعلى تقييماً، فتختار لعبتك في ثواني وتلعب أونلاين بدون تثبيت.',
      linkedin: 'اكتشاف الألعاب صار أسرع: بوابة ألعاب MDM1 تعرض قوائم الأكثر لعباً والأعلى تقييماً لألعاب مجانية تعمل أونلاين في المتصفح، فتقلّ زمن البحث ويزيد وقت اللعب.',
      telegram: '🔥 الأكثر لعباً والأعلى تقييماً\n\nألعاب مجانية أونلاين مرتّبة لك في بوابة ألعاب MDM1 — اختر والعب فوراً بدون تثبيت.',
      instagram: 'الأكثر لعباً الآن 🔥\nقوائم جاهزة من بوابة ألعاب MDM1 لألعاب مجانية أونلاين.\n#ألعاب #MDM1',
      tiktok: 'محتار تلعب إيه؟ قوائم الأكثر لعباً في بوابة ألعاب MDM1 هتختار لك — ألعاب مجانية أونلاين بدون تثبيت.',
      hashtags: ['#ألعاب', '#MDM1', '#ترند'],
      script: 'افتتاحية: محتار تبدأ منين؟\n1) افتح بوابة ألعاب MDM1.\n2) بص على قائمة الأكثر لعباً.\n3) اختر أول لعبة والعب فوراً.\nدعوة: قولي وصلت لفين في اللعبة.' },
    { name: 'مختارات الأعلى تقييماً', desc: 'ألعاب مجانية أونلاين مصنّفة في بوابة ألعاب MDM1 مع قوائم الأعلى تقييماً للتجربة الأفضل.',
      x: '⭐ الجودة أولاً: مختارات الأعلى تقييماً في بوابة ألعاب MDM1 لألعاب مجانية أونلاين — العب الأفضل فوراً بدون تثبيت.',
      facebook: '⭐ لو عايز تبدأ بالأفضل: بوابة ألعاب MDM1 مرتّبة ألعابها المجانية حسب الأعلى تقييماً، فتختار تجربة مضمونة وتلعب أونلاين فوراً بدون تثبيت.',
      linkedin: 'للتجربة الأفضل أولاً: بوابة ألعاب MDM1 تعرض ألعاباً مجانية أونلاين مرتّبة بالأعلى تقييماً والأكثر لعباً، مع بحث وتصنيفات متعددة تعمل مباشرة في المتصفح.',
      telegram: '⭐ مختارات الأعلى تقييماً\n\nألعاب مجانية أونلاين من بوابة ألعاب MDM1 — ابدأ بالأفضل فوراً بدون تثبيت.',
      instagram: 'الأعلى تقييماً ⭐\nتجربة لعب أونلاين مجانية من بوابة ألعاب MDM1.\n#ألعاب #MDM1',
      tiktok: 'ابدأ بالأعلى تقييماً: ألعاب مجانية أونلاين في بوابة ألعاب MDM1 بدون تثبيت.',
      hashtags: ['#ألعاب', '#MDM1', '#تقييمات'],
      script: 'افتتاحية: عايز تبدأ على طول بالممتع؟\n1) افتح بوابة ألعاب MDM1.\n2) افتح قائمة الأعلى تقييماً.\n3) اختر أول لعبة والعب فوراً.\nدعوة: جرّبها الآن.' },
    { name: 'العب فوراً بدون تثبيت', desc: 'ألعاب مجانية أونلاين تعمل فوراً في متصفحك من بوابة ألعاب MDM1 — بدون تثبيت وبدون حساب.',
      x: '🎮 بلا تثبيت، بلا انتظار: ألعاب مجانية أونلاين في بوابة ألعاب MDM1 تعمل فور فتحها في المتصفح. جرّب الآن!',
      facebook: '🎮 من غير ما تنزّل أي حاجة! بوابة ألعاب MDM1 تفتح لك مكتبة ألعاب مجانية أونلاين في تصنيفات متعددة — دوس والعب فوراً من المتصفح.',
      linkedin: 'ألعاب بلا عوائق: بوابة ألعاب MDM1 تقدّم ألعاباً مجانية أونلاين تعمل فوراً في المتصفح دون تثبيت أو حساب، مع تصنيفات وبحث وقوائم الأكثر لعباً والأعلى تقييماً.',
      telegram: '🎮 العب فوراً — بدون تثبيت\n\nألعاب مجانية أونلاين من بوابة ألعاب MDM1 تفتح مباشرة في المتصفح.',
      instagram: 'بلا تثبيت 🎮\nألعاب مجانية أونلاين من بوابة ألعاب MDM1 — افتح والعب.\n#ألعاب #MDM1',
      tiktok: 'بلا تثبيت وبلا انتظار: ألعاب مجانية أونلاين في بوابة ألعاب MDM1 تفتح فوراً في المتصفح.',
      hashtags: ['#ألعاب', '#MDM1', '#بدون_تثبيت'],
      script: 'افتتاحية: من غير تنزيل ولا انتظار؟\n1) افتح بوابة ألعاب MDM1.\n2) اختر تصنيفك المفضل.\n3) دوس العب — فوراً.\nدعوة: جرّبها بنفسك الآن.' }
  ];
  function gamesPromoItem(dateStr) {
    var day = dateStr || new Date().toISOString().slice(0, 10);
    var ms = Date.parse(day + 'T12:00:00Z');
    var idx = isNaN(ms) ? 0 : (((Math.floor(ms / 86400000) % 7) + 7) % 7);
    var h = GAMES_PROMO_HOOKS[idx];
    return {
      date: day, url: GAMES_PROMO_URL,
      /* games.html carries no og:image of its own; the shared site card is the
         real image used for image-first platforms instead of a bare link. */
      image: 'https://mdm1.org/images/og-card.jpg',
      title: '🎮 بوابة ألعاب MDM1 المجانية — ' + h.name,
      description: h.desc,
      posts: {
        x: h.x + ' ' + GAMES_PROMO_URL,
        linkedin: h.linkedin + '\n\n' + GAMES_PROMO_URL,
        facebook: h.facebook + '\n\n' + GAMES_PROMO_URL,
        telegram: h.telegram + '\n\n' + GAMES_PROMO_URL,
        instagram: h.instagram + '\n\n' + GAMES_PROMO_URL,
        tiktok: { caption: h.tiktok, hashtags: h.hashtags, script: h.script, link: GAMES_PROMO_URL }
      },
      offer: '🎮 منشور الألعاب اليومي من المكتب — رابع مستقل عن الحزم المؤتمتة الثلاث في data/daily-promo.json',
      outreach: '',
      source: 'office-games',
      telegram: { owner: 'office', channel: 'not-configured' }
    };
  }
  function withGamesPromo(items) {
    var list = Array.isArray(items) ? items : [];
    var today = new Date().toISOString().slice(0, 10);
    var has = list.some(function (it) { return it && it.url === GAMES_PROMO_URL && it.date === today; });
    return has ? list : list.concat([gamesPromoItem(today)]);
  }

  function promoState() {
    if (!state.promo || typeof state.promo !== 'object') state.promo = { done: {} };
    if (!state.promo.done) state.promo.done = {};
    return state.promo;
  }
  /* Both official sites must appear in every published promo text
     (owner request). Only the missing one is appended, so a pack that
     already carries both is never duplicated. */
  var PROMO_SITES = ['https://mdm1.org', 'https://md1usd.com'];
  function withBothSites(text) {
    var t = String(text || '');
    if (!t) return t;
    var missing = PROMO_SITES.filter(function (u) { return t.indexOf(u) === -1; });
    if (!missing.length) return t;
    return t.replace(/\s+$/, '') + '\n\n' + missing.join(' · ');
  }
  function promoText(item, id) {
    var text = promoTextRaw(item, id);
    /* Hacker News takes the page title only; its URL field carries the link. */
    return id === 'hackernews' ? text : withBothSites(text);
  }
  function promoTextRaw(item, id) {
    var p = item.posts || {};
    if (id === 'tiktok') {
      var t = p.tiktok || {};
      return String(t.caption || '') + '\n' + (t.hashtags || []).join(' ') + '\n' + (item.url || '') + (t.script ? '\n\n🎬 سكربت الفيديو:\n' + t.script : '');
    }
    if (id === 'whatsapp') return String(p.telegram || p.facebook || '');
    if (id === 'bluesky' || id === 'threads' || id === 'mastodon' || id === 'discord') return String(p.x || p.telegram || '');
    if (id === 'hackernews') return String(item.title || '');
    if (id === 'reddit') return String(item.title || '') + '\n\n' + String(item.description || '');
    if (id === 'devto' || id === 'github' || id === 'pinterest' || id === 'tumblr' || id === 'email') return String(p.linkedin || p.facebook || '');
    if (id === 'youtube') { var yt = p.tiktok || {}; return 'العنوان: ' + String(item.title || '').slice(0, 95) + '\n\nالوصف:\n' + String(yt.caption || item.description || '') + '\n' + (item.url || '') + '\n\nالوسوم: ' + (yt.hashtags || []).join(' ') + (yt.script ? '\n\n🎬 سكربت الفيديو:\n' + yt.script : ''); }
    return String(p[id] || '');
  }
  function promoShareUrl(item, id, text) {
    var e = encodeURIComponent;
    if (id === 'x') return 'https://x.com/intent/tweet?text=' + e(text);
    if (id === 'linkedin') return 'https://www.linkedin.com/feed/?shareActive=true&text=' + e(text);
    if (id === 'facebook') return 'https://www.facebook.com/sharer/sharer.php?u=' + e(item.url || '');
    if (id === 'telegram') return 'https://t.me/share/url?url=' + e(item.url || '') + '&text=' + e(String(item.posts.telegram || '').replace(item.url || '', '').trim());
    if (id === 'whatsapp') return 'https://wa.me/?text=' + e(text);
    var u = item.url || '', t0 = String(item.title || '');
    if (id === 'bluesky') return 'https://bsky.app/intent/compose?text=' + e(text);
    if (id === 'threads') return 'https://www.threads.net/intent/post?text=' + e(text);
    if (id === 'mastodon') return 'https://toot.kytta.dev/?text=' + e(text);
    if (id === 'hackernews') return 'https://news.ycombinator.com/submitlink?u=' + e(u) + '&t=' + e(t0);
    if (id === 'reddit') return 'https://www.reddit.com/submit?url=' + e(u) + '&title=' + e(t0);
    if (id === 'devto') return 'https://dev.to/new?prefill=' + e('---\ntitle: ' + t0 + '\npublished: false\n---\n\n' + text);
    /* GitHub has no share-intent composer: the publish button copies the text
       and opens the repo Pull Requests page, where the owner pastes it into
       the daily promo PR (or a discussion) description. */
    if (id === 'github') return 'https://github.com/md1god/MDM1.org/pulls';
    if (id === 'pinterest') return 'https://www.pinterest.com/pin/create/button/?url=' + e(u) + '&description=' + e(t0);
    if (id === 'tumblr') return 'https://www.tumblr.com/widgets/share/tool?canonicalUrl=' + e(u) + '&caption=' + e(text);
    if (id === 'email') return 'mailto:?subject=' + e(t0) + '&body=' + e(text);
    if (id === 'youtube') return 'https://studio.youtube.com/';
    if (id === 'snapchat') return 'https://www.snapchat.com/web';
    if (id === 'tiktok') return 'https://www.tiktok.com/upload';
    if (id === 'instagram') return 'https://www.instagram.com/';
    return '';
  }
  function promoDiscord(item, text) {
    var hook = secret('discordWebhook');
    if (!hook) {
      var v = window.prompt('الصق رابط Webhook لقناة ديسكورد (إعدادات القناة ← التكاملات ← Webhooks). يُحفظ مشفّراً في خزنتك فقط:');
      if (!v) return Promise.resolve(false);
      if (!/^https:\/\/(?:[a-z]+\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(v.trim())) { if (window.MDM1PWA) MDM1PWA.toast('الرابط ليس Webhook ديسكورد صحيحاً.'); return Promise.resolve(false); }
      if (!setSecret('discordWebhook', v)) { if (window.MDM1PWA) MDM1PWA.toast('افتح الخزنة أولاً ثم أعد المحاولة.'); return Promise.resolve(false); }
      persistSecrets(); hook = v.trim();
    }
    return fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: (text + '\n' + (item.url || '')).slice(0, 1900) }) }).then(function (r) { return r.ok || r.status === 204; }, function () { return false; });
  }
  function promoCopy(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    } catch (e) { /* fall through */ }
    return Promise.resolve(false);
  }
  function promoStreak() {
    var done = promoState().done, days = {};
    Object.keys(done).forEach(function (k) { days[k.split('|')[0]] = true; });
    var n = 0, d = new Date();
    if (!days[d.toISOString().slice(0, 10)]) d.setUTCDate(d.getUTCDate() - 1);
    while (days[d.toISOString().slice(0, 10)]) { n++; d.setUTCDate(d.getUTCDate() - 1); }
    return n;
  }
  function promoDueLeads() {
    var today = new Date().toISOString().slice(0, 10);
    return (state.customers || []).filter(function (c) {
      return c.stage === 'عميل محتمل' && (!c.followUpAt || c.followUpAt <= today);
    }).slice(0, 8);
  }

  function openPromo() {
    var old = document.getElementById('promoModal'); if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'promoModal'; m.className = 'office-modal';
    m.innerHTML = '<div class="office-modal-card"><h2>📣 النشر اليومي</h2><p id="promoBody">جارٍ تحميل حزمة اليوم...</p></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    fetch(PROMO_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      /* The office-built games post always joins today's line-up as the
         independent fourth post, whatever the automated workflow produced. */
      renderPromo(m, withGamesPromo((data && data.items) || []), 0);
    }).catch(function (e) {
      /* Even with no automated pack yet, today's games post is built locally. */
      renderPromo(m, [gamesPromoItem()], 0);
    });
  }

  /* Instagram, Facebook and Threads are one Meta family. Meta shares the same
     post across them (the same text and image appeared three times), so ONE
     platform per day is published and the others are marked as covered. */
  var PROMO_META_FAMILY = ['facebook', 'instagram', 'threads'];
  var PROMO_META_NAMES = { facebook: 'فيسبوك', instagram: 'إنستجرام', threads: 'Threads' };

  function promoMetaDoneFor(ps, day, keyPrefix) {
    var prefix = (keyPrefix || '') + day + '|';
    return PROMO_META_FAMILY.filter(function (id) { return ps.done[prefix + id]; });
  }

  function promoBoxes(item, day, ps, list, keyPrefix) {
    var metaDone = promoMetaDoneFor(ps, day, keyPrefix);
    return list.map(function (pl) {
      var text = promoText(item, pl.id), key = (keyPrefix || '') + day + '|' + pl.id;
      var isMeta = PROMO_META_FAMILY.indexOf(pl.id) !== -1;
      var otherMeta = isMeta ? metaDone.filter(function (id) { return id !== pl.id; }) : [];
      var note = !isMeta ? '' :
        otherMeta.length
          ? '<div class="promo-ok">🔁 منشور ميتا واحد فقط: نُشر بالفعل على ' + esc(otherMeta.map(function (id) { return PROMO_META_NAMES[id] || id; }).join('، ')) + ' — لا تنشر هنا تانيًا.</div>'
          : '<div style="font-size:11px;color:var(--muted)">ميتا تشارك المنشور نفسه بين إنستجرام وفيسبوك وThreads: انشر على واحدة فقط، وأوقف خيارات المشاركة إلى الأخريين في نافذة النشر.</div>';
      var actions = otherMeta.length
        ? '<div class="ap-actions"><button type="button" class="btn btn-secondary" data-act="copy">📋 نسخ</button></div>'
        : '<div class="ap-actions"><button type="button" class="btn btn-primary" data-act="share">📤 انشر</button><button type="button" class="btn btn-secondary" data-act="copy">📋 نسخ</button><button type="button" class="btn btn-secondary" data-act="done">✅ تم</button></div>';
      return '<div class="promo-box" data-p="' + pl.id + '"><div class="promo-head"><strong>' + pl.icon + ' ' + esc(pl.name) + '</strong>' + (ps.done[key] ? '<span class="promo-ok">✅ تم النشر</span>' : '') + '</div>' +
        '<textarea readonly rows="4">' + esc(text) + '</textarea>' + note + actions + '</div>';
    }).join('');
  }

  function renderPromo(m, items, idx) {
    var card = m.querySelector('.office-modal-card');
    if (!items.length) { card.innerHTML = '<h2>📣 النشر اليومي</h2><p>لا توجد حزم بعد.</p>'; return; }
    var list = items.slice().reverse(), item = list[idx], ps = promoState(), day = item.date;
    var keyPrefix = item.source === 'office-games' ? 'games-' : '';
    var tg = item.telegram || {};
    var itemUrl = /^https?:\/\//i.test(String(item.url || '')) ? String(item.url) : '';
    var itemImage = /^https?:\/\//i.test(String(item.image || '')) ? String(item.image) : '';
    var imageHtml = itemImage
      ? '<div><img src="' + escAttr(itemImage) + '" alt="" loading="lazy" style="max-width:100%;border-radius:8px;margin:8px 0"><div style="font-size:11px;color:var(--muted)">🖼 صورة المنشور: <a href="' + escAttr(itemImage) + '" target="_blank" rel="noopener">' + esc(itemImage) + '</a> — حمّلها واستخدمها في إنستجرام وPinterest بدل لقطة شاشة.</div></div>'
      : '';
    var html = '<h2>📣 النشر اليومي</h2>' +
      '<p><strong>' + esc(item.title) + '</strong> — ' + (itemUrl ? '<a href="' + esc(itemUrl) + '" target="_blank" rel="noopener">' + esc(itemUrl) + '</a>' : esc(item.url || '')) + '<br><small>' + esc(day) + ' • ' + (item.source === 'office-games' ? 'منشور الألعاب اليومي من المكتب — مستقل عن الحزم المؤتمتة الثلاث' : item.source === 'ai' ? 'مولَّد بنموذج ذكاء اصطناعي' : 'قالب جاهز من وصف الصفحة') + ' • 🔥 أيام متتالية: ' + promoStreak() +
      (tg.owner === 'sent' ? ' • وصلتك نسخة على تليجرام' : '') + (tg.channel === 'sent' ? ' • نُشر على القناة' : '') + '</small></p>' + imageHtml +
      (list.length > 1 ? '<select id="promoDay">' + list.map(function (x, i) { return '<option value="' + i + '"' + (i === idx ? ' selected' : '') + '>' + esc(x.date + ' — ' + x.title) + '</option>'; }).join('') + '</select>' : '') +
      promoBoxes(item, day, ps, PROMO_PLATFORMS, keyPrefix) +
      '<details class="promo-more"><summary><strong>➕ منصات أخرى (يوتيوب، Hacker News، ديسكورد، ريديت…)</strong></summary>' + promoBoxes(item, day, ps, PROMO_MORE, keyPrefix) + '</details>' +
      '<div class="promo-box"><div class="promo-head"><strong>💼 عرض الخدمة وللتواصل</strong></div><textarea readonly rows="3">' + esc(item.offer + '\n\n' + item.outreach) + '</textarea>' +
      '<div class="ap-actions"><button type="button" class="btn btn-secondary" id="promoApproval">📥 أضِفه للموافقات</button></div></div>';
    var due = promoDueLeads();
    html += '<div class="promo-box"><div class="promo-head"><strong>👥 متابعات العملاء المحتملين (' + due.length + ')</strong></div>' +
      (due.length ? due.map(function (c) { return '<div class="promo-lead"><span>' + esc(c.name) + '<small>' + esc(String(c.notes || '').split('\n')[0]) + '</small></span><button type="button" class="btn btn-secondary" data-lead="' + esc(c.id) + '">تمت المتابعة</button></div>'; }).join('') : '<small>لا متابعات مستحقة اليوم.</small>') + '</div>' +
      '<div class="ap-actions"><button type="button" class="btn btn-primary" id="promoClose">إغلاق</button></div>';
    card.innerHTML = html;
    card.querySelector('#promoClose').onclick = function () { m.remove(); };
    var sel = card.querySelector('#promoDay'); if (sel) sel.onchange = function () { renderPromo(m, items, Number(sel.value)); };
    Array.prototype.forEach.call(card.querySelectorAll('.promo-box[data-p]'), function (box) {
      var id = box.getAttribute('data-p'), text = promoText(item, id), key = keyPrefix + day + '|' + id;
      var shareBtn = box.querySelector('[data-act="share"]');
      if (shareBtn) shareBtn.onclick = function () {
        if (id === 'discord') { promoDiscord(item, text).then(function (ok) { if (ok) { ps.done[key] = nowIso(); saveState(); renderPromo(m, items, idx); } if (window.MDM1PWA) MDM1PWA.toast(ok ? 'نُشر على ديسكورد ✅' : 'تعذّر النشر على ديسكورد'); }); return; }
        promoCopy(text).then(function () {
          if (['tiktok', 'instagram'].indexOf(id) !== -1 && navigator.share) {
            return navigator.share({ title: item.title, text: text, url: item.url }).catch(function () { window.open(promoShareUrl(item, id, text), '_blank', 'noopener'); });
          }
          window.open(promoShareUrl(item, id, text), '_blank', 'noopener');
        });
        if (window.MDM1PWA) MDM1PWA.toast('نُسخ النص؛ إن لم يظهر في خانة النشر فألصقه.');
      };
      var copyBtn = box.querySelector('[data-act="copy"]');
      if (copyBtn) copyBtn.onclick = function () { promoCopy(text).then(function (ok) { if (window.MDM1PWA) MDM1PWA.toast(ok ? 'تم النسخ ✅' : 'تعذّر النسخ: حدّد النص وانسخه يدوياً'); }); };
      var doneBtn = box.querySelector('[data-act="done"]');
      if (doneBtn) doneBtn.onclick = function () { ps.done[key] = nowIso(); saveState(); renderPromo(m, items, idx); };
    });
    card.querySelector('#promoApproval').onclick = function () {
      addApproval({ agentId: 'marketing-lead', agentName: 'مسؤول التسويق', title: 'اعتماد عرض وتواصل: ' + item.title, details: item.offer + '\n\nرسالة التواصل:\n' + item.outreach + '\n\n' + item.url, risk: 'medium', actionType: 'publish_marketing', _skipQuality: true });
      if (window.MDM1PWA) MDM1PWA.toast('أُضيف إلى «الموافقات».');
    };
    Array.prototype.forEach.call(card.querySelectorAll('[data-lead]'), function (b) {
      b.onclick = function () {
        var c = state.customers.filter(function (x) { return x.id === b.getAttribute('data-lead'); })[0];
        if (c) { var d = new Date(); d.setUTCDate(d.getUTCDate() + 3); c.followUpAt = d.toISOString().slice(0, 10); saveState(); }
        renderPromo(m, items, idx);
      };
    });
  }

  function promoInit() {
    var b = document.getElementById('promoBtn'); if (b) b.onclick = openPromo;
  }
