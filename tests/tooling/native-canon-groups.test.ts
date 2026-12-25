import { beforeRoleNames, recordedBytes } from "../../.x/support/role-move-source.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { parse, parseAllDocuments } from "yaml";
import { nativeCanonStepEnabled as enabled } from "./support/native-canon-step-condition.ts";
import {
  nativeCanonGroups,
  planNativeRuntime,
} from "../../.x/support/compat/github/plan-native-runtime.ts";

type Step = {
  name: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root));
const fixture = "tests/_fixtures/tooling/native-canon-groups/";
const source = JSON.parse(read(fixture + "source.json").toString());
const originalBytes = gunzipSync(read(fixture + "original-action.yml.gz"));
const original = parse(originalBytes.toString()) as { runs: { steps: Step[] } };
// The original action names every folder and crate as before the role folders.
const action = parse(
  beforeRoleNames(read(".github/actions/test-native-canon/action.yml").toString()),
) as {
  inputs: { group: { default: string } };
  runs: { steps: Step[] };
};
const suffix = "${{ inputs.group != 'all' && format('-{0}', inputs.group) || '' }}";
const groupLabel =
  "${{ matrix.group && matrix.group != 'all' && format('/{0}', matrix.group) || '' }}";
const groupSuffix =
  "${{ matrix.group && matrix.group != 'all' && format('-{0}', matrix.group) || '' }}";
const preparation = "Install locked Vue dependency and pinned syntax corpus";
const guard = "Require a known native Canon contract group";
// Steps added after the split are outside the original action's contract.
const added = new Map([
  ["Test the stable TypeScript 7.1.2 mapper CLI and editor contracts", "beta-editor"],
  ["Install the pinned Bun host", "beta-editor"],
  ["Run Vize on a machine with Bun and without Node.js", "beta-editor"],
  ["Compare bun check with tsc on every pinned content-mapper project", "beta-editor"],
  ["Check TypeScript 7.1.2 snapshot identity and diagnostic exits", "snapshots"],
]);

function body(step: Step, group: string): Omit<Step, "if"> {
  const result = structuredClone(step);
  delete result.if;
  if (typeof result.with?.name === "string")
    result.with.name = result.with.name.replace(suffix, group === "all" ? "" : "-" + group);
  return result;
}

// These three historical tests require the original 7.0.2 provider even
// after a shared runtime upgrade. All other step fields stay byte-for-byte.
const historical = new Set([
  "Test complete native snapshot text and owner refusals",
  "Test real compiler-kind diagnostics against complete native pull packets",
  "Test complete malformed project membership with the actual CLI",
]);
function expectedBody(step: Step, group: string) {
  const result = body(step, group);
  if (historical.has(step.name)) {
    result.env = {
      ...result.env,
      CORSA_PATH: "${{ github.workspace }}/tests/node_modules/historical-checker-linux-x64/lib/tsc",
    };
  }
  return result;
}

test("historical native roles stay pinned independently of the shared runtime", () => {
  const manifest = JSON.parse(read("tests/package.json").toString());
  const lock = parseAllDocuments(read("pnpm-lock.yaml").toString())[1]!;
  assert.deepEqual(lock.errors, []);
  const locked = lock.toJS().importers.tests.optionalDependencies;
  for (const platform of ["darwin", "linux", "win32"]) {
    for (const arch of ["arm64", "x64"]) {
      const name = `historical-checker-${platform}-${arch}`;
      const version = `@typescript/typescript-${platform}-${arch}@7.0.2`;
      const specifier = `npm:${version}`;
      assert.equal(manifest.optionalDependencies[name], specifier);
      assert.deepEqual(locked[name], { specifier, version });
    }
  }
  assert.equal(original.runs.steps.filter((step) => historical.has(step.name)).length, 3);
});

function combinations(matrix: ReturnType<typeof planNativeRuntime>["matrix"]) {
  const { group: groups = ["all"], exclude = [] } = matrix as typeof matrix & {
    group?: readonly string[];
    exclude?: readonly { lane: string; group: string }[];
  };
  return matrix.lane.flatMap((lane) =>
    groups
      .filter((group) => !exclude.some((row) => row.lane === lane && row.group === group))
      .map((group) => ({ lane, group })),
  );
}

// Reconstruct the original command bytes by reversing exactly five Rust
// module renames. Every filter must still appear once in the current script.
function originalMapperSelectors(file: string): Buffer {
  // Splitting the checker into crates changed the commands of some scripts.
  const bytes = Buffer.from(
    beforeRoleNames(recordedBytes(file, read(file)).toString("utf8")),
  );
  if (
    file !==
    ".github/actions/test-native-canon/scripts/test-guarded-listeners-and-generic-component-casts-with-the-authenticate.sh"
  )
    return bytes;
  let text = bytes.toString("utf8");
  for (const [name, suffix] of Object.entries({
    callback_ref_lazy_globals: "14779",
    runtime_null_use: "14812",
    imported_ref_slots: "14815",
    tanstack_cell_context_slots: "14824",
    relative_sibling_slots: "14835",
  })) {
    const current = "content_mapper_tsgo_cli::" + name + "::";
    assert.equal(text.split(current).length, 2, current);
    text = text.replace(current, "content_mapper_tsgo_cli::" + name + "_" + suffix + "::");
  }
  return Buffer.from(text);
}

test("the whole original action and every original script retain authenticated bytes", () => {
  assert.equal(source.revision, "ac4b83e088535554ff37c4862c71acb13fe07534");
  assert.equal(source.actionPath, ".github/actions/test-native-canon/action.yml");
  assert.equal(originalBytes.length, source.actionBytes);
  assert.equal(createHash("sha256").update(originalBytes).digest("hex"), source.actionSha256);
  assert.equal(
    createHash("sha1").update(`blob ${originalBytes.length}\0`).update(originalBytes).digest("hex"),
    source.actionGitBlob,
  );
  assert.equal(source.scripts.length, 33);
  for (const script of source.scripts) {
    const bytes = originalMapperSelectors(script.path);
    assert.equal(bytes.length, script.bytes, script.path);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), script.sha256, script.path);
  }
});

test("default all preserves every original step, order and failure/cancellation behavior", () => {
  assert.equal(action.inputs.group.default, "all");
  // Equivalent operator spacing must select the same complete ordered suite.
  const compact = action.runs.steps.map((step) => ({
    ...step,
    if: step.if?.replace(/\s*(==|!=|&&|\|\|)\s*/gu, "$1"),
  }));
  for (const candidates of [action.runs.steps, compact]) {
    const steps = candidates.filter(
      (step) =>
        step.name !== guard &&
        !added.has(step.name) &&
        ["success", "failure", "cancelled"].some((state) =>
          ["success", "failure", "skipped"].some((callback) =>
            enabled(step, "all", state, callback),
          ),
        ),
    );
    assert.equal(steps.length, original.runs.steps.length);
    for (const [index, old] of original.runs.steps.entries()) {
      const next = steps[index]!;
      assert.deepEqual(body(next, "all"), expectedBody(old, "all"), old.name);
      for (const state of ["success", "failure", "cancelled"])
        for (const callback of ["success", "failure", "skipped"])
          assert.equal(enabled(next, "all", state, callback), enabled(old, "all", state, callback));
    }
  }
});

test("four isolated groups execute every original validation exactly once", () => {
  const counts = new Map<string, number>();
  for (const group of nativeCanonGroups) {
    const selected = action.runs.steps.filter((step) => enabled(step, group));
    for (const step of selected) {
      if (step.name === guard) continue;
      if (added.has(step.name)) {
        assert.equal(group, added.get(step.name), step.name);
        counts.set(step.name, (counts.get(step.name) ?? 0) + 1);
        continue;
      }
      if (!step.run) continue;
      const old = original.runs.steps.find((candidate) => candidate.name === step.name);
      assert.ok(old, step.name);
      assert.deepEqual(body(step, group), expectedBody(old, group), step.name);
      counts.set(step.name, (counts.get(step.name) ?? 0) + 1);
    }
    const prepare = selected.findIndex((step) => step.name === preparation);
    if (group === "snapshots") assert.equal(prepare, -1, "snapshot order predates Vue setup");
    else {
      assert.ok(prepare >= 0);
      assert.equal(
        selected.slice(0, prepare).filter((step) => step.run && step.name !== guard).length,
        0,
      );
    }
  }
  for (const step of original.runs.steps.filter((step) => step.run))
    assert.equal(counts.get(step.name), step.name === preparation ? 3 : 1, step.name);
  for (const name of added.keys()) assert.equal(counts.get(name), 1, name);
});

test("every group retains complete native observations under distinct artifact names", () => {
  const names = new Set<string>();
  const capture = original.runs.steps.find(
    (step) => step.name === "Preserve actual native inputs and responses",
  )!;
  for (const group of nativeCanonGroups) {
    const uploads = action.runs.steps.filter(
      (step) => enabled(step, group) && step.uses?.startsWith("actions/upload-artifact@"),
    );
    const retained = uploads.find((step) => step.name === capture.name);
    assert.ok(retained, group);
    assert.deepEqual(retained.with?.path, capture.with?.path);
    assert.equal(retained.with?.["retention-days"], capture.with?.["retention-days"]);
    assert.equal(enabled(retained, group, "failure"), true, group);
    assert.equal(enabled(retained, group, "cancelled"), true, group);
    for (const step of uploads) {
      const name = body(step, group).with?.name;
      assert.equal(typeof name, "string");
      assert.ok(!names.has(String(name)), String(name));
      names.add(String(name));
    }
  }
});

test("an actual group guard accepts all supported calls and refuses unknown or empty groups", () => {
  const script = fileURLToPath(
    new URL(
      ".github/actions/test-native-canon/scripts/require-a-known-native-canon-contract-group.sh",
      root,
    ),
  );
  for (const group of [
    "all",
    ...nativeCanonGroups,
    "",
    "unknown",
    "snapshots; exit 0",
    "all\nunknown",
  ]) {
    const result = spawnSync("bash", [script], {
      encoding: "utf8",
      env: { ...process.env, NATIVE_CANON_GROUP: group },
    });
    assert.equal(result.status === 0, ["all", ...nativeCanonGroups].includes(group), group);
  }
});

test("every Canon trigger selects all four groups and other native lanes retain one job", () => {
  for (const [paths, rust] of [
    [[], undefined],
    [["typechecker/typechecker/src/project.rs"], undefined],
    [[".github/actions/test-native-canon/action.yml"], undefined],
    [["shared/shared_lib/src/lib.rs"], { packages: ["vize_typechecker"] }],
  ] as const) {
    const plan = planNativeRuntime(paths, rust);
    assert.equal(plan.run, true);
    const rows = combinations(plan.matrix);
    assert.deepEqual(
      rows.filter((row) => row.lane === "canon").map((row) => row.group),
      [...nativeCanonGroups],
    );
    for (const lane of plan.matrix.lane.filter((lane) => lane !== "canon"))
      assert.deepEqual(
        rows.filter((row) => row.lane === lane),
        [{ lane, group: "all" }],
      );
  }
  const unrelated = planNativeRuntime(["README.md"]);
  assert.equal(unrelated.run, false);
  assert.deepEqual(combinations(unrelated.matrix), [{ lane: "none", group: "all" }]);
});

test("grouped jobs keep the original runner, 15-minute bound, capture and aggregate gate", () => {
  const workflow = parse(read(".github/workflows/pr-source-checks.yml").toString());
  const job = workflow.jobs["pr-native-runtime"];
  assert.equal(
    job["runs-on"],
    "${{ matrix.lane != 'none' && 'blacksmith-16vcpu-ubuntu-2404' || 'ubuntu-24.04' }}",
  );
  assert.equal(job["timeout-minutes"], 15);
  assert.equal(job.env.CARGO_BUILD_JOBS, "12");
  assert.equal(job.env.TEST_CASES_JOB, "Native runtime (${{ matrix.lane }}" + groupLabel + ")");
  assert.equal(
    job.env.VIZE_TEST_CASES,
    "test-cases-native-${{ matrix.lane }}" + groupSuffix + ".json",
  );
  const run = job.steps.find((step: Step) => step.uses === "./.github/actions/test-native-canon");
  assert.deepEqual(run.with, { group: "${{ matrix.group || 'all' }}" });
  const collect = job.steps.find(
    (step: Step) => step.uses === "./.github/actions/collect-job-test-cases",
  );
  assert.equal(
    collect.with.artifact,
    "test-cases-native-${{ matrix.lane }}" + groupSuffix + "-${{ github.run_attempt }}",
  );
  const render = (template: string, matrix: { lane: string; group: string }) =>
    template.replace(/\$\{\{\s*(.*?)\s*\}\}/gu, (match, expression: string) => {
      if (!expression.includes("matrix.")) return match;
      return String(
        compileFunction("return (" + expression + ");", ["matrix", "format"])(
          matrix,
          (format: string, value: string) => format.replace("{0}", value),
        ),
      );
    });
  const rows = combinations(planNativeRuntime([]).matrix);
  assert.equal(new Set(rows.map((row) => render(job.name, row))).size, rows.length);
  assert.equal(new Set(rows.map((row) => render(collect.with.artifact, row))).size, rows.length);
  for (const row of rows.filter((row) => row.lane !== "canon"))
    assert.equal(render(job.name, row), `Native runtime (${row.lane})`);
});
