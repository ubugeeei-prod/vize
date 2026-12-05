import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordedCommand } from "./commands.mjs";
const mode = process.argv[2];
assert(["install", "controls", "build", "collect"].includes(mode));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE),
  driver = path.join(workspace, "driver"),
  out = path.join(workspace, "template-key-source-counter");
assert.equal(
  realpathSync(path.dirname(fileURLToPath(import.meta.url))),
  path.join(driver, "tools/benchmarks/observers/template_key_source_counters"),
);
const owner = path.join(driver, "tools/benchmarks/observers/template_key_source_counters");
function execute(label, executable, args, timeout) {
  const { row } = recordedCommand(out, label, executable, args, {
    cwd: path.join(workspace, "head"),
    env: process.env,
    timeout,
    readOutput: false,
  });
  writeFileSync(path.join(out, `${label}.exit`), String(row.status) + "\n");
  const file = path.join(out, "manifest.json"),
    manifest = JSON.parse(readFileSync(file, "utf8"));
  manifest.bootstrap_commands ??= [];
  manifest.bootstrap_commands.push(row);
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  assert.equal(row.error, null);
  assert.equal(row.signal, null);
  assert.equal(row.status, 0, `${label} failed; full raw streams and status retained`);
}
try {
  if (mode === "install") {
    execute("apt-update", "sudo", ["apt-get", "update"], 600000);
    execute("apt-install", "sudo", ["apt-get", "install", "-y", "valgrind", "binutils"], 600000);
  } else if (mode === "controls") {
    execute(
      "contract-controls",
      process.execPath,
      [
        "--test",
        ...["contract.test.mjs", "capture-contract.test.mjs", "graph-contract.test.mjs"].map(
          (file) => path.join(owner, file),
        ),
      ],
      120000,
    );
  } else {
    execute(
      `${mode === "build" ? "build" : "counter"}-controller`,
      process.execPath,
      [path.join(owner, "run.mjs"), mode],
      mode === "build" ? 3000000 : 3300000,
    );
  }
} catch {
  process.exitCode = 1;
}
