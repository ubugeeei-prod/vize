import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { generatedGolden } from "./support/lsp/experimental-router-generated-golden.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const custody = path.join(
  root,
  "tests/_fixtures/differential/lsp/experimental-router-params-10518",
);
const raw = fs.readFileSync(
  path.join(root, "tests/_fixtures/tooling/component-intersection-router-projections-13689.json"),
  "utf8",
);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
assert.equal(hash(raw), "7a4da70bd1e332344e1f47f179853ca287646e9d908c89ac349f7423bbb1f827");
const record = JSON.parse(raw);

void test("all five observed Router documents retain the complete old source and only the owned operand", () => {
  assert.equal(record.observedStages, 9);
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.files.length, 5);
  const sourceRecord = JSON.parse(
    fs.readFileSync(
      path.join(
        root,
        "tests/_fixtures/tooling/component-intersection-observed-projections-13689.json",
      ),
      "utf8",
    ),
  );
  const operand = sourceRecord.files.find(
    (entry: { name: string }) => entry.name === "split-script",
  ).edits[0].after;
  for (const entry of record.files) {
    const original = fs.readFileSync(path.join(custody, entry.preservedFile), "utf8");
    assert.equal(original, entry.before.wholeUtf8);
    assert.equal(hash(original), entry.before.sha256);
    assert.equal(entry.edit.after, operand);
    assert.equal(entry.edit.count, 1);
    assert.equal(entry.after.wholeUtf8.split(operand).length, 2);
    assert.equal(entry.after.wholeUtf8.replace(operand, ""), original);
    assert.equal(hash(entry.after.wholeUtf8), entry.after.sha256);
    assert.ok(!entry.after.wholeUtf8.includes("__vize_emit_instance_"));
  }
});

void test("the extracted reader authenticates the whole existing historical chain before each successor", () => {
  for (const entry of record.files) {
    const expected = JSON.parse(
      fs.readFileSync(path.join(custody, `${entry.variant}.expected.json`), "utf8"),
    );
    assert.equal(generatedGolden(custody, root, expected, entry.kind), entry.after.wholeUtf8);
    const changed = structuredClone(expected);
    changed.generated[entry.kind].sha256 = "0".repeat(64);
    assert.throws(() => generatedGolden(custody, root, changed, entry.kind));
  }
});

void test("an unobserved explicit invalid document cannot inherit another variant's qualification", () => {
  const expected = JSON.parse(
    fs.readFileSync(path.join(custody, "explicit.expected.json"), "utf8"),
  );
  assert.throws(
    () => generatedGolden(custody, root, expected, "invalid"),
    /independently observed route projection/u,
  );
});
