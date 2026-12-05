import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordedCommand } from "./commands.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.CANON_CONTROL_OUT;
assert(out && path.isAbsolute(out) && !fs.existsSync(out), "new control output directory required");
fs.mkdirSync(out);
const override = {
  ROOT_MATCH_CONTROL_OUT: path.join(out, "physical-cases"),
  PYTHONDONTWRITEBYTECODE: "1",
};
const request = {
  executable: process.execPath,
  args: ["--test", path.join(here, "contract.test.mjs"), path.join(here, "custody.test.mjs")],
  cwd: path.resolve(here, "../../../.."),
  env_overrides: override,
};
const descriptor = fs.openSync(path.join(out, "request.json"), "wx", 0o600);
try {
  fs.writeFileSync(descriptor, JSON.stringify(request, null, 2) + "\n");
  fs.fsyncSync(descriptor);
} finally {
  fs.closeSync(descriptor);
}
const result = recordedCommand(out, "node-contract-and-custody", request.executable, request.args, {
  cwd: request.cwd,
  env: { ...process.env, ...override },
  timeout: 10 * 60_000,
});
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result.row, null, 2) + "\n");
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
assert.equal(result.row.status, 0, "control failure retained without entering product builds");
assert.equal(result.row.signal, null);
assert.equal(result.row.error, null);
