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
  normalL0Features,
  retainTargetEpoch,
} from "./pr-performance-controlled-builds.ts";
import { main } from "./pr-performance-observation.ts";

test("normal L0 receipts retain selected features and refuse opt-in semantic values", () => {
  const source = "/actual/source";
  const row = { package_id: "path+file://" + source + "/davinci/vize_l0#0.474.0", target: { name: "vize_l0", kind: ["lib"] }, features: ["default"], profile: { test: false }, fresh: false };
  assert.deepEqual(normalL0Features(row, source), ["default"]);
  assert.throws(() => normalL0Features({ ...row, features: ["default", "js-string-values"] }, source));
  assert.throws(() => normalL0Features({ ...row, features: ["default", "micro-profiling"] }, source));
  assert.throws(() => normalL0Features({ ...row, features: ["default", 1] }, source));
  assert.throws(() => normalL0Features({ ...row, profile: { test: true } }, source));
  assert.throws(() => normalL0Features(row, "/foreign/source"));
});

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
  const payload = Buffer.from("prefix\x00Dec  3 2026\x00other\x0021:01:18\x00suffix");
  assert.equal(bakedAllocatorStamp(payload).epoch, CONTROL_EPOCH);
  for (const mutant of [
    "Dec  3 2026\x0014:30:00\x00",
    "Dec  4 2026\x0021:01:18\x00",
    "Dec  3 2026\x0021:01:18\x0021:01:18\x00",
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
