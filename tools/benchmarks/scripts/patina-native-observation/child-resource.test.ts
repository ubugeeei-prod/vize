import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("the isolated observer binds the actual child and retains launch failure without fabricated resource success", () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-child-resource-"));
  const observer = fileURLToPath(
    new URL("../../observers/patina-native-resource.py", import.meta.url),
  );
  try {
    const run = (name: string, command: string[]) => {
      const receipt = join(root, `${name}.json`),
        stdout = join(root, `${name}.stdout`),
        stderr = join(root, `${name}.stderr`);
      const result = spawnSync("python3", [observer, receipt, stdout, stderr, ...command], {
        encoding: "utf8",
      });
      return {
        status: result.status,
        receipt: JSON.parse(readFileSync(receipt, "utf8")),
        stdout: readFileSync(stdout, "utf8"),
      };
    };
    const actual = run("actual", [
      process.execPath,
      "-e",
      "process.stdout.write(JSON.stringify({pid:process.pid}));",
    ]);
    assert.equal(actual.status, 0);
    assert.equal(actual.receipt.returncode, 0);
    assert.equal(actual.receipt.child_pid, JSON.parse(actual.stdout).pid);
    assert.equal(actual.receipt.launch_error, null);
    assert.equal(actual.receipt.timed_out, false);
    assert.ok(BigInt(actual.receipt.wall_ns) > 0n);
    assert.ok(Number(actual.receipt.cpu_user_us) + Number(actual.receipt.cpu_system_us) > 0);
    const refused = run("missing", [join(root, "does-not-exist")]);
    assert.equal(refused.status, 1);
    assert.equal(refused.receipt.returncode, null);
    assert.equal(refused.receipt.child_pid, null);
    assert.equal(refused.stdout, "");
    assert.equal(refused.receipt.launch_error.type, "FileNotFoundError");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
