import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rewriteLegacyOAuthCallbackRequest,
  withLegacyOAuthCallbackPaths,
} from "./legacy-callback.ts";

const providerIds = ["grok-google", "grok-x"];

test("generic OAuth providers keep the broker's registered callback path", () => {
  const providers = [
    { id: "grok-google", name: "Google" },
    { id: "other", name: "Other" },
  ];
  const mapped = withLegacyOAuthCallbackPaths(providers, providerIds);
  assert.equal(
    (mapped[0] as { callbackPath?: string }).callbackPath,
    "/oauth2/callback/grok-google",
  );
  assert.equal((mapped[1] as { callbackPath?: string }).callbackPath, undefined);
  assert.equal(mapped[1], providers[1]);
});

test("legacy callback requests are rewritten to the Better Auth 1.7 core route", () => {
  const request = new Request(
    "https://preview.example/api/auth/oauth2/callback/grok-google?code=abc&state=xyz",
    { headers: { cookie: "state-cookie=1" } },
  );
  const rewritten = rewriteLegacyOAuthCallbackRequest(request, providerIds);
  const url = new URL(rewritten.url);
  assert.equal(url.pathname, "/api/auth/callback/grok-google");
  assert.equal(url.searchParams.get("code"), "abc");
  assert.equal(url.searchParams.get("state"), "xyz");
  assert.equal(rewritten.headers.get("cookie"), "state-cookie=1");
});

test("legacy callback rewriting preserves POST bodies", async () => {
  const request = new Request(
    "https://preview.example/api/auth/oauth2/callback/grok-x?state=xyz",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "code=abc",
    },
  );
  const rewritten = rewriteLegacyOAuthCallbackRequest(request, providerIds);
  assert.equal(new URL(rewritten.url).pathname, "/api/auth/callback/grok-x");
  assert.equal(await rewritten.text(), "code=abc");
});

test("unknown providers and unrelated paths are never rewritten", () => {
  const unknown = new Request("https://preview.example/api/auth/oauth2/callback/admin");
  const unrelated = new Request("https://preview.example/api/auth/sign-in/social");
  assert.equal(rewriteLegacyOAuthCallbackRequest(unknown, providerIds), unknown);
  assert.equal(rewriteLegacyOAuthCallbackRequest(unrelated, providerIds), unrelated);
});
