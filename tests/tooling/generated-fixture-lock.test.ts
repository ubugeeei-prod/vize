import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { readGeneratedFixtureLock } from "../../tools/support/compat/fixtures/generated-fixture-lock.ts";

test("a generated lock is bound to the fixture revision, manager, source inputs and lock bytes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-lock-"));
  try {
    const pin = path.join(root, "pin");
    fs.mkdirSync(pin);
    const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
    const revision = "b".repeat(40);
    const manager = "pnpm@11.10.0";
    const lock = "lockfileVersion: '9.0'\n";
    fs.writeFileSync(path.join(root, "package.json"), "{}");
    fs.writeFileSync(path.join(pin, "pnpm-lock.yaml"), lock);
    fs.writeFileSync(
      path.join(pin, "source.json"),
      JSON.stringify({
        revision,
        packageManager: manager,
        inputs: { "package.json": sha256("{}") },
        lockSha256: sha256(lock),
      }),
    );
    const read = () => readGeneratedFixtureLock(pin, root, revision, manager);
    assert.equal(read().toString(), lock);
    assert.throws(
      () => readGeneratedFixtureLock(pin, root, "c".repeat(40), manager),
      /source pin/u,
    );
    assert.throws(() => readGeneratedFixtureLock(pin, root, revision, "pnpm@11.11.0"), /manager/u);
    fs.writeFileSync(path.join(root, "package.json"), "{}\n");
    assert.throws(read, /input changed/u);
    fs.writeFileSync(path.join(root, "package.json"), "{}");
    fs.writeFileSync(path.join(pin, "pnpm-lock.yaml"), lock + "\n");
    assert.throws(read, /lock bytes changed/u);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
