import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { GROK_PROVIDERS } from "@/lib/auth/providers";
import { rewriteLegacyOAuthCallbackRequest } from "@/lib/auth/legacy-callback";

const providerIds = GROK_PROVIDERS.map(({ providerId }) => providerId);

function handleAuthRequest(request: Request): Promise<Response> {
  return auth.handler(rewriteLegacyOAuthCallbackRequest(request, providerIds));
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handleAuthRequest(request),
      POST: ({ request }) => handleAuthRequest(request),
    },
  },
});
