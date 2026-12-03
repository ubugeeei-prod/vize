/** Byte-transport refusal controls only; these children supply no native product credit. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runCliInvocation } from "../../tools/benchmarks/scripts/tsrx-cli-invocation.ts";
import { nativeCache } from "../../tools/benchmarks/scripts/tsrx-cli-native-cache.ts";
import { fatalUtf8 } from "../../tools/benchmarks/scripts/tsrx-cli-schema.ts";
import { withRetainedObservationCache } from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";
const budgetKey = "TSRX_OBSERVER_WORK_DEADLINE_MS";
const inheritedBudget = process.env[budgetKey];
if (inheritedBudget === undefined) process.env[budgetKey] = String(Date.now() + 120_000);
after(() => {
  if (inheritedBudget === undefined) delete process.env[budgetKey];
});
const evidence = process.env.TSRX_PROTOCOL_EVIDENCE;
if (evidence) {
  assert(!existsSync(evidence), "fresh UTF-8 control evidence required");
  mkdirSync(evidence, { recursive: true });
}

for (const stream of ["stdout", "stderr"] as const)
  test(`malformed UTF-8 ${stream} refuses after both raw streams and physical roots survive`, () => {
    const dir = mkdtempSync(join(evidence ?? tmpdir(), `tsrx-utf8-${stream}-`)),
      raw = join(dir, "raw");
    let owned = "";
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
      const state = JSON.parse(readFileSync(join(raw, "cache-state.json"), "utf8"));
      owned = state.cache.root;
      assert(existsSync(owned), "failed semantic admission must preserve the physical roots");
      assert.equal(existsSync(join(raw, "semantic-admission.json")), false);
      assert(existsSync(join(raw, "invocation.json")));
      assert.equal(JSON.parse(readFileSync(join(raw, "invocation.json"), "utf8")).status, 0);
    } finally {
      if (!evidence) {
        rmSync(dir, { recursive: true, force: true });
        if (owned) rmSync(owned, { recursive: true, force: true });
      }
    }
  });

test("malformed native JSON UTF-8 refuses after every raw member and original owner survive", () => {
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
        withRetainedObservationCache(process.cwd(), join(dir, "owner"), (cache) => {
          owned = cache.root;
          writeFileSync(join(cache.env.VIZE_CANON_CACHE_ROOT, "00.receipt.tsbuildinfo"), malformed);
          writeFileSync(
            join(cache.env.VIZE_CANON_CACHE_ROOT, "01.receipt.tsbuildinfo"),
            '{"key":"retained-second-member"}',
          );
          nativeCache(cache, dir);
        }),
      (error: unknown) =>
        error instanceof AggregateError && error.errors.some((error) => error instanceof TypeError),
    );
    assert(existsSync(owned));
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
    if (!evidence) {
      rmSync(dir, { recursive: true, force: true });
      if (owned) rmSync(owned, { recursive: true, force: true });
    }
  }
});
