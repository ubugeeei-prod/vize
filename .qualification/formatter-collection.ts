/** One registered role session. No adaptation, trimming or hidden repetitions. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { formatterPacket } from "./formatter-packet.ts";
import { runFormatterInvocation } from "./formatter-invocation.ts";
import { formatterCorpusInventory } from "./formatter-inputs.ts";
import type { Observation, Slot } from "./stats-family16/statistics.ts";

export type RoleContext = {
  inputOwner: string;
  binary: string;
  binarySha256: string;
  cwd: string;
  corpusSha256: string;
  files: readonly string[];
  changed: readonly string[];
  env: NodeJS.ProcessEnv;
  cpuList: string;
  repetitions: number;
  out: string;
  collectionDeadlineMs: number;
};

export function collectRole(slot: Slot, context: RoleContext): Observation {
  assert(
    Number.isSafeInteger(context.repetitions) &&
      context.repetitions >= 1 &&
      context.repetitions <= 128,
  );
  assert.match(context.cpuList, /^\d+(?:,\d+)*$/u);
  assert.equal(sha256(context.binary), context.binarySha256);
  assert.equal(
    formatterCorpusInventory(context.cwd, context.inputOwner).sha256,
    context.corpusSha256,
  );
  const receipts: unknown[] = [];
  const durations: number[] = [];
  const statuses: number[] = [];
  const invoke = (phase: string, memory: boolean) => {
    assert(
      performance.now() < context.collectionDeadlineMs,
      "fixed collection deadline; preserve incomplete cohort as HOLD",
    );
    const rawDir = join(context.out, phase);
    const run = runFormatterInvocation({
      executable: "/usr/bin/taskset",
      args: ["--cpu-list", context.cpuList, context.binary, "fmt", "*.vue", "--check"],
      cwd: context.cwd,
      env: context.env,
      rawDir,
      timeoutMs: 120000,
      deadlineMs: context.collectionDeadlineMs,
      memory,
    });
    const stdout = readFileSync(join(rawDir, "stdout.bin"));
    const stderr = readFileSync(join(rawDir, "stderr.bin"));
    const packet = formatterPacket({
      stdout,
      stderr,
      status: run.receipt.status,
      signal: run.receipt.signal,
      error: run.receipt.error,
      files: context.files,
      changed: context.changed,
      mode: "check",
      ordered: slot.lane === "1t",
    });
    assert.equal(run.receipt.cache.emptyBefore, true);
    receipts.push({
      phase,
      receipt: run.receipt,
      stdout: { bytes: stdout.length, sha256: sha256(join(rawDir, "stdout.bin")) },
      stderr: { bytes: stderr.length, sha256: sha256(join(rawDir, "stderr.bin")) },
      packet,
    });
    return run.receipt;
  };
  for (let repetition = 0; repetition < context.repetitions; repetition++) {
    const receipt = invoke(`latency-${repetition}`, false);
    assert(receipt.wallMs !== null && receipt.wallMs > 0 && Number.isFinite(receipt.wallMs));
    assert.equal(receipt.status, 1);
    durations.push(receipt.wallMs);
    statuses.push(receipt.status);
  }
  const rss = invoke("rss", true);
  assert(rss.maxRssBytes !== null && Number.isSafeInteger(rss.maxRssBytes) && rss.maxRssBytes > 0);
  assert.equal(rss.status, 1);
  const after = formatterCorpusInventory(context.cwd, context.inputOwner);
  assert.equal(after.sha256, context.corpusSha256, "complete role session changed frozen inputs");
  assert.equal(sha256(context.binary), context.binarySha256);
  const evidence = join(context.out, "role-evidence.json");
  writeJson(evidence, {
    slot,
    normalBinary: { path: context.binary, sha256: context.binarySha256 },
    immutableCorpusSha256Before: context.corpusSha256,
    immutableCorpusSha256After: after.sha256,
    requestedCpuList: context.cpuList,
    fileDiscoveryContract:
      "normal CLI sorts/deduplicates selected paths before Rayon; 1T stream is ordered",
    rssScope:
      "GNU time process/waited-descendant maximum; separate fresh CLI invocation after latency session",
    receipts,
  });
  return {
    ...slot,
    latencyDurationsMs: durations,
    latencyExitCodes: statuses,
    peakRssBytes: rss.maxRssBytes,
    rssExitCode: rss.status,
    complete: true,
    evidenceSha256: sha256(evidence),
  };
}
