// Distinct from the legacy whole-run checkpoint writer. The real source parent
// keeps its observed status; only its completed producer role is authenticated.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { bundleFiles, copyBundle, readBundles, type BundleEntry } from "./bundle.ts";
import {
  checkpointFromUnknown,
  jsonArray,
  jsonRecord,
  jsonText,
  positiveInteger,
  readUnknownJson,
  sourceRunFromUnknown,
  type BundleCheckpoint,
  type EvidencePacks,
  type SourceRun,
} from "./deletion-evidence-schema.ts";
import { withinEvidence } from "./deletion-evidence.ts";
import { assessDeletionSourceScope, type VerifiedSourceScope } from "./deletion-source-scope.ts";
import { fetchQualifiedSourceApi, type QualifiedApiRead } from "./qualified-source-api.ts";
import {
  digest,
  qualifiedPlanDigest,
  qualifiedReceiptFromUnknown,
  type QualifiedSourceExpectation,
} from "./qualified-source-schema.ts";
import { verifyQualifiedProducer, type QualifiedProducerInput } from "./qualified-source.ts";
import { sha256 } from "./sha256.ts";

const producerFiles = [
  "qualified-plan.json",
  "qualified-receipt.json",
  "qualified-jobs.json",
  "qualified-commit.json",
  "source-run.json",
] as const;

export interface QualifiedT1Checkpoint extends BundleCheckpoint {
  qualifiedSource: {
    schema: "vize.qualified-t1-checkpoint";
    version: 1;
    producerJobId: number;
    planSha256: string;
    files: Record<string, string>;
  };
}

function inventory(entries: BundleEntry[]) {
  return entries.map((entry) => ({
    tier: entry.tier,
    product: entry.product,
    pack: entry.pack,
    files: Object.fromEntries(
      bundleFiles.map((name) => [name, sha256(fs.readFileSync(path.join(entry.dir, name)))]),
    ),
  }));
}

export interface QualifiedT1CheckpointResult {
  snapshot: QualifiedT1Checkpoint;
  sourceRun: SourceRun;
  scope: VerifiedSourceScope;
}

export function writeQualifiedT1Checkpoint(
  options: Pick<QualifiedProducerInput, "plan" | "receipt" | "expectation"> & {
    entries: BundleEntry[];
    repoRoot: string;
    out: string;
    read?: QualifiedApiRead;
  },
): QualifiedT1CheckpointResult {
  const live = fetchQualifiedSourceApi(options.expectation, options.read);
  const producer = {
    plan: options.plan,
    receipt: options.receipt,
    expectation: options.expectation,
    ...live,
  };
  const assessment = verifyQualifiedProducer(producer);
  assert(assessment.ready && assessment.scope, assessment.blockers.join("\n"));
  const sourceRun = sourceRunFromUnknown(live.run);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: options.repoRoot, encoding: "utf8" }).trim();
  assert.equal(git("rev-parse", "HEAD"), sourceRun.head_sha, "qualified source checkout differs");
  assert.equal(
    git("rev-parse", "HEAD^{tree}"),
    options.expectation.sourceTree,
    "qualified source tree differs",
  );
  assert.equal(
    git("status", "--porcelain", "--untracked-files=no"),
    "",
    "qualified source has tracked edits",
  );
  const policyBytes = fs.readFileSync(
    path.join(options.repoRoot, "docs/davinci/plan/deletion-readiness-policy.json"),
  );
  const registryBytes = fs.readFileSync(
    path.join(options.repoRoot, "tests/_fixtures/vue-ecosystem-fixtures.json"),
  );
  const policy = jsonRecord(
    JSON.parse(policyBytes.toString()) as unknown,
    "source deletion policy",
  );
  assert.equal(policy.schema, "vize.deletion-readiness.policy");
  assert.equal(policy.version, 1);
  const registry = jsonRecord(JSON.parse(registryBytes.toString()) as unknown, "source registry");
  jsonArray(registry.projects, "source project registry");
  const products: Record<string, EvidencePacks> = {};
  const keys = new Set<string>();
  for (const entry of options.entries) {
    assert.equal(entry.tier, "T1", "qualified checkpoint records T1 only");
    assert.equal(entry.sourceRevision, sourceRun.head_sha, "qualified bundle source differs");
    const key = `${entry.product}/${entry.pack}`;
    assert(!keys.has(key), "duplicate qualified source pack");
    keys.add(key);
    (products[entry.product] ??= { packs: {} }).packs[entry.pack] = {
      loaded: entry.loaded,
      report: entry.report,
    };
  }
  assert.deepEqual(
    assessDeletionSourceScope(
      {
        sourceRevision: sourceRun.head_sha,
        runs: { T1: sourceRun.id },
        runAttempts: { T1: sourceRun.run_attempt },
        tiers: { T1: products },
      },
      "T1",
      assessment.scope,
    ),
    [],
    "qualified T1 requires every canonical original pack",
  );
  const sourceFiles: Record<string, unknown> = {
    "qualified-plan.json": producer.plan,
    "qualified-receipt.json": producer.receipt,
    "qualified-jobs.json": live.jobs,
    "qualified-commit.json": live.commit,
    "source-run.json": live.run,
  };
  const sourceBytes = Object.fromEntries(
    producerFiles.map((name) => [
      name,
      Buffer.from(JSON.stringify(sourceFiles[name], null, 2) + "\n"),
    ]),
  );
  const snapshot: QualifiedT1Checkpoint = {
    day: sourceRun.created_at.slice(0, 10),
    sourceRevision: sourceRun.head_sha,
    policySha256: sha256(policyBytes),
    registrySha256: sha256(registryBytes),
    runs: { T1: sourceRun.id },
    runAttempts: { T1: sourceRun.run_attempt },
    bundle: "bundle",
    bundleInventory: inventory(options.entries),
    qualifiedSource: {
      schema: "vize.qualified-t1-checkpoint",
      version: 1,
      producerJobId: qualifiedReceiptFromUnknown(producer.receipt).producerJobId,
      planSha256: options.expectation.planSha256,
      files: Object.fromEntries(producerFiles.map((name) => [name, sha256(sourceBytes[name]!)])),
    },
  };
  assert(!fs.existsSync(options.out), "qualified checkpoint output must be fresh");
  fs.mkdirSync(options.out, { recursive: true });
  copyBundle(options.entries, path.join(options.out, snapshot.bundle));
  assert.deepEqual(
    inventory(readBundles([path.join(options.out, snapshot.bundle)])),
    snapshot.bundleInventory,
    "qualified checkpoint must retain every original bundle byte",
  );
  for (const name of producerFiles)
    fs.writeFileSync(path.join(options.out, name), sourceBytes[name]!);
  fs.writeFileSync(path.join(options.out, "policy.json"), policyBytes);
  fs.writeFileSync(path.join(options.out, "registry.json"), registryBytes);
  fs.writeFileSync(
    path.join(options.out, "checkpoint.json"),
    JSON.stringify(snapshot, null, 2) + "\n",
  );
  fs.writeFileSync(
    path.join(options.out, "history.json"),
    JSON.stringify(
      { schema: "vize.deletion-readiness.history", version: 1, observations: [] },
      null,
      2,
    ) + "\n",
  );
  return { snapshot, sourceRun, scope: assessment.scope };
}

// Reading authenticates immutable recorded bytes only. Callers must subsequently
// use authenticateQualifiedProducer with an independently trusted expectation;
// neither this marker nor its saved API JSON grants a current source authority.
export function readQualifiedT1Producer(
  value: unknown,
  evidenceDir: string,
  expectation: QualifiedSourceExpectation,
): QualifiedProducerInput {
  const raw = jsonRecord(value, "qualified checkpoint");
  const snapshot = checkpointFromUnknown(raw);
  assert("bundle" in snapshot, "qualified bundle required");
  assert.equal(snapshot.sourceRevision, expectation.sourceRevision);
  assert.equal(snapshot.runs.T1, expectation.runId);
  assert.equal(snapshot.runAttempts.T1, expectation.runAttempt);
  const role = jsonRecord(raw.qualifiedSource, "qualified source marker");
  assert.equal(role.schema, "vize.qualified-t1-checkpoint");
  assert.equal(role.version, 1);
  assert.equal(digest(role.planSha256, "qualified plan digest"), expectation.planSha256);
  const files = jsonRecord(role.files, "qualified source file inventory");
  assert.deepEqual(Object.keys(files).sort(), [...producerFiles].sort());
  const directory = path.dirname(snapshot.bundle);
  const values: Record<string, unknown> = {};
  for (const name of producerFiles) {
    const relative = path.join(directory, name);
    const file = withinEvidence(evidenceDir, relative);
    let component = path.resolve(evidenceDir);
    for (const part of path
      .relative(component, path.resolve(component, relative))
      .split(path.sep)) {
      component = path.join(component, part);
      assert(
        !fs.lstatSync(component).isSymbolicLink(),
        "qualified metadata cannot follow symbolic links",
      );
    }
    assert(fs.lstatSync(component).isFile(), "ordinary qualified metadata file required");
    assert.equal(
      sha256(fs.readFileSync(file)),
      jsonText(files[name], "qualified file digest"),
      "qualified producer bytes drifted",
    );
    values[name] = readUnknownJson(file);
  }
  const receipt = qualifiedReceiptFromUnknown(values["qualified-receipt.json"]);
  assert.equal(receipt.producerJobId, positiveInteger(role.producerJobId, "qualified producer ID"));
  assert.equal(qualifiedPlanDigest(values["qualified-plan.json"]), expectation.planSha256);
  return {
    expectation,
    plan: values["qualified-plan.json"],
    receipt: values["qualified-receipt.json"],
    run: values["source-run.json"],
    jobs: values["qualified-jobs.json"],
    commit: values["qualified-commit.json"],
  };
}
