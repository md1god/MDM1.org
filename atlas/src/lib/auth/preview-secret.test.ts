import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const previewSource = readFileSync(new URL("./preview.ts", import.meta.url), "utf8");
const serverSource = readFileSync(new URL("./server.ts", import.meta.url), "utf8");

test("preview OAuth client secret is environment-only and fails closed when absent", () => {
  assert.doesNotMatch(previewSource, /(?:const|let|var)\s+\w*SECRET\w*\s*=\s*["'`][^"'`]+["'`]/i);
  assert.match(serverSource, /env\("GROK_PREVIEW_CLIENT_SECRET"\)/);
  assert.match(serverSource, /Boolean\(grokClientId\s*&&\s*grokClientSecret\)/);
});
