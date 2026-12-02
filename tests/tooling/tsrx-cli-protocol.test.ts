/** Byte-transport refusal controls only; these children supply no native product credit. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCliInvocation } from "../../tools/benchmarks/scripts/tsrx-cli-invocation.ts";
import { nativeCache } from "../../tools/benchmarks/scripts/tsrx-cli-native-cache.ts";
import { fatalUtf8 } from "../../tools/benchmarks/scripts/tsrx-cli-schema.ts";
import { withObservationCache } from "../../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
const evidence = process.env.TSRX_PROTOCOL_EVIDENCE;
if (evidence) {
  assert(!existsSync(evidence), "fresh UTF-8 control evidence required");
  mkdirSync(evidence, { recursive: true });
}

for (const stream of ["stdout", "stderr"] as const)
  test(`malformed UTF-8 ${stream} refuses after both raw streams and cleanup receipt survive`, () => {
    const dir = mkdtempSync(join(evidence ?? tmpdir(), `tsrx-utf8-${stream}-`)),
      raw = join(dir, "raw");
    try {
      assert.equal(process.platform, "linux", "hosted Linux protocol control required");
      const bytes = Buffer.from([0xc3, 0x28]);
      assert.throws(
        () =>
          runCliInvocation({
            executable: process.execPath,
            args: ["-e", `process.${stream}.write(Buffer.from([0xc3,0x28]))`],
            cwd: process.cwd(),
            env: { PATH: process.env.PATH, HOME: process.env.HOME },
            rawDir: raw,
            timeoutMs: 10_000,
          }),
        TypeError,
      );
      assert.deepEqual(readFileSync(join(raw, `${stream}.bin`)), bytes);
      const other = stream === "stdout" ? "stderr" : "stdout";
      assert.deepEqual(readFileSync(join(raw, `${other}.bin`)), Buffer.alloc(0));
      const receipt: unknown = JSON.parse(readFileSync(join(raw, "cache-cleanup.json"), "utf8"));
      assert(
        receipt !== null &&
          typeof receipt === "object" &&
          "removed" in receipt &&
          receipt.removed === true,
      );
      assert(existsSync(join(raw, "invocation.json")));
    } finally {
      if (!evidence) rmSync(dir, { recursive: true, force: true });
    }
  });

test("malformed native JSON UTF-8 refuses after every raw member survives owner cleanup", () => {
  const dir = mkdtempSync(join(evidence ?? tmpdir(), "tsrx-utf8-native-"));
  let owned = "";
  const malformed = Buffer.concat([
    Buffer.from('{"key":"'),
    Buffer.from([0xff]),
    Buffer.from('"}'),
  ]);
  try {
    assert.throws(
      () =>
        withObservationCache(process.cwd(), (cache) => {
          owned = cache.root;
          writeFileSync(join(cache.env.VIZE_CANON_CACHE_ROOT, "00.receipt.tsbuildinfo"), malformed);
          writeFileSync(
            join(cache.env.VIZE_CANON_CACHE_ROOT, "01.receipt.tsbuildinfo"),
            '{"key":"retained-second-member"}',
          );
          nativeCache(cache, dir);
        }),
      TypeError,
    );
    assert(!existsSync(owned));
    assert.deepEqual(
      readFileSync(join(dir, "VIZE_CANON_CACHE_ROOT/00.receipt.tsbuildinfo")),
      malformed,
    );
    assert.equal(
      readFileSync(join(dir, "VIZE_CANON_CACHE_ROOT/01.receipt.tsbuildinfo"), "utf8"),
      '{"key":"retained-second-member"}',
    );
    assert.equal(
      fatalUtf8(Buffer.from("\uFFFD")),
      "\uFFFD",
      "valid replacement character must remain accepted",
    );
  } finally {
    if (!evidence) rmSync(dir, { recursive: true, force: true });
  }
});
