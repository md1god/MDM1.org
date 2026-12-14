#!/usr/bin/env node
/* Sends one Web Push notification to every stored subscription.

   Secrets come from the environment (GitHub secrets), never from the repo:
     VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
     PUSH_SUBSCRIPTIONS  JSON array of {endpoint, keys:{p256dh, auth}}
   Usage: node scripts/send-web-push.mjs [title] [body] [url] [tab]
   Exits 0 with a clear line when no subscription is configured.
   Needs the `web-push` package (installed by the workflow, not committed). */
import webpush from 'web-push';

const env = process.env;
let subs = [];
try {
  const parsed = JSON.parse(env.PUSH_SUBSCRIPTIONS || '[]');
  subs = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
} catch (e) {
  console.error('PUSH_SUBSCRIPTIONS is not valid JSON');
  process.exit(1);
}
if (!subs.length) {
  console.log('No push subscription configured (PUSH_SUBSCRIPTIONS is empty); nothing to send.');
  process.exit(0);
}
if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
  console.error('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are required.');
  process.exit(1);
}
webpush.setVapidDetails(env.VAPID_SUBJECT || 'mailto:info@mdm1.org', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);

const payload = JSON.stringify({
  title: String(process.argv[2] || 'MDM1 Office').slice(0, 120),
  body: String(process.argv[3] || 'لديك عمل جديد في المكتب.').slice(0, 300),
  url: String(process.argv[4] || '/office/'),
  tab: String(process.argv[5] || 'today'),
  tag: 'mdm1-office'
});

let sent = 0;
let expired = 0;
let failed = 0;
for (const sub of subs) {
  try {
    await webpush.sendNotification(sub, payload);
    sent++;
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) {
      expired++;
      console.log('expired subscription (remove it from the secret): ' + String(sub && sub.endpoint).slice(0, 48) + '...');
    } else {
      failed++;
      console.error('push failed: HTTP ' + (e.statusCode || '?') + ' ' + String(e.body || e.message || '').slice(0, 160));
    }
  }
}
console.log('push summary: sent=' + sent + ' expired=' + expired + ' failed=' + failed);
if (failed) process.exit(1);
