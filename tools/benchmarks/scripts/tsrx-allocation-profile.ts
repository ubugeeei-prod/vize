/** Distinct allocation-only binaries; the timed/Ir observer remains unchanged. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { captureBuild } from "./tsrx-build-capture.ts";
import { join } from "node:path";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const object = (value: unknown): Record<string, unknown> => {
  assert.ok(record(value));
  return value;
};
const array = (value: unknown): unknown[] => {
  assert.ok(Array.isArray(value));
  return value;
};
const parse = (text: string): unknown => JSON.parse(text);
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const metrics = ["calls", "requested_bytes", "peak_bytes_over_start", "retained_bytes_over_start"];

export function allocationProfiles(root: string, evidence: string, profile: string) {
  const driver = join(root, "tools/benchmarks/scripts/tsrx-allocation-profile.rs");
  const binaries: Record<string, { path: string; sha256: string }> = {};
  for (const side of ["base", "head"]) {
    const source = join(root, side),
      example = join(source, "davinci/vize_l4/examples/tsrx_alloc_profile.rs");
    copyFileSync(driver, example);
    const stdoutPath = join(evidence, `allocation-build-${side}.jsonl`);
    const stderrPath = join(evidence, `allocation-build-${side}.stderr`);
    const args = [
      "build",
      "--locked",
      "-p",
      "vize_l4",
      "--profile",
      profile,
      "--features",
      "typescript",
      "--example",
      "tsrx_alloc_profile",
      "--message-format=json",
    ];
    const saved = join(evidence, `allocation-${side}`);
    const path = join(root, "targets", side, profile, "examples/tsrx_alloc_profile");
    const captured = captureBuild("cargo", args, {
      cwd: source,
      env: { ...process.env, CARGO_TARGET_DIR: join(root, "targets", side) },
      stdout: stdoutPath,
      stderr: stderrPath,
      outcome: join(evidence, `allocation-build-${side}-outcome.json`),
      executable: path,
      binary: saved,
      timeoutMs: 10 * 60_000,
    });
    const records = readFileSync(stdoutPath, "utf8").trim().split("\n").map(parse).map(object);
    const artifacts = records.filter(
      (row) =>
        row.reason === "compiler-artifact" && object(row.target).name === "tsrx_alloc_profile",
    );
    assert.equal(artifacts.length, 1);
    const artifact = artifacts[0]!;
    assert.equal(artifact.fresh, false);
    assert.deepEqual(artifact.features, ["typescript"]);
    assert.equal(object(artifact.profile).opt_level, "3");
    assert.equal(object(artifact.profile).debug_assertions, false);
    assert.equal(artifact.executable, path);
    binaries[side] = { path: saved, sha256: captured.sha256 };
    writeFileSync(
      join(evidence, `allocation-build-${side}.json`),
      JSON.stringify(
        {
          args,
          artifact,
          binary: binaries[side],
          driverSha256: sha256(readFileSync(driver)),
          source: process.env[side.toUpperCase() + "_SHA"],
          profile,
          scope: "separate CountedSystem allocation observer; never a latency/Ir binary",
        },
        null,
        2,
      ) + "\n",
    );
  }
  const lanes: Record<string, unknown> = {};
  const increases: unknown[] = [];
  for (const lane of ["all", "empty", "no-props", "unused-props"]) {
    const goldFile =
      lane === "no-props" || lane === "unused-props"
        ? `packet-${lane}-base.json`
        : "packet-base.json";
    let gold = array(parse(readFileSync(join(evidence, goldFile), "utf8"))).map(object);
    if (lane === "empty") gold = gold.filter((row) => row.name === "empty");
    assert.equal(gold.length, lane === "all" ? 18 : 1);
    const observations: Record<string, Record<string, unknown>[]> = { base: [], head: [] };
    for (let pair = 0; pair < 3; pair++) {
      for (const side of pair % 2 ? ["head", "base"] : ["base", "head"]) {
        const child = spawnSync(
          binaries[side]!.path,
          [join(root, "base/tests/_fixtures/tsrx/mount"), lane],
          { encoding: "buffer", timeout: 60_000, maxBuffer: 16 * 1024 * 1024 },
        );
        const prefix = join(evidence, `allocation-${lane}-${pair}-${side}`);
        writeFileSync(prefix + ".stdout.bin", child.stdout ?? Buffer.alloc(0));
        writeFileSync(prefix + ".stderr.bin", child.stderr ?? Buffer.alloc(0));
        writeFileSync(
          prefix + ".status.json",
          JSON.stringify({
            status: child.status,
            signal: child.signal,
            error: child.error?.message ?? null,
            binary: binaries[side],
          }) + "\n",
        );
        assert.equal(child.error, undefined);
        assert.equal(child.signal, null);
        assert.equal(child.status, 0);
        const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
        const stderr = decoder.decode(child.stderr);
        assert.equal(stderr, "");
        const value = object(parse(decoder.decode(child.stdout)));
        assert.equal(value.lane, lane);
        assert.deepEqual(value.control, {
          calls: 1,
          requested_bytes: 128,
          peak_bytes_over_start: 128,
          retained_bytes_over_start: 128,
        });
        const rows = array(value.rows).map(object);
        assert.deepEqual(
          rows.map((row) => ({ name: row.name, code: row.code })),
          gold,
        );
        for (const row of rows) {
          const samples = array(row.samples).map(object);
          assert.equal(samples.length, 3);
          for (const sample of samples) {
            assert.deepEqual(Object.keys(sample).sort(), [...metrics].sort());
            for (const metric of metrics) {
              assert.ok(
                typeof sample[metric] === "number" &&
                  Number.isSafeInteger(sample[metric]) &&
                  sample[metric] >= 0,
                metric,
              );
            }
          }
        }
        observations[side]!.push(value);
      }
    }
    const counts = (side: string, index: number, metric: string): number[] =>
      observations[side]!.flatMap((value) =>
        array(object(array(value.rows)[index]).samples).map((sample) => {
          const value = object(sample)[metric];
          assert.ok(typeof value === "number");
          return value;
        }),
      );
    for (let index = 0; index < gold.length; index++)
      for (const metric of metrics) {
        const base = counts("base", index, metric),
          head = counts("head", index, metric);
        // No sample is dropped. A varying count is itself an unresolved control.
        const stable =
          [...base, ...head].every(Number.isSafeInteger) &&
          base.every((value) => value === base[0]) &&
          head.every((value) => value === head[0]);
        if (!stable || head[0]! > base[0]!)
          increases.push({ lane, name: gold[index]!.name, metric, base, head, stable });
      }
    lanes[lane] = observations;
  }
  const report = {
    driverSha256: sha256(readFileSync(driver)),
    binaries,
    lanes,
    increases,
    profiles: profile,
    calls: "alloc +alloc_zeroed +successful realloc",
    window: "compile return only; output drop, input/JSON/receipt allocations excluded",
    timings: "none; these instrumented binaries never enter wall/Ir/CLI measurements",
    performanceAcceptance: false,
  };
  writeFileSync(join(evidence, "allocation-report.json"), JSON.stringify(report, null, 2) + "\n");
  return report;
}
