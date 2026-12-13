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
    const manifest = JSON.parse(readFileSync(join(root, result.packet.manifest), "utf8"));
    assert.equal(manifest.exitCode, 124);
    await setTimeout(1500);
    assert(!existsSync(marker), "the timed-out descendant must not finish later");
  },
);
