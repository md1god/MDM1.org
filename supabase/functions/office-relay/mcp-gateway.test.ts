import { toolIsReadOnly } from "./mcp-gateway.ts";

// Deno-only test suite (Deno.test). CI runs it with `deno test`; under Node's
// test runner it registers no tests instead of failing on missing `Deno`.
if (typeof (globalThis as { Deno?: unknown }).Deno !== "undefined") {

function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("read-only hints cannot override destructive or open-world annotations", () => {
  assertEquals(toolIsReadOnly({
    name: "list_records",
    annotations: { readOnlyHint: true, destructiveHint: true },
  }), false);
  assertEquals(toolIsReadOnly({
    name: "search_records",
    annotations: { readOnlyHint: true, openWorldHint: true },
  }), false);
});

Deno.test("write-like names always require approval, even with readOnlyHint", () => {
  for (const name of ["delete_record", "send_message", "update_settings", "execute_sql"]) {
    assertEquals(toolIsReadOnly({ name, annotations: { readOnlyHint: true } }), false);
  }
});

Deno.test("only known read-like names are read-only; positive hints alone are insufficient", () => {
  assertEquals(toolIsReadOnly({ name: "custom_operation", annotations: { readOnlyHint: true } }), false);
  assertEquals(toolIsReadOnly({ name: "list_records" }), true);
  assertEquals(toolIsReadOnly({ name: "get_status" }), true);
});

Deno.test("ambiguous query tools, unknown tools, and malformed definitions fail closed", () => {
  assertEquals(toolIsReadOnly({ name: "query_database" }), false);
  assertEquals(toolIsReadOnly({ name: "query" }), false);
  assertEquals(toolIsReadOnly({ name: "mystery_operation" }), false);
  assertEquals(toolIsReadOnly({}), false);
  assertEquals(toolIsReadOnly(null), false);
  assertEquals(toolIsReadOnly("list_records"), false);
});

}
