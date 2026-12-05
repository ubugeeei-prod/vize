import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sha } from "./reused-contract.mjs";
import { recordedCommand } from "./reused-commands.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
assert.equal(process.versions.node, "24.14.0");
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 2 && args[0] === "--original-directory"));
const original = args.length
  ? path.resolve(args[1])
  : path.resolve(here, "../canon-template-directive-functional");
const out = process.env.CANON_COST_CONTROL_OUT;
assert(out && !fs.existsSync(out), "fresh source-control retention directory required");
fs.mkdirSync(out);
fs.writeFileSync(
  path.join(out, "state.json"),
  JSON.stringify({ state: "started", node: process.versions.node, nativeExecution: false }) + "\n",
);
const freeze = JSON.parse(fs.readFileSync(path.join(here, "canonical-freeze.json")));
assert(
  fs
    .readFileSync(path.join(original, "freeze.json"))
    .equals(fs.readFileSync(path.join(here, "canonical-freeze.json"))),
);
for (const [name, hash] of Object.entries(freeze.files))
  assert.equal(sha(fs.readFileSync(path.join(original, name))), hash);
function checked(label, executable, argv) {
  const result = recordedCommand(out, label, executable, argv, {
    cwd: here,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    timeout: 120_000,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  fs.writeFileSync(path.join(out, label + ".json"), JSON.stringify(result.row, null, 2) + "\n");
  assert.equal(result.row.status, 0);
  assert.equal(result.row.signal, null);
  assert.equal(result.row.error, null);
}
checked("original-controls", process.execPath, [path.join(original, "selftest.mjs")]);
checked("contract-controls", process.execPath, ["--test", path.join(here, "contract.test.mjs")]);
checked("boundary-controls", "python3", [path.join(here, "boundary_controls.py")]);
checked("counter-controls", "python3", [
  path.join(here, "counter_controls.py"),
  path.join(out, "counter-fixtures"),
]);
fs.writeFileSync(
  path.join(out, "state.json"),
  JSON.stringify({ state: "completed", node: process.versions.node, nativeExecution: false }) +
    "\n",
);
