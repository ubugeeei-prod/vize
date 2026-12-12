import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
} from "../../tools/support/compat/v1/five-case-receipts.ts";
import { admitV1Qualification } from "../../tools/support/compat/v1/qualification-admission.ts";
import {
  candidate,
  completeBundle,
  hash,
  matrix,
  runIdentity,
} from "./support/v1-exact-candidate-receipts.ts";
import { completeFiveCaseBundle } from "./support/v1-five-case-receipts.ts";

const identity = { candidate, run: runIdentity.run, runAttempt: runIdentity.runAttempt };

void test("empty receipts retain every missing case and host instead of granting readiness", () => {
  const result = admitV1Qualification(matrix, identity, [], []);
  assert.equal(result.releaseReady, false);
  assert.equal(result.counts.admittedCaseSelectors, 0);
  assert.equal(result.counts.missingCaseSelectors, matrix.caseSelectors.length);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.deepEqual(result.knownGaps, matrix.knownGaps);
});

void test("complete host receipts cannot hide missing five-case packets", () => {
  const result = admitV1Qualification(matrix, identity, [], [completeBundle()]);
  assert.equal(result.counts.completeRequiredRows, matrix.requiredRows.length);
  assert.equal(result.counts.admittedCaseSelectors, 0);
  assert.equal(result.releaseReady, false);
  assert.equal(result.knownGaps.find(({ id }) => id === "case-packet-join")?.state, "blocking");
});

void test("complete five-case packets cannot hide missing host receipts", () => {
  const result = admitV1Qualification(matrix, identity, [completeFiveCaseBundle()], []);
  assert.equal(result.counts.admittedCaseSelectors, matrix.caseSelectors.length);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.releaseReady, false);
  assert.equal(result.knownGaps.find(({ id }) => id === "host-runtime-join")?.state, "blocking");
});

void test("joining both complete families still retains every other declared blocker", () => {
  const result = admitV1Qualification(
    matrix,
    identity,
    [completeFiveCaseBundle()],
    [completeBundle()],
  );
  assert.equal(result.counts.admittedCaseSelectors, matrix.caseSelectors.length);
  assert.equal(result.counts.completeRequiredRows, matrix.requiredRows.length);
  assert.equal(result.releaseReady, false);
  const other = ({ id }: { id: string }) => !["case-packet-join", "host-runtime-join"].includes(id);
  assert.deepEqual(result.knownGaps.filter(other), matrix.knownGaps.filter(other));
  assert.equal(result.counts.blockingGaps, matrix.knownGaps.filter(other).length);
});

void test("readiness requires both receipt families and resolution of all remaining blockers", () => {
  const registryWithOtherGapsResolved = {
    ...matrix,
    knownGaps: matrix.knownGaps.map((gap) =>
      ["case-packet-join", "host-runtime-join"].includes(gap.id)
        ? gap
        : { ...gap, state: "complete" },
    ),
  };
  const result = admitV1Qualification(
    registryWithOtherGapsResolved,
    identity,
    [completeFiveCaseBundle()],
    [completeBundle()],
  );
  assert.equal(result.releaseReady, true);
  assert.equal(result.counts.blockingGaps, 0);
  assert.equal(
    admitV1Qualification(registryWithOtherGapsResolved, identity, [], [completeBundle()])
      .releaseReady,
    false,
  );
});

void test("foreign case source, run, attempt and mode are rejected even with complete host data", () => {
  for (const [value, mode, error] of [
    [{ ...identity, candidate: "2".repeat(40) }, "release", /source SHA/u],
    [{ ...identity, run: identity.run + 1 }, "release", /candidate run/u],
    [{ ...identity, runAttempt: identity.runAttempt + 1 }, "release", /candidate attempt/u],
    [identity, "pr", /mode/u],
  ] as const) {
    assert.throws(
      () =>
        admitV1Qualification(
          matrix,
          identity,
          [completeFiveCaseBundle(value, mode)],
          [completeBundle()],
        ),
      error,
    );
  }
});

void test("changed packets and duplicate host receipts cannot be resealed into readiness", () => {
  const original = completeFiveCaseBundle();
  const { receiptSha256: _receiptHash, ...first } = original.receipts[0]!;
  const changed = sealV1FiveCaseReceipt({
    ...first,
    candidatePacket: { ...first.candidatePacket, editsSha256: hash("changed edit") },
  });
  const { bundleSha256: _bundleHash, ...body } = original;
  const forged = sealV1FiveCaseReceiptBundle({
    ...body,
    receipts: [changed, ...body.receipts.slice(1)],
  });
  assert.throws(
    () => admitV1Qualification(matrix, identity, [forged], [completeBundle()]),
    /passed receipt changes behavior/u,
  );
  const hosts = completeBundle();
  assert.throws(
    () => admitV1Qualification(matrix, identity, [original], [hosts, hosts]),
    /duplicate receipt ID/u,
  );
});

void test("the CLI preserves missing evidence before the final gate fails", () => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "vize-v1-joint-admission-"));
  try {
    const output = path.join(temporary, "manifest.json");
    const args = [
      path.resolve(
        import.meta.dirname,
        "../../tools/commands/release/v1-qualification-admission.ts",
      ),
      "--candidate",
      candidate,
      "--run",
      String(identity.run),
      "--run-attempt",
      String(identity.runAttempt),
      "--five-case-bundles",
      path.join(temporary, "five"),
      "--host-bundles",
      path.join(temporary, "hosts"),
      "--output",
      output,
    ];
    for (const enforce of [false, true]) {
      const result = spawnSync(
        process.execPath,
        [...args, ...(enforce ? ["--enforce-complete"] : [])],
        {
          encoding: "utf8",
        },
      );
      assert.equal(result.status === 0, !enforce, result.stderr);
      const manifest = JSON.parse(readFileSync(output, "utf8"));
      assert.equal(manifest.releaseReady, false);
      assert.equal(manifest.counts.completeRequiredRows, 0);
      assert.equal(manifest.counts.admittedCaseSelectors, 0);
      if (enforce) assert.match(result.stderr, /v1 qualification incomplete/u);
    }
    mkdirSync(path.join(temporary, "five"));
    mkdirSync(path.join(temporary, "hosts"));
    writeFileSync(path.join(temporary, "five/lane.json"), JSON.stringify(completeFiveCaseBundle()));
    writeFileSync(path.join(temporary, "hosts/lane.json"), JSON.stringify(completeBundle()));
    const blocked = spawnSync(process.execPath, [...args, "--enforce-complete"], {
      encoding: "utf8",
    });
    assert.notEqual(blocked.status, 0, "unrelated readiness blockers remain enforced");
    const manifest = JSON.parse(readFileSync(output, "utf8"));
    assert.equal(manifest.counts.completeRequiredRows, matrix.requiredRows.length);
    assert.equal(manifest.counts.admittedCaseSelectors, matrix.caseSelectors.length);
    assert.equal(manifest.releaseReady, false);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
