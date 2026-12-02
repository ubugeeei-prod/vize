import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { summarizeNativeAcceptance } from "../differential/acceptance-rates.mjs";
import {
  readBundles,
  writeBundleEntry,
  type BundleEntry,
  type Tier,
} from "../differential/bundle.ts";
import {
  loadDeletionSnapshot,
  verifyDeletionSourceRun,
  writeDeletionCheckpoint,
} from "../differential/deletion-evidence.ts";
import { loadProductManifest } from "../differential/harness.mjs";
import {
  jsonArray,
  jsonRecord,
  readUnknownJson,
  sourceRunFromUnknown,
  type EvidencePair,
  type LegacyCheckpoint,
  type LoadedDeletionSnapshot,
} from "../differential/deletion-evidence-schema.ts";

const sourceRevision = "a".repeat(40);
const sourceRun = {
  id: 123,
  run_attempt: 2,
  head_sha: sourceRevision,
  status: "completed",
  conclusion: "failure",
  path: ".github/workflows/real-project-matrix.yml",
  event: "schedule",
  created_at: "2026-12-02T00:00:00Z",
};
const policyBytes = fs.readFileSync(
  new URL("../../docs/davinci/plan/deletion-readiness-policy.json", import.meta.url),
);
const registryBytes = fs.readFileSync(
  new URL("../_fixtures/vue-ecosystem-fixtures.json", import.meta.url),
);

function withRoot(run: (root: string) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-deletion-checkpoint-"));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function fixtureEntries(root: string, tier: Tier = "T2"): BundleEntry[] {
  for (const [pack, target] of [
    ["dom-api", "dom"],
    ["ssr-api", "ssr"],
  ]) {
    const manifestPath = path.join(root, `${pack}.json`);
    const id = `compiler/${pack}/one`;
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        schema: "vize.differential.manifest",
        version: 1,
        product: "compiler",
        baseRevision: sourceRevision,
        cases: [
          {
            id,
            state: "active",
            targets: [target],
            ...(tier === "T2" ? { projectId: "project-one" } : {}),
            dialectCoverage: {
              state: "verified",
              registryRef: null,
              evidence: [{ kind: "execution", dialects: ["vue3-sfc"] }],
            },
          },
        ],
      }),
    );
    const loaded = loadProductManifest(manifestPath, "compiler");
    const report = {
      schema: "vize.differential.result",
      version: 1,
      product: "compiler",
      manifestSha256: loaded.manifestSha256,
      sourceRevision,
      rows: [
        {
          id,
          target,
          legacy: { state: "completed" },
          native: { state: "unsupported" },
          comparison: { state: "not-compared" },
        },
      ],
      summary: { plannedCases: 1 },
    };
    writeBundleEntry({
      repoRoot: root,
      bundleDir: path.join(root, "input"),
      tier,
      pack,
      manifestPath,
      loaded,
      report,
      acceptance: summarizeNativeAcceptance(loaded, report, {
        sourceRevision,
        requiredStages: ["product"],
      }),
    });
  }
  return readBundles([path.join(root, "input")]);
}

function packs(snapshot: LoadedDeletionSnapshot, tier: Tier) {
  const product = snapshot.tiers[tier]?.compiler;
  assert(product && "packs" in product);
  return product.packs;
}

function nativeState(pair: EvidencePair): unknown {
  const report = jsonRecord(pair.report, "fixture report");
  const row = jsonRecord(jsonArray(report.rows, "fixture rows")[0], "fixture row");
  return jsonRecord(row.native, "fixture native result").state;
}

const historyAt = (out: string) =>
  jsonRecord(readUnknownJson(path.join(out, "history.json")), "fixture history");

function record(root: string, tier: Tier = "T2") {
  return writeDeletionCheckpoint({
    tier,
    entries: fixtureEntries(root, tier),
    sourceRun:
      tier === "T2"
        ? sourceRun
        : { ...sourceRun, path: ".github/workflows/check.yml", event: "merge_group" },
    policyBytes,
    registryBytes,
    out: path.join(root, "checkpoint"),
  });
}

void test("checkpoint copies every original pack byte and retains failed source provenance without granting credit", () => {
  withRoot((root) => {
    const snapshot = record(root);
    assert.deepEqual(snapshot.runs, { T2: 123 });
    assert.deepEqual(snapshot.runAttempts, { T2: 2 });
    assert.equal(snapshot.day, "2026-12-02");
    assert.equal(snapshot.sourceRevision, sourceRevision);
    const out = path.join(root, "checkpoint");
    assert.equal(
      sourceRunFromUnknown(readUnknownJson(path.join(out, "source-run.json"))).conclusion,
      "failure",
    );
    const loaded = loadDeletionSnapshot(snapshot, out);
    assert.deepEqual(Object.keys(packs(loaded, "T2")), ["dom-api", "ssr-api"]);
    assert.equal(nativeState(packs(loaded, "T2")["dom-api"]), "unsupported");
    assert.deepEqual(fs.readFileSync(path.join(out, "policy.json")), policyBytes);
    assert.deepEqual(fs.readFileSync(path.join(out, "registry.json")), registryBytes);
    for (const item of snapshot.bundleInventory) {
      for (const name of Object.keys(item.files)) {
        const relative = path.join(item.tier, item.product, item.pack, name);
        assert.deepEqual(
          fs.readFileSync(path.join(out, "bundle", relative)),
          fs.readFileSync(path.join(root, "input", relative)),
        );
      }
    }
    const history = historyAt(out);
    assert.equal(history.candidate, undefined);
    assert.deepEqual(history.observations, [snapshot]);
    assert.throws(
      () =>
        writeDeletionCheckpoint({
          tier: "T2",
          entries: fixtureEntries(root),
          sourceRun,
          policyBytes,
          registryBytes,
          out,
        }),
      /output must be fresh/,
    );
  });
});

void test("every recorded file and pack remains mandatory when the audit loads a checkpoint", () => {
  withRoot((root) => {
    const snapshot = record(root),
      out = path.join(root, "checkpoint");
    const pack = path.join(out, "bundle/T2/compiler/dom-api");
    for (const name of ["manifest.json", "result.json", "acceptance.json"]) {
      const file = path.join(pack, name),
        bytes = fs.readFileSync(file);
      fs.writeFileSync(file, Buffer.concat([bytes, Buffer.from(" ")]));
      assert.throws(() => loadDeletionSnapshot(snapshot, out), /inventory drifted/);
      fs.writeFileSync(file, bytes);
    }
    fs.rmSync(pack, { recursive: true });
    assert.throws(() => loadDeletionSnapshot(snapshot, out), /inventory drifted/);
  });
});

void test("a partial pack added after recording is rejected before inventory comparison", () => {
  withRoot((root) => {
    const snapshot = record(root),
      out = path.join(root, "checkpoint");
    const partial = path.join(out, "bundle/T2/compiler/partial");
    fs.mkdirSync(partial);
    for (const name of ["manifest.json", "result.json"])
      fs.copyFileSync(path.join(out, "bundle/T2/compiler/dom-api", name), path.join(partial, name));
    assert.throws(() => loadDeletionSnapshot(snapshot, out), /incomplete bundle pack/);
  });
});

void test("bundle source, tier provenance and filesystem boundaries fail closed", () => {
  withRoot((root) => {
    const snapshot = record(root),
      out = path.join(root, "checkpoint");
    assert.throws(
      () => loadDeletionSnapshot({ ...snapshot, sourceRevision: "b".repeat(40) }, out),
      /source revision drifted/,
    );
    assert.throws(
      () => loadDeletionSnapshot({ ...snapshot, runs: {} }, out),
      /original source run/,
    );
    assert.throws(
      () => loadDeletionSnapshot({ ...snapshot, runAttempts: {} }, out),
      /original run attempt/,
    );
    assert.throws(
      () => loadDeletionSnapshot({ ...snapshot, policySha256: "b".repeat(64) }, out),
      /scope bytes drifted/,
    );
    assert.throws(() => loadDeletionSnapshot({ ...snapshot, tiers: {} }, out), /cannot mix/);
    assert.throws(
      () => loadDeletionSnapshot({ ...snapshot, bundle: "../input" }, out),
      /path leaves bundle/,
    );
    fs.symlinkSync(path.join(root, "input"), path.join(out, "bundle/foreign"), "dir");
    assert.throws(() => loadDeletionSnapshot(snapshot, out), /symbolic links/);
  });
});

void test("recording refuses wrong source runs before writing an output", () => {
  withRoot((root) => {
    const entries = fixtureEntries(root),
      out = path.join(root, "checkpoint");
    for (const change of [
      { head_sha: "b".repeat(40) },
      { id: 0 },
      { run_attempt: 0 },
      { status: "in_progress" },
      { event: "pull_request" },
      { path: ".github/workflows/real-project-matrix-differential.yml" },
      { created_at: "2026-12-02" },
    ]) {
      assert.throws(() =>
        writeDeletionCheckpoint({
          tier: "T2",
          entries,
          sourceRun: { ...sourceRun, ...change },
          policyBytes,
          registryBytes,
          out,
        }),
      );
      assert.equal(fs.existsSync(out), false);
    }
    assert.throws(
      () =>
        writeDeletionCheckpoint({
          tier: "T1",
          entries,
          sourceRun: { ...sourceRun, path: ".github/workflows/check.yml", event: "merge_group" },
          policyBytes,
          registryBytes,
          out,
        }),
      /exactly one observed tier/,
    );
  });
});

void test("a T1 checkpoint is never mislabeled as a scheduled T2 stability observation", () => {
  withRoot((root) => {
    const snapshot = record(root, "T1"),
      out = path.join(root, "checkpoint");
    assert.deepEqual(snapshot.runs, { T1: 123 });
    assert.equal(Object.keys(packs(loadDeletionSnapshot(snapshot, out), "T1")).length, 2);
    const history = historyAt(out);
    assert.deepEqual(history.observations, []);
    assert.equal(history.candidate, undefined);
  });
});

void test("an on-demand T2 checkpoint remains candidate evidence rather than scheduled history", () => {
  withRoot((root) => {
    const out = path.join(root, "checkpoint");
    const snapshot = writeDeletionCheckpoint({
      tier: "T2",
      entries: fixtureEntries(root),
      sourceRun: { ...sourceRun, event: "workflow_dispatch" },
      policyBytes,
      registryBytes,
      out,
    });
    assert.deepEqual(snapshot.runs, { T2: 123 });
    assert.equal(Object.keys(packs(loadDeletionSnapshot(snapshot, out), "T2")).length, 2);
    assert.deepEqual(historyAt(out).observations, []);
  });
});

void test("the source-run verifier distinguishes scheduled history, on-demand candidates and immutable attempts", () => {
  const run = { ...sourceRun, conclusion: "success" };
  const expected = {
    id: sourceRun.id,
    tier: "T2" as const,
    sourceRevision,
    day: "2026-12-02",
    runAttempt: 2,
  };
  assert.equal(verifyDeletionSourceRun(run, expected), true);
  assert.equal(verifyDeletionSourceRun(run, { ...expected, runAttempt: undefined }), false);
  assert.equal(verifyDeletionSourceRun(run, { ...expected, runAttempt: 0 }), false);
  assert.equal(verifyDeletionSourceRun({ ...run, event: "workflow_dispatch" }, expected), true);
  assert.equal(
    verifyDeletionSourceRun(
      { ...run, event: "workflow_dispatch" },
      { ...expected, scheduledOnly: true },
    ),
    false,
  );
  assert.equal(verifyDeletionSourceRun(run, { ...expected, scheduledOnly: true }), true);
  for (const change of [
    { id: 124 },
    { head_sha: "b".repeat(40) },
    { run_attempt: 3 },
    { conclusion: "failure" },
    { status: "in_progress" },
    { event: "pull_request" },
    { created_at: "2026-12-03T00:00:00Z" },
  ]) {
    assert.equal(verifyDeletionSourceRun({ ...run, ...change }, expected), false);
  }
  const t1 = { ...run, path: ".github/workflows/check.yml", event: "merge_group" };
  assert.equal(verifyDeletionSourceRun(t1, { ...expected, tier: "T1" }), true);
  assert.equal(
    verifyDeletionSourceRun({ ...t1, event: "push" }, { ...expected, tier: "T1" }),
    false,
  );
});

void test("JSON metadata boundaries reject wrong field types without credit", () => {
  withRoot((root) => {
    const snapshot = record(root),
      out = path.join(root, "checkpoint");
    for (const value of [
      null,
      [],
      "checkpoint",
      { ...snapshot, runs: { T2: "123" } },
      { ...snapshot, runAttempts: { T2: "2" } },
      { ...snapshot, bundleInventory: {} },
    ]) {
      assert.throws(() => loadDeletionSnapshot(value, out));
    }
    const expected = {
      id: sourceRun.id,
      tier: "T2" as const,
      sourceRevision,
      day: "2026-12-02",
      runAttempt: 2,
    };
    for (const value of [
      null,
      [],
      { ...sourceRun, id: "123" },
      { ...sourceRun, created_at: 1 },
      { ...sourceRun, head_sha: "unknown" },
    ])
      assert.equal(verifyDeletionSourceRun(value, expected), false);
  });
});

void test("legacy file references remain readable while a missing original attempt stays unverified", () => {
  withRoot((root) => {
    const snapshot = record(root),
      out = path.join(root, "checkpoint");
    fs.copyFileSync(path.join(root, "dom-api.json"), path.join(out, "legacy-manifest.json"));
    fs.copyFileSync(
      path.join(root, "input/T2/compiler/dom-api/result.json"),
      path.join(out, "legacy-result.json"),
    );
    const legacy: LegacyCheckpoint = {
      day: snapshot.day,
      sourceRevision: snapshot.sourceRevision,
      policySha256: snapshot.policySha256,
      registrySha256: snapshot.registrySha256,
      runs: snapshot.runs,
      runAttempts: {},
      tiers: {
        T2: { compiler: { manifest: "legacy-manifest.json", result: "legacy-result.json" } },
      },
    };
    const loaded = loadDeletionSnapshot(legacy, out);
    const pair = loaded.tiers.T2?.compiler;
    assert(pair && !("packs" in pair));
    assert.equal(nativeState(pair), "unsupported");
    assert.equal(
      verifyDeletionSourceRun(
        { ...sourceRun, conclusion: "success" },
        {
          id: sourceRun.id,
          tier: "T2",
          sourceRevision: loaded.sourceRevision,
          day: loaded.day,
          runAttempt: loaded.runAttempts.T2,
          scheduledOnly: true,
        },
      ),
      false,
    );
  });
});
