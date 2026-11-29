import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

void test(
  "every displayed README module qualifies through fresh packed public exports",
  { timeout: 180_000 },
  () => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../scripts/package-tasks.cjs", import.meta.url)), "build"],
      {
        cwd: new URL("..", import.meta.url),
        encoding: "utf8",
        timeout: 180_000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, "Fresh-package documentation qualification must succeed");
  },
);
