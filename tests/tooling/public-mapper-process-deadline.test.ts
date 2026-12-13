import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { observePublicCommand } from "../../tools/benchmarks/scripts/public-mapper-process-observe.ts";

test(
  "timed mapper deadlines stop descendants and retain the timeout packet",
  {
    skip: process.platform !== "linux" ? "Linux GNU time and coreutils timeout" : false,
    timeout: 10_000,
  },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "vize-mapper-deadline-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const marker = join(root, "escaped");
    const fixture = fileURLToPath(
      new URL("./fixtures/public-mapper-process-pair/process-tree.cjs", import.meta.url),
    );
    const result = observePublicCommand(
      [process.execPath, fixture, marker],
      root,
      root,
      "head",
      "deadline",
      "seed",
      true,
      process.env,
      1000,
    );
    assert.equal(result.status, 124);
    assert.equal(result.time?.status, 124);
    assert(existsSync(marker + ".started"), "the descendant actually started");
    const descendant = Number(readFileSync(marker + ".started", "utf8"));
    assert(Number.isInteger(descendant) && descendant > 0, "the descendant recorded its PID");
    const manifest = JSON.parse(readFileSync(join(root, result.packet.manifest), "utf8"));
    assert.equal(manifest.exitCode, 124);
    const deadline = Date.now() + 3000;
    while (isAlive(descendant) && Date.now() < deadline) await setTimeout(50);
    assert(!isAlive(descendant), "the timed-out descendant must have exited");
    assert(!existsSync(marker), "the timed-out descendant must not finish later");
  },
);

function isAlive(pid: number): boolean {
  try {
    // An exited but not yet reaped orphan is a zombie; it can no longer run.
    return !/^\d+ \(.*\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}
