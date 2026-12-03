/** Bound the complete Node controller, including synchronous postprocessing. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { childEnvironment } from "./runner.ts";
import { validateSupervision } from "./budget.ts";
import { integer, json, string } from "./evidence.ts";
const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(string(process.env.FORMATTER_OUTPUT, "output"));
const supervision = resolve(
  string(process.env.RUNNER_TEMP, "runner temp"),
  "glyph-unquoted-controller",
);
const deadline = Number(process.env.NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
integer(deadline, "original absolute work deadline", true);
mkdirSync(supervision);
const env = childEnvironment(process.env);
for (const key of [
  "FORMATTER_OUTPUT",
  "FORMATTER_DRIVER_ROOT",
  "FORMATTER_BASE_ROOT",
  "FORMATTER_HEAD_ROOT",
  "FORMATTER_DRIVER_SHA",
  "RUNNER_TEMP",
] as const)
  env[key] = string(process.env[key], key);
const args = [
  join(here, "budget.ts"),
  supervision,
  String(deadline),
  process.execPath,
  join(here, "runner.ts"),
];
writeFileSync(
  join(supervision, "controller-invocation.json"),
  JSON.stringify({
    executable: process.execPath,
    args,
    environmentKeys: Object.keys(env).sort(),
    deadline,
  }) + "\n",
  { flag: "wx" },
);
const out = openSync(join(supervision, "controller.stdout.raw"), "wx"),
  err = openSync(join(supervision, "controller.stderr.raw"), "wx");
let child: ReturnType<typeof spawnSync>;
try {
  child = spawnSync(process.execPath, args, { env, stdio: ["ignore", out, err] });
} finally {
  closeSync(out);
  closeSync(err);
}
writeFileSync(
  join(supervision, "controller-status.json"),
  JSON.stringify({
    exitCode: child.status,
    signal: child.signal,
    spawnError: child.error?.message ?? null,
    finishedAt: Date.now(),
  }) + "\n",
  { flag: "wx" },
);
// A timeout is never positive evidence. Give nested supervisors their shared
// TERM/KILL deadline before the archive snapshots any incomplete raw streams.
if (
  (child.status === 124 || child.status === 137 || child.signal !== null) &&
  Date.now() >= deadline - 15_000 &&
  Date.now() < deadline + 100
)
  await new Promise<void>((done) => setTimeout(done, deadline + 100 - Date.now()));
if (!existsSync(output)) mkdirSync(output);
renameSync(supervision, join(output, "controller-supervision"));
assert.equal(child.status, 0, "whole-controller deadline failure; all raw evidence retained");
assert.equal(child.signal, null);
assert.equal(child.error, undefined);
validateSupervision(
  json(readFileSync(join(output, "controller-supervision/supervisor-status.json"))),
);
assert.ok(Date.now() < deadline, "whole controller cannot qualify beyond the original work cutoff");
writeFileSync(
  join(output, "whole-controller-complete.json"),
  JSON.stringify({ complete: true, deadline, finishedAt: Date.now() }) + "\n",
  { flag: "wx" },
);
