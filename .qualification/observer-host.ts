/** Lifecycle-only successor to the pinned synchronous observer; semantic callers are untimed. */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import type { Invocation } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { invoke } from "./transactional-invoke.ts";
import { object } from "./schema.ts";
import { sha } from "./types.ts";
import type { NativeSample } from "./invoke.ts";
export type { Invocation };
export async function runObservation(
  options: Invocation & {
    preserveSuccess?: boolean;
    checkWitness?: boolean;
    expectedCliSha256?: string;
    validate?: (sample: NativeSample) => void | Promise<void>;
  },
) {
  if (options.expectedCliSha256)
    assert.equal(sha(readFileSync(options.executable)), options.expectedCliSha256);
  const result = await invoke({
    binary: options.executable,
    args: options.args,
    cwd: options.cwd,
    env: options.env,
    owner: options.rawDir,
    mode: "direct-native",
    preserveSuccess: options.preserveSuccess,
    checkWitness: options.checkWitness,
    async validate(sample) {
      if (options.expectedCliSha256)
        assert.equal(sha(readFileSync(options.executable)), options.expectedCliSha256);
      // Retain the compatibility view before the cache owner may be released.
      writeFileSync(path.join(options.rawDir, "stdout.txt"), sample.packet.stdout);
      writeFileSync(path.join(options.rawDir, "stderr.txt"), sample.packet.stderr);
      await options.validate?.(sample);
    },
  });
  const receipt: unknown = JSON.parse(readFileSync(result.receipt, "utf8"));
  assert(object(receipt) && object(receipt.child) && object(receipt.cache));
  assert(typeof receipt.cache.root === "string" && receipt.cache.emptyBefore === true);
  // Strings are a compatibility view after fatal UTF-8 validation. Actual raw
  // native bytes/outcome/custody were already retained before this point.
  return {
    receipt: {
      ...receipt,
      status: result.packet.status,
      signal: null,
      error: null,
      cache: { root: receipt.cache.root, emptyBefore: true },
    },
    stdout: result.packet.stdout,
    stderr: result.packet.stderr,
  };
}
export function invocationSucceeded(
  run: Awaited<ReturnType<typeof runObservation>>,
  allowOne: boolean,
): boolean {
  return (
    !run.receipt.error &&
    !run.receipt.signal &&
    (run.receipt.status === 0 || (allowOne && run.receipt.status === 1)) &&
    !/panicked at|unrecognized (?:option|subcommand)|unknown (?:option|argument)|unexpected argument|failed to (?:start|spawn|load|resolve)|error loading|invalid configuration|error formatting|format error|file\(s\) had errors|^Error:/imu.test(
      run.stderr,
    )
  );
}
