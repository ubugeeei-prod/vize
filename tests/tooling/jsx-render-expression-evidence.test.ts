import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "../..");

test("original callback references and all complete candidate traces retain exact custody", () => {
  const receipt = JSON.parse(
    fs.readFileSync(
      path.join(root, "docs/davinci/plan/jsx-render-expressions-20261203.json"),
      "utf8",
    ),
  );
  const load = (entry: { path: string; sha256: string }) => {
    const bytes = fs.readFileSync(path.join(root, entry.path));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256);
    return JSON.parse(bytes.toString("utf8"));
  };
  const before = load(receipt.before);
  const after = load(receipt.after);
  assert.equal(receipt.additionalReferencePackets.length, 2);
  for (const reference of receipt.additionalReferencePackets) {
    const frozen = load(reference);
    assert.deepEqual(frozen.versions, {
      babel: "7.29.0",
      jsx: "2.0.1",
      vue: "3.6.0-rc.10",
    });
    assert.equal(frozen.cases.length, reference.cases);
    for (const row of frozen.cases) {
      assert.equal(row.expected.length, reference.phasesPerCase);
    }
  }
  assert.deepEqual(before.installed, after.installed);
  assert.equal(before.cases.length, receipt.originalRoutes);
  assert.equal(after.cases.length, receipt.candidateRoutes);
  for (const prior of before.cases) {
    const current = after.cases.find(
      (row: typeof prior) => row.item.id === prior.item.id && row.item.mapped === prior.item.mapped,
    );
    assert.ok(current, prior.item.id);
    assert.equal(current.item.source, prior.item.source);
    assert.equal(current.reference, prior.reference);
    assert.deepEqual(current.expected, prior.expected);
    assert.ok(prior.error, "the preserved baseline exposes each original missing contract");
  }
  for (const row of after.cases) {
    assert.equal(row.error, null);
    assert.deepEqual(row.item.diagnostics, []);
    assert.equal(row.item.map !== null, row.item.mapped);
    assert.equal(row.expected.phases.length, receipt.phasesPerRoute);
    assert.equal(row.actual.completeUnmount, true);
    assert.deepEqual(row.actual, row.expected);
  }
});
