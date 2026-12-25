import assert from "node:assert/strict";

import { summarizeEdits } from "../../../benchmarks/scripts/content-mapper-pair-edits.ts";
import {
  balancedOrders,
  PAIR_ORDER_SEED,
  type Cell,
} from "../../../benchmarks/scripts/content-mapper-pair-report.ts";

type EditEvidence = {
  runs: number;
  binaries: Record<"base" | "head", string>;
  results: {
    sfcs: number;
    sessions: Parameters<typeof summarizeEdits>[0];
    summary: ReturnType<typeof summarizeEdits>;
  }[];
};

const digest = /^[0-9a-f]{64}$/u;
const scales = [1000, 5000, 20000];

/** Validate the measurements behind the binding. This does not grant a budget pass. */
export function verifyMapperPerformance(pair: Cell[], edits: EditEvidence) {
  const { runs, binaries, results } = edits;
  assert.ok(
    Number.isSafeInteger(runs) && runs >= 3 && runs <= 99,
    "insufficient balanced replicates",
  );
  assert.match(binaries.base, digest);
  assert.match(binaries.head, digest);
  assert.deepEqual(
    pair.map((row) => row.sfcs),
    scales,
    "burst scales",
  );
  assert.deepEqual(
    results.map((row) => row.sfcs),
    scales,
    "edit scales",
  );
  const order = Array.from({ length: runs }, (_, index) =>
    balancedOrders(["base", "head"], index),
  ).flat(2);
  for (const cell of pair) {
    assert.equal(cell.label, "linux-ext4");
    assert.equal(cell.failure, undefined);
    assert.equal(cell.outputsIdentical, true, "burst or serial packet drift");
    assert.equal(cell.replicates, runs);
    assert.equal(cell.orderSeed, PAIR_ORDER_SEED);
    assert.equal(cell.ordersPerReplicate, 2);
    assert.equal(cell.burstSamplesPerBuild, 2 * runs);
    assert.equal(cell.serialFiles, 300);
    assert.deepEqual(
      cell.builds.map((build) => build.id),
      ["base", "head"],
    );
    for (const build of cell.builds) {
      assert.ok(!build.reference);
      assert.equal(build.serialSessions, 2 * runs);
      assert.equal(build.serialRawSamples, 2 * runs * cell.serialFiles);
      assert.equal(build.outputBytes, cell.builds[0]!.outputBytes);
      for (const value of [
        build.outputBytes,
        build.burstPeakMiB,
        build.burstWallMs,
        build.serialP95Ms,
      ]) {
        assert.ok(
          value !== undefined && Number.isFinite(value) && value > 0,
          "missing burst or serial measurement",
        );
      }
    }
  }
  for (const { summary, sessions } of results) {
    assert.deepEqual(
      sessions.map((s) => s.build),
      order,
      "edit session order",
    );
    for (const session of sessions) {
      assert.match(session.sha256, digest);
      assert.ok(
        Number.isSafeInteger(session.peakRssKiB) && Number(session.peakRssKiB) > 0,
        "missing session peak RSS",
      );
      assert.equal(session.samples.length, 102);
    }
    assert.deepEqual(
      summary,
      summarizeEdits(sessions, runs),
      "edit summary disagrees with raw samples",
    );
  }
}
