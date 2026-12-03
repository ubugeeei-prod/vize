import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "../..");

test("the child-value summary retains exact complete A/B and A/A measurements", () => {
  const summary = JSON.parse(
    fs.readFileSync(
      path.join(root, "docs/davinci/plan/jsx-mixed-child-values-performance-20261202.json"),
      "utf8",
    ),
  );
  const bytes = fs.readFileSync(path.join(root, summary.rawEvidence.path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), summary.rawEvidence.sha256);
  const raw = JSON.parse(bytes.toString("utf8"));
  const projection = { ...summary };
  delete projection.rawEvidence;
  assert.deepEqual(projection, {
    ...raw,
    rows: raw.rows.map((row: Record<string, unknown>) => {
      const aggregate = { ...row };
      for (const key of ["pairedRatios", "aaRatios", "abSamplesNs", "aaSamplesNs"]) {
        delete aggregate[key];
      }
      return aggregate;
    }),
  });
  assert.equal(raw.rows.length, 15);
  for (const row of raw.rows) {
    assert.equal(row.abSamplesNs.length, raw.abPairs);
    assert.equal(row.aaSamplesNs.length, raw.aaPairs);
    for (const round of row.abSamplesNs) {
      assert.equal(round.base.length, raw.samplesPerPairSide);
      assert.equal(round.head.length, raw.samplesPerPairSide);
    }
  }
});
