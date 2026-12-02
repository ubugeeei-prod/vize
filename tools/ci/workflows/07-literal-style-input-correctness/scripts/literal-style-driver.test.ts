import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareCapture, preserveNativeCapture } from "./literal-style-driver.ts";
import { validateMetadata } from "./literal-style-creusot.ts";
import { array, json, object, readJson, run } from "./literal-style-io.ts";

const root = process.env.VIZE_LITERAL_SOURCE_ROOT;
if (root === undefined) throw new Error("Original reviewed source root is required");
const bundle = object(
  readJson(join(root, "crates/vize_atelier_sfc/tests/preprocessor_products/reference/bundle.json")),
  "frozen bundle",
);
const expected = json(bundle.expectedCapture);
function guardDirectory(name: string): string {
  const artifacts = process.env.VIZE_LITERAL_ARTIFACT_ROOT;
  return artifacts === undefined
    ? mkdtempSync(join(tmpdir(), "vize-literal-guard-"))
    : join(artifacts, "guards", name);
}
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
  const custody = guardDirectory("failure");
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
test("failed producer retains partial capture and its original nonzero process status", () => {
  const custody = guardDirectory("capture");
  const capture = join(custody, "native-capture.raw.json");
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "literal-style-process-fixture.ts");
  assert.throws(() => {
    try {
      run(process.execPath, [fixture], custody, custody, "native-capture", {
        ...process.env,
        VIZE_LITERAL_PROCESS_PARTIAL_CAPTURE: capture,
      });
    } finally {
      preserveNativeCapture(capture, custody);
    }
  }, /process failed/);
  assert.deepEqual(readFileSync(join(custody, "native-capture.bin")), Buffer.from([0xff, 0x00]));
  assert.equal(
    object(readJson(join(custody, "native-capture.status.json")), "original producer status")
      .status,
    23,
  );
  assert.equal(
    object(readJson(join(custody, "native-capture.file.json")), "capture custody")
      .producerStatusFile,
    "native-capture.status.json",
  );
});
test("locked metadata requires exact graph counts, pin19 and the owning Creusot path", () => {
  const id = "registry+https://github.com/rust-lang/crates.io-index#pin-project-lite@0.2.19";
  const pin = {
    id,
    name: "pin-project-lite",
    version: "0.2.19",
    source: "registry+https://github.com/rust-lang/crates.io-index",
  };
  const valid = { packages: [pin], resolve: { nodes: [{ id, deps: [] }] } };
  assert.equal(object(validateMetadata(valid, 1), "metadata result").pinProjectLite, "0.2.19");
  assert.throws(() => validateMetadata(valid, 2));
  assert.throws(() => validateMetadata({ ...valid, packages: [{ ...pin, version: "0.2.18" }] }, 1));
  assert.throws(() =>
    validateMetadata({ ...valid, resolve: { nodes: [{ id, deps: [{ pkg: "foreign" }] }] } }, 1),
  );
  const standard = "/owner/creusot-context/creusot-std";
  const stdId = "path+file:///owner/creusot-context/creusot-std#0.14.0";
  const std = {
    id: stdId,
    name: "creusot-std",
    version: "0.14.0",
    source: null,
    manifest_path: join(standard, "Cargo.toml"),
  };
  const context = {
    packages: [pin, std],
    resolve: {
      nodes: [
        { id, deps: [] },
        { id: stdId, deps: [] },
      ],
    },
  };
  assert.equal(
    object(validateMetadata(context, 2, standard), "Creusot metadata").creusotStdPath,
    standard,
  );
  assert.throws(() =>
    validateMetadata(
      { ...context, packages: [pin, { ...std, manifest_path: "/unlocked/substitute/Cargo.toml" }] },
      2,
      standard,
    ),
  );
});
