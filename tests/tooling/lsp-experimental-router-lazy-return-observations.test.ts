/** Full actual observations qualify the lazy-return and independent prior metadata edges. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { beforeLazyConstructorReturn } from "../_helpers/lazy-constructor-return-output-transition.ts";
import { custody, generatedGolden } from "./support/lsp/experimental-router-goldens.ts";
import { tsxPropValuesPredecessor } from "./support/lsp/experimental-router-tsx-prop-values-14166.ts";
import path from "node:path";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const raw = fs.readFileSync(path.join(custody, "lazy-constructor-return-observations.json"));
assert.equal(sha(raw), "3f7bae946624b190e9826bd77c19c454037725688d49c381165a2268ced6fd07");
const record = JSON.parse(raw.toString());
const compressed = fs.readFileSync(path.join(custody, record.archive.file));
assert.equal(compressed.length, record.archive.bytes);
assert.equal(sha(compressed), record.archive.sha256);
const bytes = gunzipSync(compressed);
assert.equal(bytes.length, record.archive.uncompressed.bytes);
assert.equal(sha(bytes), record.archive.uncompressed.sha256);
const files = JSON.parse(bytes.toString());
assert.deepEqual(Object.keys(files).sort(), record.files.map((file: any) => file.path).sort());
for (const file of record.files) {
  const bytes = Buffer.from(files[file.path].body);
  assert.equal(bytes.length, file.bytes);
  assert.equal(sha(bytes), file.sha256);
}
const packet = (folder: string, variant: string, kind: string) =>
  JSON.parse(files[`${folder}/router.${variant}.${kind}.json`].body);
/** The observed lazy-return image: the golden before the TSX prop-value helper edit. */
const observedGolden = (expected: any, kind: "valid" | "invalid") =>
  tsxPropValuesPredecessor(
    custody,
    expected.generated[kind],
    Buffer.from(generatedGolden(expected, kind)),
  ).bytes.toString();

test("five actual source/public pairs retain complete generated and protocol bytes", () => {
  assert.equal(record.qualificationCredit, false);
  for (const [variant, kind] of [
    ["lf", "valid"],
    ["lf", "invalid"],
    ["crlf", "valid"],
    ["crlf", "invalid"],
    ["explicit", "valid"],
  ] as const) {
    const source = packet("router14325-actual", variant, kind);
    const published = packet("router14325-public838-actual", variant, kind);
    assert.equal(beforeLazyConstructorReturn(source.generated), published.generated);
    assert.deepEqual(source.requests, published.requests);
    assert.deepEqual(source.resolved, published.resolved);
    const expected = JSON.parse(
      fs.readFileSync(path.join(custody, `${variant}.expected.json`), "utf8"),
    );
    assert.equal(observedGolden(expected, kind), source.generated);
  }
});

test("the legacy explicit.invalid label has a separately qualified public metadata edge", () => {
  const metadata = JSON.parse(
    fs.readFileSync(path.join(custody, "legacy-metadata-public-0.838.0.json"), "utf8"),
  );
  const published = packet("router14325-public838-actual", "explicit", "valid");
  assert.deepEqual(metadata.publicPacket, published);
  const previous = fs.readFileSync(path.join(custody, metadata.previous.file), "utf8");
  assert.equal(previous.split(metadata.hunk.before).length, 2);
  assert.equal(
    previous.replace(metadata.hunk.before, () => metadata.hunk.after),
    published.generated,
  );
  const expected = JSON.parse(
    fs.readFileSync(path.join(custody, "explicit.expected.json"), "utf8"),
  );
  const source = packet("router14325-actual", "explicit", "valid");
  assert.equal(observedGolden(expected, "invalid"), source.generated);
  const extraInvalid = packet("router14325-actual", "explicit", "invalid");
  assert.notEqual(extraInvalid.generated, observedGolden(expected, "invalid"));
});
