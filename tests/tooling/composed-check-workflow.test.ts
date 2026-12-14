import { beforeCoverageCacheBypass } from "./support/coverage-cache-successor.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { parse } from "yaml";
import { declarationEvidenceBefore } from "./support/declaration-evidence-successor.ts";
import { sourceRunnerChanges } from "./support/source-validation-runners.ts";
import { beforeV1ReleaseRouting } from "./support/full-qualification-channel-contract.ts";
import { receiptRetentionBefore } from "./support/receipt-retention-successor.ts";
import { restoreResourceBudgetCheck } from "./support/frontend-resource-budgets.ts";
import { beforeNativeCanonGroups } from "./support/native-canon-group-successor.ts";

const root = new URL("../../", import.meta.url);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const body = readFileSync(
  new URL("./fixtures/composed-report-producers.json", import.meta.url),
  "utf8",
);
const ledger = JSON.parse(body);
const workflow = (name: string) =>
  parse(readFileSync(new URL(".github/workflows/" + name, root), "utf8"));

/** Restore authenticated resource selectors and evidence transport before frozen digests. */
function producerBefore(name: string, id: string, producer: Record<string, unknown>) {
  if (name === "pr-source-checks.yml" && id === "pr-native-runtime")
    return beforeNativeCanonGroups(producer);
  if (name === "check.yml" && (id === "iteration-plan" || id === "full-qualification"))
    return beforeV1ReleaseRouting(producer, id);
  if (name === "check.yml" && id === "source-coverage")
    return beforeCoverageCacheBypass(producer, "source");
  if (name === "pr-rust-products.yml" && id === "pr-rust-shard")
    return declarationEvidenceBefore(producer);
  if (name === "check.yml" && (id === "fmt-rust" || id === "check-js")) {
    const allocation = sourceRunnerChanges.find(
      (row) => row.workflow === ".github/workflows/check.yml" && row.job === id,
    );
    assert.ok(allocation);
    const original = structuredClone(producer);
    assert.equal(original["runs-on"], allocation.after);
    original["runs-on"] = "blacksmith-16vcpu-ubuntu-2404";
    if (id === "check-js") {
      assert(Array.isArray(original.steps));
      restoreResourceBudgetCheck({ steps: original.steps });
    }
    return original;
  }
  if (name !== "pr-rust-products.yml" || id !== "rust-feature-tests") return producer;
  const original = structuredClone(producer);
  assert.equal(
    original["runs-on"],
    "${{ matrix.rows == 'windows-project-paths' && matrix.runner == 'blacksmith-32vcpu-windows-2025' && 'windows-2025' || matrix.runner == 'blacksmith-32vcpu-ubuntu-2404' && 'blacksmith-16vcpu-ubuntu-2404' || matrix.runner }}",
  );
  const env = original.env as Record<string, unknown>;
  assert.equal(
    env.CARGO_BUILD_JOBS,
    "${{ matrix.rows == 'windows-project-paths' && matrix.runner == 'blacksmith-32vcpu-windows-2025' && '4' || '24' }}",
  );
  original["runs-on"] =
    "${{ matrix.runner == 'blacksmith-32vcpu-ubuntu-2404' && 'blacksmith-16vcpu-ubuntu-2404' || matrix.runner }}";
  env.CARGO_BUILD_JOBS = "24";
  return original;
}

test("report consolidation retains every complete producer and workflow input contract", () => {
  assert.equal(
    createHash("sha256").update(body).digest("hex"),
    "0c51a0d07faf56efc20afce6fca78811f75cc3532f95a88006bfa4c347acf6c3",
  );
  for (const [name, snapshot] of Object.entries(ledger.workflows) as Array<
    [
      string,
      { retired: string; header: Record<string, unknown>; producers: Record<string, string> },
    ]
  >) {
    const { jobs, ...header } = workflow(name);
    assert.equal(Object.hasOwn(jobs, snapshot.retired), false, snapshot.retired);
    assert.deepEqual(Object.keys(jobs).sort(), Object.keys(snapshot.producers).sort(), name);
    for (const [id, digest] of Object.entries(snapshot.producers))
      assert.equal(
        hash(producerBefore(name, id, receiptRetentionBefore(jobs[id]))),
        digest,
        `${name}/${id}`,
      );
    const currentCall = header.on.workflow_call;
    assert.ok(currentCall.outputs);
    delete currentCall.outputs;
    if ((snapshot.header.on as { workflow_call?: unknown }).workflow_call === null) {
      assert.deepEqual(currentCall, {});
      header.on.workflow_call = null;
    }
    assert.deepEqual(header, snapshot.header, name);
  }
  const check = workflow("check.yml");
  assert.deepEqual(
    Object.keys(check.jobs)
      .filter((job) => job !== "test-report")
      .sort(),
    Object.keys(ledger.checkJobs).sort(),
  );
  for (const [id, digest] of Object.entries(ledger.checkJobs))
    assert.equal(hash(producerBefore("check.yml", id, check.jobs[id])), digest, id);
});

test("Canon group transport retains the frozen whole producer and rejects unrelated changes", () => {
  const live = workflow("pr-source-checks.yml").jobs["pr-native-runtime"];
  const expected = ledger.workflows["pr-source-checks.yml"].producers["pr-native-runtime"];
  assert.equal(hash(beforeNativeCanonGroups(receiptRetentionBefore(live))), expected);
  for (const mutation of ["group", "capture", "extra-input", "budget", "command"] as const) {
    const changed = structuredClone(live);
    const canon = changed.steps.find(
      (step: { uses?: string }) => step.uses === "./.github/actions/test-native-canon",
    );
    const prepare = changed.steps.find(
      (step: { name?: string }) => step.name === "Prepare native runtime test case capture",
    );
    if (mutation === "group") canon.with.group = "snapshots";
    if (mutation === "capture") prepare.env.VIZE_NATIVE_CASE_GROUP = "";
    if (mutation === "extra-input") canon.with.unreviewed = "true";
    if (mutation === "budget") changed["timeout-minutes"] = 30;
    if (mutation === "command") canon.uses = "./.github/actions/unreviewed";
    if (mutation === "budget" || mutation === "command")
      assert.notEqual(hash(beforeNativeCanonGroups(receiptRetentionBefore(changed))), expected);
    else assert.throws(() => beforeNativeCanonGroups(changed), assert.AssertionError);
  }
});

test("coverage cache bypass preserves the whole producer and rejects foreign edits", () => {
  const live = workflow("check.yml").jobs["source-coverage"];
  assert.equal(
    hash(producerBefore("check.yml", "source-coverage", live)),
    ledger.checkJobs["source-coverage"],
  );
  for (const mutation of ["cache", "duplicate", "threshold", "runtime", "budget"] as const) {
    const changed = structuredClone(live);
    const report = changed.steps.find(
      (step: { name?: string }) => step.name === "Source coverage report",
    );
    if (mutation === "cache") report.run = "vp run --workspace-root coverage:source";
    if (mutation === "duplicate") changed.steps.push(structuredClone(report));
    if (mutation === "threshold")
      changed.steps.find(
        (step: { name?: string }) => step.name === "Verify source coverage summary",
      ).run = "echo bypass";
    if (mutation === "runtime") report.env.VIZE_NATIVE_SYNTAX_CAPTURE_DIR = "foreign-packet";
    if (mutation === "budget") changed["timeout-minutes"] = 1;
    if (mutation === "cache" || mutation === "duplicate") {
      assert.throws(
        () => producerBefore("check.yml", "source-coverage", changed),
        assert.AssertionError,
      );
    } else {
      assert.notEqual(
        hash(producerBefore("check.yml", "source-coverage", changed)),
        ledger.checkJobs["source-coverage"],
      );
    }
  }
});

test("branch coverage cache bypass authenticates its sole command and preserves unrelated fields", () => {
  const live = workflow("full-qualification.yml").jobs["branch-coverage"];
  const before = beforeCoverageCacheBypass(live, "branch");
  assert.notEqual(hash(before), hash(live));
  for (const mutation of ["cache", "duplicate", "command", "budget"] as const) {
    const changed = structuredClone(live);
    const report = changed.steps.find(
      (step: { name?: string }) => step.name === "Branch coverage report",
    );
    if (mutation === "cache") report.run = "vp run --workspace-root coverage:source:branch";
    if (mutation === "duplicate") changed.steps.push(structuredClone(report));
    if (mutation === "command") report.run += " --foreign";
    if (mutation === "budget") changed["timeout-minutes"] = 1;
    if (mutation === "budget")
      assert.notEqual(hash(beforeCoverageCacheBypass(changed, "branch")), hash(before));
    else assert.throws(() => beforeCoverageCacheBypass(changed, "branch"), assert.AssertionError);
  }
});

test("the routing successor retains both whole historical jobs and rejects foreign edits", () => {
  const jobs = workflow("check.yml").jobs;
  for (const id of ["iteration-plan", "full-qualification"] as const) {
    assert.equal(hash(beforeV1ReleaseRouting(jobs[id], id)), ledger.checkJobs[id]);
    const changed = structuredClone(jobs[id]);
    changed["timeout-minutes"] = 1;
    assert.notEqual(hash(beforeV1ReleaseRouting(changed, id)), ledger.checkJobs[id]);
  }
  const plan = jobs["iteration-plan"];
  for (const mutation of ["output", "flag", "helper", "duplicate-plan"] as const) {
    const changed = structuredClone(plan);
    if (mutation === "output") changed.outputs["v1-completeness-required"] = "${{ false }}";
    if (mutation === "flag")
      changed.steps.find((step: { id?: string }) => step.id === "plan").env.RELEASE_QUALIFICATION =
        "${{ true }}";
    if (mutation === "helper") {
      const checkout = changed.steps.find(
        (step: { with?: Record<string, unknown> }) =>
          typeof step.with?.["sparse-checkout"] === "string" &&
          step.with["sparse-checkout"].includes("full-qualification-channel.ts"),
      );
      checkout.with["sparse-checkout"] += "/foreign/source.ts\n";
    }
    if (mutation === "duplicate-plan")
      changed.steps.push(
        structuredClone(changed.steps.find((step: { id?: string }) => step.id === "plan")),
      );
    assert.throws(() => beforeV1ReleaseRouting(changed, "iteration-plan"), assert.AssertionError);
  }
  for (const mutation of ["needs", "input"] as const) {
    const changed = structuredClone(jobs["full-qualification"]);
    if (mutation === "needs") delete changed.needs;
    else changed.with["enforce-v1-complete"] = "${{ false }}";
    assert.throws(
      () => beforeV1ReleaseRouting(changed, "full-qualification"),
      assert.AssertionError,
    );
  }
});

test("resource restoration refuses unreviewed selectors and retains unrelated producer mutations", () => {
  for (const id of ["fmt-rust", "check-js"]) {
    const live = workflow("check.yml").jobs[id];
    assert.throws(
      () => producerBefore("check.yml", id, { ...live, "runs-on": "unreviewed-runner" }),
      assert.AssertionError,
    );
    for (const key of ["condition", "command", "budget"] as const) {
      const changed = structuredClone(live);
      if (key === "condition") changed.if = "${{ false }}";
      else if (key === "budget") changed["timeout-minutes"] = 1;
      else changed.steps.at(-1).run = "echo unreviewed";
      assert.notEqual(hash(producerBefore("check.yml", id, changed)), ledger.checkJobs[id]);
    }
  }
  const formatter = structuredClone(workflow("check.yml").jobs["fmt-rust"]);
  formatter.steps.find((step: { uses?: string }) =>
    step.uses?.startsWith("dtolnay/rust-toolchain@"),
  )!.with.toolchain = "unreviewed-toolchain";
  assert.notEqual(
    hash(producerBefore("check.yml", "fmt-rust", formatter)),
    ledger.checkJobs["fmt-rust"],
  );
  const name = "pr-rust-products.yml";
  const id = "rust-feature-tests";
  const live = workflow(name).jobs[id];
  for (const key of ["runner", "concurrency"] as const) {
    const changed = structuredClone(live);
    if (key === "runner") changed["runs-on"] = "windows-2025";
    else changed.env.CARGO_BUILD_JOBS = "4";
    assert.throws(() => producerBefore(name, id, changed), assert.AssertionError);
  }
  for (const key of ["condition", "command"] as const) {
    const changed = structuredClone(live);
    if (key === "condition") changed.if = "${{ false }}";
    else changed.steps.at(-1).run += " --unreviewed";
    assert.notEqual(
      hash(producerBefore(name, id, changed)),
      ledger.workflows[name].producers[id],
      "a resource-only inverse must not erase changed workload or execution policy",
    );
  }
});

test("the final report retains its required context, dependencies and complete advisory recipe", () => {
  const report = structuredClone(workflow("check.yml").jobs["test-report"]);
  const before = ledger.testReport;
  assert.equal(report.steps[2].run, "node tools/support/compat/github/composed-check-report.ts");
  assert.deepEqual(report.steps[2].env, before.steps[2].env);
  const key = "/tools/support/compat/github/require-needs-success.ts\n";
  const extra = [
    "composed-check-report.ts",
    "composed-check-packet.ts",
    "require-rust-tier.ts",
    "canonical-corpus-selection.mjs",
    "plan-source-checks.ts",
  ]
    .map((file) => "/tools/support/compat/github/" + file + "\n")
    .join("");
  assert.equal(
    report.steps[0].with["sparse-checkout"],
    before.steps[0].with["sparse-checkout"].replace(key, key + extra),
  );
  // Authenticate both sole replacements before the complete historical check.
  report.steps[0].with["sparse-checkout"] = before.steps[0].with["sparse-checkout"];
  report.steps[2].run = before.steps[2].run;
  assert.deepEqual(report, before);
});

test("plain result contracts load before optional YAML dependencies are installed", (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "vize-result-contract-no-deps-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  writeFileSync(join(scratch, "package.json"), JSON.stringify({ type: "module" }));
  const entry = join(scratch, "composed-report-contract.ts");
  cpSync(new URL("./support/composed-report-contract.ts", import.meta.url), entry);
  // Refuse every YAML entrypoint so ancestor or globally installed packages cannot hide a leak.
  mkdirSync(join(scratch, "node_modules/yaml"), { recursive: true });
  writeFileSync(join(scratch, "node_modules/yaml/package.json"), JSON.stringify({ exports: {} }));
  const blockedEntry = join(scratch, "reject-yaml-import.mts");
  cpSync(new URL("./programs/reject-yaml-import.mts", import.meta.url), blockedEntry);
  const blocked = spawnSync(process.execPath, [blockedEntry], {
    cwd: scratch,
    encoding: "utf8",
  });
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/);
  execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("./programs/composed-result-contract.mts", import.meta.url)),
      pathToFileURL(entry).href,
      JSON.stringify(workflow("pr-source-checks.yml")),
    ],
    {
      cwd: scratch,
      stdio: "pipe",
    },
  );
});
