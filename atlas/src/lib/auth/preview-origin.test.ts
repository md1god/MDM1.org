import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedPreviewOrigin } from "./preview-origin.ts";

const allowedHosts = ["*.grok-sandbox.com"];

test("accepts HTTPS origins inside the configured preview wildcard", () => {
  assert.equal(isAllowedPreviewOrigin("https://app.grok-sandbox.com", allowedHosts), true);
  assert.equal(isAllowedPreviewOrigin("https://nested.app.grok-sandbox.com", allowedHosts), true);
});

test("rejects origins outside the preview boundary", () => {
  assert.equal(isAllowedPreviewOrigin("https://grok-sandbox.com", allowedHosts), false);
  assert.equal(isAllowedPreviewOrigin("https://app.grok-sandbox.com.attacker.test", allowedHosts), false);
  assert.equal(isAllowedPreviewOrigin("https://attacker.test", allowedHosts), false);
});

test("rejects insecure, credentialed, nonstandard-port, and non-origin URLs", () => {
  assert.equal(isAllowedPreviewOrigin("http://app.grok-sandbox.com", allowedHosts), false);
  assert.equal(isAllowedPreviewOrigin("https://app.grok-sandbox.com:8443", allowedHosts), false);
  assert.equal(isAllowedPreviewOrigin("https://user@app.grok-sandbox.com", allowedHosts), false);
  assert.equal(isAllowedPreviewOrigin("https://app.grok-sandbox.com/path", allowedHosts), false);
});
