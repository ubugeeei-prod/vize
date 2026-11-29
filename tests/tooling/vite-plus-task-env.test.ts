import { readToolingProgram } from "./support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { task } from "../../tools/config/vite-plus/task-helpers.ts";
import { testAndBenchmarkTasks } from "../../tools/config/vite-plus/tasks/test-benchmark.ts";

import {
  evidenceVariable,
  writeEvidenceActivation,
} from "../../npm/ui/scripts/source-quality/evidence-activation.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

type TaskShape = {
  env?: string[];
};

const runtimeVariables = [
  "CORSA_PATH",
  "CORSA_EXECUTABLE",
  "TSGO_PATH",
  "TSGO_EXECUTABLE",
  "TSRS_PATH",
  "TSRS_EXECUTABLE",
];

test("source coverage tracks the exact stress, capture and native runtime environment", () => {
  const coverage = testAndBenchmarkTasks["coverage:source"] as TaskShape;

  assert.deepEqual(coverage.env, [
    "VIZE_NUXT_CONFIG_ITERATIONS",
    "VIZE_NATIVE_SYNTAX_CAPTURE_DIR",
    ...runtimeVariables,
  ]);
});

function probeEnvironment(names: string[], variables: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-vp-task-env-"));
  const output = path.join(root, "env.json");
  const vp = process.env.VIZE_VP_BIN ?? path.join(repoRoot, "node_modules", ".bin", "vp");

  try {
    fs.writeFileSync(path.join(root, "package.json"), '{"name":"vize-task-env-probe"}\n');
    fs.writeFileSync(
      path.join(root, "probe.mjs"),
      readToolingProgram("commands/vite-plus-task-env/record-task-environment.js.in", {
        OUTPUT: JSON.stringify(output),
        VARIABLES: JSON.stringify(Object.keys(variables)),
      }),
    );
    fs.writeFileSync(
      path.join(root, "vite.config.mjs"),
      `export default ${JSON.stringify({ run: { tasks: { probe: task("node probe.mjs", { env: names }) } } })};\n`,
    );

    const result = spawnSync(vp, ["run", "--workspace-root", "probe"], {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
      env: {
        ...process.env,
        ...variables,
      },
    });

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    return JSON.parse(fs.readFileSync(output, "utf8"));
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
}

test("Vite Plus forwards tracked task environment without leaking an undeclared probe", () => {
  assert.deepEqual(
    probeEnvironment(["VIZE_TRACKED_ENV"], {
      VIZE_TRACKED_ENV: "forwarded",
      VIZE_HIDDEN_ENV: "must-not-leak",
    }),
    { VIZE_TRACKED_ENV: "forwarded", VIZE_HIDDEN_ENV: null },
  );
});

test("source coverage transports whole-packet capture through the real cacheable Vite Plus boundary", () => {
  const coverage = testAndBenchmarkTasks["coverage:source"] as TaskShape;
  const names = coverage.env ?? [];
  const variables = {
    VIZE_NATIVE_SYNTAX_CAPTURE_DIR: "whole-packet-target",
    VIZE_NUXT_CONFIG_ITERATIONS: "100",
    VIZE_HIDDEN_ENV: "must-not-leak",
  };
  const before = names.filter((name) => name !== "VIZE_NATIVE_SYNTAX_CAPTURE_DIR");
  assert.deepEqual(probeEnvironment(before, variables), {
    VIZE_NATIVE_SYNTAX_CAPTURE_DIR: null,
    VIZE_NUXT_CONFIG_ITERATIONS: "100",
    VIZE_HIDDEN_ENV: null,
  });
  assert.deepEqual(probeEnvironment(names, variables), {
    VIZE_NATIVE_SYNTAX_CAPTURE_DIR: "whole-packet-target",
    VIZE_NUXT_CONFIG_ITERATIONS: "100",
    VIZE_HIDDEN_ENV: null,
  });
});

test("source coverage transports all six explicit runtime choices without leaking other variables", () => {
  const names = (testAndBenchmarkTasks["coverage:source"] as TaskShape).env ?? [];
  const variables = Object.fromEntries([
    ...runtimeVariables.map((name) => [name, `/explicit-missing/${name}`]),
    ["VIZE_HIDDEN_ENV", "must-not-leak"],
  ]);
  const expected = { ...variables, VIZE_HIDDEN_ENV: null };
  assert.deepEqual(probeEnvironment(names, variables), expected);
  assert.deepEqual(
    probeEnvironment(
      names.filter((name) => !runtimeVariables.includes(name)),
      variables,
    ),
    Object.fromEntries(Object.keys(variables).map((name) => [name, null])),
  );
});

function probeUiScriptActivation(mode: "absent" | "valid" | "stale" | "foreign") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-vp-ui-custody-"));
  const output = path.join(root, "env.json");
  const vp = process.env.VIZE_VP_BIN ?? path.join(repoRoot, "node_modules", ".bin", "vp");
  const directory = path.join(root, "ui-patina-failure-inputs");
  const env = {
    ...process.env,
    GITHUB_ACTIONS: "true",
    GITHUB_SHA: "a".repeat(40),
    GITHUB_RUN_ID: "314",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_JOB: "ui-probe",
    RUNNER_TEMP: root,
    [evidenceVariable]: directory,
    VIZE_UNRELATED_EVIDENCE: "must-not-leak",
  };
  try {
    if (mode !== "absent") {
      assert.equal(writeEvidenceActivation(env, repoRoot), true);
      if (mode === "stale") env.GITHUB_RUN_ATTEMPT = "2";
      if (mode === "foreign") env.GITHUB_SHA = "b".repeat(40);
    }
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "ui-custody-probe", scripts: { probe: "node probe.mjs" } }),
    );
    fs.writeFileSync(
      path.join(root, "vite.config.mjs"),
      "export default { run: { cache: { scripts: true, tasks: true } } };\n",
    );
    fs.writeFileSync(
      path.join(root, "probe.mjs"),
      readToolingProgram("commands/vite-plus-task-env/record-ui-custody-environment.js.in", {
        ACTIVATION_MODULE: JSON.stringify(
          pathToFileURL(path.join(repoRoot, "npm/ui/scripts/source-quality/evidence-activation.ts"))
            .href,
        ),
        REPOSITORY_ROOT: JSON.stringify(repoRoot),
        OUTPUT: JSON.stringify(output),
        VARIABLES: JSON.stringify([evidenceVariable, "VIZE_UNRELATED_EVIDENCE"]),
      }),
    );
    const result = spawnSync(vp, ["run", "--workspace-root", "probe"], {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
      env,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    return JSON.parse(fs.readFileSync(output, "utf8"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("the unchanged cached package script restores only context-bound UI custody", () => {
  for (const mode of ["absent", "stale", "foreign"] as const) {
    assert.deepEqual(probeUiScriptActivation(mode), {
      [evidenceVariable]: null,
      VIZE_UNRELATED_EVIDENCE: null,
    });
  }
  const actual = probeUiScriptActivation("valid");
  assert.equal(path.basename(actual[evidenceVariable]), "ui-patina-failure-inputs");
  assert.equal(path.isAbsolute(actual[evidenceVariable]), true);
  assert.equal(actual.VIZE_UNRELATED_EVIDENCE, null);
});
