import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse } from "yaml";
import {
  buildInstanceGlobalsSourceHost,
  needsInstanceGlobalsSourceHost,
  writeInstanceGlobalsSourceHostPlan,
} from "../../tools/support/compat/github/instance-globals-source-host.ts";
import { toolingShardMatrix } from "../../tools/support/compat/github/tooling-test-shards.ts";

const root = new URL("../../", import.meta.url);
const campaign = "tests/tooling/content-mapper-instance-globals-10617.test.ts";
const available = [campaign, "tests/tooling/source-file-lengths.test.ts"];
const plan = { version: 1, tier: "merge" as const, tests: available };
/** Compare workflow expressions by meaning-bearing tokens, not formatting. */
const expression = (value: unknown) => String(value).replace(/\s+/gu, "");
const gate = expression("${{ steps.instance-globals-host-plan.outputs.required == 'true' }}");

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

test("the plan step writes required=true only for the selected worker and clears stale receipts", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-source-host-plan-"));
  try {
    const planFile = path.join(temporary, "plan.json");
    fs.writeFileSync(planFile, JSON.stringify(plan));
    const outputs = toolingShardMatrix(plan).include.map(({ index, total }) => {
      const output = path.join(temporary, `output-${index}`);
      const stale = path.join(temporary, `evidence-${index}`);
      fs.mkdirSync(stale);
      fs.writeFileSync(path.join(stale, "source-host.json"), "{}");
      writeInstanceGlobalsSourceHostPlan(planFile, `${index}/${total}`, output, available, stale);
      assert.equal(fs.existsSync(stale), false);
      return fs.readFileSync(output, "utf8");
    });
    const otherPlan = path.join(temporary, "other.json");
    const otherOutput = path.join(temporary, "output-other");
    fs.writeFileSync(otherPlan, JSON.stringify({ ...plan, tests: [available[1]!] }));
    const none = path.join(temporary, "none");
    writeInstanceGlobalsSourceHostPlan(otherPlan, "", otherOutput, [available[1]!], none);
    assert.equal(fs.readFileSync(otherOutput, "utf8"), "required=false\n");
    assert.equal(outputs.filter((output) => output === "required=true\n").length, 1);
    assert.equal(
      outputs.filter((output) => output === "required=false\n").length,
      outputs.length - 1,
    );
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

test("a partial, foreign or PR-tier plan cannot omit or relabel the source-host obligation", () => {
  assert.throws(() => needsInstanceGlobalsSourceHost({ ...plan, tests: [] }, available, ""));
  assert.throws(() =>
    needsInstanceGlobalsSourceHost({ ...plan, tests: ["foreign"] }, available, ""),
  );
  assert.throws(() => needsInstanceGlobalsSourceHost({ ...plan, tier: "pr" }, available, ""));
  assert.throws(() => needsInstanceGlobalsSourceHost(plan, available, "0/2"));
});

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
  for (const step of [checkout, go, build]) assert.equal(expression(step.if), gate);
  assert.equal(go.with["go-version-file"], `${checkout.with.path}/tsc/go.mod`);
  assert.equal(build.run, "node tools/support/compat/github/instance-globals-source-host.ts build");
  assert.equal(
    expression(execute.env.VIZE_TEST_GLOBALS_SOURCE_HOST),
    expression("${{ steps.instance-globals-host.outputs.binary }}"),
  );
  assert.equal(
    expression(execute.env.VIZE_TEST_GLOBALS_SOURCE_HOST_RECEIPT),
    expression("${{ steps.instance-globals-host.outputs.receipt }}"),
  );
  assert.equal(
    expression(execute.env.VIZE_TEST_GLOBALS_HOST_MATRIX_REQUIRED),
    expression("${{ steps.instance-globals-host-plan.outputs.required == 'true' && '1' || '0' }}"),
  );
  assert.ok(steps.indexOf(select) < steps.indexOf(checkout));
  assert.ok(steps.indexOf(build) < steps.indexOf(execute));
});
