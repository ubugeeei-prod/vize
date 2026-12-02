import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { runFormatterInvocation } from "./formatter-invocation.ts";

for (const mode of ["bytes", "signal"] as const)
  test(`binary formatter transport retains ${mode}`, () => {
    const owner = mkdtempSync(join(tmpdir(), "vize-format-stream-control-"));
    try {
      const rawDir = join(owner, "raw");
      const run = runFormatterInvocation({
        executable: process.execPath,
        args: [fileURLToPath(new URL("./formatter-stream-fixture.ts", import.meta.url)), mode],
        cwd: owner,
        env: observationEnvironment(1),
        rawDir,
        timeoutMs: 10000,
      });
      assert.equal(run.receipt.error, null);
      assert.equal(existsSync(run.receipt.cache.root), false);
      assert.deepEqual(readFileSync(join(rawDir, "stdout.bin")), run.stdout);
      assert.deepEqual(readFileSync(join(rawDir, "stderr.bin")), run.stderr);
      if (mode === "bytes") {
        assert.equal(run.receipt.status, 1);
        assert.equal(run.receipt.signal, null);
        assert.deepEqual(run.stdout, Buffer.from([0, 255, 10, 0]));
        assert.deepEqual(run.stderr, Buffer.from([255, 10, 0, 255, 10]));
      } else assert(run.receipt.signal === "SIGTERM" || run.receipt.status === 143);
    } finally {
      rmSync(owner, { recursive: true, force: true });
    }
  });

test("an expired fixed deadline refuses child launch after transport setup", () => {
  const owner = mkdtempSync(join(tmpdir(), "vize-format-deadline-control-"));
  try {
    const marker = join(owner, "child-launched.txt");
    assert.throws(
      () =>
        runFormatterInvocation({
          executable: process.execPath,
          args: [
            fileURLToPath(new URL("./formatter-stream-fixture.ts", import.meta.url)),
            "mark",
            marker,
          ],
          cwd: owner,
          env: observationEnvironment(1),
          rawDir: join(owner, "raw"),
          timeoutMs: 10000,
          deadlineMs: 0,
        }),
      /fixed collection deadline before child launch/u,
    );
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(join(owner, "raw", "stdout.bin")), false);
  } finally {
    rmSync(owner, { recursive: true, force: true });
  }
});
