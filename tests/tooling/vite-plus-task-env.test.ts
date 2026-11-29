import { readToolingProgram } from "./support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { task } from "../../tools/config/vite-plus/task-helpers.ts";
import { testAndBenchmarkTasks } from "../../tools/config/vite-plus/tasks/test-benchmark.ts";
import { uiCheckEvidenceTask } from "../../npm/ui/scripts/source-quality/evidence-task.ts";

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

test("UI custody declares only its private flag on the unchanged real check task", () => {
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "npm/ui/package.json"), "utf8"),
  );
  assert.deepEqual(uiCheckEvidenceTask, {
    command: packageJson.scripts.check,
    env: ["VIZE_PATINA_FAILURE_EVIDENCE_DIR"],
  });
  const config = fs.readFileSync(path.join(repoRoot, "npm/ui/vite.config.ts"), "utf8");
  assert.match(
    config,
    /import \{ uiCheckEvidenceTask \} from "\.\/scripts\/source-quality\/evidence-task\.ts";/u,
  );
  assert.match(config, /run: \{ tasks: \{ check: uiCheckEvidenceTask \} \}/u);
});

test("real Vite Plus drops undeclared UI custody and forwards only the declared private flag", () => {
  const variables = {
    VIZE_PATINA_FAILURE_EVIDENCE_DIR: "private-custody-target",
    VIZE_UNRELATED_EVIDENCE: "must-not-forward",
  };
  assert.deepEqual(probeEnvironment([], variables), {
    VIZE_PATINA_FAILURE_EVIDENCE_DIR: null,
    VIZE_UNRELATED_EVIDENCE: null,
  });
  assert.deepEqual(probeEnvironment(uiCheckEvidenceTask.env, variables), {
    VIZE_PATINA_FAILURE_EVIDENCE_DIR: "private-custody-target",
    VIZE_UNRELATED_EVIDENCE: null,
  });
  assert.deepEqual(
    probeEnvironment(uiCheckEvidenceTask.env, { VIZE_UNRELATED_EVIDENCE: "must-not-forward" }),
    { VIZE_UNRELATED_EVIDENCE: null },
  );
});
