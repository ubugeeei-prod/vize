import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordedCommand } from "./commands.mjs";

const mode = process.argv[2];
assert(["controls", "build", "inspect"].includes(mode));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE),
  owner = path.join(workspace, "driver/tools/benchmarks/observers/markup_reuse_build_only");
assert.equal(realpathSync(path.dirname(fileURLToPath(import.meta.url))), owner);
const out = path.join(workspace, "markup-reuse-build-only");
const label = mode === "controls" ? "contract-controls" : `${mode}-controller`;
const args =
  mode === "controls"
    ? [
        "--test",
        path.join(owner, "contract.test.mjs"),
        path.join(owner, "archive-contract.test.mjs"),
      ]
    : [path.join(owner, "run.mjs"), mode];
try {
  const { row } = recordedCommand(out, label, process.execPath, args, {
    cwd: path.join(workspace, "head"),
    env: process.env,
    timeout: mode === "build" ? 3900000 : mode === "inspect" ? 1800000 : 120000,
    readOutput: false,
  });
  writeFileSync(path.join(out, `${label}.exit`), String(row.status) + "\n");
  const file = path.join(out, "manifest.json"),
    manifest = JSON.parse(readFileSync(file, "utf8"));
  manifest.bootstrap_commands ??= [];
  manifest.bootstrap_commands.push(row);
  if (row.error !== null || row.signal !== null || row.status !== 0) {
    manifest.protocol_complete = false;
    manifest.phase = "failed";
    manifest.errors ??= [];
    manifest.errors.push({
      bootstrap: label,
      status: row.status,
      signal: row.signal,
      error: row.error,
    });
  }
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  assert.equal(row.error, null);
  assert.equal(row.signal, null);
  assert.equal(row.status, 0);
} catch {
  process.exitCode = 1;
}
