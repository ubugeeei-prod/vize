/** Synthetic/real-filesystem controls only, never normal CLI image evidence. */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  bakedAllocatorStamp,
  CONTROL_EPOCH,
  retainTargetEpoch,
} from "./pr-performance-controlled-builds.ts";
import { main } from "./pr-performance-observation.ts";

test("same lexical target uses distinct still-retained physical epochs", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "image-target-epochs-"))),
    target = join(root, "same-target");
  try {
    mkdirSync(target);
    writeFileSync(join(target, "bytes"), "A1");
    const a = retainTargetEpoch(target, join(root, "A1"));
    assert.equal(existsSync(target), false);
    mkdirSync(target);
    writeFileSync(join(target, "bytes"), "A2");
    const b = retainTargetEpoch(target, join(root, "A2"));
    assert.notEqual(a.before.dev + ":" + a.before.ino, b.before.dev + ":" + b.before.ino);
    assert.equal(readFileSync(join(root, "A1/bytes"), "utf8"), "A1");
    assert.equal(readFileSync(join(root, "A2/bytes"), "utf8"), "A2");
    mkdirSync(target);
    writeFileSync(join(target, "bytes"), "preserve");
    assert.throws(() => retainTargetEpoch(target, join(root, "A1")));
    assert.equal(readFileSync(join(target, "bytes"), "utf8"), "preserve");
    const linked = join(root, "linked");
    symlinkSync(target, linked);
    assert.throws(() => retainTargetEpoch(linked, join(root, "bad-epoch")));
    assert.equal(readFileSync(join(target, "bytes"), "utf8"), "preserve");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("baked allocator date/time must both match the new commit-derived epoch", () => {
  const payload = Buffer.from("prefix\x00Dec  3 2026\x00other\x0015:30:00\x00suffix");
  assert.equal(bakedAllocatorStamp(payload).epoch, CONTROL_EPOCH);
  for (const mutant of [
    "Dec  3 2026\x0014:30:00\x00",
    "Dec  4 2026\x0015:30:00\x00",
    "Dec  3 2026\x0015:30:00\x0015:30:00\x00",
  ])
    assert.throws(() => bakedAllocatorStamp(Buffer.from(mutant)));
});
test("controlled entry rejects wrong source identity before touching a producer", () => {
  const before = process.env.VIZE_PR_IMAGE_CONTROL_ONLY;
  process.env.VIZE_PR_IMAGE_CONTROL_ONLY = "1";
  try {
    assert.throws(
      () =>
        main([
          "--base-source",
          "f".repeat(40),
          "--head-source",
          "f".repeat(40),
          "--out",
          "/absent",
        ]),
      /controlled source pins/u,
    );
  } finally {
    if (before === undefined) delete process.env.VIZE_PR_IMAGE_CONTROL_ONLY;
    else process.env.VIZE_PR_IMAGE_CONTROL_ONLY = before;
  }
});
