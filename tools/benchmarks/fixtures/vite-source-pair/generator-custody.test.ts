import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(directory, "../../../..");
const legacy = spawnSync(
  "git",
  [
    "show",
    "ba66eda0b364d03d7f59835e101b260f3e53b2b1:tools/benchmarks/fixtures/vite-source-pair/generate.mjs.txt",
  ],
  { cwd: repository, encoding: "utf8" },
);
assert.equal(legacy.status, 0, legacy.stderr);
function files(root: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => statSync(path.join(root, file)).isFile())
      .sort()
      .map((file) => [file, readFileSync(path.join(root, file), "utf8")]),
  );
}

test("typed generator preserves every original application byte in inline/local/barrel modes", () => {
  const root = mkdtempSync(path.join(tmpdir(), "vite-source-pair-generator-"));
  try {
    const original = path.join(root, "original.mjs");
    writeFileSync(original, legacy.stdout);
    for (const mode of ["inline", "local", "barrel"]) {
      const before = path.join(root, mode + "-original");
      const after = path.join(root, mode + "-typed");
      mkdirSync(before);
      mkdirSync(after);
      for (const [script, cwd] of [
        [original, before],
        [path.join(directory, "generate.ts"), after],
      ]) {
        const result = spawnSync(process.execPath, [script, "2", "1", mode, "2"], {
          cwd,
          encoding: "utf8",
          timeout: 10000,
        });
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr);
      }
      assert.deepEqual(files(after), files(before), mode);
    }
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
