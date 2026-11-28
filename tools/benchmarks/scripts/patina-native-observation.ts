#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import os from "node:os";
import { build, driverIdentity, validateBuildPair } from "./patina-native-observation/build.ts";
import { observe } from "./patina-native-observation/observe.ts";
import { publish } from "./patina-native-observation/report.ts";
import { exactSha, logged, text, write } from "./patina-native-observation/shared.ts";
import { verifyHistoricalFiles } from "./patina-native-observation/coverage-v2.ts";

const out = resolve(
  process.env.RUNNER_TEMP!,
  `patina-native-observation-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
);
async function main() {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.env.CARGO_BUILD_JOBS, "8");
  assert.equal(process.env.RAYON_NUM_THREADS, "1");
  assert.equal(os.availableParallelism(), 16, "this measurement owns a 16-vCPU runner");
  assert.ok(!existsSync(out), "refuse to overwrite evidence");
  mkdirSync(out, { recursive: true });
  const workspace = process.env.GITHUB_WORKSPACE!,
    driver = join(workspace, "driver");
  const baseRoot = join(workspace, "base"),
    headRoot = join(workspace, "head");
  const baseSha = exactSha(process.env.BASE_SHA!),
    headSha = exactSha(process.env.HEAD_SHA!);
  const driverInfo = await driverIdentity(driver);
  verifyHistoricalFiles(driver);
  assert.equal(driverInfo.revision, exactSha(process.env.DRIVER_SHA!));
  const environment = {
    node: process.version,
    kernel: os.release(),
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    parallelism: os.availableParallelism(),
    cpus: os.cpus(),
    cpuinfo: readFileSync("/proc/cpuinfo", "utf8"),
    cgroup: readFileSync("/proc/self/cgroup", "utf8"),
    source: { base: baseSha, head: headSha },
    driver: driverInfo,
    rustup_toolchain: process.env.RUSTUP_TOOLCHAIN,
    cargo_build_jobs: process.env.CARGO_BUILD_JOBS,
    rayon_num_threads: process.env.RAYON_NUM_THREADS,
  };
  write(join(out, "environment.json"), environment);
  const epoch = text("git", ["show", "-s", "--format=%ct", baseSha], baseRoot);
  const base = await build("base", baseRoot, baseSha, driver, out, driverInfo, epoch);
  const head = await build("head", headRoot, headSha, driver, out, driverInfo, epoch);
  validateBuildPair(base, head);
  assert.ok(base.resource);
  logged(
    process.execPath,
    [
      "--test",
      join(driver, "tools/benchmarks/scripts/patina-native-observation/build-layout.test.ts"),
      join(driver, "tools/benchmarks/scripts/patina-native-observation/child-resource.test.ts"),
    ],
    join(out, "controls/source-owned-resource"),
    {
      env: {
        ...process.env,
        PATINA_NATIVE_RESOURCE_OBSERVER: base.resource,
        PATINA_NATIVE_RESOURCE_DRIVER_SHA256: base.driverHash,
        PATINA_NATIVE_RESOURCE_SOURCE_SHA: base.source,
      },
      timeout: 60_000,
    },
  );
  const rows = await observe(out, base, head);
  publish(out, rows, { environment, base, head });
}

try {
  await main();
} catch (error) {
  mkdirSync(out, { recursive: true });
  write(join(out, "failure.json"), {
    schema: "vize.patina.observation-failure.v1",
    error: error instanceof Error ? error.stack : String(error),
    performance_accepted: false,
    default_native_credit: false,
    issue_completion_credit: false,
  });
  process.exitCode = 1;
} finally {
  // Package only this owned evidence directory; never walk source or target symlinks.
  if (existsSync(out)) logged("tar", ["-czf", `${out}.tgz`, "-C", out, "."], `${out}.archive`);
}
