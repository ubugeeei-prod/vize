import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareCapture } from "./literal-style-driver.ts";
import { array, json, object, readJson, run } from "./literal-style-io.ts";

const root = process.env.VIZE_LITERAL_SOURCE_ROOT;
if (root === undefined) throw new Error("Original reviewed source root is required");
const bundle = object(
  readJson(join(root, "crates/vize_atelier_sfc/tests/preprocessor_products/reference/bundle.json")),
  "frozen bundle",
);
const expected = json(bundle.expectedCapture);
function packet(): Record<string, unknown> {
  const value = object(structuredClone(expected), "packet");
  for (const row of array(value.rows, "packet rows")) {
    const result = object(object(row, "row").result, "result");
    if (result.kind !== "output") continue;
    for (const name of ["mapped", "scopedMapped", "trimmedMapped"]) {
      const snapshot = object(result[name], "snapshot");
      snapshot.sourceMap = JSON.stringify(snapshot.sourceMap);
    }
  }
  return value;
}
test("complete frozen packet validates every output and refusal", () => {
  assert.deepEqual(compareCapture(packet(), expected), expected);
});
test("malformed, missing and altered full contracts fail closed", () => {
  const extra = packet();
  extra.unexpected = true;
  assert.throws(() => compareCapture(extra, expected));
  const missing = packet();
  array(missing.rows, "rows").pop();
  assert.throws(() => compareCapture(missing, expected));
  const duplicate = packet();
  const rows = array(duplicate.rows, "rows");
  rows.splice(1, 1, rows.at(0));
  assert.throws(() => compareCapture(duplicate, expected));
  const altered = packet();
  const first = object(array(altered.rows, "rows").at(0), "first row");
  object(object(first.result, "result").plain, "plain").code = ".card { padding: 2px; }";
  assert.throws(() => compareCapture(altered, expected));
  const wrongMap = packet();
  const mapped = object(
    object(object(array(wrongMap.rows, "rows").at(0), "row").result, "result").mapped,
    "mapped",
  );
  mapped.sourceMap = JSON.stringify({
    version: 3,
    file: "Original.vue",
    sources: ["Original.vue"],
    sourcesContent: ["wrong"],
    names: [],
    mappings: "AAAA",
  });
  assert.throws(() => compareCapture(wrongMap, expected));
  const wrongRefusal = packet();
  object(
    object(object(array(wrongRefusal.rows, "rows").at(9), "row").result, "result").issue,
    "issue",
  ).code = "statement";
  assert.throws(() => compareCapture(wrongRefusal, expected));
  const fallback = packet();
  object(object(array(fallback.rows, "rows").at(0), "row").result, "result").fallbackCount = 1;
  assert.throws(() => compareCapture(fallback, expected));
});
test("failed invalid-UTF8 process preserves raw bytes and status before decode", () => {
  const custody = mkdtempSync(join(tmpdir(), "vize-literal-guard-"));
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "literal-style-process-fixture.ts");
  assert.throws(
    () => run(process.execPath, [fixture], custody, custody, "failure"),
    /process failed/,
  );
  assert.deepEqual(readFileSync(join(custody, "failure.stdout.bin")), Buffer.from([0xff]));
  assert.deepEqual(readFileSync(join(custody, "failure.stderr.bin")), Buffer.from([0xfe]));
  const status = object(readJson(join(custody, "failure.status.json")), "raw process status");
  assert.equal(status.status, 23);
  assert.equal(status.signal, null);
});
