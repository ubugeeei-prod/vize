import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import {
  LAUNCHER_NAME,
  artifactName,
  launcherArguments,
  lspArtifactName,
  lspExecutableName,
  mapperArtifactName,
  mapperExecutableName,
  platformOf,
  stage,
  stageHost,
  toolsArtifactName,
  toolsExecutableName,
} from "../../tools/support/github/native-cli.ts";
import { run } from "./support/native-loader-package.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const stagingCommand = path.join(root, "tools/support/github/native-cli.ts");
const nativeManifest = JSON.parse(
  fs.readFileSync(path.join(root, "npm/native/package.json"), "utf8"),
) as { napi: { targets: string[] }; optionalDependencies: Record<string, string> };

function layout() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-native-cli-"));
  const native = path.join(dir, "native");
  const artifacts = path.join(native, "artifacts");
  const cli = path.join(dir, "cli");
  fs.mkdirSync(path.join(cli, "bin"), { recursive: true });
  // A downloaded workflow artifact keeps no file modes.
  fs.writeFileSync(path.join(cli, "bin", "vize-content-mapper"), "#!/bin/sh\n", { mode: 0o644 });
  for (const target of nativeManifest.napi.targets) {
    const platform = platformOf(target);
    const platformDir = path.join(native, "npm", platform);
    fs.mkdirSync(platformDir, { recursive: true });
    const binding = `vize-vitrine.${platform}.node`;
    fs.writeFileSync(
      path.join(platformDir, "package.json"),
      `${JSON.stringify({ name: `@vizejs/native-${platform}`, version: "0.0.0", files: [binding] }, null, 2)}\n`,
    );
    const artifact = path.join(artifacts, `bindings-${target}`, "cli", artifactName(platform));
    fs.mkdirSync(path.dirname(artifact), { recursive: true });
    fs.writeFileSync(artifact, `executable for ${platform}`);
    fs.writeFileSync(
      path.join(path.dirname(artifact), toolsArtifactName(platform)),
      `tools for ${platform}`,
    );
    fs.writeFileSync(
      path.join(path.dirname(artifact), lspArtifactName(platform)),
      `lsp for ${platform}`,
    );
    fs.writeFileSync(
      path.join(path.dirname(artifact), mapperArtifactName(platform)),
      `mapper for ${platform}`,
    );
  }
  const launcher = path.join(artifacts, "bindings-x86_64-pc-windows-msvc", "launcher");
  fs.mkdirSync(launcher, { recursive: true });
  fs.writeFileSync(path.join(launcher, LAUNCHER_NAME), "launcher");
  return { dir, native, artifacts, cli };
}

test("every napi target names a published platform package", () => {
  for (const target of nativeManifest.napi.targets)
    assert.ok(
      Object.hasOwn(nativeManifest.optionalDependencies, `@vizejs/native-${platformOf(target)}`),
      target,
    );
  assert.throws(() => platformOf("riscv64gc-unknown-linux-gnu"), /No native platform/);
});

test("release staging ships all four executables per platform package and the Windows entry", () => {
  const { dir, native, artifacts, cli } = layout();
  try {
    assert.deepEqual(stage(native, artifacts, cli, true), []);
    for (const target of nativeManifest.napi.targets) {
      const platform = platformOf(target);
      const name = platform.startsWith("win32-") ? "vize.exe" : "vize";
      const executable = path.join(native, "npm", platform, name);
      assert.equal(fs.readFileSync(executable, "utf8"), `executable for ${platform}`);
      if (process.platform !== "win32") assert.equal(fs.statSync(executable).mode & 0o777, 0o755);
      const manifest = JSON.parse(
        fs.readFileSync(path.join(native, "npm", platform, "package.json"), "utf8"),
      ) as { files: string[] };
      const toolsName = toolsExecutableName(platform);
      const tools = path.join(native, "npm", platform, toolsName);
      assert.equal(fs.readFileSync(tools, "utf8"), `tools for ${platform}`);
      if (process.platform !== "win32") assert.equal(fs.statSync(tools).mode & 0o777, 0o755);
      const lspName = lspExecutableName(platform);
      const lsp = path.join(native, "npm", platform, lspName);
      assert.equal(fs.readFileSync(lsp, "utf8"), `lsp for ${platform}`);
      if (process.platform !== "win32") assert.equal(fs.statSync(lsp).mode & 0o777, 0o755);
      const mapperName = mapperExecutableName(platform);
      const mapper = path.join(native, "npm", platform, mapperName);
      assert.equal(fs.readFileSync(mapper, "utf8"), `mapper for ${platform}`);
      if (process.platform !== "win32") assert.equal(fs.statSync(mapper).mode & 0o777, 0o755);
      assert.deepEqual(manifest.files, [
        `vize-vitrine.${platform}.node`,
        name,
        toolsName,
        lspName,
        mapperName,
      ]);
    }
    assert.equal(fs.readFileSync(path.join(cli, "bin", LAUNCHER_NAME), "utf8"), "launcher");
    if (process.platform !== "win32")
      assert.equal(fs.statSync(path.join(cli, "bin", "vize-content-mapper")).mode & 0o777, 0o755);
    // Staging twice lists each executable once.
    stage(native, artifacts, cli, true);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(native, "npm/linux-x64-gnu/package.json"), "utf8"),
    ) as { files: string[] };
    assert.deepEqual(manifest.files, [
      "vize-vitrine.linux-x64-gnu.node",
      "vize",
      "vize-tools",
      "vize-lsp",
      "vize-content-mapper",
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function windowsSizeFixture(t: TestContext) {
  const layoutPaths = layout();
  const { dir, native, artifacts, cli } = layoutPaths;
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const platform = "win32-x64-msvc";
  const platformDir = path.join(native, "npm", platform);
  const binaryArtifacts = path.join(artifacts, "bindings-x86_64-pc-windows-msvc", "cli");
  fs.writeFileSync(path.join(platformDir, `vize-vitrine.${platform}.node`), Buffer.alloc(101));
  fs.writeFileSync(path.join(binaryArtifacts, artifactName(platform)), Buffer.alloc(23));
  fs.writeFileSync(path.join(binaryArtifacts, toolsArtifactName(platform)), Buffer.alloc(17));
  fs.writeFileSync(path.join(binaryArtifacts, lspArtifactName(platform)), Buffer.alloc(13));
  fs.writeFileSync(path.join(binaryArtifacts, mapperArtifactName(platform)), Buffer.alloc(11));
  fs.writeFileSync(path.join(platformDir, "unrelated.exe"), Buffer.alloc(701));

  const summary = path.join(dir, "summary.md");
  const stageCommand = (extra: string[] = [], summaryPath = summary) =>
    spawnSync(process.execPath, [stagingCommand, "stage", native, artifacts, cli, ...extra], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
    });
  return { ...layoutPaths, platform, platformDir, binaryArtifacts, summary, stageCommand };
}

test("staging logs per-binary Windows sizes and appends them to the job summary", (t) => {
  const { summary, stageCommand } = windowsSizeFixture(t);
  fs.writeFileSync(summary, "Prior summary\n");
  const result = stageCommand(["--require-all"]);
  assert.equal(result.status, 0, result.stderr);
  const row = "| win32-x64-msvc | 101 | 23 | 17 | 13 | 11 | 165 |";
  assert.ok(result.stdout.includes(row));
  const report = fs.readFileSync(summary, "utf8");
  assert.ok(report.startsWith("Prior summary\n"));
  assert.match(report, /Raw bytes of staged binaries only/);
  assert.deepEqual(
    report
      .split("\n")
      .filter((line) => line.startsWith("| "))
      .slice(2),
    [row],
  );
});

test("npm pack includes the staged Windows binaries at their reported raw sizes", (t) => {
  const { dir, native, artifacts, cli, platform, platformDir } = windowsSizeFixture(t);
  assert.deepEqual(stage(native, artifacts, cli, true), []);
  const npm = process.env.NPM_BIN ?? (process.platform === "win32" ? "npm.cmd" : "npm");
  const pack = run(npm, ["pack", "--json", "--offline", "--ignore-scripts"], {
    cwd: platformDir,
    env: { ...process.env, npm_config_cache: path.join(dir, "npm-cache") },
  });
  assert.equal(pack.status, 0, pack.stderr);
  type PackMetadata = { filename: string; files: { path: string; size: number }[] };
  const packed = JSON.parse(pack.stdout) as PackMetadata[] | Record<string, PackMetadata>;
  const [metadata] = Object.values(packed);
  assert.ok(metadata);
  assert.ok(fs.statSync(path.join(platformDir, metadata.filename)).isFile());
  const packedBinaries = metadata.files.filter(({ path }) => path !== "package.json");
  assert.deepEqual(Object.fromEntries(packedBinaries.map(({ path, size }) => [path, size])), {
    [`vize-vitrine.${platform}.node`]: 101,
    "vize.exe": 23,
    "vize-tools.exe": 17,
    "vize-lsp.exe": 13,
    "vize-content-mapper.exe": 11,
  });
});

test("partial staging distinguishes absent and zero-byte executables", (t) => {
  const { platform, binaryArtifacts, summary, stageCommand } = windowsSizeFixture(t);
  fs.rmSync(path.join(binaryArtifacts, mapperArtifactName(platform)));
  fs.writeFileSync(path.join(binaryArtifacts, toolsArtifactName(platform)), "");
  const result = stageCommand();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    fs.readFileSync(summary, "utf8").includes("| win32-x64-msvc | 101 | 23 | 0 | 13 | — | 137 |"),
  );
});

test("staging still succeeds when the job summary cannot be written", (t) => {
  const { dir, stageCommand } = windowsSizeFixture(t);
  const result = stageCommand(["--require-all"], dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Could not report native platform package sizes/);
});

test("a release missing any executable refuses to stage", () => {
  const { dir, native, artifacts, cli } = layout();
  try {
    fs.rmSync(path.join(artifacts, "bindings-aarch64-unknown-linux-musl"), { recursive: true });
    fs.rmSync(path.join(artifacts, "bindings-x86_64-pc-windows-msvc", "launcher"), {
      recursive: true,
    });
    assert.throws(
      () => stage(native, artifacts, cli, true),
      /Missing native CLI artifacts: vize-linux-arm64-musl, vize-tools-linux-arm64-musl, vize-lsp-linux-arm64-musl, vize-content-mapper-linux-arm64-musl, vize-content-mapper\.exe/,
    );
    assert.deepEqual(stage(native, artifacts, cli, false), [
      "vize-linux-arm64-musl",
      "vize-tools-linux-arm64-musl",
      "vize-lsp-linux-arm64-musl",
      "vize-content-mapper-linux-arm64-musl",
      LAUNCHER_NAME,
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a release with its full CLI but no dedicated mapper refuses to stage", () => {
  const { dir, native, artifacts, cli } = layout();
  try {
    fs.rmSync(
      path.join(
        artifacts,
        "bindings-aarch64-unknown-linux-musl",
        "cli",
        mapperArtifactName("linux-arm64-musl"),
      ),
    );
    assert.deepEqual(stage(native, artifacts, cli, false), [
      "vize-content-mapper-linux-arm64-musl",
    ]);
    assert.throws(
      () => stage(native, artifacts, cli, true),
      /Missing native CLI artifacts: vize-content-mapper-linux-arm64-musl/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

for (const [companion, companionArtifact] of [
  ["tools companion", toolsArtifactName],
  ["language server", lspArtifactName],
] as const) {
  test(`a release with its full CLI but no ${companion} refuses to stage`, () => {
    const { dir, native, artifacts, cli } = layout();
    const missing = companionArtifact("linux-arm64-musl");
    try {
      fs.rmSync(path.join(artifacts, "bindings-aarch64-unknown-linux-musl", "cli", missing));
      assert.deepEqual(stage(native, artifacts, cli, false), [missing]);
      assert.throws(
        () => stage(native, artifacts, cli, true),
        new RegExp(`Missing native CLI artifacts: ${missing}$`),
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("host staging ships the executable only beside a built binding", () => {
  const { dir, native, cli } = layout();
  try {
    fs.writeFileSync(path.join(native, "npm/darwin-arm64/vize-vitrine.darwin-arm64.node"), "");
    const executable = path.join(dir, "built-vize");
    fs.writeFileSync(executable, "host executable");
    fs.writeFileSync(path.join(dir, "vize-tools"), "host tools");
    fs.writeFileSync(path.join(dir, "vize-lsp"), "host server");
    if (process.platform !== "win32") {
      const result = spawnSync(
        process.execPath,
        [stagingCommand, "stage-host", native, executable, cli],
        {
          encoding: "utf8",
          env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
        },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes("| darwin-arm64 | 0 | 15 | 10 | 11 | — | 36 |"));
      assert.equal(
        fs.readFileSync(path.join(native, "npm/darwin-arm64/vize"), "utf8"),
        "host executable",
      );
      assert.equal(
        fs.readFileSync(path.join(native, "npm/darwin-arm64/vize-tools"), "utf8"),
        "host tools",
      );
      assert.equal(
        fs.readFileSync(path.join(native, "npm/darwin-arm64/vize-lsp"), "utf8"),
        "host server",
      );
      assert.equal(fs.existsSync(path.join(native, "npm/linux-x64-gnu/vize")), false);
    }
    fs.rmSync(path.join(native, "npm/darwin-arm64/vize-vitrine.darwin-arm64.node"));
    assert.throws(() => stageHost(native, executable, cli), /No built platform package/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the Windows entry links statically with the toolchain linker", () => {
  const args = launcherArguments("out.exe", "x86_64-pc-windows-msvc");
  for (const flag of ["target-feature=+crt-static", "linker=rust-lld", "panic=abort"])
    assert.ok(args.includes(flag), flag);
  assert.deepEqual(args.slice(-5), [
    "--target",
    "x86_64-pc-windows-msvc",
    "-o",
    "out.exe",
    "npm/cli/launcher/vize_content_mapper.rs",
  ]);
  assert.ok(!launcherArguments("out", "aarch64-apple-darwin").includes("linker=rust-lld"));
});
