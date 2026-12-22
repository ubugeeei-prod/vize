import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import {
  buildInstanceGlobalsSourceHost,
  needsInstanceGlobalsSourceHost,
  sourceCheckout,
} from "../../tools/support/compat/github/instance-globals-source-host.ts";
import {
  toolingShardMatrix,
  toolingTestFiles,
} from "../../tools/support/compat/github/tooling-test-shards.ts";

const root = new URL("../../", import.meta.url);
const campaign = "tests/tooling/content-mapper-instance-globals-10617.test.ts";
const available = [campaign, "tests/tooling/source-file-lengths.test.ts"];
const plan = { version: 1, tier: "merge" as const, tests: available };

test("exactly the campaign's full worker provisions the independent source host", () => {
  const matrix = toolingShardMatrix(plan).include;
  const selected = matrix.map(({ index, total }) =>
    needsInstanceGlobalsSourceHost(plan, available, `${index}/${total}`),
  );
  assert.equal(selected.filter(Boolean).length, 1);
  assert.equal(needsInstanceGlobalsSourceHost(plan, available, ""), true);
  const other = { ...plan, tests: [available[1]!] };
  assert.equal(needsInstanceGlobalsSourceHost(other, [available[1]!], ""), false);
});

test("a partial, foreign or PR-tier plan cannot omit or relabel the source-host obligation", () => {
  assert.throws(() => needsInstanceGlobalsSourceHost({ ...plan, tests: [] }, available, ""));
  assert.throws(() =>
    needsInstanceGlobalsSourceHost({ ...plan, tests: ["foreign"] }, available, ""),
  );
  assert.throws(() => needsInstanceGlobalsSourceHost({ ...plan, tier: "pr" }, available, ""));
  assert.throws(() => needsInstanceGlobalsSourceHost(plan, available, "0/2"));
});

test("the real plan CLI writes the selected and non-selected worker decisions", () => {
  const files = toolingTestFiles();
  const complete = { version: 1, tier: "merge" as const, tests: files };
  const matrix = toolingShardMatrix(complete).include;
  const workers = matrix.map(({ index, total }) => ({
    shard: `${index}/${total}`,
    required: needsInstanceGlobalsSourceHost(complete, files, `${index}/${total}`),
  }));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-globals-plan-"));
  try {
    const planFile = path.join(directory, "plan.json");
    fs.writeFileSync(planFile, JSON.stringify(complete));
    for (const required of [true, false]) {
      const worker = workers.find((worker) => worker.required === required);
      assert.ok(worker, "the exhaustive matrix must exercise both decisions");
      const output = path.join(directory, `${required}.output`);
      const result = spawnSync(
        process.execPath,
        [
          fileURLToPath(
            new URL("tools/support/compat/github/instance-globals-source-host.ts", root),
          ),
          "plan",
        ],
        {
          cwd: directory,
          encoding: "utf8",
          timeout: 30_000,
          env: {
            ...process.env,
            VIZE_TOOLING_TEST_PLAN: planFile,
            VIZE_TOOLING_TEST_SHARD: worker.shard,
            GITHUB_OUTPUT: output,
          },
        },
      );
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.readFileSync(output, "utf8"), `required=${required}\n`);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function expression(value: string, required: string, successful = true) {
  const match = /^\s*\$\{\{([\s\S]*)\}\}\s*$/u.exec(value);
  assert.ok(match, "the workflow must retain an Actions expression");
  const source = match[1]!.replace(/\bsteps\.([\w-]+)/gu, 'steps["$1"]');
  if (!successful && !/\b(?:always|cancelled|failure|success)\s*\(/u.test(source)) return false;
  return runInNewContext(source, {
    always: () => true,
    success: () => successful,
    failure: () => !successful,
    cancelled: () => false,
    steps: {
      "instance-globals-host-plan": { outputs: { required } },
      "instance-globals-host": {
        outputs: { binary: "/physical/tsgo", receipt: "/proof/host.json" },
      },
    },
  });
}

test("the source builder refuses a foreign checkout before creating an executable or receipt", () => {
  assert.throws(
    () => buildInstanceGlobalsSourceHost(fileURLToPath(root), "/unused", "1"),
    /d6c4afdd/,
  );
  assert.throws(() => buildInstanceGlobalsSourceHost(fileURLToPath(root), "/unused", "foreign"));
});

test("full qualification builds the selected immutable host and requires its exact receipt", () => {
  const action = parse(
    fs.readFileSync(new URL(".github/actions/test-full-tooling/action.yml", root), "utf8"),
  );
  const steps = action.runs.steps;
  const select = steps.find((step: { id?: string }) => step.id === "instance-globals-host-plan");
  const build = steps.find((step: { id?: string }) => step.id === "instance-globals-host");
  const checkout = steps.find(
    (step: { with?: { repository?: string } }) => step.with?.repository === "microsoft/TypeScript",
  );
  const go = steps.find((step: { uses?: string }) => step.uses?.startsWith("actions/setup-go@"));
  const execute = steps.find((step: { name?: string }) => step.name === "Test release scripts");
  assert.equal(select.run, "node tools/support/compat/github/instance-globals-source-host.ts plan");
  assert.equal(select.env.VIZE_TOOLING_TEST_SHARD, execute.env.VIZE_TOOLING_TEST_SHARD);
  assert.equal(select.env.VIZE_TOOLING_TEST_PLAN, execute.env.VIZE_TOOLING_TEST_PLAN);
  assert.equal(checkout.with.ref, "d6c4afddb2c55f4a9dea7b59293a99a8fdea1799");
  assert.equal(checkout.with["persist-credentials"], false);
  assert.equal(checkout.with.path, sourceCheckout, "the build removes exactly this checkout");
  for (const step of [checkout, go, build]) {
    for (const condition of [step.if, step.if.replace("==", "  ==  ")]) {
      for (const required of ["true", "false", ""])
        assert.equal(Boolean(expression(condition, required)), required === "true");
    }
  }
  assert.equal(go.with["go-version-file"], `${checkout.with.path}/tsc/go.mod`);
  assert.equal(build.run, "node tools/support/compat/github/instance-globals-source-host.ts build");
  assert.equal(expression(execute.env.VIZE_TEST_GLOBALS_SOURCE_HOST, "true"), "/physical/tsgo");
  assert.equal(
    expression(execute.env.VIZE_TEST_GLOBALS_SOURCE_HOST_RECEIPT, "true"),
    "/proof/host.json",
  );
  for (const required of ["true", "false", ""])
    assert.equal(
      expression(execute.env.VIZE_TEST_GLOBALS_HOST_MATRIX_REQUIRED, required),
      required === "true" ? "1" : "0",
    );
  const clear = steps.find(
    (step: { name?: string }) =>
      step.name === "Clear prior instance-global source-host observations",
  );
  assert.ok(clear);
  assert.equal(expression(clear.if, "", false), true, "clear stale receipts after setup failure");
  assert.ok(steps.indexOf(clear) < steps.indexOf(select));
  assert.ok(steps.indexOf(select) < steps.indexOf(checkout));
  assert.ok(steps.indexOf(build) < steps.indexOf(execute));
});
