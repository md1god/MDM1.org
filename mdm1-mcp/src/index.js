/* MDM1 remote MCP server (Cloudflare Worker).
   OAuth (GitHub login, owner only) + a small read/write-limited tool set.
   No endpoint is open: /mcp always requires a bearer token. */
import {
  handleRegister, handleAuthorize, handleGithubCallback, handleToken,
  protectedResourceMetadata, authorizationServerMetadata, requireOwner, json
} from './oauth.js';
import { handleMcp } from './mcp.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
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
