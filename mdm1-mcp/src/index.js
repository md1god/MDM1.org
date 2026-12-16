/* MDM1 remote MCP server (Cloudflare Worker).
   OAuth (GitHub login, owner only) + a small read/write-limited tool set.
   No endpoint is open: /mcp always requires a bearer token. */
import {
  handleRegister, handleAuthorize, handleGithubCallback, handleToken,
  protectedResourceMetadata, authorizationServerMetadata, requireOwner, json
} from './oauth.js';
import { handleMcp } from './mcp.js';
import { sendDailyReminder } from './reminder.js';
import { handleNotify } from './notify.js';
import { dispatchNightShift } from './tools.js';

export default {
  /* Cloudflare Cron Trigger: runs even when the owner's PC and browser are off. */
  async scheduled(event, env, ctx) {
    if (event && event.cron === '15 */4 * * *') {
      try {
        await dispatchNightShift(env);
        console.log(JSON.stringify({ event: 'night_shift_dispatch', ok: true }));
      } catch (e) {
        console.error(JSON.stringify({ event: 'night_shift_dispatch', ok: false, error: String((e && e.message) || e).slice(0, 160) }));
      }
      return;
    }
    try {
      const r = await sendDailyReminder(env);
      console.log(JSON.stringify({ event: 'daily_reminder', ok: true, messageId: r.messageId, pending: r.pending }));
    } catch (e) {
      console.error(JSON.stringify({ event: 'daily_reminder', ok: false, error: String((e && e.message) || e).slice(0, 160) }));
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/notify') return await handleNotify(request, env);
      if (path === '/.well-known/oauth-protected-resource') return json(protectedResourceMetadata(request));
      if (path === '/.well-known/oauth-authorization-server') return json(authorizationServerMetadata(request));
      if (path === '/register') return await handleRegister(request, env);
      if (path === '/authorize') return await handleAuthorize(request, env);
      if (path === '/github/callback') return await handleGithubCallback(request, env);
      if (path === '/token') return await handleToken(request, env);
      if (path === '/mcp') {
        const auth = await requireOwner(request, env);
        if (auth.error) return auth.error;
        return await handleMcp(request, env, auth.user);
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      console.error(JSON.stringify({ event: 'request_error', path, message: String((e && e.message) || e).slice(0, 200) }));
      return json({ error: 'server_error' }, 500);
    }
  }
};
