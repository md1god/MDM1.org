# mdm1-mcp — سيرفر MCP بعيد على Cloudflare Workers

سيرفر MCP واحد (Streamable HTTP، ردود JSON) داخل Worker على الخطة المجانية، بدون KV/D1/Durable Objects.
المصادقة **OAuth 2.1 + PKCE** مع تسجيل دخول GitHub، والمسموح به حساب واحد فقط: `md1god`.

> الحالة: **كود واختبارات فقط**. لم يُنشر الـ Worker بعد. لا يوجد URL حي حتى الآن.

## الأدوات (النسخة الأولى)

| الأداة | ما تفعله | صلاحية GitHub/Supabase/Telegram | هل تكتب؟ |
|---|---|---|---|
| `repo_status` | آخر 5 تشغيلات Actions وحالات الفشل لـ MDM1.org و MD1usd.com و MD-automation | Actions: read | لا |
| `failure_log` | لوج الخطوات الفاشلة لتشغيل واحد (run_id) داخل الريبو المسموح | Actions: read | لا |
| `run_autofix` | تشغيل `auto-fix-alerts.yml` على `main` في MDM1.org، بشرط `confirm: true` | Actions: write | نعم (workflow dispatch فقط، بدون merge/deploy) |
| `list_tasks` | قراءة آخر row(s) من جدول `agent_bridge` فقط | Supabase REST: agent_bridge | لا |
| `add_task` | إدخال row واحدة في `agent_bridge` بحالة `draft` فقط (تحتاج موافقة المالك، ولا تُنفَّذ) | Supabase REST: agent_bridge | نعم (إدخال فقط) |
| `send_report` | إرسال نص إلى شات المالك في Telegram (chat id من الـ secret، لا يُقبل من الأداة) | Telegram bot | نعم (رسالة واحدة) |

**ممنوع في التصميم:** merge، delete، نشر، دفع/تحويل أموال، SQL حر، الوصول لجدول غير `agent_bridge`، أو إرسال Telegram لأي chat غير المالك.

## المصادقة والمسارات

- `GET /.well-known/oauth-protected-resource` — metadata للـ MCP client.
- `GET /.well-known/oauth-authorization-server` — metadata لسيرفر OAuth.
- `POST /register` — Dynamic Client Registration (redirect_uris: https، أو localhost للتطوير فقط).
- `GET /authorize` — يحوّل إلى GitHub OAuth.
- `GET /github/callback` — يتحقق أن `login == md1god` ثم يصدر authorization code.
- `POST /token` — يتحقق من PKCE S256 ويصدر access token موقّع (سنة واحدة، بطلب المالك).
- `POST /mcp` — **محمي دائمًا** بـ `Authorization: Bearer`. لا يوجد endpoint مفتوح لأي أداة.

كل التوكنات وكودات التفويض موقّعة HMAC وstateless، ومفيش تخزين أسرار على السيرفر.

## الأسرار المطلوبة

كلها تتخزن كـ **Cloudflare Secrets** (Dashboard → Workers & Pages → `mdm1-mcp` → Settings → Variables and Secrets → Add → Secret، أو `npx wrangler secret put NAME` من مجلد `mdm1-mcp`).
المتغيرات غير السرية في `wrangler.toml`: `ALLOWED_GITHUB_LOGIN=md1god` و`GITHUB_OWNER=md1god`.

| الاسم | الغرض | من أين تحصل عليه | ملاحظات |
|---|---|---|---|
| `HMAC_SECRET` | توقيع client_id/state/code/access token | توليد محلي: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | 32 بايت عشوائية على الأقل؛ تدويره يلغي كل الجلسات |
| `GITHUB_OAUTH_CLIENT_ID` | OAuth App (للدخول) | github.com/settings/developers → New OAuth App | Callback URL: `https://mdm1-mcp.<subdomain>.workers.dev/github/callback` |
| `GITHUB_OAUTH_CLIENT_SECRET` | OAuth App secret | نفس الصفحة | لا يُطبع أبدًا |
| `GITHUB_TOKEN` | Fine-grained PAT للأدوات | github.com/settings/tokens?type=beta | فقط 3 repos: MDM1.org, MD1usd.com, MD-automation. Permissions: **Actions: Read and write** + **Metadata: Read**. لا Contents/PRs. |
| `SUPABASE_URL` | مشروع Supabase | Supabase → Project Settings → API | `https://fksjltytevcmpjxzamhp.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | الوصول لـ agent_bridge | Supabase → Project Settings → API | ⚠️ مفتاح واسع الصلاحية؛ الكود يمنع الوصول لغير agent_bridge لكن المفتاح نفسه قوي. الأفضل لاحقًا مفتاح/دور مقيّد. |
| `TELEGRAM_BOT_TOKEN` | إرسال التقرير | BotFather (`/newbot` أو البوت الموجود) | لا يُطبع |
| `TELEGRAM_OWNER_CHAT_ID` | شات المالك فقط | `https://api.telegram.org/bot<TOKEN>/getUpdates` بعد إرسال رسالة للبوت | رقم chat_id |

## أوامر التشغيل

```bash
cd mdm1-mcp
npm run check          # syntax
npm test               # unit tests (node:test, no network)
npx wrangler deploy --dry-run --outdir=.wrangler-dry   # bundle check only, no deploy
```

النشر (بعد موافقة المالك وإدخال الأسرار):

```bash
cd mdm1-mcp
npx wrangler deploy
```

## التوصيل بـ Claude وChatGPT (بعد النشر)

1. **Claude (custom connector):** claude.ai → Settings → Connectors → Add custom connector → الاسم `MDM1 MCP` والـ URL `https://mdm1-mcp.<subdomain>.workers.dev/mcp` → Connect → تسجيل الدخول بحساب GitHub `md1god` والموافقة.
2. **Claude Code (اختياري):** `claude mcp add --transport http mdm1 https://mdm1-mcp.<subdomain>.workers.dev/mcp` ثم مصادقة OAuth من داخل Claude Code.
3. **ChatGPT developer mode:** ChatGPT → Settings → Apps & connectors (أو Developer mode) → Create connector → الاسم + الـ URL `/mcp` → Authentication: OAuth → Connect → تسجيل الدخول بحساب GitHub `md1god`.

## حدود معروفة (النسخة الأولى)

- لا يوجد refresh token: التوكن صالح سنة واحدة. الإلغاء = تدوير `HMAC_SECRET` (يبطل كل التوكنات الصادرة).
- لا يوجد rate limiting مخصص (Cloudflare الأساسي يطبق حدود المنصة). يمكن إضافته لاحقًا بـ Cloudflare Rate Limiting أو KV.
- لا توجد أدوات للبريد/السوشيال/Cloudflare worker status في هذه النسخة.
- السجلات تظهر في Cloudflare Workers Logs (`[observability] enabled = true`)؛ كل استدعاء أداة يُسجّل بالاسم والنتيجة بدون محتوى حساس.
