# Office Workspace v2 — execution notes

- Repository: https://github.com/md1god/MDM1.org
- Merged PR: https://github.com/md1god/MDM1.org/pull/305
- Main merge commit: `15b672848e7a4ee41caae060114ae8c898859074`
- Deployed public office URL: https://mdm1.org/office/?v=20261202pwa129
- Deploy run: https://github.com/md1god/MDM1.org/actions/runs/46933365279 (success)
- Live browser verification after deploy: `/office/?v=20261202pwa129` displayed the unified workspace command card, six shortcuts, 40-agent visual office, and no browser console output.
- Existing server architecture: Supabase Edge Function `supabase/functions/office-relay/index.ts`; existing migrations through `011_office_state_write_slim_return.sql`; no Stripe integration or transaction table exists yet.
- Existing product selected for monetization: PageFoundry / مدير المحتوى الثابت at https://mdm1.org/apps/madar-flatfile-studio.html. It currently runs locally and has no checkout.
- Existing revenue machine explicitly prepares sales approvals and does not claim revenue; actual payment must be recorded from Stripe webhook events only.
- Current public office state showed no signed-in Google account, no vault, and no provider key; do not claim live AI or revenue until credentials and payment configuration are connected.

## Stripe implementation references

The implementation will follow Stripe's official Checkout Session and webhook guidance: create Checkout Sessions server-side, verify webhook signatures against the raw request body, and fulfill/record successful payments from webhook events rather than trusting the browser return URL.

- https://docs.stripe.com/api/checkout/sessions/create
- https://docs.stripe.com/webhooks
- https://docs.stripe.com/checkout/fulfillment
