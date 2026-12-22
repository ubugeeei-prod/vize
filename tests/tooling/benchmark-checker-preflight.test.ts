import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { requireWorkingTypeCheck } from "../../tools/benchmarks/scripts/compare-pr-checker.ts";

function withBinary(source: string, run: (binary: string, checker: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "vize-checker-preflight-"));
  try {
    const binary = join(directory, "vize.mjs");
    const checker = join(directory, "tsc");
    writeFileSync(binary, `#!${process.execPath}\n${source}`);
    chmodSync(binary, 0o755);
    writeFileSync(checker, "");
    run(binary, checker);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const skip = process.platform === "win32";

void test("a binary without a native checker is refused instead of timed", { skip }, () => {
  withBinary('console.error("error: corsa not found"); process.exit(1);', (binary) => {
    assert.throws(
      () => requireWorkingTypeCheck(binary, { path: process.env.PATH ?? "" }),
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
    withBinary(source, (binary, checker) => {
      requireWorkingTypeCheck(binary, { path: process.env.PATH ?? "", checker });
      assert.throws(
        () => requireWorkingTypeCheck(binary, { path: "", checker: `${checker}-missing` }),
        /Native checker not found/u,
      );
    });
  },
);
