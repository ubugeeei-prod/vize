import type {} from "node:fs";
// Only the pinned JS pack entrypoint runs under this preload. A JavaScript
// build attempting any subprocess is refused; npm lifecycle scripts are also
// disabled in the separate dependency phase. Measurement does not load this.
const childProcess = require("node:child_process") as typeof import("node:child_process");
const nodeModule = require("node:module") as typeof import("node:module");
const fs = require("node:fs") as typeof import("node:fs");
const guardLog = process.env.VIZE_BALANCED_BUILD_LOG;
if (!guardLog) throw new Error("build guard requires its retained process ledger");
fs.appendFileSync(
  guardLog,
  JSON.stringify({ pid: process.pid, argv: process.argv, phase: "JS pack only" }) + "\n",
);
const denied =
  (name: string) =>
  (...args: unknown[]): never => {
    fs.appendFileSync(
      guardLog,
      JSON.stringify({ pid: process.pid, denied: name, arguments: args.map(String) }) + "\n",
    );
    throw new Error(`JS pack may not execute ${name}`);
  };
for (const name of [
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "fork",
] as const) {
  Object.defineProperty(childProcess, name, { value: denied(name), writable: false });
}
nodeModule.syncBuiltinESMExports();
