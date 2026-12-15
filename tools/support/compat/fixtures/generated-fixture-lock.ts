import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function readGeneratedFixtureLock(
  closureDir: string,
  root: string,
  revision: string,
  manager?: string,
) {
  const closure = JSON.parse(fs.readFileSync(path.join(closureDir, "source.json"), "utf8"));
  assert.equal(closure.revision, revision, "generated dependency lock must match the source pin");
  if (manager !== undefined)
    assert.equal(closure.packageManager, manager, "generated lock manager changed");
  for (const [relativePath, expected] of Object.entries(closure.inputs)) {
    assert.equal(
      sha256(fs.readFileSync(path.join(root, relativePath))),
      expected,
      `generated lock input changed: ${relativePath}`,
    );
  }
  const lock = fs.readFileSync(path.join(closureDir, "pnpm-lock.yaml"));
  assert.equal(sha256(lock), closure.lockSha256, "generated dependency lock bytes changed");
  return lock;
}
