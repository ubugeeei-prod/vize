import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import {
  closedSetupReference,
  historicalSetupCode,
} from "./support/script-setup-default-expose.ts";

const root = new URL(
  "../_fixtures/differential/compiler/jsx-classic-map-scope-control-12477/",
  import.meta.url,
);
const read = (name: string) => fs.readFileSync(new URL(name, root));
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("classic map SFC control retains its historical packet and approved exposure successor", () => {
  const receiptBytes = read("reference.json");
  assert.equal(
    hash(receiptBytes),
    "2b0cb4da1298f2d95ce2025299e2df0fba5fb23ab71420daf5ea089c28105c2f",
  );
  const receipt = JSON.parse(receiptBytes.toString("utf8"));
  assert.equal(receipt.candidateRustOrNativeExecuted, false);
  assert.equal(receipt.wholeProductNativeParity, false);
  assert.equal(receipt.origin.publicationIntegrityAuthenticated, false);
  assert.equal(receipt.origin.sourceRevision, null);
  assert.equal(receipt.referenceRecipe.appliesOnlyToHistoricalReference, true);
  assert.equal(receipt.referenceRecipe.candidateOutputRewritten, false);
  assert.equal(hash(read("Layout.vue.txt")), receipt.input.sha256);
  for (const [name, artifact] of Object.entries(receipt.artifacts) as [
    string,
    { bytes: number; sha256: string },
  ][]) {
    const bytes = read(name);
    assert.equal(bytes.length, artifact.bytes);
    assert.equal(hash(bytes), artifact.sha256);
  }
  const raw = JSON.parse(read("historical-observer.raw.json").toString("utf8"));
  assert.deepEqual(Object.keys(raw.packet), raw.ownKeys);
  assert.deepEqual(raw.packet.errors, []);
  assert.deepEqual(raw.packet.warnings, []);
  const before = read("module.before-10891.expected.txt").toString("utf8");
  const expected = read("module.expected.txt").toString("utf8");
  const source = read("Layout.vue.txt").toString("utf8");
  assert.equal(raw.packet.code, before);
  assert.equal(closedSetupReference({ code: before }, source).code, expected);
  assert.equal(historicalSetupCode(expected, source), before);
  assert.deepEqual(
    receipt.calibration.map((row: any) => [
      row.id,
      row.rawEqualsPinned,
      row.approvedReferenceSuccessorEqualsPinned,
    ]),
    [
      ["jsx-class-template-control-11516", false, true],
      ["jsx-vdom-template-control-6890", false, true],
    ],
  );
  assert.deepEqual(
    receipt.unrelatedHistoricalProducerLimitations.map((row: any) => [row.id, row.equal]),
    [
      ["escaped-for-bindings-10714", false],
      ["ssr-v-for-erasure-mode-11815", true],
      ["table-authored-rows", false],
    ],
  );
});
