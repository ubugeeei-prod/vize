/** Independent replay of retained snapshots/raw packets before packaging or a custody gate. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import {
  encoded,
  natural,
  object,
  sha,
  strings,
  type CampaignPlan,
} from "./cache-campaign-schema.ts";
import { stableReceipts, type CacheWitness, type FileEvidence } from "./cache-campaign-cache.ts";
import { parseGnuTime } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import {
  verifyNormalBinaries,
  verifyWitnessRetention,
  type ManifestReference,
  type RetainedBinary,
} from "./cache-campaign-retention.ts";
import { packet } from "./cache-campaign-packet.ts";
import { authenticateAdvisorySummary } from "./cache-campaign-advisory.ts";
import { summarize } from "./cache-campaign-summary.ts";
import type { Observation } from "./cache-campaign-invocation.ts";
import { validateCampaignContext } from "./cache-campaign-custody.ts";
import { verifyGuardianCustody } from "./verify-guardian-custody.ts";

function owned(root: string, path: string): string {
  assert(
    !isAbsolute(path) && path.split(/[\\/]/u).every((part) => part !== ".."),
    "archive path escaped its owner",
  );
  return join(root, path);
}
function fileRecord(value: unknown): FileEvidence {
  object(value, "witness file record missing");
  assert(typeof value.path === "string");
  natural(value.bytes, "invalid witness bytes");
  assert(typeof value.sha256 === "string" && typeof value.blob === "string");
  const record: FileEvidence = {
    path: value.path,
    bytes: value.bytes,
    sha256: value.sha256,
    blob: value.blob,
  };
  if (value.retentionError !== undefined) {
    assert(typeof value.retentionError === "string");
    record.retentionError = value.retentionError;
  }
  return record;
}
function witness(value: unknown): CacheWitness {
  object(value, "retained witness missing");
  assert(Array.isArray(value.receipts) && Array.isArray(value.buildInfo));
  const receipts = value.receipts.map((entry: unknown) => {
    object(entry, "receipt missing");
    assert(typeof entry.key === "string");
    return { ...fileRecord(entry), key: entry.key };
  });
  const result: CacheWitness = { receipts, buildInfo: value.buildInfo.map(fileRecord) };
  if (value.invalid !== undefined) {
    strings(value.invalid, "invalid witness refusal list");
    result.invalid = value.invalid;
  }
  return result;
}
function manifestRef(value: unknown): ManifestReference {
  object(value, "witness manifest reference missing");
  assert(typeof value.path === "string" && typeof value.sha256 === "string");
  natural(value.bytes, "invalid witness manifest length");
  return { path: value.path, bytes: value.bytes, sha256: value.sha256 };
}
function readManifest(
  root: string,
  reference: ManifestReference,
  expectedRoot?: string,
): CacheWitness {
  const path = owned(root, reference.path),
    info = lstatSync(path);
  assert(info.isFile() && !info.isSymbolicLink());
  assert.equal(
    realpathSync(path),
    join(realpathSync(root), reference.path),
    "manifest escaped through a symlink",
  );
  const bytes = readFileSync(path);
  assert.equal(bytes.byteLength, reference.bytes, "witness manifest length changed");
  assert.equal(sha(bytes), reference.sha256, "witness manifest bytes changed");
  const value: unknown = JSON.parse(bytes.toString("utf8"));
  object(value, "witness manifest missing");
  assert.equal(value.schema, 1);
  assert(typeof value.root === "string");
  if (expectedRoot !== undefined)
    assert.equal(value.root, expectedRoot, "witness cache-root binding differs");
  const result = witness(value.witness);
  verifyWitnessRetention(root, result);
  return result;
}
export function archiveFileList(root: string): string[] {
  const files: string[] = [],
    excluded = new Set(["cache", "preflight-cache", "same-bytes-copy", "node_modules"]);
  const walk = (directory: string, prefix: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      if (entry.isSymbolicLink()) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!excluded.has(entry.name)) walk(join(directory, entry.name), relative);
      } else if (entry.isFile()) files.push(relative);
    }
  };
  walk(root, "");
  return files;
}

export interface RetentionAudit {
  status: "PASS" | "HOLD";
  manifests: number;
  rawCalls: number;
  errors: string[];
}
export function auditRetainedCampaign(root: string, plan: CampaignPlan): RetentionAudit {
  root = resolve(root);
  const errors: string[] = [];
  const attempt = (label: string, run: () => void): void => {
    try {
      run();
    } catch (error: unknown) {
      errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const files = archiveFileList(root);
  const manifests = files.filter((file) => /(?:^|\/)witness-(?:before|after)\.json$/u.test(file));
  for (const path of manifests)
    attempt(path, () => {
      const data = readFileSync(owned(root, path));
      readManifest(root, { path, bytes: data.byteLength, sha256: sha(data) });
    });
  let rows: Observation[] = [];
  let images: RetainedBinary[] = [];
  attempt("plan", () => {
    const actual: unknown = JSON.parse(readFileSync(join(root, "plan.json"), "utf8"));
    assert.deepEqual(encoded(actual), encoded(plan));
  });
  attempt("normal binaries", () => {
    const value: unknown = JSON.parse(readFileSync(join(root, "normal-binaries.json"), "utf8"));
    assert(Array.isArray(value));
    images = value.map((entry: unknown): RetainedBinary => {
      object(entry, "normal binary record missing");
      assert(entry.label === "base" || entry.label === "head" || entry.label === "corsa");
      assert(entry.format === "ELF" || entry.format === "test-loader" || entry.format === "other");
      assert(
        typeof entry.path === "string" &&
          typeof entry.mtimeNs === "string" &&
          typeof entry.blob === "string" &&
          typeof entry.sha256 === "string",
      );
      natural(entry.bytes, "normal image length");
      natural(entry.mode, "normal image mode");
      return {
        label: entry.label,
        format: entry.format,
        path: entry.path,
        mtimeNs: entry.mtimeNs,
        blob: entry.blob,
        sha256: entry.sha256,
        bytes: entry.bytes,
        mode: entry.mode,
      };
    });
    verifyNormalBinaries(root, images, plan.runtime.corsaSha256);
  });
  attempt("raw calls", () => {
    const value: unknown = JSON.parse(readFileSync(join(root, "raw.json"), "utf8"));
    assert(Array.isArray(value));
    rows = value.map((entry: unknown): Observation => {
      object(entry, "raw invocation missing");
      assert(entry.kind === "primary" || entry.kind === "format-authentication");
      assert(
        entry.lane === "check-1" || entry.lane === "check-max" || entry.lane === "check-1-advisory",
      );
      assert(entry.mode === "fresh" || entry.mode === "primed" || entry.mode === "probe");
      assert(
        entry.case === "candidate" ||
          entry.case === "base-control" ||
          entry.case === "head-control",
      );
      assert(entry.side === 0 || entry.side === 1);
      assert(entry.role === "base" || entry.role === "head");
      assert(
        entry.phase === "prime" ||
          entry.phase === "timing" ||
          entry.phase === "rss" ||
          entry.phase === "probe",
      );
      natural(entry.index, "raw index");
      natural(entry.elapsedNs, "raw latency");
      assert(entry.elapsedNs > 0);
      for (const key of [
        "rawDir",
        "stdoutFile",
        "cwdPhysical",
        "cacheRoot",
        "stdoutSha256",
        "stderrSha256",
        "nativeOutcomePath",
        "processCapturePath",
        "guardianResultPath",
        "guardianLauncherPath",
      ])
        assert(typeof entry[key] === "string");
      strings(entry.command, "raw command");
      strings(entry.supervisor, "raw supervisor");
      object(entry.environment, "raw environment");
      assert(Object.values(entry.environment).every((value) => typeof value === "string"));
      assert.equal(entry.error, null);
      assert.equal(entry.signal, null);
      assert.equal(entry.cacheWitnessError, null);
      assert.equal(entry.exitCode, plan.corpus.errorCount ? 1 : 0);
      const before = witness(entry.before),
        after = witness(entry.after),
        beforeManifest = manifestRef(entry.beforeManifest),
        afterManifest = manifestRef(entry.afterManifest);
      assert.deepEqual(readManifest(root, beforeManifest, String(entry.cacheRoot)), before);
      assert.deepEqual(readManifest(root, afterManifest, String(entry.cacheRoot)), after);
      assert(
        after.receipts.length > 0 && after.buildInfo.length > 0,
        "actual CLI cache evidence missing",
      );
      if (entry.kind === "primary" && entry.mode === "fresh")
        assert.deepEqual(before, { receipts: [], buildInfo: [] });
      if (
        entry.mode === "primed" &&
        (entry.phase === "timing" ||
          entry.phase === "rss" ||
          (entry.phase === "prime" && entry.index > 0))
      )
        stableReceipts(before, after);
      const label = `${entry.lane}-${entry.mode}-${entry.case}-${entry.phase}-${String(entry.index).padStart(2, "0")}-${entry.side}${entry.kind === "primary" ? "" : "-format-authentication"}`;
      assert.equal(basename(String(entry.rawDir)), label);
      const json = entry.kind === "format-authentication" || entry.lane !== "check-1-advisory";
      const row = {
        ...entry,
        before,
        after,
        beforeManifest,
        afterManifest,
      } as unknown as Observation;
      const rss = row.kind === "primary" && row.phase === "rss";
      verifyGuardianCustody(root, {
        rawDir: row.rawDir,
        phase: label,
        payloadKind: "original-cli",
        command: row.command,
        supervisor: row.supervisor,
        cwd: row.cwdPhysical,
        environment: row.environment,
        stdoutFile: row.stdoutFile,
        stderrFile: join(row.rawDir, "stderr.txt"),
        rssFile: rss ? join(row.rawDir, "gnu-time.txt") : null,
        stdoutSha256: row.stdoutSha256,
        stderrSha256: row.stderrSha256,
        status: row.exitCode,
        signal: row.signal,
        error: row.error,
        elapsedNs: row.elapsedNs,
        ...(rss ? { maxRssBytes: row.maxRssBytes } : {}),
        nativeOutcomePath: String(entry.nativeOutcomePath),
        processCapturePath: String(entry.processCapturePath),
        guardianResultPath: String(entry.guardianResultPath),
        guardianLauncherPath: String(entry.guardianLauncherPath),
      });
      const stdout = readFileSync(join(root, "raw", label, json ? "stdout.json" : "stdout.txt"));
      const stderr = readFileSync(join(root, "raw", label, "stderr.txt"));
      assert.equal(sha(stdout), entry.stdoutSha256);
      assert.equal(sha(stderr), entry.stderrSha256);
      assert.equal(stderr.byteLength, 0);
      if (json) {
        const full = packet(stdout);
        assert.equal(sha(encoded(full)), plan.corpus.packetSha256);
        assert.equal(full.fileCount, plan.corpus.fileCount);
        assert.equal(full.errorCount, plan.corpus.errorCount);
        assert.equal(full.warningCount, plan.corpus.warningCount);
      } else assert.equal(authenticateAdvisorySummary(stdout, plan.corpus), entry.defaultSummary);
      if (entry.kind === "primary" && entry.phase === "rss") {
        const gnu = readFileSync(join(root, "raw", label, "gnu-time.txt"), "utf8");
        assert.equal(gnu.split("Maximum resident set size (kbytes):").length, 2);
        const rss = parseGnuTime(gnu);
        assert(rss !== null && rss > 0);
        assert.equal(rss, entry.maxRssBytes);
        assert.equal(entry.supervisor[0], "/usr/bin/time", "RSS supervisor scope changed");
      }
      // Every runtime-relevant field has been checked above; optional authentication fields are checked by summarize.
      return row;
    });
    const perLane =
      plan.modes.length * 3 * 2 * (plan.primeRunsPerSide + plan.pairs + plan.rssPairs);
    assert.equal(
      rows.filter((row) => row.kind === "primary").length,
      plan.lanes.length * perLane + 4,
    );
    assert.equal(
      rows.filter((row) => row.kind === "format-authentication").length,
      plan.lanes.includes("check-1-advisory") ? perLane : 0,
    );
    assert.equal(manifests.length, rows.length * 2, "every before/after manifest must be retained");
    const relocation: unknown = JSON.parse(
      readFileSync(join(root, "receipt-switch-probe.json"), "utf8"),
    );
    validateCampaignContext(plan, rows, images, relocation);
    const actual: unknown = JSON.parse(readFileSync(join(root, "summary.json"), "utf8"));
    object(actual, "summary missing");
    assert.deepEqual(actual.results, summarize(plan, rows));
  });
  if (manifests.length === 0) errors.push("no actual witness byte manifests were retained");
  return {
    status: errors.length ? "HOLD" : "PASS",
    manifests: manifests.length,
    rawCalls: rows.length,
    errors,
  };
}

export function archiveEvidence(root: string, destination: string): void {
  const files = archiveFileList(root);
  assert(files.length > 0, "partial evidence must exist after refusal");
  const list = join(root, ".archive-files-list");
  writeFileSync(list, `${files.join("\0")}\0`, { flag: "wx" });
  try {
    const result = spawnSync(
      "tar",
      [
        "-czf",
        resolve(destination),
        "--null",
        "--verbatim-files-from",
        "-C",
        resolve(root),
        "-T",
        resolve(list),
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(list);
  }
}
