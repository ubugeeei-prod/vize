import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
function record(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function workflow(source: string): Record<string, unknown> {
  const raw: unknown = parse(source);
  return record(raw);
}
const baseline: unknown = JSON.parse(
  execFileSync(
    "git",
    ["show", "HEAD:tests/_fixtures/tooling/creusot/workflow-before-toolchain.json"],
    { encoding: "utf8" },
  ),
);
assert.equal(
  createHash("sha256").update(JSON.stringify(baseline)).digest("hex"),
  "8e3f7f72e8d2ad35b09e25102b421858e45388f1a1e4e08b53112fea17fc7724",
  "frozen original workflow differs",
);
const originalWorkflow = record(baseline);
const actualWorkflow = workflow(
  readFileSync(join(repo, ".github/workflows/07-proofs-creusot.yml"), "utf8"),
);
function steps(job: Record<string, unknown>): Record<string, unknown>[] {
  assert(Array.isArray(job.steps));
  return job.steps.map(record);
}
function step(job: Record<string, unknown>, name: string): Record<string, unknown> {
  const matches = steps(job).filter((entry) => entry.name === name);
  assert.equal(matches.length, 1, name);
  return matches[0]!;
}
function withoutOptionalCache(entry: Record<string, unknown>): Record<string, unknown> {
  if (entry.name !== "Cache the Creusot toolchain") return entry;
  assert.equal(entry["continue-on-error"], true);
  const normalized = { ...entry };
  delete normalized["continue-on-error"];
  return normalized;
}
function validateWorkflow(value: Record<string, unknown>): void {
  assert.deepEqual(value.permissions, originalWorkflow.permissions);
  assert.deepEqual(value.env, originalWorkflow.env);
  const jobs = record(value.jobs),
    originalJobs = record(originalWorkflow.jobs);
  assert.deepEqual(
    Object.keys(jobs).sort(),
    [...Object.keys(originalJobs), "prepare-toolchain"].sort(),
  );
  for (const name of Object.keys(originalJobs).filter((name) => name !== "prove"))
    assert.deepEqual(jobs[name], originalJobs[name]);
  const proof = record(jobs.prove),
    producer = record(jobs["prepare-toolchain"]),
    oldProof = record(originalJobs.prove);
  assert.deepEqual(proof.needs, ["prepare-toolchain"]);
  assert.equal(proof.if, "${{ !cancelled() }}");
  assert.equal(producer["timeout-minutes"], 120);
  assert.equal(producer["runs-on"], oldProof["runs-on"]);
  assert.deepEqual(
    Object.keys(producer).sort(),
    ["name", "runs-on", "timeout-minutes", "outputs", "steps"].sort(),
  );
  const setupNames = new Set([
    "Set up the pinned custody runtime",
    "Validate the actual proof shell before building",
    "Seal the actual build-only toolchain closure",
    "Retain the same-run toolchain custody metadata",
  ]);
  assert.deepEqual(
    steps(producer)
      .filter((entry) => !setupNames.has(String(entry.name)))
      .map(withoutOptionalCache),
    steps(oldProof).filter((entry) => entry.name !== "Replay the proofs"),
  );
  assert.deepEqual(producer.outputs, { sha256: "${{ steps.toolchain.outputs.sha256 }}" });
  const added = new Set([
    "Set up the pinned custody runtime",
    "Require the actual successful toolchain prerequisite",
    "Download the exact same-run toolchain custody metadata",
    "Verify the restored physical toolchain closure",
    "Retain proof-shell custody diagnostics",
  ]);
  const restored = { ...proof };
  delete restored.needs;
  delete restored.if;
  restored.steps = steps(proof)
    .filter((entry) => !added.has(String(entry.name)))
    .map(withoutOptionalCache);
  assert.deepEqual(restored, oldProof, "original30m full proof recipe changed");
  const guard = step(proof, "Require the actual successful toolchain prerequisite");
  assert.equal(record(guard.env).TOOLCHAIN_RESULT, "${{ needs.prepare-toolchain.result }}");
  assert.equal(record(guard.env).TOOLCHAIN_OPERATION, "require");
  assert.equal(
    record(guard.env).EXPECTED_TOOLCHAIN_MANIFEST_SHA256,
    "${{ needs.prepare-toolchain.outputs.sha256 }}",
  );
  assert.equal(guard.run, "node tools/ci/commands/creusot-toolchain-custody.ts");
  for (const job of [proof, producer]) {
    for (const entry of steps(job)) {
      if (entry.name !== "Cache the Creusot toolchain")
        assert.equal(entry["continue-on-error"], undefined, "only the cache may be best effort");
    }
    assert.deepEqual(
      withoutOptionalCache(step(job, "Cache the Creusot toolchain")),
      step(oldProof, "Cache the Creusot toolchain"),
    );
    assert.deepEqual(
      step(job, "Build the pinned toolchain"),
      step(oldProof, "Build the pinned toolchain"),
    );
    assert.deepEqual(steps(job)[0], steps(oldProof)[0]);
    assert.equal(
      step(job, "Set up the pinned custody runtime").uses,
      "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
    );
    assert.deepEqual(record(step(job, "Set up the pinned custody runtime").with), {
      "node-version": "24.14.0",
    });
  }
  assert(
    !steps(producer).some((entry) => String(entry.run).includes("cargo creusot")),
    "preparation cannot execute or claim proof replay",
  );
  const download = step(proof, "Download the exact same-run toolchain custody metadata");
  const upload = step(producer, "Retain the same-run toolchain custody metadata");
  assert.equal(download.uses, "actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c");
  assert.equal(upload.uses, "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a");
  const name = "creusot-toolchain-${{ github.run_id }}-${{ github.run_attempt }}";
  assert.deepEqual(record(download.with), {
    name,
    path: "${{ runner.temp }}/creusot-toolchain-custody",
    "digest-mismatch": "error",
  });
  assert.equal(upload.if, "${{ always() }}");
  const diagnostics = step(proof, "Retain proof-shell custody diagnostics");
  assert.equal(diagnostics.if, "${{ always() }}");
  assert.equal(diagnostics.uses, upload.uses);
  assert.deepEqual(record(diagnostics.with), {
    name: "creusot-proof-shell-${{ github.run_id }}-${{ github.run_attempt }}",
    path: "${{ runner.temp }}/creusot-toolchain-custody/toolchain.json\n${{ runner.temp }}/creusot-toolchain-custody/metadata-*/**\n!${{ runner.temp }}/creusot-toolchain-custody/metadata-*/**/closure.nar\n!${{ runner.temp }}/creusot-toolchain-custody/metadata-*/**/toolchain-closure.nar.gz",
    "if-no-files-found": "error",
    "retention-days": 7,
  });
  assert.deepEqual(record(upload.with), {
    name,
    path: "${{ runner.temp }}/creusot-toolchain-custody\n!${{ runner.temp }}/creusot-toolchain-custody/metadata-*/**/closure.nar\n!${{ runner.temp }}/creusot-toolchain-custody/metadata-*/**/toolchain-closure.nar.gz",
    "compression-level": 0,
    "if-no-files-found": "error",
    "retention-days": 7,
  });
  const verify = step(proof, "Verify the restored physical toolchain closure");
  assert(verify.if === undefined || verify.if === "${{ success() }}");
  const defaultGateVerify = { ...verify };
  delete defaultGateVerify.if;
  assert.deepEqual(defaultGateVerify, {
    name: "Verify the restored physical toolchain closure",
    env: {
      TOOLCHAIN_OPERATION: "verify",
      EXPECTED_TOOLCHAIN_MANIFEST_SHA256: "${{ needs.prepare-toolchain.outputs.sha256 }}",
    },
    run: "node tools/ci/commands/creusot-toolchain-custody.ts",
  });
  const proofNames = steps(proof).map((entry) => entry.name);
  assert(proofNames.indexOf(guard.name) < proofNames.indexOf(download.name));
  assert(proofNames.indexOf(download.name) < proofNames.indexOf(verify.name));
  assert(proofNames.indexOf(verify.name) < proofNames.indexOf("Build the pinned toolchain"));
  assert(
    proofNames.indexOf("Build the pinned toolchain") < proofNames.indexOf("Replay the proofs"),
  );
  assert(proofNames.indexOf("Replay the proofs") < proofNames.indexOf(diagnostics.name));
  const seal = step(producer, "Seal the actual build-only toolchain closure");
  assert.deepEqual(seal, {
    name: "Seal the actual build-only toolchain closure",
    id: "toolchain",
    env: { TOOLCHAIN_OPERATION: "create" },
    run: "node tools/ci/commands/creusot-toolchain-custody.ts",
  });
  const plan = step(producer, "Validate the actual proof shell before building");
  assert.deepEqual(plan, {
    name: "Validate the actual proof shell before building",
    env: { TOOLCHAIN_OPERATION: "plan-shell" },
    run: "node tools/ci/commands/creusot-toolchain-custody.ts",
  });
  const producerNames = steps(producer).map((entry) => entry.name);
  assert(producerNames.indexOf(plan.name) < producerNames.indexOf("Build the pinned toolchain"));
  assert(producerNames.indexOf("Build the pinned toolchain") < producerNames.indexOf(seal.name));
  assert(producerNames.indexOf(seal.name) < producerNames.indexOf(upload.name));
  for (const event of ["pull_request", "push"]) {
    const expected = record(record(originalWorkflow.on)[event]);
    const actual = record(record(value.on)[event]);
    assert(Array.isArray(actual.paths));
    const additions = [
      "tools/ci/commands/creusot-toolchain-custody.ts",
      "tools/ci/commands/creusot-metadata-capture.ts",
      "tools/ci/commands/creusot-toolchain-transport.ts",
      "tests/tooling/creusot-toolchain-custody.test.ts",
      "tests/tooling/creusot-toolchain-transport.test.ts",
      "tests/tooling/creusot-metadata-capture.test.ts",
      "tests/tooling/creusot-toolchain-workflow.test.ts",
      "tests/_fixtures/tooling/creusot/workflow-before-toolchain.json",
      "tools/ci/workflows/07-proofs-creusot/workflow.pkl",
    ];
    for (const path of additions) assert(actual.paths.includes(path));
    assert.deepEqual(
      { ...actual, paths: actual.paths.filter((path) => !additions.includes(String(path))) },
      expected,
    );
  }
  assert.deepEqual(
    record(value.on).workflow_dispatch,
    record(originalWorkflow.on).workflow_dispatch,
  );
}
void test("compiled owning workflow preserves all original recipes and same-ref custody", () =>
  validateWorkflow(actualWorkflow));
for (const [name, mutate] of [
  [
    "missing-prerequisite",
    (jobs: Record<string, unknown>) => {
      jobs.prove = { ...record(jobs.prove), needs: [] };
    },
  ],
  [
    "extended-proof",
    (jobs: Record<string, unknown>) => {
      jobs.prove = { ...record(jobs.prove), "timeout-minutes": 31 };
    },
  ],
  [
    "cancel-ignoring-proof",
    (jobs: Record<string, unknown>) => {
      jobs.prove = { ...record(jobs.prove), if: "${{ always() }}" };
    },
  ],
  [
    "replay-in-preparation",
    (jobs: Record<string, unknown>) => {
      const producer = record(jobs["prepare-toolchain"]);
      producer.steps = [...steps(producer), { run: "cargo creusot --replay" }];
      jobs["prepare-toolchain"] = producer;
    },
  ],
] as const)
  void test(`owning workflow rejects ${name}`, () => {
    const changed = record(structuredClone(actualWorkflow)),
      jobs = record(changed.jobs);
    mutate(jobs);
    changed.jobs = jobs;
    assert.throws(() => validateWorkflow(changed));
  });

for (const [name, mutate] of [
  [
    "disabled verify command",
    (verify: Record<string, unknown>) => {
      verify.run = "true";
    },
  ],
  [
    "wrong verify mode",
    (verify: Record<string, unknown>) => {
      verify.env = { ...record(verify.env), TOOLCHAIN_OPERATION: "create" };
    },
  ],
  [
    "best-effort verify",
    (verify: Record<string, unknown>) => {
      verify["continue-on-error"] = true;
    },
  ],
  [
    "conditional verify",
    (verify: Record<string, unknown>) => {
      verify.if = "${{ false }}";
    },
  ],
] as const)
  void test(`owning workflow rejects ${name}`, () => {
    const changed = record(structuredClone(actualWorkflow)),
      jobs = record(changed.jobs),
      proof = record(jobs.prove);
    const verify = step(proof, "Verify the restored physical toolchain closure");
    mutate(verify);
    proof.steps = steps(proof).map((entry) => (entry.name === verify.name ? verify : entry));
    jobs.prove = proof;
    changed.jobs = jobs;
    assert.throws(() => validateWorkflow(changed));
  });

void test("owning workflow accepts the explicit default success verification gate", () => {
  const changed = record(structuredClone(actualWorkflow)),
    jobs = record(changed.jobs),
    proof = record(jobs.prove);
  proof.steps = steps(proof).map((entry) =>
    entry.name === "Verify the restored physical toolchain closure"
      ? { ...entry, if: "${{ success() }}" }
      : entry,
  );
  jobs.prove = proof;
  changed.jobs = jobs;
  validateWorkflow(changed);
});

void test("owning workflow rejects diagnostics uploaded before their producer steps", () => {
  const changed = record(structuredClone(actualWorkflow)),
    jobs = record(changed.jobs),
    proof = record(jobs.prove);
  const diagnostics = step(proof, "Retain proof-shell custody diagnostics"),
    remaining = steps(proof).filter((entry) => entry.name !== diagnostics.name);
  remaining.splice(1, 0, diagnostics);
  proof.steps = remaining;
  jobs.prove = proof;
  changed.jobs = jobs;
  assert.throws(() => validateWorkflow(changed));
});
for (const mode of ["missing", "after replay", "after build"])
  void test(`owning workflow rejects verify ${mode}`, () => {
    const changed = record(structuredClone(actualWorkflow)),
      jobs = record(changed.jobs),
      proof = record(jobs.prove);
    const verify = step(proof, "Verify the restored physical toolchain closure"),
      remaining = steps(proof).filter((entry) => entry.name !== verify.name);
    if (mode !== "missing")
      remaining.splice(
        remaining.findIndex(
          (entry) =>
            entry.name ===
            (mode === "after replay" ? "Replay the proofs" : "Build the pinned toolchain"),
        ) + 1,
        0,
        verify,
      );
    proof.steps = remaining;
    jobs.prove = proof;
    changed.jobs = jobs;
    assert.throws(() => validateWorkflow(changed));
  });

void test("owning workflow rejects a best-effort mandatory closure upload", () => {
  const changed = record(structuredClone(actualWorkflow)),
    jobs = record(changed.jobs),
    producer = record(jobs["prepare-toolchain"]);
  producer.steps = steps(producer).map((entry) =>
    entry.name === "Retain the same-run toolchain custody metadata"
      ? { ...entry, "continue-on-error": true }
      : entry,
  );
  jobs["prepare-toolchain"] = producer;
  changed.jobs = jobs;
  assert.throws(() => validateWorkflow(changed));
});
void test("owning workflow rejects sealing before the actual toolchain build", () => {
  const changed = record(structuredClone(actualWorkflow)),
    jobs = record(changed.jobs),
    producer = record(jobs["prepare-toolchain"]);
  const seal = step(producer, "Seal the actual build-only toolchain closure"),
    remaining = steps(producer).filter((entry) => entry.name !== seal.name);
  remaining.splice(
    remaining.findIndex((entry) => entry.name === "Build the pinned toolchain"),
    0,
    seal,
  );
  producer.steps = remaining;
  jobs["prepare-toolchain"] = producer;
  changed.jobs = jobs;
  assert.throws(() => validateWorkflow(changed));
});
