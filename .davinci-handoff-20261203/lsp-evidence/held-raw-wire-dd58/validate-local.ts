/** Local synthetic/static validation only; not an owning production or hosted qualification. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repository = "/Users/ubugeeei/orca/workspaces/vize/davinci-issues";
const output = path.join(root, "local-final");
fs.mkdirSync(output);
const helper = "source/tests/tooling/support/lsp/session-observation.ts";
const raw = "source/tests/tooling/support/lsp/session-raw-capture.ts";
const test = "source/tests/tooling/lsp-session-raw-capture.test.ts";
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const sources = [
  "raw-wire.ts",
  "raw-wire.test.ts",
  "compose-raw.ts",
  "validate-local.ts",
  helper,
  raw,
  test,
].map((file) => path.join(root, file));
const commands = [
  {
    name: "tests",
    executable: process.execPath,
    argv: ["--test", "--test-isolation=none", "--test-reporter=tap", test],
    cwd: root,
  },
  {
    name: "strict-ts7",
    executable: path.join(
      repository,
      "node_modules/.pnpm/@typescript+typescript-darwin-arm64@7.0.2/node_modules/@typescript/typescript-darwin-arm64/lib/tsc",
    ),
    argv: ["--project", "tsconfig.json"],
    cwd: root,
  },
  {
    name: "lint",
    executable: path.join(repository, "node_modules/.bin/oxlint"),
    argv: ["--deny-warnings", ...sources],
    cwd: repository,
  },
  {
    name: "format",
    executable: path.join(repository, "node_modules/.bin/oxfmt"),
    argv: ["--check", ...sources, path.join(root, "tsconfig.json")],
    cwd: repository,
  },
];
const receipts = commands.map((command) => {
  const stdout = path.join(output, command.name + ".stdout.bin"),
    stderr = path.join(output, command.name + ".stderr.bin");
  const stdoutFd = fs.openSync(stdout, "wx", 0o600),
    stderrFd = fs.openSync(stderr, "wx", 0o600);
  const startedAtMs = Date.now();
  const result = spawnSync(command.executable, command.argv, {
    cwd: command.cwd,
    stdio: ["ignore", stdoutFd, stderrFd],
    timeout: 20_000,
  });
  const status = {
    command,
    startedAtMs,
    finishedAtMs: Date.now(),
    status: result.status,
    signal: result.signal,
    error: result.error ? { name: result.error.name, message: result.error.message } : null,
  };
  // Raw FD writes and actual process status are retained before inspecting/decoding any output.
  fs.fsyncSync(stdoutFd);
  fs.fsyncSync(stderrFd);
  fs.closeSync(stdoutFd);
  fs.closeSync(stderrFd);
  fs.writeFileSync(
    path.join(output, command.name + ".status.json"),
    JSON.stringify(status, null, 2) + "\n",
    { flag: "wx" },
  );
  return {
    ...status,
    stdout: { path: stdout, bytes: fs.statSync(stdout).size, sha256: sha(fs.readFileSync(stdout)) },
    stderr: { path: stderr, bytes: fs.statSync(stderr).size, sha256: sha(fs.readFileSync(stderr)) },
  };
});
const tests = fs.readFileSync(path.join(output, "tests.stdout.bin"), "utf8");
const validation = {
  schema: "vize.lsp.raw-wire-local-validation.v1",
  state: "LOCAL_SYNTHETIC_STATIC_ONLY",
  node: {
    path: process.execPath,
    realpath: fs.realpathSync(process.execPath),
    version: process.version,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch,
  },
  receipts,
  exactFrozenMirroredGitSourceTested: true,
  expectedControls: 37,
  actualTests: Number(/^# tests (\d+)$/m.exec(tests)?.[1]),
  actualPass: Number(/^# pass (\d+)$/m.exec(tests)?.[1]),
  actualSkipped: Number(/^# skipped (\d+)$/m.exec(tests)?.[1]),
  hostedProof: false,
  realOSServerExecuted: false,
  runtimeOverlayApplied: false,
  performanceQualified: false,
};
fs.writeFileSync(path.join(root, "validation.json"), JSON.stringify(validation, null, 2) + "\n", {
  flag: "wx",
});
for (const receipt of receipts)
  assert(
    receipt.status === 0 && receipt.signal === null && receipt.error === null,
    receipt.command.name,
  );
assert.equal(validation.actualTests, 37);
assert.equal(validation.actualPass, 37);
assert.equal(validation.actualSkipped, 0);
process.stdout.write(
  JSON.stringify({
    pass: true,
    controls: validation.actualPass,
    skipped: validation.actualSkipped,
    receipt: path.join(root, "validation.json"),
  }) + "\n",
);
