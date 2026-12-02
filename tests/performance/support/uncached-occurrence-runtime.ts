import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { budget, budgetControlTests } from "./uncached-occurrence-budget/budget.ts";
import { guardNames } from "./uncached-occurrence-inventory.ts";
import { decode, hash, object, run, verifyTap, writeJson } from "./uncached-occurrence-process.ts";

export function childEnvironment(ambient: NodeJS.ProcessEnv, target?: string): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TMP",
    "TEMP",
    "CARGO_HOME",
    "RUSTUP_HOME",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
  ]) {
    if (ambient[key] !== undefined) result[key] = ambient[key];
  }
  assert.ok(result.HOME);
  Object.assign(result, {
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_BUILD_JOBS: "2",
    CARGO_INCREMENTAL: "0",
    CARGO_TERM_COLOR: "never",
    GIT_TERMINAL_PROMPT: "0",
  });
  if (target !== undefined) result.CARGO_TARGET_DIR = target;
  return result;
}
export function assertHosted(output: string) {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.0");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_REPOSITORY, "ubugeeei-prod/vize");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  const release = fs.readFileSync("/etc/os-release");
  fs.writeFileSync(path.join(output, "os-release.bin"), release, { flag: "wx" });
  assert.match(decode(release), /^ID=ubuntu$/mu);
  assert.match(decode(release), /^VERSION_ID="24\.04"$/mu);
  const deadline = Number(process.env.VIZE_UNCACHED_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
  assert.ok(Number.isSafeInteger(deadline) && deadline > 0);
  const firstStep = object(
    JSON.parse(
      decode(fs.readFileSync(path.join(path.dirname(output), "first-step.json"))),
    ) as unknown,
  );
  assert.equal(Number(firstStep.workDeadlineEpochSeconds) * 1000, deadline);
  assert.equal(
    Number(firstStep.workDeadlineEpochSeconds) - Number(firstStep.startedEpochSeconds),
    budget.workSeconds,
  );
  assert.equal(firstStep.workSeconds, budget.workSeconds);
  assert.equal(firstStep.archiveSeconds, budget.archiveSeconds);
  assert.equal(firstStep.jobMinutes, 35);
  assert.ok(deadline - Date.now() > (budget.termGraceSeconds + budget.groupDrainSeconds) * 1000);
  assert.ok(deadline - Date.now() <= budget.workSeconds * 1000);
  const driver = fs.realpathSync(fileURLToPath(new URL("../../../", import.meta.url)));
  const env = childEnvironment(process.env);
  const head = run(
    "git",
    ["rev-parse", "HEAD"],
    path.join(output, "driver-head"),
    driver,
    env,
  ).stdout.trim();
  assert.equal(head, process.env.GITHUB_WORKFLOW_SHA);
  assert.equal(head, process.env.GITHUB_SHA);
  const tree = run(
    "git",
    ["rev-parse", "HEAD^{tree}"],
    path.join(output, "driver-tree"),
    driver,
    env,
  ).stdout.trim();
  assert.equal(
    run(
      "git",
      ["status", "--porcelain=v1", "--untracked-files=all"],
      path.join(output, "driver-status"),
      driver,
      env,
    ).stdout.trim(),
    "",
  );
  const workflow = fs.readFileSync(path.join(driver, ".github/workflows/check.yml"));
  fs.writeFileSync(path.join(output, "workflow.yml"), workflow, { flag: "wx" });
  const files = [
    "uncached-occurrence-runtime.ts",
    "uncached-occurrence-process.ts",
    "uncached-occurrence-correctness.ts",
    "uncached-occurrence-correctness.test.ts",
    "uncached-occurrence-inventory.ts",
    "uncached-occurrence-groups.test.ts",
    "uncached-occurrence-budget/budget.ts",
    "uncached-occurrence-budget/budget-fixture.ts",
  ];
  fs.mkdirSync(path.join(output, "driver-files"));
  const records = files.map((name) => {
    const bytes = fs.readFileSync(fileURLToPath(new URL(name, import.meta.url)));
    const destination = path.join(output, "driver-files", name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, bytes, { flag: "wx" });
    return { name, sha256: hash(bytes), bytes: bytes.length };
  });
  const workflowSha256 = hash(workflow);
  writeJson(path.join(output, "driver.json"), {
    driver,
    head,
    tree,
    workflowSha256,
    files: records,
    githubRunId: process.env.GITHUB_RUN_ID,
    githubRunAttempt: process.env.GITHUB_RUN_ATTEMPT,
    workDeadlineEpochMilliseconds: deadline,
    firstStep,
    budget,
    jobs: 2,
    node: process.version,
    host: {
      declaredRunner: "ubuntu-24.04",
      availableParallelism: os.availableParallelism(),
      logicalCpus: os.cpus().length,
      models: [...new Set(os.cpus().map((cpu) => cpu.model))],
      kernel: os.release(),
      totalMemoryBytes: os.totalmem(),
    },
  });
  const guard = run(
    process.execPath,
    [
      "--test",
      "--test-reporter=tap",
      path.join(driver, "tests/performance/support/uncached-occurrence-correctness.test.ts"),
    ],
    path.join(output, "tooling-guards"),
    driver,
    env,
  );
  verifyTap(guard.stdout, guardNames);
  const controlsPath = path.join(output, "group-controls");
  const groups = run(
    process.execPath,
    [
      "--test",
      "--test-reporter=tap",
      path.join(driver, "tests/performance/support/uncached-occurrence-groups.test.ts"),
    ],
    path.join(output, "group-gate"),
    driver,
    {
      ...env,
      VIZE_UNCACHED_GROUP_RESULTS: controlsPath,
      VIZE_UNCACHED_WORK_DEADLINE_EPOCH_SECONDS:
        process.env.VIZE_UNCACHED_WORK_DEADLINE_EPOCH_SECONDS,
    },
  );
  verifyTap(groups.stdout, budgetControlTests);
  const controls = object(
    JSON.parse(decode(fs.readFileSync(path.join(controlsPath, "summary.json")))) as unknown,
  );
  assert.deepEqual(controls.passed, budgetControlTests);
  assert.equal(controls.skipped, 0);
  assert.equal(controls.failed, 0);
  return { driver, head, workflowSha256, controls };
}
