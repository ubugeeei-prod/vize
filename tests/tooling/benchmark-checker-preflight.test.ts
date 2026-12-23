import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { requireWorkingTypeCheck } from "../../tools/benchmarks/scripts/compare-pr-checker.ts";

function withBinary(
  source: string,
  run: (binary: string, checker: string, cwd: string) => void,
): void {
  const directory = mkdtempSync(join(tmpdir(), "vize-checker-preflight-"));
  try {
    const binary = join(directory, "vize.mjs");
    const checker = join(directory, "tsc");
    writeFileSync(binary, `#!${process.execPath}\n${source}`);
    chmodSync(binary, 0o755);
    writeFileSync(checker, "");
    const cwd = join(directory, "input");
    mkdirSync(cwd);
    run(binary, checker, cwd);
    assert.deepEqual(readdirSync(cwd), [], "the planted project must not reach the timed lanes");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const skip = process.platform === "win32";

void test("a binary without a native checker is refused instead of timed", { skip }, () => {
  const source = 'console.error("error: corsa not found"); process.exit(1);';
  withBinary(source, (binary, _checker, cwd) => {
    assert.throws(
      () => requireWorkingTypeCheck(binary, { cwd, path: process.env.PATH ?? "" }),
      /did not report the planted type error[\s\S]*corsa not found/u,
    );
  });
});

void test(
  "a binary that reports the planted error through the shared checker passes",
  { skip },
  () => {
    const source =
      'if (process.env.CORSA_PATH?.endsWith("tsc")) console.log("Planted.vue TS2322"); process.exit(1);';
    withBinary(source, (binary, checker, cwd) => {
      requireWorkingTypeCheck(binary, { cwd, path: process.env.PATH ?? "", checker });
      assert.throws(
        () => requireWorkingTypeCheck(binary, { cwd, path: "", checker: `${checker}-missing` }),
        /Native checker not found/u,
      );
    });
  },
);

void test("a checker installed above the benchmark input is discovered", { skip }, () => {
  const source = `
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
let directory = process.cwd();
while (!existsSync(join(directory, "node_modules", "checker"))) {
  if (directory === dirname(directory)) {
    console.error("error: corsa not found");
    process.exit(1);
  }
  directory = dirname(directory);
}
console.log("Planted.vue TS2322");
process.exit(1);
`;
  withBinary(source, (binary, _checker, cwd) => {
    mkdirSync(join(cwd, "..", "node_modules", "checker"), { recursive: true });
    requireWorkingTypeCheck(binary, { cwd, path: process.env.PATH ?? "" });
  });
});
