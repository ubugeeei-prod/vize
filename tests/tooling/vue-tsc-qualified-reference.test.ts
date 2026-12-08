import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import {
  assertQualifiedObservation,
  assertQualifiedProviders,
} from "../_helpers/vue-tsc-qualified-reference.ts";

const fixture = new URL("../_fixtures/vue-tsc/checkjs-template-ref-3.3.14/", import.meta.url);
const read = (file: string) => JSON.parse(fs.readFileSync(new URL(file, fixture), "utf8"));
const profile = read("profile.json");
const rows = read("oracle-observations.json.txt").slice(1);
const clone = <T>(value: T): T => structuredClone(value);
const output = (row: (typeof rows)[number]) => ({
  status: row.status,
  stdout: Buffer.from(row.stdoutBase64, "base64").toString(),
  stderr: Buffer.from(row.stderrBase64, "base64").toString(),
});

void test("the complete qualified upstream packet retains exactly three original-baseline differences", () => {
  assert.equal(
    createHash("sha256")
      .update(fs.readFileSync(new URL("profile.json", fixture)))
      .digest("hex"),
    "1a5e23c31615b11f93fc0c2fd926ff691653424eda2c0d6080782b29b84069ef",
  );
  assert.equal(profile.sourceProduct, "463bb1ce6fa9ba3354a14314bfbb88d2404db05c");
  assert.equal(profile.diagnosticSource, "802eebd8e0420f0e44506ff09a301cad5c91def6");
  assert.equal(rows.length, 10);
  const changed: string[] = [];
  for (const row of rows) {
    assertQualifiedObservation(row.id, row.inputs, output(row), row.expectedOriginalTestValue);
    // Reproduce the existing tests' comparison solely to classify their RED
    // baseline. Acceptance above compares unfiltered stdout/stderr bytes.
    const lines = (text: string) => text.trimEnd().split("\n").filter(Boolean).sort();
    const original = row.expectedOriginalTestValue;
    const expected = typeof original === "string" ? lines(original) : original;
    if (JSON.stringify(lines(output(row).stdout)) !== JSON.stringify(expected))
      changed.push(row.id);
  }
  assert.deepEqual(changed, profile.changedScenarioIds);
  assert.equal(rows.length - changed.length, 7);
  assertQualifiedProviders(clone(profile.providers));
});

void test("each changed provider identity or loaded source byte refuses the reference", () => {
  for (const change of [
    (providers: typeof profile.providers) => {
      providers[0].version += "-changed";
    },
    (providers: typeof profile.providers) => {
      providers[1].packageSha256 = "0".repeat(64);
    },
    (providers: typeof profile.providers) => {
      providers[2].files[0].sha256 = "0".repeat(64);
    },
    (providers: typeof profile.providers) => {
      providers.pop();
    },
  ]) {
    const providers = clone(profile.providers);
    change(providers);
    assert.throws(() => assertQualifiedProviders(providers), /provider changed/);
  }
});

void test("changed input, original expectation, status, stdout or stderr cannot be accepted", () => {
  const row = rows.find(
    (item: (typeof rows)[number]) => item.id === "templateRef: plain { value } constant",
  );
  assert(row);
  const result = output(row);
  const check = (inputs = row.inputs, actual = result, original = row.expectedOriginalTestValue) =>
    assertQualifiedObservation(row.id, inputs, actual, original);
  const inputs = clone(row.inputs);
  inputs[0].bytesBase64 += "AA==";
  assert.throws(() => check(inputs), /inputs/);
  assert.throws(() => check(row.inputs, { ...result, status: 1 }), /exit status/);
  assert.throws(
    () => check(row.inputs, { ...result, stdout: result.stdout + "extra diagnostic\n" }),
    /raw stdout/,
  );
  assert.throws(() => check(row.inputs, { ...result, stderr: "extra warning\n" }), /raw stderr/);
  assert.throws(() => check(row.inputs, result, []), /original baseline/);
  assert.throws(() => assertQualifiedObservation("unregistered", [], result, []), /unqualified/);
});

void test("all sixteen real product observations retain the original complete authored expectations", () => {
  const product = read("product-observations.json.txt");
  assert.equal(product.length, 16);
  for (const row of product) {
    assert.deepEqual(row.actualOriginalProductValue, row.expectedOriginalProductValue, row.id);
    assert.equal(row.matchesOriginalProductValue, true, row.id);
    assert.equal(
      createHash("sha256").update(Buffer.from(row.stdoutBase64, "base64")).digest("hex"),
      row.stdoutSha256,
      row.id,
    );
  }
});
