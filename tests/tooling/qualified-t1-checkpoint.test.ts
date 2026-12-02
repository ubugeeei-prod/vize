import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readBundles, writeBundleEntry } from "../differential/bundle.ts";
import { summarizeNativeAcceptance } from "../differential/acceptance-rates.mjs";
import { loadProductManifest } from "../differential/harness.mjs";
import {
  loadDeletionSnapshot,
  verifyDeletionSourceRun,
  writeDeletionCheckpoint,
} from "../differential/deletion-evidence.ts";
import {
  jsonArray,
  jsonRecord,
  jsonText,
  readUnknownJson,
} from "../differential/deletion-evidence-schema.ts";
import { sourcePackScope } from "../differential/deletion-source-scope.ts";
import { authenticateQualifiedProducer } from "../differential/qualified-source-api.ts";
import { qualifiedPlanDigest } from "../differential/qualified-source-schema.ts";
import {
  readQualifiedT1Producer,
  writeQualifiedT1Checkpoint,
} from "../differential/qualified-t1-checkpoint.ts";
import { qualifiedSourceFixture } from "./support/qualified-source.ts";

const policyBytes = fs.readFileSync(
  new URL("../../docs/davinci/plan/deletion-readiness-policy.json", import.meta.url),
);
const registryBytes = fs.readFileSync(
  new URL("../_fixtures/vue-ecosystem-fixtures.json", import.meta.url),
);

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-qualified-t1-"));
  const repoRoot = path.join(root, "source");
  fs.mkdirSync(path.join(repoRoot, "docs/davinci/plan"), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, "tests/_fixtures"), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, "manifests"));
  fs.writeFileSync(
    path.join(repoRoot, "docs/davinci/plan/deletion-readiness-policy.json"),
    policyBytes,
  );
  fs.writeFileSync(
    path.join(repoRoot, "tests/_fixtures/vue-ecosystem-fixtures.json"),
    registryBytes,
  );
  const input = qualifiedSourceFixture();
  const targets = jsonRecord(
    jsonRecord(JSON.parse(policyBytes.toString()) as unknown, "policy").targets,
    "targets",
  );
  for (const product of input.plan.scope.packs.map((pack) => pack.product)) {
    const allowed = targets[product];
    assert(Array.isArray(allowed) && typeof allowed[0] === "string");
    fs.writeFileSync(
      path.join(repoRoot, "manifests", `${product}.json`),
      JSON.stringify({
        schema: "vize.differential.manifest",
        version: 1,
        product,
        baseRevision: "a".repeat(40),
        cases: ["valid", "error"].map((kind) => ({
          id: `${product}/${kind}`,
          state: "active",
          targets: [allowed[0]],
          dialectCoverage: {
            state: "verified",
            registryRef: null,
            evidence: [{ kind: "execution", dialects: ["vue3-sfc"] }],
          },
        })),
      }),
    );
  }
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repoRoot, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("add", ".");
  git(
    "-c",
    "user.name=Source Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--quiet",
    "-m",
    "test source metadata",
  );
  const sourceRevision = git("rev-parse", "HEAD"),
    sourceTree = git("rev-parse", "HEAD^{tree}");
  const identity = { ...input.expectation, sourceRevision, sourceTree };
  identity.workflowSha = sourceRevision;
  input.plan.identity = identity;
  input.receipt.identity = identity;
  input.expectation = { ...identity };
  input.plan.scope.sourceRevision = sourceRevision;
  input.plan.referencedWorkflows = input.plan.referencedWorkflows.map((reference) => ({
    ...reference,
    path: reference.path.replace("1".repeat(40), sourceRevision),
    sha: sourceRevision,
  }));
  const run = {
    ...input.run,
    head_sha: sourceRevision,
    head_commit: { id: sourceRevision, tree_id: sourceTree },
    referenced_workflows: structuredClone(input.plan.referencedWorkflows),
    created_at: "2026-12-02T00:00:00Z",
  };
  input.run = run;
  input.commit = { sha: sourceRevision, tree: { sha: sourceTree } };
  for (const job of input.jobs.jobs) job.head_sha = sourceRevision;
  const bundleDir = path.join(root, "original-bundles");
  for (const product of input.plan.scope.packs.map((pack) => pack.product)) {
    const manifestPath = path.join(repoRoot, "manifests", `${product}.json`);
    const loaded: unknown = loadProductManifest(manifestPath, product);
    const plan = jsonRecord(loaded, "original source manifest");
    const cases = jsonArray(plan.cases, "original source cases");
    const first = jsonRecord(cases[0], "original source case");
    const target = jsonText(jsonArray(first.targets, "original targets")[0], "original target");
    const validated = {
      manifest: jsonRecord(plan.manifest, "original source manifest body"),
      cases: cases.map((value) => jsonRecord(value, "original source case")),
      manifestSha256: jsonText(plan.manifestSha256, "original source manifest digest"),
    };
    const report = {
      schema: "vize.differential.result",
      version: 1,
      product,
      sourceRevision,
      manifestSha256: jsonText(plan.manifestSha256, "original manifest digest"),
      rows: ["valid", "error"].map((kind) => ({
        id: `${product}/${kind}`,
        target,
        legacy:
          kind === "error"
            ? { state: "failed", error: "original expected error" }
            : { state: "completed" },
        native: { state: "unsupported" },
        comparison: { state: "not-compared" },
      })),
      summary: { plannedCases: 2 },
    };
    writeBundleEntry({
      repoRoot,
      bundleDir,
      tier: "T1",
      pack: "source",
      manifestPath,
      loaded: validated,
      report,
      acceptance: summarizeNativeAcceptance(loaded, report, {
        sourceRevision,
        requiredStages: ["product"],
      }),
    });
  }
  const entries = readBundles([bundleDir]);
  input.plan.scope.packs = entries.map((entry) =>
    sourcePackScope(entry.product, entry.pack, entry.loaded),
  );
  input.expectation.planSha256 = qualifiedPlanDigest(input.plan);
  input.receipt.planSha256 = input.expectation.planSha256;
  const read = (route: string): unknown => {
    if (route.endsWith("/actions/runs/42")) return run;
    if (route.includes("/attempts/1/jobs?")) return input.jobs;
    if (route.endsWith(`/git/commits/${sourceRevision}`)) return input.commit;
    throw new Error(`unexpected API route: ${route}`);
  };
  return { root, repoRoot, input, entries, run, read, out: path.join(root, "checkpoint") };
}

function withFixture(run: (data: ReturnType<typeof fixture>) => void) {
  const data = fixture();
  try {
    run(data);
  } finally {
    fs.rmSync(data.root, { recursive: true, force: true });
  }
}

test("qualified T1 bridge retains real nonterminal parent and every original bundle byte", () =>
  withFixture((data) => {
    const result = writeQualifiedT1Checkpoint({ ...data.input, ...data });
    assert.equal(result.sourceRun.status, "in_progress");
    assert.equal(result.sourceRun.conclusion, null);
    assert.equal(result.snapshot.day, "2026-12-02");
    assert.equal(result.snapshot.runs.T1, 42);
    assert.equal(result.snapshot.runAttempts.T1, 1);
    assert.deepEqual(readUnknownJson(path.join(data.out, "source-run.json")), data.run);
    const history = jsonRecord(readUnknownJson(path.join(data.out, "history.json")), "history");
    assert.deepEqual(history.observations, []);
    for (const entry of data.entries)
      for (const name of ["manifest.json", "result.json", "acceptance.json"])
        assert(
          fs
            .readFileSync(path.join(entry.dir, name))
            .equals(
              fs.readFileSync(path.join(data.out, "bundle/T1", entry.product, entry.pack, name)),
            ),
        );
    assert.equal(
      Object.keys(loadDeletionSnapshot(result.snapshot, data.out).tiers.T1 ?? {}).length,
      5,
    );
    assert.equal(
      verifyDeletionSourceRun(data.run, {
        id: 42,
        tier: "T1",
        sourceRevision: result.snapshot.sourceRevision,
        day: result.snapshot.day,
        runAttempt: 1,
      }),
      false,
    );
    assert.throws(
      () =>
        writeDeletionCheckpoint({
          tier: "T1",
          entries: data.entries,
          sourceRun: data.run,
          policyBytes,
          registryBytes,
          out: path.join(data.root, "legacy"),
        }),
      /must have completed/,
    );
    const recorded = readQualifiedT1Producer(result.snapshot, data.out, data.input.expectation);
    assert.equal(authenticateQualifiedProducer(recorded, data.read).ready, true);
    data.input.jobs.jobs[5]!.conclusion = "cancelled";
    assert.equal(authenticateQualifiedProducer(recorded, data.read).ready, false);
  }));

test("qualified T1 bridge refuses a whole missing canonical pack before writing", () =>
  withFixture((data) => {
    assert.throws(
      () => writeQualifiedT1Checkpoint({ ...data.input, ...data, entries: data.entries.slice(1) }),
      /canonical original pack/,
    );
    assert.equal(fs.existsSync(data.out), false);
  }));

test("qualified T1 bridge refuses live failed producer and API failure despite saved success", () =>
  withFixture((data) => {
    for (const conclusion of ["failure", "cancelled"]) {
      data.input.jobs.jobs[5]!.conclusion = conclusion;
      assert.throws(() => writeQualifiedT1Checkpoint({ ...data.input, ...data }));
      assert.equal(fs.existsSync(data.out), false);
    }
    data.input.jobs.jobs[5]!.conclusion = "success";
    assert.throws(
      () =>
        writeQualifiedT1Checkpoint({
          ...data.input,
          ...data,
          read: () => {
            throw new Error("API unavailable");
          },
        }),
      /API unavailable/,
    );
    assert.equal(fs.existsSync(data.out), false);
  }));

test("qualified T1 bridge requires actual source checkout and immutable metadata", () =>
  withFixture((data) => {
    fs.appendFileSync(path.join(data.repoRoot, "manifests/compiler.json"), " ");
    assert.throws(() => writeQualifiedT1Checkpoint({ ...data.input, ...data }), /tracked edits/);
    assert.equal(fs.existsSync(data.out), false);
  }));

test("recorded qualified metadata remains mandatory and cannot authenticate itself", () =>
  withFixture((data) => {
    const result = writeQualifiedT1Checkpoint({ ...data.input, ...data });
    fs.appendFileSync(path.join(data.out, "qualified-receipt.json"), " ");
    assert.throws(
      () => readQualifiedT1Producer(result.snapshot, data.out, data.input.expectation),
      /bytes drifted/,
    );
  }));

test("qualified T1 bridge refuses wrong physical tree even when supplied API identities agree", () =>
  withFixture((data) => {
    const wrong = "f".repeat(40);
    data.input.expectation.sourceTree = wrong;
    data.input.plan.identity.sourceTree = wrong;
    data.input.receipt.identity.sourceTree = wrong;
    data.run.head_commit.tree_id = wrong;
    data.input.commit.tree.sha = wrong;
    data.input.expectation.planSha256 = qualifiedPlanDigest(data.input.plan);
    data.input.receipt.planSha256 = data.input.expectation.planSha256;
    assert.throws(
      () => writeQualifiedT1Checkpoint({ ...data.input, ...data }),
      /source tree differs/,
    );
    assert.equal(fs.existsSync(data.out), false);
  }));

test("qualified T1 bridge refuses other tiers and a superseded original attempt", () =>
  withFixture((data) => {
    const entries = data.entries.map((entry) => ({ ...entry, tier: "T2" as const }));
    assert.throws(() => writeQualifiedT1Checkpoint({ ...data.input, ...data, entries }), /T1 only/);
    data.run.run_attempt = 2;
    assert.throws(() => writeQualifiedT1Checkpoint({ ...data.input, ...data }), /superseded/);
    assert.equal(fs.existsSync(data.out), false);
  }));

test("qualified metadata cannot follow an internal symbolic link even with matching bytes", () =>
  withFixture((data) => {
    const result = writeQualifiedT1Checkpoint({ ...data.input, ...data });
    const original = path.join(data.out, "qualified-jobs.json");
    const renamed = path.join(data.out, "original-jobs.json");
    fs.renameSync(original, renamed);
    fs.symlinkSync("original-jobs.json", original);
    assert.throws(
      () => readQualifiedT1Producer(result.snapshot, data.out, data.input.expectation),
      /symbolic links/,
    );
  }));
