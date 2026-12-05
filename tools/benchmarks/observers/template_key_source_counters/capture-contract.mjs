import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";

export const CAPTURE_TEST =
  "linter::tests::relief_parity::template_key::profile::capture::complete_positive_packets";
export const CAPTURE_ARGV = Object.freeze([
  CAPTURE_TEST,
  "--exact",
  "--ignored",
  "--nocapture",
  "--test-threads=1",
]);
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
// The controller-facing entry has no argument, environment or config override
// for these physically observed original-oracle bindings.
const observed = JSON.parse(
  readFileSync(new URL("capture-bindings.json", import.meta.url), "utf8"),
);
assert.equal(observed.schema, 1);
export const CAPTURE_CASES = Object.freeze(observed.cases.map((row) => Object.freeze(row)));
const CENSUS = ["single", "default"].flatMap((scope) =>
  ["template", "sfc"].flatMap((lane) =>
    [1, 128, 2048].map((rows) => ({
      label: `${scope}-${lane}-${rows}`,
      scope,
      lane,
      rows,
      positive: rows * 8,
    })),
  ),
);
function requireBindings(bindings) {
  assert(Array.isArray(bindings) && bindings.length === 12);
  for (const [index, row] of bindings.entries()) {
    assert.deepEqual(
      Object.keys(row).sort(),
      [
        "label",
        "scope",
        "lane",
        "rows",
        "positive",
        "source_bytes",
        "source_sha256",
        "packet_bytes",
        "packet_sha256",
      ].sort(),
    );
    assert.deepEqual(
      Object.fromEntries(Object.keys(CENSUS[index]).map((key) => [key, row[key]])),
      CENSUS[index],
    );
    for (const key of ["source_bytes", "packet_bytes"])
      assert(Number.isSafeInteger(row[key]) && row[key] > 0);
    for (const key of ["source_sha256", "packet_sha256"]) assert.match(row[key], /^[a-f0-9]{64}$/u);
  }
}
requireBindings(CAPTURE_CASES);
const FIELDS = [
  "kind",
  "label",
  "scope",
  "lane",
  "rows",
  "source_bytes",
  "original_positive",
  "selected_positive",
  "complete_packet_bytes",
  "evidence_root",
].sort();

function validateCaptureRows(raw, root, bindings) {
  assert.equal(raw.status, 0);
  assert.equal(raw.signal, null);
  assert.equal(raw.error, null);
  assert.equal(typeof raw.stdout, "string");
  assert.equal(typeof raw.stderr, "string");
  const escaped = CAPTURE_TEST.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  assert.match(
    raw.stdout,
    new RegExp(
      `^\\s*running 1 test\\r?\\ntest ${escaped} \\.\\.\\. ok\\r?\\n\\r?\\n` +
        "test result: ok\\. 1 passed; 0 failed; 0 ignored; 0 measured; " +
        "\\d+ filtered out; finished in \\d+(?:\\.\\d+)?s\\r?\\n\\s*$",
      "u",
    ),
    "the sole exact capture test must complete successfully",
  );
  const lines = raw.stderr.split(/\r?\n/u);
  assert.equal(lines.pop(), "", "complete observer output must end in newline");
  assert.equal(lines.length, bindings.length, "exactly12 completed capture rows");
  return lines.map((line, index) => {
    assert(line.startsWith("observation "), "unexpected capture stderr");
    const row = JSON.parse(line.slice("observation ".length));
    assert.deepEqual(Object.keys(row).sort(), FIELDS, "exact capture metadata fields");
    const expected = bindings[index];
    assert.deepEqual(
      Object.fromEntries(
        ["label", "scope", "lane", "rows", "source_bytes"].map((key) => [key, row[key]]),
      ),
      Object.fromEntries(
        ["label", "scope", "lane", "rows", "source_bytes"].map((key) => [key, expected[key]]),
      ),
      "immutable ordered12-case census",
    );
    assert.equal(row.kind, "capture");
    assert.equal(row.original_positive, expected.positive);
    assert.equal(row.selected_positive, expected.positive);
    assert.equal(row.complete_packet_bytes, expected.packet_bytes);
    assert.equal(row.evidence_root, root, "capture root redirected");
    return row;
  });
}

function physicalFile(root, name) {
  const filename = path.join(root, name),
    info = lstatSync(filename);
  assert(
    info.isFile() && !info.isSymbolicLink() && info.nlink === 1,
    "ordinary unlinked capture file required",
  );
  assert.equal(realpathSync(filename), filename, "capture file redirection");
  const bytes = readFileSync(filename),
    after = lstatSync(filename);
  assert.equal(after.ino, info.ino);
  assert.equal(after.dev, info.dev);
  assert.equal(after.size, bytes.length);
  return bytes;
}

// Explicit synthetic binding seam for Node controls only. Production callers
// must use validateCapture below, whose imported observed binding is fixed.
export function validateCaptureWithBindingsForControls(raw, directory, bindings) {
  requireBindings(bindings);
  assert.equal(typeof directory, "string");
  assert(path.isAbsolute(directory) && path.resolve(directory) === directory);
  const info = lstatSync(directory);
  assert(info.isDirectory() && !info.isSymbolicLink(), "ordinary capture root required");
  assert.equal(realpathSync(directory), directory, "capture root or ancestor redirection");
  const rows = validateCaptureRows(raw, directory, bindings);
  const names = bindings
    .flatMap(({ label }) => [
      `${label}.vue`,
      `${label}.original.packet`,
      `${label}.selected.packet`,
    ])
    .sort();
  assert.deepEqual(readdirSync(directory).sort(), names, "exact36 capture files");
  return rows.map((row, index) => {
    const expected = bindings[index],
      source = physicalFile(directory, `${row.label}.vue`);
    assert.equal(source.length, expected.source_bytes);
    assert.equal(hash(source), expected.source_sha256, "immutable authored fixture bytes");
    const original = physicalFile(directory, `${row.label}.original.packet`);
    const selected = physicalFile(directory, `${row.label}.selected.packet`);
    assert(original.equals(selected), "complete original/selected packet mismatch");
    assert.equal(original.length, row.complete_packet_bytes);
    assert.equal(original.length, expected.packet_bytes);
    assert.equal(
      hash(original),
      expected.packet_sha256,
      "immutable retained original complete packet",
    );
    const packet = { bytes: original.length, sha256: hash(original), positive: expected.positive };
    return {
      ...expected,
      source: { bytes: source.length, sha256: hash(source) },
      original: { ...packet },
      selected: { ...packet },
    };
  });
}

export function validateCapture(raw, directory) {
  return validateCaptureWithBindingsForControls(raw, directory, CAPTURE_CASES);
}
