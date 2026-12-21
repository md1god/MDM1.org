# Office Relay Worker (Cloudflare)

استبدال Cloudflare Worker لدالة Supabase Edge Function المحذوفة
`office-relay` (حُذفت يوم 2026-12-06). نفس عقد الإجراءات للمتصفح مثل
`supabase/functions/office-relay/index.ts`، مع سياسة هوية متعددة الحسابات ومساحات معزولة:

- `POST` JSON فيه `{ action, ... }`
- هيدر `apikey` = المفتاح العام (publishable) المثبّت في متغيرات البيئة
- هيدر `x-office-jwt: Bearer <token>` (أو `Authorization`) — يُتحقق منه
  بطلب `GET {SUPABASE_URL}/auth/v1/user`، ويُشترط حساب Google موثّقًا.
  أي حساب Google يحصل على مساحة D1 مستقلة بـ`user_id`؛ لا يمكنه قراءة
  مساحة حساب آخر. `ALLOWED_EMAILS` (قائمة مفصولة بفواصل) أو `ALLOWED_EMAIL` يحددان المالكين المصرح لهم فقط للرسائل الخارجية المباشرة
  واعتماد إشعارات الطابور. أي طلب بلا توكن صالح = `401`.

## الإجراءات المدعومة

| الإجراء | الوصف |
| --- | --- |
| `state_get` | `{ since }` → `{ version, blob, updated_at, unchanged }`؛ الـblob يُرجع فقط لو العميل متأخر |
| `state_put` | `{ blob, expected }` → مقارنة وتحديث ذرية على النسخة؛ عند التعارض `{ conflict: true, version, blob }` بالنسخة الحالية. حد الـblob ‏6MB |
| `queue_add` / `queue_list` / `queue_complete` | طابور حتمي معزول لكل حساب؛ إضافة `notify` محجوزة للمالك |
| `queue_ai_add` / `queue_ai_list` | طابور مهام ذكاء مستقل لكل حساب (إزالة تكرار بـ `taskRef`) |
| `queue_ai_users` / `queue_ai_claim` / `queue_ai_finish` | لعامل GitHub فقط بهيدر `x-office-ai-worker-secret`؛ يعالج طوابير الحسابات المعزولة دون كشفها للمتصفح |
| `queue_run` | مشغّل حتمي (`mark_done`/`archive`/`notify`) بهيدر `x-office-queue-secret` |
| `quota_reserve` / `quota_release` | عدّادات يومية لـ Groq/OpenRouter |
| `message` | المالك فقط؛ توصيل Telegram/WhatsApp بالأسرار الخادمية فقط؛ بدون أسرار يرجع `skipped` بسبب واضح |
| `identity_get` | هوية الحساب الحالية (بلا قنوات مرتبطة مخزنة بعد) |
| `connector_accounts` | `{ accounts: [] }` (لا حسابات مربوطة عبر هذا الـrelay بعد) |
| `mcp_servers_list` | `{ servers: [] }` (لا خوادم MCP مهيأة بعد) |

غير مدعوم بعد (يرجع `501` برسالة صريحة، لا يُدّعى نجاحه):
`portal_create`/`portal_get` (الـget العام)، `stripe_checkout`،
`payment_link_create`، `payment_events_get`، `stripe_transactions`،
`connector_oauth_start`، `connector_telegram_link`،
`connector_issue_approval_receipt`، `connector_send`،
`mcp_tools_list`/`mcp_tool_call`/`mcp_write_tool_call`.
و`keys_get`/`keys_put` ترجع `503` عمدًا: مفاتيح النماذج تبقى في خزنة
المتصفح المشفرة فقط ولا تُخزَّن على الخادم (العميل يعامل مزامنة المفاتيح
كخيار اختياري ويتجاهل فشلها). و`chat`/`models` يوجّهان العميل لمفاتيحه هو.

## لماذا D1 وليس KV؟

المزامنة تحتاج compare-and-swap على `(user_id, version)`: كاتب قديم
الإصدار يجب أن يأخذ `conflict` مع الـblob الحالي ولا يكتب فوق الأحدث.
KV نهائي الاتساق (eventual) فلا يضمن ذلك؛ أما
`UPDATE ... WHERE version = ?` في D1 ذري فيضمن CAS صحيحًا.

الـblob نفسه مشفر AES-256-GCM في المتصفح؛ الخادم يخزنه نصيًا كما هو
ولا يفكه ولا يراه.

## المتغيرات والأسرار

غير سرية (في `wrangler.toml` > `[vars]`):
`ALLOWED_EMAIL`، `SUPABASE_URL`، `SUPABASE_PUBLISHABLE_KEY`،
`SUPABASE_ANON_KEY` (اختياري، مفتاح عام قديم)، `GROQ_DAILY_LIMIT`،
`OPENROUTER_DAILY_LIMIT`.

أسرار (تُضبط تفاعليًا فقط، لا تُكتب في الـrepo ولا تُطبع):
`wrangler secret put OFFICE_AI_WORKER_SECRET`
`wrangler secret put OFFICE_QUEUE_SECRET`
`wrangler secret put TELEGRAM_BOT_TOKEN`
`wrangler secret put WHATSAPP_ACCESS_TOKEN`
`wrangler secret put WHATSAPP_PHONE_NUMBER_ID`
(واختياريًا كمتغيرات غير سرية: `OFFICE_TELEGRAM_CHAT_ID`، `OFFICE_WHATSAPP_TO`)

## النشر التلقائي

عند تعديل ملفات `shift-agent/**` أو `office-relay-worker/**` يعمل Workflow موحد لاختبار العاملين وتطبيق D1 migrations ثم نشرهما. يحتاج GitHub Actions secret `CLOUDFLARE_API_TOKEN` وvariable `CLOUDFLARE_ACCOUNT_ID`. إذا غاب أحدهما يتخطى النشر ولا يطبع أي قيمة سرية. أسرار التطبيق نفسها تظل في Cloudflare Worker secrets.

## التشغيل والنشر

```bash
cd office-relay-worker
npx wrangler d1 create office-relay-db        # مرة واحدة، وضع database_id في wrangler.toml
npx wrangler d1 migrations apply office-relay-db --remote
npm test                                       # node --test tests/relay.test.js
npx wrangler deploy
```

CORS: يُسمح فقط بـ `https://mdm1.org` و`https://www.mdm1.org` و
`http://localhost[:port]` و`http://127.0.0.1[:port]` (للتجربة المحلية).
أي Origin آخر = `403` بلا هيدر `Access-Control-Allow-Origin`.
ردود الأخطاء مختصرة (`{ ok: false, error }`) بلا تفاصيل داخلية.
