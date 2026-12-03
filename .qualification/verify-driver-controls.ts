import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [path] = process.argv.slice(2);
assert(path);
const lines = readFileSync(path, "utf8").split(/\r?\n/u);
for (const expected of [
  "1..4",
  "# tests 4",
  "# pass 4",
  "# fail 0",
  "# cancelled 0",
  "# skipped 0",
  "# todo 0",
])
  assert.equal(lines.filter((line) => line === expected).length, 1);
for (const name of [
  "the exact Rust control must execute once with no ignored or filtered substitute",
  "only the actual native default-feature library test ELF is admitted",
  "actual child output is retained before timeout and a failed capture receives no Rust credit",
  "Cargo event parsing refuses unknown nonblank output rather than silently filtering it",
])
  assert.equal(lines.filter((line) => line.replace(/^ok [0-9]+ - /u, "") === name).length, 1);
console.log("verified four driver refusal controls; no Rust execution credit");
