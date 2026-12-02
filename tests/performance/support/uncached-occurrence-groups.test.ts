import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { budgetControlTests, validateSupervision } from "./uncached-occurrence-budget/budget.ts";
import { capture, decode, hash, object, writeJson } from "./uncached-occurrence-process.ts";
import { childEnvironment } from "./uncached-occurrence-runtime.ts";

assert.equal(process.platform, "linux");
assert.equal(process.version, "v24.14.0");
const output = process.env.VIZE_UNCACHED_GROUP_RESULTS;
assert.ok(output);
fs.mkdirSync(output);
const deadline = Number(process.env.VIZE_UNCACHED_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
assert.ok(Number.isSafeInteger(deadline) && deadline > 0);
const helper = fileURLToPath(new URL("./uncached-occurrence-budget/budget.ts", import.meta.url));
const fixture = fileURLToPath(
  new URL("./uncached-occurrence-budget/budget-fixture.ts", import.meta.url),
);
function supervise(mode: string) {
  assert.ok(output);
  const directory = path.join(output, mode);
  const result = capture(
    process.execPath,
    [
      helper,
      directory,
      String(Math.min(deadline, Date.now() + 13000)),
      process.execPath,
      fixture,
      mode,
    ],
    directory,
    path.dirname(helper),
    childEnvironment(process.env),
  );
  const supervisor = object(
    JSON.parse(decode(fs.readFileSync(path.join(directory, "supervisor-status.json")))) as unknown,
  );
  return { ...result, supervisor, directory };
}
const passed: string[] = [];
await test(budgetControlTests[0], () => {
  const result = supervise("normal");
  assert.equal(result.status.status, 0);
  validateSupervision(result.supervisor);
  assert.equal(decode(result.stdout), "payload-complete\n");
  passed.push(budgetControlTests[0]);
});
await test(budgetControlTests[1], async () => {
  const result = supervise("zero-with-descendant");
  assert.equal(result.supervisor.exitCode, 0);
  assert.notEqual(result.status.status, 0);
  assert.throws(() => validateSupervision(result.supervisor));
  assert.equal(object(result.supervisor.groupFinalization).forcedCleanup, true);
  await new Promise<void>((resolve) => setTimeout(resolve, 700));
  assert.equal(
    hash(fs.readFileSync(path.join(result.directory, "stdout.bin"))),
    hash(result.stdout),
  );
  assert.equal(result.stdout.includes(Buffer.from("delayed-descendant-write")), false);
  passed.push(budgetControlTests[1]);
});
await test(budgetControlTests[2], async () => {
  const result = supervise("timeout-with-descendant");
  assert.equal(result.supervisor.exitCode, 124);
  assert.notEqual(result.status.status, 0);
  assert.throws(() => validateSupervision(result.supervisor));
  assert.equal(object(result.supervisor.groupFinalization).forcedCleanup, true);
  await new Promise<void>((resolve) => setTimeout(resolve, 700));
  assert.equal(
    hash(fs.readFileSync(path.join(result.directory, "stdout.bin"))),
    hash(result.stdout),
  );
  passed.push(budgetControlTests[2]);
});
assert.deepEqual(passed, budgetControlTests);
writeJson(path.join(output, "summary.json"), { passed, skipped: 0, failed: 0, helper, fixture });
