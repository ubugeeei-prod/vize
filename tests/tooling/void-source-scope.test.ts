import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import {
  planAffectedRust,
  readCargoMetadata,
} from "../../.x/support/compat/github/plan-affected-rust.ts";
import {
  planAffectedJs,
  readJsWorkspace,
} from "../../.x/support/compat/github/plan-affected-js.ts";
import { planPrChecks, prCheckOutputs } from "../../.x/support/compat/github/plan-pr-checks.ts";
import {
  isToolingOnlyInput,
  planSourceChecks,
} from "../../.x/support/compat/github/plan-source-checks.ts";
import {
  localImportInputs,
  planToolingTests,
} from "../../.x/support/compat/github/plan-tooling-tests.mjs";
import {
  inJavascriptRoots,
  inRustRoots,
  productRoots,
} from "../../.x/support/repository-layout.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cargoMetadata = readCargoMetadata(root);
const workspace = readJsWorkspace(root);
const inputs = [
  ".x/support/compat/void/void-vue-build.ts",
  ".x/support/compat/void/vite-server.ts",
];

for (const path of inputs) {
  test(`Void driver ${path} keeps tooling and the real compiler baseline`, () => {
    assert.equal(isToolingOnlyInput(path), true);
    assert.deepEqual(planSourceChecks([path]), {
      rust: false,
      js: false,
      tooling: true,
      playground: false,
    });
    assert.deepEqual(planAffectedRust(cargoMetadata, [path]).packages, []);
    assert.deepEqual(planAffectedJs(workspace, [path]).groups, []);
    for (const eventName of ["pull_request", "merge_group"]) {
      const selected = planPrChecks({
        paths: [path],
        labels: [],
        eventName,
        workspace,
        cargoMetadata,
      });
      assert.equal(selected.sourceContracts, true);
      assert.equal(prCheckOutputs(selected).rust, "true");
      assert.deepEqual(
        selected.rust.packages,
        eventName === "pull_request" ? ["vize_ast"] : planAffectedRust(cargoMetadata, []).packages,
      );
      assert.equal(selected.rust.featureTests, false);
      assert.deepEqual(selected.js.groups, []);
      assert.equal(selected.native.run, false);
    }
    const tooling = planToolingTests([path]);
    assert.ok(tooling.tests.includes("tests/tooling/void-source-scope.test.ts"));
  });
}

test("nearby Void fixtures, new drivers and shared source gates remain conservative", () => {
  for (const path of [
    ".x/support/compat/void/new-driver.ts",
    ".x/support/compat/void/fixtures/void-vue/package.json",
    ".x/support/compat/void/fixtures/void-vue/tsconfig.json",
    ".x/support/compat/nuxt/source-binding.mjs",
    ".github/workflows/08-void.yml",
    ".x/ci/workflows/08-void/workflow.pkl",
    "Cargo.lock",
  ]) {
    assert.equal(isToolingOnlyInput(path), false, path);
    assert.deepEqual(
      planSourceChecks([...inputs, path]),
      { rust: true, js: true, tooling: true, playground: true },
      path,
    );
  }
});

test("mixed changes preserve every actual product closure", () => {
  for (const path of [
    "typechecker/typechecker/src/lib.rs",
    "ffi/node/index.js",
    "builders/vite/src/index.ts",
    "tests/_fixtures/runtime.vue",
    "Cargo.lock",
  ]) {
    assert.deepEqual(
      planAffectedRust(cargoMetadata, [path, ...inputs]),
      planAffectedRust(cargoMetadata, [path]),
      path,
    );
    const before = planPrChecks({
      paths: [path],
      labels: [],
      eventName: "pull_request",
      workspace,
      cargoMetadata,
    });
    const mixed = planPrChecks({
      paths: [path, ...inputs],
      labels: [],
      eventName: "pull_request",
      workspace,
      cargoMetadata,
    });
    assert.deepEqual(mixed.rust, before.rust, path);
    assert.deepEqual(mixed.native, before.native, path);
    assert.deepEqual(
      mixed.js,
      { ...before.js, packages: [...new Set([...before.js.packages, ".x"])].sort() },
      path,
    );
  }
});

type RunStep = { run?: string; if?: unknown; "continue-on-error"?: unknown };
type VoidWorkflow = {
  on: Record<string, { paths?: string[] }>;
  jobs: Record<string, { "continue-on-error"?: unknown; steps: RunStep[] }>;
};
const commandText = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/[ \t]+/gu, " ") : "";
const requiredVoidCommands = [
  "vp run --no-cache --filter './ffi/node' build:debug",
  "cargo build --profile ci -p vize",
  "npm ci --no-audit --no-fund",
];

function assertDedicatedVoidGate(workflow: VoidWorkflow) {
  for (const event of ["pull_request", "push"])
    assert.ok(workflow.on[event]?.paths?.includes(".x/support/compat/void/**"));
  assert.ok(Object.hasOwn(workflow.on, "workflow_dispatch"));
  const job = workflow.jobs["void-vue"];
  assert.ok(job);
  assert.notEqual(job["continue-on-error"], true);
  for (const command of requiredVoidCommands)
    assert.ok(
      job.steps.some(
        (step) =>
          commandText(step.run) === command &&
          step.if === undefined &&
          step["continue-on-error"] !== true,
      ),
      command,
    );
  const verify = job.steps.find((step) =>
    commandText(step.run).startsWith("vp env exec node .x/support/compat/void/void-vue-build.ts "),
  );
  assert.ok(verify && verify.if === undefined && verify["continue-on-error"] !== true);
  assert.doesNotMatch(commandText(verify.run), /[\r\n]/u);
  assert.ok(commandText(verify.run).endsWith("target/ci/vize"));
}

test("Void's dedicated gate retains real native, CLI, SSR, HMR and tooling execution", () => {
  const original: VoidWorkflow = parse(
    readFileSync(join(root, ".github/workflows/08-void.yml"), "utf8"),
  );
  assertDedicatedVoidGate(original);
  const formatted = structuredClone(original);
  for (const step of formatted.jobs["void-vue"]!.steps)
    if (step.run) step.run = `  ${step.run.replaceAll(" ", "  ")}\n`;
  assertDedicatedVoidGate(formatted);

  for (const command of requiredVoidCommands) {
    for (const mutation of [
      "missing",
      "conditional",
      "conditional-false",
      "ignored-failure",
      "masked-failure",
      "split-command",
      "split-crlf",
    ]) {
      const changed = structuredClone(original);
      const step = changed.jobs["void-vue"]!.steps.find(
        (step) => commandText(step.run) === command,
      )!;
      if (mutation === "missing") delete step.run;
      if (mutation === "conditional") step.if = "false";
      if (mutation === "conditional-false") step.if = false;
      if (mutation === "ignored-failure") step["continue-on-error"] = true;
      if (mutation === "masked-failure") step.run += " || true";
      if (mutation === "split-command") step.run = step.run!.replace(" ", "\n");
      if (mutation === "split-crlf") step.run = step.run!.replace(" ", "\r\n");
      assert.throws(() => assertDedicatedVoidGate(changed), `${command}: ${mutation}`);
    }
  }
  for (const mutation of [
    "missing-cli",
    "conditional",
    "conditional-false",
    "ignored-failure",
    "masked-failure",
    "split-argument",
    "split-crlf",
  ]) {
    const changed = structuredClone(original);
    const step = changed.jobs["void-vue"]!.steps.find((step) =>
      commandText(step.run).startsWith(
        "vp env exec node .x/support/compat/void/void-vue-build.ts ",
      ),
    )!;
    if (mutation === "missing-cli") step.run = step.run!.replace(" target/ci/vize", "");
    if (mutation === "conditional") step.if = "false";
    if (mutation === "conditional-false") step.if = false;
    if (mutation === "ignored-failure") step["continue-on-error"] = true;
    if (mutation === "masked-failure") step.run += " || true";
    if (mutation === "split-argument")
      step.run = step.run!.replace(" target/ci/vize", " \ntarget/ci/vize");
    if (mutation === "split-crlf")
      step.run = step.run!.replace(" target/ci/vize", " \r\ntarget/ci/vize");
    assert.throws(() => assertDedicatedVoidGate(changed), mutation);
  }
});

test("Void helper imports only Node builtins and retains the real process regression", () => {
  const closure = localImportInputs(inputs[1]!);
  assert.equal(closure.complete, true);
  assert.deepEqual([...closure.files], [inputs[1]]);
  const selected = planToolingTests([inputs[1]!]);
  assert.ok(selected.tests.includes("tests/tooling/void-vite-server.test.ts"));
});

test("tracked product sources do not consume either dedicated Void driver", () => {
  const paths = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--",
      ...productRoots,
      "playground",
      "language_tools/editors",
      "examples",
      "docs/theme",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  )
    .split("\0")
    .filter((path) => /\.(?:rs|[cm]?[jt]sx?|vue|json|pkl|sh)$/u.test(path));
  assert.ok(paths.some((path) => inRustRoots(path)));
  assert.ok(paths.some((path) => inJavascriptRoots(path)));
  for (const path of paths)
    assert.doesNotMatch(
      readFileSync(join(root, path), "utf8"),
      /compat\/void\/|void-vue-build/u,
      path,
    );
});
