import assert from "node:assert/strict";
import * as child from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

// Every process negative control is harmless if the observer regresses.
// The exact refusal message distinguishes the guard from normal API errors.
const commandRefusal = /outside its read-only scope/u;
const controls = [
  () => child.spawnSync(process.execPath, ["--version"]),
  () => child.spawn(process.execPath, ["--version"]),
  () => child.exec(""),
  () => child.execSync(""),
  () => child.execFile(process.execPath, ["--version"]),
  () => child.execFileSync(process.execPath, ["--version"]),
  () => child.fork(new URL("data:text/javascript,process.exit(0)")),
];
for (const control of controls) assert.throws(control, commandRefusal);
const require = createRequire(path.join(process.cwd(), "package.json"));
assert.throws(() => require("@vizejs/native"), /attempted to require a binding/u);
const nativePackage = "@vizejs/native";
await assert.rejects(import(nativePackage), /attempted to load a binding/u);
assert.throws(
  () => process.dlopen({ exports: {} } as NodeJS.Module, "/unavailable.node"),
  /attempted to open a native image/u,
);
console.log(
  JSON.stringify({ processNegativeControls: controls.length, nativeNegativeControls: 3 }),
);
