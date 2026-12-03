import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [path, ...extra] = process.argv.slice(2);
assert(path && extra.length === 0);
const tap = readFileSync(path, "utf8");
const names = [
  "FX4 manifest rejects changed source tree count and ignored selection",
  "source custody refuses dirty working files wrong source and changed lock bytes",
  "actual Cargo artifact cannot substitute fresh native test profile or target",
  "exact positive Rust law cannot be replaced by zero ignored or differently named tests",
  "all nine immutable runtime packet markers retain independent line endings and versions",
  "symbol names require exact ordinary text bytes and virtual addresses",
  "timed out child preserves its actual stdout and stderr bytes before refusal",
  "native custody admits pinned required backend while eliminating fallback overrides",
  "invalid UTF8 stdout and stderr refuse after raw bytes and status are retained",
  "compiler source target flags linker and profile overrides cannot alter ordinary recipes",
  "an exit0 parent with a live inherited-FD grandchild refuses while a clean child passes",
  "timed out owned grandchildren retain cleanup uncertainty and cannot qualify as success",
  "opaque streaming exceeds the real V8 string limit with bounded chunks and complete byte count",
  "incremental fatal UTF8 preserves split supplementary codepoints and complete content hash",
  "malformed opaque streams retain all bytes before refusal and protocol text stays bounded",
];
for (const [index, name] of names.entries())
  assert.equal(
    tap.split(/\r?\n/u).filter((line) => line === `ok ${index + 1} - ${name}`).length,
    1,
  );
assert.match(tap, /^1\.\.15$/mu);
for (const key of ["tests", "pass"]) assert.match(tap, new RegExp(`^# ${key} 15$`, "mu"));
for (const key of ["fail", "cancelled", "skipped", "todo"])
  assert.match(tap, new RegExp(`^# ${key} 0$`, "mu"));
