/**
 * Keep the external Grok broker's registered callback URL stable while
 * Better Auth 1.7 handles callbacks through its core /callback/:id endpoint.
 */
export function withLegacyOAuthCallbackPaths<T extends { id: string }>(
  providers: readonly T[],
  providerIds: readonly string[],
): T[] {
  const legacyIds = new Set(providerIds);
  return providers.map((provider) =>
    legacyIds.has(provider.id)
      ? Object.assign({}, provider, {
          callbackPath: `/oauth2/callback/${provider.id}`,
        })
      : provider,
  );
}

/** Rewrite only known Grok broker callbacks to Better Auth 1.7's core route. */
export function rewriteLegacyOAuthCallbackRequest(
  request: Request,
  providerIds: readonly string[],
): Request {
  const url = new URL(request.url);
  const legacyPrefix = "/api/auth/oauth2/callback/";
  if (!url.pathname.startsWith(legacyPrefix)) return request;

  const encodedId = url.pathname.slice(legacyPrefix.length);
  let providerId: string;
  try {
    providerId = decodeURIComponent(encodedId);
  } catch {
    return request;
  }

  if (!providerIds.includes(providerId) || providerId.includes("/")) return request;

  url.pathname = `/api/auth/callback/${encodeURIComponent(providerId)}`;
  return new Request(url, request);
}
