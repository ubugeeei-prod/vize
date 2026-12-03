import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { childEnvironment } from "./runner.ts";
if (process.argv[2] === "payload") {
  process.stdout.write("actual-last-payload\n");
} else {
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "payload"], {
    env: childEnvironment(process.env),
    stdio: ["ignore", "inherit", "inherit"],
  });
  assert.equal(child.status, 0);
  process.stdout.write("last-payload-completed\n");
  const bytes = Buffer.alloc(1024 * 1024, 7),
    until = Date.now() + 60_000;
  while (Date.now() < until) createHash("sha256").update(bytes).digest();
  process.stdout.write("postprocessing-completed\n");
}
