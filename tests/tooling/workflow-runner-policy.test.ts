import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { parse, parseDocument } from "yaml";

import { readWorkflowEntries } from "../../.x/ci/commands/workflow-catalog.ts";
import { readRepoFile, root } from "./support/github-workflows.ts";
import { plannedBusyRunner, plannedRunnerCondition } from "./support/planned-runner.ts";
import { sourceRunnerChanges } from "./support/source-validation-runners.ts";

const approvedRunnerLabels = new Set([
  "blacksmith-12vcpu-macos-15",
  "blacksmith-32vcpu-ubuntu-2204",
  "blacksmith-32vcpu-ubuntu-2404",
  "blacksmith-32vcpu-windows-2025",
  // Compatibility jobs need runner architectures or images unavailable from Blacksmith.
  "macos-15-intel",
  "ubuntu-22.04",
  "ubuntu-22.04-arm",
  "windows-11-arm",
  "windows-2025-vs2026",
  // WSL2 needs nested virtualization, which Blacksmith Windows runners lack
  // (HCS ERROR_NOT_SUPPORTED when registering the distribution).
  "windows-2025",
]);

// Zero-compute plan and report jobs run on hosted Ubuntu so they never wait
// behind 32-vCPU build jobs at the Blacksmith concurrency cap (see #10975).
// They only read plans, gate `needs`, or publish reports: no Rust toolchain,
// sticky disk or build cache.
const hostedZeroComputeJobs: Readonly<Record<string, readonly string[]>> = {
  "check.yml": ["iteration-plan", "test-report"],
  "01-rust-feature-tests.yml": ["rust-feature-plan"],
  "11-workflow-health.yml": ["report"],
  "06-browser-oracles.yml": ["changes"],
  // Queue cleanup frees Blacksmith slots, so it must not wait for one itself.
  "cleanup-obsolete-merge-groups.yml": ["cleanup"],
  "parcel-transformer.yml": ["native-plugin-matrix", "native-plugin-pack", "native-plugin-publish"],
  "pr-rust-checks.yml": [],
  "pr-rust-products.yml": [],
  "pr-source-checks.yml": ["pr-source-plan", "affected-tooling-report"],
  "title-policy.yml": ["issue-pr-title-policy"],
};
const hostedZeroComputeRunner = "ubuntu-24.04";

// Build-free planner and policy jobs take the smallest Blacksmith class: they
// finish in seconds, and a 32-vCPU slot spent on them delays a build job at
// the pool's concurrency cap. No Rust toolchain, sticky disk or build cache.
const smallRunnerJobs: Readonly<Record<string, readonly string[]>> = {
  "04-content-mapper-bindings.yml": ["verify"],
  "07-level-dependencies.yml": ["level-dependencies"],
  "08-nuxt-styles.yml": ["plan"],
  "08-vite-plus-types.yml": ["real-vite-plugin-types"],
  "10-musea-browser.yml": ["plan"],
  "11-zizmor.yml": ["plan", "zizmor"],
  "parcel-transformer.yml": ["packaging-changes"],
  "release-smoke-contracts.yml": ["bun-planner", "node-planner-baseline"],
};
const smallRunner = "blacksmith-4vcpu-ubuntu-2404";
const pairedQualificationRunner = "blacksmith-16vcpu-ubuntu-2404";
const pairedQualificationJobs: Readonly<Record<string, string>> = {
  "07-native-script-checker-products.yml": "native-script-checker-products",
  "07-script-import-products.yml": "original-import-products",
};
// Jobs that run at most 8 ways take the 16-vCPU validation pool instead of a
// 32-vCPU slot.
const validationPoolJobs: Readonly<Record<string, readonly string[]>> = {
  "pr-performance-observation.yml": ["observe"],
};
const validationRunner = "blacksmith-16vcpu-ubuntu-2404";
// Jobs sized down from the 32-vCPU class on their Blacksmith CPU and memory
// history: each used well under half its cores with low peak memory.
const lightRunner = "blacksmith-8vcpu-ubuntu-2404";
const rightsizedJobs: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "03-code-runs.yml": { native: lightRunner },
  "03-typecheck-vs-vue-tsc.yml": { contracts: lightRunner },
  "03-vscode-startup.yml": { smoke: lightRunner },
  "03-xray-runtime-calibration.yml": { calibration: lightRunner },
  "05-vscode-vsix.yml": { validate: lightRunner },
  "05-vscode-workspace-server.yml": { linux: lightRunner },
  "07-ir-pass-composition.yml": { "lint-ranking": lightRunner },
  "07-proofs.yml": {
    "css-string-bodies": lightRunner,
    "l3-reference": lightRunner,
    "position-index": lightRunner,
    "source-coordinates": lightRunner,
    "utf8-well-formedness": lightRunner,
  },
  "07-style-module-products.yml": { "authored-coordinates": lightRunner },
  "07-upstream-style-products.yml": { products: lightRunner },
  "08-nuxt-styles.yml": { "nuxt-style-build": lightRunner },
  "08-rspack.yml": { browser: validationRunner },
  "08-vite-plus.yml": {
    consumers: lightRunner,
    "lint-consumers": lightRunner,
    "task-cache": lightRunner,
  },
  "08-vitest.yml": { consumers: lightRunner },
  "09-eslint-plugin.yml": { "supported-consumer": lightRunner },
  "10-musea-browser.yml": { "musea-browser": lightRunner },
  "deploy-docs.yml": { deploy: lightRunner },
  "rust-pr-target-seed.yml": {
    "js-native-target-seed": lightRunner,
    "seed-vp-bootstrap": lightRunner,
    "wasm-check-target-seed": lightRunner,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function valuesForMatrixKey(value: unknown, key: string): string[] {
  if (Array.isArray(value)) return value.flatMap((entry) => valuesForMatrixKey(entry, key));
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([candidate, entry]) =>
    candidate === key && typeof entry === "string" ? [entry] : valuesForMatrixKey(entry, key),
  );
}

function workflowRunnerLabels(
  source: string,
  hostedJobs: readonly string[] = [],
  file = "",
  smallJobs: readonly string[] = [],
): string[] {
  const workflow = parse(source) as unknown;
  assert.ok(isRecord(workflow) && isRecord(workflow.jobs), "workflow must define jobs");
  return Object.entries(workflow.jobs).flatMap(([id, value]) => {
    assert.ok(isRecord(value), "workflow job must be a mapping");
    // This read-only release gate installs auditors but builds no products.
    // It must remain available while native build runners are saturated.
    if (
      (file === "11-dependency-audit.yml" && id === "audit") ||
      (file === "11-development-inventory.yml" && id === "inventory")
    ) {
      assert.equal(value["runs-on"], "ubuntu-24.04");
      assert.deepEqual(workflow.permissions, { contents: "read" });
      assert.equal(value.permissions, undefined);
      assert.equal(value["continue-on-error"], undefined);
      return [];
    }
    if (pairedQualificationJobs[file] === id && value["runs-on"] === pairedQualificationRunner) {
      assert.equal(value["timeout-minutes"], 30);
      assert.deepEqual(value.env, {
        CARGO_BUILD_JOBS: "12",
        CARGO_INCREMENTAL: "0",
        RUST_MIN_STACK: "16777216",
        RUSTUP_TOOLCHAIN: "1.100.0",
      });
      assert.equal(value.strategy, undefined);
      assert.equal(value["continue-on-error"], undefined);
      return [];
    }
    if (file === "check.yml" && id === "fmt-rust") {
      // rustfmt reads source without compiling it or using a sticky build disk.
      assert.equal(value["runs-on"], "ubuntu-24.04");
      return [];
    }
    const sourceRunner = sourceRunnerChanges.find(
      (row) => row.workflow === `.github/workflows/${file}` && row.job === id,
    );
    if (sourceRunner && sourceRunner.after === value["runs-on"]) return [];
    if (file === "01-patina-document-phase.yml" && id === "mixed-document") {
      assert.equal(value["runs-on"], "blacksmith-16vcpu-ubuntu-2404");
      return [];
    }
    if (file === "03-imported-props.yml" && id === "measure") {
      // This native comparison deliberately reproduces 16-worker contention
      // and qualifies the original Windows host through a fixed choice.
      assert.equal(
        value["runs-on"],
        "${{ inputs.platform == 'windows' && 'blacksmith-32vcpu-windows-2025' || 'blacksmith-16vcpu-ubuntu-2404' }}",
      );
      const on = workflow.on;
      assert.ok(isRecord(on) && isRecord(on.workflow_dispatch));
      const inputs = on.workflow_dispatch.inputs;
      assert.ok(isRecord(inputs) && isRecord(inputs.platform));
      assert.deepEqual(inputs.platform, {
        description: "Native host for the exact-source comparison",
        type: "choice",
        options: ["linux", "windows"],
        default: "linux",
      });
      return [];
    }
    if (file === "03-vite-client-resolution.yml" && id === "measure") {
      assert.equal(value["runs-on"], "${{ matrix.runner }}");
      assert.ok(isRecord(value.strategy));
      assert.equal(value.strategy["fail-fast"], false);
      assert.deepEqual(value.strategy.matrix, {
        node: ["24.14.0", "26.13.1"],
        runner: [
          "blacksmith-32vcpu-windows-2025",
          "blacksmith-4vcpu-ubuntu-2404",
          "blacksmith-16vcpu-ubuntu-2404",
        ],
      });
      return [];
    }
    if (file === "07-vue-tsc-shutdown.yml" && id === "comparison") {
      // The independent oracle compares the affected Blacksmith host with the
      // hosted runtime control. Neither lane runs Vize or builds native code.
      assert.equal(value["runs-on"], "${{ matrix.runner }}");
      assert.ok(isRecord(value.strategy));
      assert.equal(value.strategy["fail-fast"], false);
      assert.deepEqual(value.strategy.matrix, {
        runner: ["ubuntu-24.04", "blacksmith-4vcpu-ubuntu-2404"],
      });
      assert.equal(value["continue-on-error"], undefined);
      return [];
    }
    if (file === "shipped-profile-measure.yml" && id === "measure") {
      assert.equal(typeof value["runs-on"], "string");
      assert.match(
        value["runs-on"] as string,
        /^\$\{\{\s*inputs\.runner\s*\|\|\s*'blacksmith-32vcpu-ubuntu-2404'\s*\}\}$/u,
      );
      const on = workflow.on;
      assert.ok(isRecord(on) && isRecord(on.workflow_dispatch));
      const inputs = on.workflow_dispatch.inputs;
      assert.ok(isRecord(inputs) && isRecord(inputs.runner));
      assert.equal(inputs.runner.type, "choice");
      assert.equal(inputs.runner.required, false);
      assert.equal(inputs.runner.default, "blacksmith-32vcpu-ubuntu-2404");
      assert.deepEqual(inputs.runner.options, [
        "blacksmith-32vcpu-ubuntu-2404",
        "blacksmith-16vcpu-ubuntu-2404",
      ]);
      return [];
    }
    if (file === "07-style-module-products.yml" && id === "nearest-line-starts") {
      // Kani's ARM64 binary requires glibc 2.39. The x86 byte search uses CPUID.
      assert.equal(value["runs-on"], "blacksmith-32vcpu-ubuntu-2404-arm", id);
      return [];
    }
    if (file === "v1-supported-matrix.yml" && id === "compiler-vdom-five-case") {
      // Only the reviewed Linux ARM64 producer needs a label outside the shared list.
      assert.equal(value["runs-on"], "${{ matrix.runner }}");
      assert.ok(isRecord(value.strategy));
      const runners = valuesForMatrixKey(value.strategy.matrix, "runner");
      assert.deepEqual([...new Set(runners)].sort(), [
        "blacksmith-12vcpu-macos-15",
        "blacksmith-32vcpu-ubuntu-2404",
        "blacksmith-32vcpu-ubuntu-2404-arm",
        "blacksmith-32vcpu-windows-2025",
        "macos-15-intel",
        "windows-11-arm",
      ]);
      return runners.filter((runner) => runner !== "blacksmith-32vcpu-ubuntu-2404-arm");
    }
    if (file === "v1-supported-matrix.yml" && id === "compiler-musl") {
      // Alpine qualification runs each musl image on a native host of its architecture.
      assert.equal(value["runs-on"], "${{ matrix.runner }}");
      assert.ok(isRecord(value.strategy));
      assert.deepEqual(valuesForMatrixKey(value.strategy.matrix, "runner"), [
        "blacksmith-32vcpu-ubuntu-2404",
        "blacksmith-32vcpu-ubuntu-2404-arm",
      ]);
      return [];
    }
    if (hostedJobs.includes(id)) {
      assert.equal(value["runs-on"], hostedZeroComputeRunner, id);
      return [];
    }
    if (smallJobs.includes(id)) {
      assert.equal(value["runs-on"], smallRunner, id);
      return [];
    }
    if (validationPoolJobs[file]?.includes(id)) {
      assert.equal(value["runs-on"], validationRunner, id);
      return [];
    }
    // A planner-selected skip runs hosted; the selected path is the busy runner.
    if (plannedRunnerCondition(file, id, value["runs-on"])) return [plannedBusyRunner];
    const declared = Array.isArray(value["runs-on"]) ? value["runs-on"] : [value["runs-on"]];
    const strategy = isRecord(value.strategy) ? value.strategy : {};
    const labels = declared.flatMap((runner) => {
      if (typeof runner !== "string") return [];
      const matrixKeys = [...runner.matchAll(/matrix\.(?:[A-Za-z0-9_-]+\.)*([A-Za-z0-9_-]+)/g)].map(
        (match) => match[1]!,
      );
      if (matrixKeys.length === 0) return [runner];
      const resolved = matrixKeys.flatMap((key) => valuesForMatrixKey(strategy.matrix, key));
      if (resolved.length === 0 && typeof strategy.matrix === "string") {
        // Generated matrices are validated by their typed planner contract.
        assert.match(strategy.matrix, /^\$\{\{\s*fromJSON\(.+\)(?:\.[\w-]+)*\s*\}\}$/u);
        return [];
      }
      assert.ok(resolved.length > 0, `cannot resolve runner matrix expression: ${runner}`);
      return resolved;
    });
    const rightsized = rightsizedJobs[file]?.[id];
    if (!rightsized) return labels;
    assert.ok(labels.includes(rightsized), `${file}: ${id} must run on ${rightsized}`);
    return labels.filter((runner) => runner !== rightsized);
  });
}

test("non-release workflows use reviewed build, source validation and planner runners", () => {
  const violations = readWorkflowEntries(root)
    .filter(({ groupId }) => groupId !== "02")
    .flatMap(({ file }) => {
      const source = readRepoFile(`.github/workflows/${file}`);
      return workflowRunnerLabels(source, hostedZeroComputeJobs[file], file, smallRunnerJobs[file])
        .filter((runner) => !approvedRunnerLabels.has(runner))
        .map((runner) => `${file}: ${runner}`);
    });
  assert.deepEqual(violations, []);
});

test("runner policy parses multiline and matrix declarations", () => {
  const source = `
jobs:
  direct:
    runs-on:
      - blacksmith-32vcpu-ubuntu-2404
  matrix:
    strategy:
      matrix:
        include:
          - runner: blacksmith-32vcpu-ubuntu-2404
          - runner: blacksmith-8vcpu-ubuntu-2404
    runs-on: \${{ matrix.runner }}
`;
  assert.deepEqual(workflowRunnerLabels(source), [
    "blacksmith-32vcpu-ubuntu-2404",
    "blacksmith-32vcpu-ubuntu-2404",
    "blacksmith-8vcpu-ubuntu-2404",
  ]);
  assert.deepEqual(
    workflowRunnerLabels(source).filter((runner) => !approvedRunnerLabels.has(runner)),
    ["blacksmith-8vcpu-ubuntu-2404"],
  );
});

test("the isolated Vue oracle retains both exact runner controls without ignored failures", () => {
  const file = "07-vue-tsc-shutdown.yml";
  const source = readRepoFile(`.github/workflows/${file}`);
  assert.deepEqual(workflowRunnerLabels(source, [], file), []);
  for (const [keys, value] of [
    [["runs-on"], "blacksmith-32vcpu-ubuntu-2404"],
    [["strategy", "fail-fast"], true],
    [["strategy", "matrix", "runner"], ["ubuntu-24.04"]],
    [
      ["strategy", "matrix", "runner"],
      ["ubuntu-24.04", "unreviewed-runner"],
    ],
    [["continue-on-error"], true],
  ] as const) {
    const document = parseDocument(source);
    document.setIn(["jobs", "comparison", ...keys], value);
    assert.throws(() => workflowRunnerLabels(document.toString(), [], file));
  }
});

test("imported-props qualification keeps the exact reviewed hosts and selector", () => {
  const file = "03-imported-props.yml";
  const source = readRepoFile(`.github/workflows/${file}`);
  assert.deepEqual(workflowRunnerLabels(source, [], file), []);
  const changed: [readonly string[], unknown][] = [
    [["jobs", "measure", "runs-on"], "blacksmith-32vcpu-ubuntu-2404"],
    [["jobs", "measure", "runs-on"], "${{ inputs.runner }}"],
    [["on", "workflow_dispatch", "inputs", "platform", "type"], "string"],
    [["on", "workflow_dispatch", "inputs", "platform", "default"], "windows"],
    [
      ["on", "workflow_dispatch", "inputs", "platform", "options"],
      ["linux", "windows", "unreviewed"],
    ],
  ];
  for (const [keys, value] of changed) {
    const document = parseDocument(source);
    document.setIn([...keys], value);
    assert.throws(() => workflowRunnerLabels(document.toString(), [], file));
  }
  for (const label of ["blacksmith-16vcpu-ubuntu-2404", "blacksmith-32vcpu-windows-2025"]) {
    assert.throws(() => workflowRunnerLabels(source.replace(label, "unreviewed-runner"), [], file));
  }
});

test("the validation pool accepts only exact reviewed source job selectors", () => {
  const missing = "jobs:\n  planner: {}\n";
  assert.throws(() => workflowRunnerLabels(missing, ["planner"], "unreviewed.yml"));
  assert.throws(() => workflowRunnerLabels(missing, [], "unreviewed.yml", ["planner"]));
  for (const row of sourceRunnerChanges) {
    const file = path.basename(row.workflow);
    const job = (id: string) => `jobs:\n  ${id}:\n    runs-on: ${row.after}\n`;
    assert.deepEqual(workflowRunnerLabels(job(row.job), [], file), []);
    for (const [source, filename] of [
      [job("unreviewed"), file],
      [job(row.job), "unreviewed.yml"],
    ])
      assert.throws(() => assert.deepEqual(workflowRunnerLabels(source!, [], filename), []));
  }
});

test("paired qualification runners require exact owned selectors and execution contracts", () => {
  for (const [file, id] of Object.entries(pairedQualificationJobs)) {
    const source = `jobs:
  ${id}:
    runs-on: ${pairedQualificationRunner}
    timeout-minutes: 30
    env:
      CARGO_BUILD_JOBS: "12"
      CARGO_INCREMENTAL: "0"
      RUST_MIN_STACK: "16777216"
      RUSTUP_TOOLCHAIN: "1.100.0"
`;
    assert.deepEqual(workflowRunnerLabels(source, [], file), []);
    for (const [before, after] of [
      ["timeout-minutes: 30", "timeout-minutes: 31"],
      ['CARGO_BUILD_JOBS: "12"', 'CARGO_BUILD_JOBS: "24"'],
      ['CARGO_INCREMENTAL: "0"', 'CARGO_INCREMENTAL: "1"'],
      ['RUST_MIN_STACK: "16777216"', 'RUST_MIN_STACK: "8388608"'],
      ['RUSTUP_TOOLCHAIN: "1.100.0"', 'RUSTUP_TOOLCHAIN: "stable"'],
      ["    env:", "    continue-on-error: true\n    env:"],
      ["    env:", "    strategy: {}\n    env:"],
    ])
      assert.throws(() => workflowRunnerLabels(source.replace(before!, after!), [], file));
    for (const [changed, filename] of [
      [source.replace(id, "unreviewed"), file],
      [source, "unreviewed.yml"],
    ])
      assert.throws(() => assert.deepEqual(workflowRunnerLabels(changed!, [], filename), []));
  }
});

test("the diagnostic client-resolution matrix keeps every pinned runtime and worker cell", () => {
  const file = "03-vite-client-resolution.yml";
  const source = readRepoFile(`.github/workflows/${file}`);
  assert.deepEqual(workflowRunnerLabels(source, [], file), []);
  for (const changed of [
    source.replace("blacksmith-16vcpu-ubuntu-2404", "unreviewed-runner"),
    source.replace("26.13.1", "24.14.0"),
    source.replace("fail-fast: false", "fail-fast: true"),
  ])
    assert.throws(() => workflowRunnerLabels(changed, [], file));
});

void test("the document-phase audit owns only its exact reviewed 16-vCPU job", () => {
  const file = "01-patina-document-phase.yml";
  const source = readRepoFile(`.github/workflows/${file}`);
  assert.deepEqual(workflowRunnerLabels(source, [], file), []);
  assert.throws(() => assert.deepEqual(workflowRunnerLabels(source, [], "other.yml"), []));
  assert.throws(() =>
    assert.deepEqual(
      workflowRunnerLabels(source.replace("mixed-document:", "other:"), [], file),
      [],
    ),
  );
  assert.throws(() =>
    workflowRunnerLabels(source.replace("blacksmith-16vcpu-ubuntu-2404", "unreviewed"), [], file),
  );
});

test("release measurement retains its default and restricts the explicit worker choice", () => {
  const file = "shipped-profile-measure.yml";
  const source = readRepoFile(`.github/workflows/${file}`);
  assert.deepEqual(workflowRunnerLabels(source, [], file), []);
  const whitespace = parseDocument(source);
  whitespace.setIn(
    ["jobs", "measure", "runs-on"],
    "${{  inputs.runner  ||  'blacksmith-32vcpu-ubuntu-2404'  }}",
  );
  assert.deepEqual(workflowRunnerLabels(whitespace.toString(), [], file), []);
  const changedRunner = parseDocument(source);
  changedRunner.setIn(
    ["jobs", "measure", "runs-on"],
    "${{ inputs.unreviewed || 'blacksmith-32vcpu-ubuntu-2404' }}",
  );
  const changedDefault = parseDocument(source);
  changedDefault.setIn(
    ["on", "workflow_dispatch", "inputs", "runner", "default"],
    "blacksmith-16vcpu-ubuntu-2404",
  );
  for (const changed of [
    source.replace("blacksmith-16vcpu-ubuntu-2404", "unreviewed-runner"),
    changedDefault.toString(),
    changedRunner.toString(),
  ])
    assert.throws(() => workflowRunnerLabels(changed, [], file));
});

test("the line-start proof requires its Linux ARM64 runner", () => {
  const file = "07-style-module-products.yml";
  const runner = "blacksmith-32vcpu-ubuntu-2404-arm";
  const job = (id: string, label: string) => `jobs:\n  ${id}:\n    runs-on: ${label}\n`;
  assert.deepEqual(workflowRunnerLabels(job("nearest-line-starts", runner), [], file), []);
  assert.throws(
    () => workflowRunnerLabels(job("nearest-line-starts", "ubuntu-22.04-arm"), [], file),
    /nearest-line-starts/u,
  );
  for (const [filename, id] of [
    [file, "scss-products"],
    ["other.yml", "nearest-line-starts"],
  ] as const) {
    assert.deepEqual(workflowRunnerLabels(job(id, runner), [], filename), [runner]);
  }
  assert.equal(approvedRunnerLabels.has(runner), false);
});

test("only reviewed planner conditions may route a job to hosted Ubuntu", () => {
  const job = (runner: string) => `jobs:\n  security-audit:\n    runs-on: ${runner}\n`;
  const reviewed =
    "${{ needs.iteration-plan.outputs.dependencies == 'true' && 'blacksmith-32vcpu-ubuntu-2404' || 'ubuntu-24.04' }}";
  assert.deepEqual(workflowRunnerLabels(job(reviewed), [], "check.yml"), [plannedBusyRunner]);
  for (const [file, runner] of [
    ["other.yml", reviewed],
    ["check.yml", reviewed.replace("dependencies", "engines")],
  ])
    assert.deepEqual(
      workflowRunnerLabels(job(runner), [], file).filter(
        (label) => !approvedRunnerLabels.has(label),
      ),
      [runner],
    );
});
