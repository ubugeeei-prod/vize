import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { asNumber, asRecord, readJson } from "../../tools/support/json-value.ts";
import { capture } from "./capture.ts";
import { save } from "./plan.ts";
import { observeDriver } from "./driver-custody.ts";

assert.equal(process.platform, "linux");
assert.equal(process.version, "v24.14.0");
const root = process.env.VIZE_LINKED_ROOT;
assert(root && path.isAbsolute(root));
const budget = asRecord(readJson(path.join(root, "budget.json"))),
  deadline = asNumber(budget.workDeadlineMs);
assert.equal(deadline - asNumber(budget.startedMs), 80 * 60000);
const revision = process.env.DRIVER_SHA;
assert(revision);
const caller = (label: string) =>
  observeDriver({
    sourceRoot: fs.realpathSync(process.cwd()),
    evidence: path.join(root, "driver-custody"),
    label,
    revision,
    deadline,
    env: process.env,
  });
await caller("setup-before");
const result = await capture({
  evidence: path.join(root, "setup"),
  label: "install",
  argv: ["vp", "install", "--frozen-lockfile", "--prefer-offline"],
  cwd: process.cwd(),
  env: process.env,
  deadline: Math.min(deadline, Date.now() + 9 * 60000),
});
save(path.join(root, "setup-result.json"), result);
await caller("setup-after");
assert(result.passed);
for (const name of [
  "node_modules",
  "tests/node_modules",
  "tools/node_modules",
  "npm/cli/node_modules",
]) {
  const provider = fs.realpathSync(name),
    destination = path.resolve("../source", name);
  assert(fs.statSync(provider).isDirectory());
  assert(!fs.lstatSync(destination, { throwIfNoEntry: false }));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.symlinkSync(provider, destination, "dir");
}
save(
  path.join(root, "provider-links.json"),
  ["node_modules", "tests/node_modules", "tools/node_modules", "npm/cli/node_modules"].map(
    (name) => ({
      path: path.resolve("../source", name),
      literal: fs.readlinkSync(path.resolve("../source", name)),
      physicalProvider: fs.realpathSync(name),
      scope: "one unchanged driver frozen-lock install, not source/native File authority",
    }),
  ),
);
