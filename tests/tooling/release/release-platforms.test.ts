import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import {
  nativeBuildMatrix,
  nativeReleasePlatforms,
} from "../../../tools/support/github/release-platforms.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const toolPath = path.join(root, "tools", "support", "github", "release-platforms.ts");

function releasePlatformPlan(refName: string, env: NodeJS.ProcessEnv = process.env) {
  const result = spawnSync(process.execPath, [toolPath, "print", refName], {
    cwd: root,
    encoding: "utf8",
    env,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("release platform plan can route macOS builds around a provider outage", () => {
  const plan = releasePlatformPlan("v1.201.0", {
    ...process.env,
    VIZE_RELEASE_MACOS_RUNNER: "macos-15",
  });

  const appleHosts = [...plan.cliMatrix, ...plan.nativeMatrix]
    .filter(({ target }) => target.endsWith("-apple-darwin"))
    .map(({ host }) => host);
  assert.deepEqual(appleHosts, ["macos-15", "macos-15", "macos-15", "macos-15"]);
});

function applyReleasePlatformCadence(refName: string, packageJsonPath: string) {
  const result = spawnSync(
    process.execPath,
    [toolPath, "apply-cadence", refName, packageJsonPath],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return { changed: result.stdout.startsWith("Applied "), skippedTargets: [] };
}

test("release platform plan includes slow targets on fifth minors", () => {
  const plan = releasePlatformPlan("v1.200.0");

  assert.equal(plan.includeSlowPlatforms, true);
  assert.deepEqual(plan.skippedTargets, []);
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "x86_64-apple-darwin"));
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "aarch64-pc-windows-msvc"));
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "x86_64-unknown-linux-musl"));
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "aarch64-unknown-linux-musl"));
  assert.ok(plan.nativeMatrix.some((platform) => platform.target === "x86_64-apple-darwin"));
  assert.ok(plan.nativeMatrix.some((platform) => platform.target === "aarch64-pc-windows-msvc"));
});

test("release platform plan includes slow targets outside fifth minors", () => {
  const plan = releasePlatformPlan("v1.201.0-rc.1");

  assert.equal(plan.includeSlowPlatforms, true);
  assert.deepEqual(plan.skippedTargets, []);
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "x86_64-apple-darwin"));
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "aarch64-pc-windows-msvc"));
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "x86_64-unknown-linux-musl"));
  assert.ok(plan.cliMatrix.some((platform) => platform.target === "aarch64-unknown-linux-musl"));
  assert.ok(plan.nativeMatrix.some((platform) => platform.target === "x86_64-apple-darwin"));
  assert.ok(plan.nativeMatrix.some((platform) => platform.target === "aarch64-pc-windows-msvc"));
});

test("release platform plan links GNU native packages through zigbuild on native hosts", () => {
  const plan = releasePlatformPlan("v1.201.0");
  const rows = new Map(plan.nativeMatrix.map((row) => [row.target, row]));

  assert.deepEqual(rows.get("x86_64-unknown-linux-gnu"), {
    host: "blacksmith-32vcpu-ubuntu-2204",
    target: "x86_64-unknown-linux-gnu",
    cross_compile: true,
  });
  assert.deepEqual(rows.get("aarch64-unknown-linux-gnu"), {
    host: "blacksmith-32vcpu-ubuntu-2204-arm",
    target: "aarch64-unknown-linux-gnu",
    cross_compile: true,
  });
});

test("the release builds every native target whole, on two runners for ARM Linux", () => {
  const parts = new Map<string, string[]>();
  for (const { part, ...platform } of nativeBuildMatrix()) {
    assert.ok(nativeReleasePlatforms.some((row) => isDeepStrictEqual(row, platform)));
    parts.set(platform.target, [...(parts.get(platform.target) ?? []), part]);
  }
  assert.deepEqual(
    Object.fromEntries(parts),
    Object.fromEntries(
      nativeReleasePlatforms.map(({ target }) => [
        target,
        target.startsWith("aarch64-unknown-linux-") ? ["addon", "cli"] : ["all"],
      ]),
    ),
  );
});

test("release platform cadence preserves native manifest entries when all platforms are included", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-release-platforms-"));
  const packageDir = path.join(tempDir, "npm", "native");
  const packageJsonPath = path.join(packageDir, "package.json");
  const skippedDir = path.join(packageDir, "npm", "darwin-x64");
  const keptDir = path.join(packageDir, "npm", "darwin-arm64");

  try {
    fs.mkdirSync(skippedDir, { recursive: true });
    fs.mkdirSync(keptDir, { recursive: true });
    fs.writeFileSync(
      packageJsonPath,
      `${JSON.stringify(
        {
          name: "@vizejs/native",
          optionalDependencies: {
            "@vizejs/native-darwin-arm64": "1.201.0",
            "@vizejs/native-darwin-x64": "1.201.0",
            "@vizejs/native-win32-arm64-msvc": "1.201.0",
            "@vizejs/native-win32-x64-msvc": "1.201.0",
          },
          napi: {
            targets: [
              "x86_64-apple-darwin",
              "aarch64-apple-darwin",
              "aarch64-pc-windows-msvc",
              "x86_64-pc-windows-msvc",
            ],
          },
        },
        null,
        2,
      )}\n`,
    );

    const result = applyReleasePlatformCadence("v1.201.0", packageJsonPath);
    const updated = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));

    assert.equal(result.changed, false);
    assert.deepEqual(result.skippedTargets, []);
    assert.equal(updated.optionalDependencies["@vizejs/native-darwin-x64"], "1.201.0");
    assert.equal(updated.optionalDependencies["@vizejs/native-win32-arm64-msvc"], "1.201.0");
    assert.equal(updated.optionalDependencies["@vizejs/native-darwin-arm64"], "1.201.0");
    assert.equal(updated.optionalDependencies["@vizejs/native-win32-x64-msvc"], "1.201.0");
    assert.deepEqual(updated.napi.targets, [
      "x86_64-apple-darwin",
      "aarch64-apple-darwin",
      "aarch64-pc-windows-msvc",
      "x86_64-pc-windows-msvc",
    ]);
    assert.equal(fs.existsSync(skippedDir), true);
    assert.equal(fs.existsSync(keptDir), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
