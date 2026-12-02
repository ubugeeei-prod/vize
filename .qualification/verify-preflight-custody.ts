/** Reconcile all existing untimed positive/negative controls with their retained actual native bytes. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { encoded, natural, object, sha, type CampaignPlan } from "./cache-campaign-schema.ts";
import { packet } from "./cache-campaign-packet.ts";
import {
  verifyNormalBinaries,
  verifyWitnessRetention,
  type RetainedBinary,
} from "./cache-campaign-retention.ts";
import type { CacheWitness, FileEvidence } from "./cache-campaign-cache.ts";

function record(value: unknown): Record<string, unknown> {
  object(value, "preflight proof object");
  return value;
}
function json(path: string): Record<string, unknown> {
  return record(JSON.parse(readFileSync(path, "utf8")) as unknown);
}
function regular(path: string): Buffer {
  const info = lstatSync(path);
  assert(info.isFile() && !info.isSymbolicLink());
  return readFileSync(path);
}
function images(path: string): RetainedBinary[] {
  const value: unknown = JSON.parse(regular(path).toString("utf8"));
  assert(Array.isArray(value));
  return value.map((item) => {
    object(item, "preflight normal image");
    assert(item.label === "base" || item.label === "head" || item.label === "corsa");
    assert(item.format === "ELF");
    for (const field of ["path", "mtimeNs", "blob", "sha256"])
      assert(typeof item[field] === "string");
    natural(item.bytes, "image bytes");
    natural(item.mode, "image mode");
    return {
      label: item.label,
      format: item.format,
      path: String(item.path),
      mtimeNs: String(item.mtimeNs),
      blob: String(item.blob),
      sha256: String(item.sha256),
      bytes: item.bytes,
      mode: item.mode,
    };
  });
}
function witness(value: unknown): CacheWitness {
  object(value, "native preflight witness");
  assert.equal(value.invalid, undefined);
  assert(Array.isArray(value.receipts) && Array.isArray(value.buildInfo));
  function file(input: unknown): FileEvidence & { blob: string } {
    object(input, "native cache file");
    for (const field of ["path", "sha256", "blob"]) assert(typeof input[field] === "string");
    natural(input.bytes, "native cache file bytes");
    assert(input.bytes > 0);
    assert.equal(input.retentionError, undefined);
    return {
      path: String(input.path),
      sha256: String(input.sha256),
      blob: String(input.blob),
      bytes: input.bytes,
    };
  }
  return {
    receipts: value.receipts.map((item) => {
      const image = file(item);
      object(item, "native receipt");
      assert(typeof item.key === "string" && item.key.length > 0);
      return { ...image, key: item.key };
    }),
    buildInfo: value.buildInfo.map(file),
  };
}

export function verifyPreflightCustody(evidence: string, plan: CampaignPlan) {
  const root = realpathSync(join(evidence, "preflight-native"));
  const binaries = images(join(root, "normal-binaries.json"));
  verifyNormalBinaries(root, binaries, plan.runtime.corsaSha256);
  const calls = readdirSync(join(root, "raw"), { withFileTypes: true }).map((entry) => {
    assert(entry.isDirectory() && !entry.isSymbolicLink());
    const raw = join(root, "raw", entry.name),
      receipt = json(join(raw, "invocation.json"));
    assert.equal(receipt.schema, 1);
    assert.equal(receipt.scope, "untimed-native-preflight-integrity-only");
    assert.equal(receipt.refusal, null);
    assert.equal(receipt.nativeError, null);
    assert.equal(receipt.nativeSignal, null);
    assert(receipt.nativeStatus === 0 || receipt.nativeStatus === 1);
    assert.equal(receipt.exitCode, receipt.nativeStatus);
    assert(receipt.role === "base" || receipt.role === "head");
    assert(
      receipt.lane === "check-1" ||
        receipt.lane === "check-max" ||
        receipt.lane === "check-1-advisory",
    );
    const native = binaries.find((image) => image.label === receipt.role);
    assert(native);
    const identity = {
      path: native.path,
      bytes: native.bytes,
      mtimeNs: native.mtimeNs,
      sha256: native.sha256,
    };
    assert.deepEqual(receipt.binaryBefore, identity);
    assert.deepEqual(receipt.binaryAfter, identity);
    object(receipt.actualCommand, "actual native preflight command");
    assert.equal(receipt.actualCommand.executable, native.path);
    const supervisor = record(receipt.supervisor);
    assert.equal(supervisor.executable, "/usr/bin/timeout");
    assert.equal(supervisor.scope, "dedicated-child-process-group; wrapper excluded");
    assert.equal(supervisor.productionCompatible, true);
    assert.equal(supervisor.testTimeoutOverride, false);
    assert.equal(supervisor.innerTimeoutMs, 110_000);
    assert.equal(supervisor.killAfterMs, 2_000);
    assert.equal(supervisor.observerTimeoutMs, 115_000);
    assert.equal(supervisor.observerExpired, false);
    assert.equal(supervisor.error, null);
    assert.equal(supervisor.groupCleanupError, null);
    assert.equal(supervisor.signal, null);
    assert.equal(supervisor.status, receipt.nativeStatus);
    natural(supervisor.processGroupId, "native supervisor process group");
    assert(supervisor.processGroupId > 0);
    assert(Array.isArray(receipt.actualCommand.args));
    assert.deepEqual(supervisor.args, [
      "--signal=TERM",
      "--kill-after=2s",
      "110s",
      native.path,
      ...receipt.actualCommand.args,
    ]);
    const stdout = regular(join(raw, "stdout.json")),
      stderr = regular(join(raw, "stderr.txt"));
    for (const [field, content, path] of [
      ["stdout", stdout, join(raw, "stdout.json")],
      ["stderr", stderr, join(raw, "stderr.txt")],
    ] as const) {
      const image = record(receipt[field]);
      assert.equal(image.path, path);
      assert.equal(image.bytes, content.length);
      assert.equal(image.sha256, sha(content));
    }
    assert.equal(stderr.length, 0);
    const full = packet(stdout);
    assert.deepEqual(json(join(raw, "native-transport.json")), {
      actualCommand: receipt.actualCommand,
      binaryBefore: receipt.binaryBefore,
      supervisor,
      stdout: receipt.stdout,
      stderr: receipt.stderr,
    });
    assert(full.fileCount > 0 && full.programs.length > 0);
    assert.equal(receipt.nativeStatus, full.errorCount ? 1 : 0);
    assert.deepEqual(receipt.fullPacket, {
      fileCount: full.fileCount,
      errorCount: full.errorCount,
      warningCount: full.warningCount,
      programs: full.programs.length,
    });
    const before = witness(receipt.before),
      after = witness(receipt.after);
    assert.deepEqual(before, { receipts: [], buildInfo: [] });
    assert(after.receipts.length > 0 && after.buildInfo.length > 0);
    for (const [stage, observed] of [
      ["before", before],
      ["after", after],
    ] as const) {
      const ref = record(receipt[`${stage}Manifest`]),
        path = join(raw, `witness-${stage}.json`),
        content = regular(path);
      assert.equal(ref.path, relative(root, path));
      assert.equal(ref.bytes, content.length);
      assert.equal(ref.sha256, sha(content));
      const manifest = record(JSON.parse(content.toString("utf8")) as unknown);
      assert.equal(manifest.schema, 1);
      assert.equal(manifest.root, receipt.cacheRoot);
      assert.deepEqual(manifest.witness, observed);
      verifyWitnessRetention(root, observed);
    }
    return { receipt, raw, stdout, full, matched: false };
  });
  assert.equal(calls.length, plan.preflight.cliCalls);
  const scopes = calls.map((call) => call.receipt.cacheRoot);
  assert.equal(new Set(scopes).size, 60);
  const ids = [
    "baseline-full",
    "script-invalid",
    "script-repaired",
    "templateProp-invalid",
    "templateProp-repaired",
    "templateEvent-invalid",
    "templateEvent-repaired",
    "componentProp-invalid",
    "componentProp-repaired",
    "full-corpus-invalid",
  ];
  for (const lane of plan.lanes)
    for (const role of ["base", "head"] as const) {
      const outer = join(evidence, "preflight", lane, role),
        qualification = json(join(outer, "qualification.json"));
      assert.equal(qualification.qualified, true);
      assert.equal(qualification.reason, null);
      assert.deepEqual(qualification.witnesses, {
        script: true,
        templateProp: true,
        templateEvent: true,
        componentProp: true,
        fullCorpus: true,
      });
      assert.deepEqual(readdirSync(join(outer, "raw")).sort(), [...ids].sort());
      for (const id of ids) {
        const source = json(join(outer, "raw", id, "invocation.json")),
          command = record(source.command),
          cache = record(source.cache);
        assert.equal(source.error, null);
        assert.equal(source.signal, null);
        assert.equal(source.maxRssBytes, null);
        assert.equal(cache.emptyBefore, true);
        const matching = calls.filter((call) => call.receipt.cacheRoot === cache.root);
        assert.equal(matching.length, 1);
        const call = matching[0]!;
        assert(!call.matched);
        call.matched = true;
        assert.equal(call.receipt.role, role);
        assert.equal(call.receipt.lane, lane);
        assert.equal(source.status, call.receipt.nativeStatus);
        const actual = record(call.receipt.actualCommand),
          env = record(command.env);
        const nativeEnv = Object.fromEntries(
          Object.entries(env).filter(([key]) => !key.startsWith("VIZE_PREFLIGHT_")),
        );
        assert.deepEqual(actual.args, command.args);
        assert.equal(actual.cwd, realpathSync(String(command.cwd)));
        assert.deepEqual(actual.env, nativeEnv);
        assert.equal(env.VIZE_PREFLIGHT_BINARY, actual.executable);
        assert.equal(env.VIZE_PREFLIGHT_RETENTION, root);
        assert.equal(env.VIZE_PREFLIGHT_ROLE, role);
        assert.equal(env.VIZE_PREFLIGHT_LANE, lane);
        assert.deepEqual(call.stdout, regular(join(outer, "raw", id, "stdout.txt")));
        assert.equal(regular(join(outer, "raw", id, "stderr.txt")).length, 0);
        if (id === "baseline-full") {
          assert.equal(sha(encoded(call.full)), plan.corpus.packetSha256);
          assert.deepEqual(qualification.baseline, {
            files: call.full.files,
            errorCount: call.full.errorCount,
            warningCount: call.full.warningCount,
            fileCount: call.full.fileCount,
          });
        } else if (id.endsWith("-repaired")) {
          assert.equal(call.full.errorCount, 0);
          assert.equal(call.full.warningCount, 0);
        } else assert(call.full.errorCount > 0);
      }
    }
  assert(calls.every((call) => call.matched));
  const version = json(join(root, "backend-version.json"));
  assert.equal(version.status, 0);
  assert.equal(version.signal, null);
  assert.equal(version.error, null);
  assert.equal(String(version.stdout).trim(), plan.runtime.corsaVersion);
  assert.equal(version.stderr, "");
  return {
    status: "PASS" as const,
    cliCalls: calls.length,
    backendVersionCalls: 1,
    binaryImages: binaries,
  };
}
