#!/usr/bin/env node
/** Static typed transport fixture; never a product or backend executable. */
import assert from "node:assert/strict";
import { ftruncateSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
export const rawFixtureStdout = Buffer.from([0xff, 0x00, 0x61, 0xc3, 0x0a]);
export const rawFixtureStderr = Buffer.from([0xfe, 0x00, 0x62, 0x80, 0x0a]);
export const fixtureCacheBytes = Buffer.from("typed after-cache snapshot bytes\n");
export const fixturePacket = {
  files: [{ file: "A.vue", diagnostics: [] }],
  programs: [
    { root: ".", tsconfig: "tsconfig.json", compilerOptions: { strict: true }, files: ["A.vue"] },
  ],
  errorCount: 0,
  warningCount: 0,
  fileCount: 1,
};
function main(): void {
  const mode = process.argv[2];
  if (mode === "--raw-normal" || mode === "--raw-timeout") {
    writeSync(1, rawFixtureStdout);
    writeSync(2, rawFixtureStderr);
    if (mode === "--raw-timeout") setTimeout(() => {}, 60000);
    else process.exitCode = 7;
  } else if (mode === "--oversized") {
    ftruncateSync(1, 33 * 1024 * 1024);
  } else if (mode === "--malformed-rss") {
    const path = process.argv[3];
    assert(path);
    writeFileSync(path, "Maximum resident set size (kbytes): not-a-number\n");
    writeSync(1, rawFixtureStdout);
    process.exitCode = 0;
  } else {
    assert.equal(mode, "check");
    const root = process.env.VIZE_CANON_CACHE_ROOT;
    assert(root);
    writeFileSync(join(root, "program.tsbuildinfo"), fixtureCacheBytes);
    writeFileSync(
      join(root, "program.receipt.tsbuildinfo"),
      JSON.stringify({ key: "typed-after-cache-key" }),
    );
    writeSync(1, Buffer.from(`${JSON.stringify(fixturePacket)}\n`));
  }
}
if (process.argv[1]?.endsWith("retained-process-fixture.ts")) main();
