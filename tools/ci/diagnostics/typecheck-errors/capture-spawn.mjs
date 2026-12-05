// Observe the ONE original synchronous CLI call without changing args/options/result.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const root = fs.realpathSync(process.env.VIZE_CAPTURE_ROOT);
const output = path.join(process.env.VIZE_CAPTURE_OUT, "cli-process");
const executable = path.join(root, "target/ci/vize");
const corsa = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
const expectedArgs = ["check","src/**/*.vue","--format","json","--quiet","--show-virtual-ts","--corsa-path",corsa];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const atomic = (file, value) => {
  const temporary = file + ".writing";
  const fd = fs.openSync(temporary, "wx");
  try { fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n"); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(temporary, file);
};
const original = childProcess.spawnSync;
const durable = (file, text) => {
  const fd = fs.openSync(file, "wx");
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
};
childProcess.spawnSync = function(command, args, options) {
  if (command !== executable) return Reflect.apply(original, this, arguments);
  assert.deepEqual(args, expectedArgs);
  assert.equal(options.cwd, path.join(root, "tests/_fixtures/_projects/typecheck-errors"));
  assert.equal(options.encoding, "utf8");
  assert.equal(options.timeout, 120000);
  assert.equal(options.maxBuffer, 128 * 1024 * 1024);
  assert.equal(options.env.LANG, "C"); assert.equal(options.env.LC_ALL, "C");
  fs.mkdirSync(output); // refuses a second native CLI invocation
  const before = {
    command, args, cwd: options.cwd, node: process.execPath, nodeVersion: process.version,
    cliSha256: sha(fs.readFileSync(command)), corsa: fs.realpathSync(corsa),
    corsaSha256: sha(fs.readFileSync(corsa)), state: "started",
    source: "11dcbf5459333a16ed1ea7e113f9755e49d9416c"
  };
  atomic(path.join(output, "process.json"), before);
  let result;
  try {
    result = Reflect.apply(original, this, arguments); // original options/result remain untouched
    durable(path.join(output, "stdout.utf8"), result.stdout ?? "");
    durable(path.join(output, "stderr.utf8"), result.stderr ?? "");
    atomic(path.join(output, "terminal.json"), {
      ...before, state: "returned", status: result.status, signal: result.signal,
      error: result.error && { name: result.error.name, message: result.error.message, code: result.error.code },
      stdoutSha256: sha(Buffer.from(result.stdout ?? "")), stderrSha256: sha(Buffer.from(result.stderr ?? "")),
      scope: "Complete original helper UTF-8 result, including partial output on original timeout/error; no raw binary-byte claim."
    });
    return result;
  } catch (error) {
    atomic(path.join(output, "throw.json"), { state: "threw", name: error.name, message: error.message });
    throw error;
  }
};
syncBuiltinESMExports();
