/**
 * Ships the full `vize`, its `vize-tools` companion (diagnostics, inspection
 * and repro commands), the `vize-lsp` language server and the dedicated
 * `vize-content-mapper` executable in each `@vizejs/native-<platform>`
 * package and the Windows content-mapper entry in the `vize` package, so
 * TypeScript hosts start the content mapper without Node
 * (npm/cli/bin/vize-content-mapper).
 *
 * Usage:
 *   node tools/support/github/native-cli.ts build <target> [--cross-compile]
 *   node tools/support/github/native-cli.ts build-launcher <output> [<target>]
 *   node tools/support/github/native-cli.ts stage <native-dir> <artifacts-dir> <cli-dir> [--require-all]
 *   node tools/support/github/native-cli.ts stage-host <native-dir> <executable> <cli-dir>
 *
 * `build` runs in the release native job beside the N-API build, for the same
 * target, glibc floor and Vize features as the addon (`legacy` included), so
 * the executable serves the mapper exactly as the addon's `runCli` does. It
 * writes every executable under `.artifacts/vize-native/cli/`, and on x64
 * Windows also `.artifacts/vize-native/launcher/vize-content-mapper.exe`.
 * `stage` copies those downloaded artifacts into the laid-out packages. Both
 * staging commands report raw binary sizes without enforcing a size limit.
 */
import fs from "node:fs";
import path from "node:path";

import {
  commandArguments,
  isEntrypoint,
  printLine,
  runCommand,
  runEntrypoint,
} from "../command-runtime.ts";
import { glibcFloorTarget, isLinuxGnuTarget } from "./glibc-floor.ts";

const usage = [
  "Usage: node tools/support/github/native-cli.ts build <target> [--cross-compile]",
  "       node tools/support/github/native-cli.ts build-launcher <output> [<target>]",
  "       node tools/support/github/native-cli.ts stage <native-dir> <artifacts-dir> <cli-dir> [--require-all]",
  "       node tools/support/github/native-cli.ts stage-host <native-dir> <executable> <cli-dir>",
].join("\n");

/** The Vize features the release addon builds with (napiFeatures without `napi`). */
export const NATIVE_CLI_FEATURES = "legacy";
export const LAUNCHER_SOURCE = "npm/cli/launcher/vize_content_mapper.rs";
export const LAUNCHER_NAME = "vize-content-mapper.exe";
/** The Windows architecture whose launcher ships; Arm64 Windows runs it emulated. */
export const LAUNCHER_TARGET = "x86_64-pc-windows-msvc";

const platforms: Record<string, string> = {
  "x86_64-apple-darwin": "darwin-x64",
  "aarch64-apple-darwin": "darwin-arm64",
  "x86_64-pc-windows-msvc": "win32-x64-msvc",
  "aarch64-pc-windows-msvc": "win32-arm64-msvc",
  "x86_64-unknown-linux-gnu": "linux-x64-gnu",
  "x86_64-unknown-linux-musl": "linux-x64-musl",
  "aarch64-unknown-linux-gnu": "linux-arm64-gnu",
  "aarch64-unknown-linux-musl": "linux-arm64-musl",
};

/** The napi platform name of a release target. */
export function platformOf(target: string): string {
  const platform = platforms[target];
  if (platform === undefined) throw new Error(`No native platform for ${target}`);
  return platform;
}

/** The executable's file name inside a platform package. */
export function executableName(platform: string): string {
  return platform.startsWith("win32-") ? "vize.exe" : "vize";
}

/** The small protocol-only executable inside each platform package. */
export function mapperExecutableName(platform: string): string {
  return platform.startsWith("win32-") ? "vize-content-mapper.exe" : "vize-content-mapper";
}

/** The companion `vize` hands its tool commands to, inside each platform package. */
export function toolsExecutableName(platform: string): string {
  return platform.startsWith("win32-") ? "vize-tools.exe" : "vize-tools";
}

export function toolsArtifactName(platform: string): string {
  return platform.startsWith("win32-") ? `vize-tools-${platform}.exe` : `vize-tools-${platform}`;
}

/** The language server `vize lsp` hands to and editors start, inside each platform package. */
export function lspExecutableName(platform: string): string {
  return platform.startsWith("win32-") ? "vize-lsp.exe" : "vize-lsp";
}

export function lspArtifactName(platform: string): string {
  return platform.startsWith("win32-") ? `vize-lsp-${platform}.exe` : `vize-lsp-${platform}`;
}

export function mapperArtifactName(platform: string): string {
  return platform.startsWith("win32-")
    ? `vize-content-mapper-${platform}.exe`
    : `vize-content-mapper-${platform}`;
}

/** The artifact name that carries one platform's executable. */
export function artifactName(platform: string): string {
  return platform.startsWith("win32-") ? `vize-${platform}.exe` : `vize-${platform}`;
}

/** rustc arguments for the std-only Windows content-mapper entry. */
export function launcherArguments(output: string, target?: string): string[] {
  const args = ["--edition", "2024", "-C", "opt-level=s", "-C", "panic=abort"];
  args.push("-C", "codegen-units=1", "-C", "strip=symbols");
  if (target === undefined ? process.platform === "win32" : target.endsWith("-windows-msvc")) {
    // No VC runtime DLL, and the toolchain's linker instead of PATH's link.exe.
    args.push("-C", "target-feature=+crt-static", "-C", "linker=rust-lld");
  }
  if (target !== undefined) args.push("--target", target);
  args.push("-o", output, LAUNCHER_SOURCE);
  return args;
}

/**
 * Copies `source` into a platform package as its executable and lists it in
 * the package's `files`, so `npm pack` ships it with its executable bit.
 */
export function stageNativeExecutable(platformDir: string, source: string): string {
  return stageExecutable(platformDir, source, executableName(path.basename(platformDir)));
}

export function stageToolsExecutable(platformDir: string, source: string): string {
  return stageExecutable(platformDir, source, toolsExecutableName(path.basename(platformDir)));
}

export function stageLspExecutable(platformDir: string, source: string): string {
  return stageExecutable(platformDir, source, lspExecutableName(path.basename(platformDir)));
}

export function stageMapperExecutable(platformDir: string, source: string): string {
  return stageExecutable(platformDir, source, mapperExecutableName(path.basename(platformDir)));
}

function stageExecutable(platformDir: string, source: string, name: string): string {
  const target = path.join(platformDir, name);
  fs.copyFileSync(source, target);
  fs.chmodSync(target, 0o755);
  const manifestPath = path.join(platformDir, "package.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { files?: unknown };
  const files = Array.isArray(manifest.files) ? (manifest.files as unknown[]) : [];
  if (!files.includes(name)) files.push(name);
  manifest.files = files;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return target;
}

/**
 * Hosts execute `bin/vize-content-mapper` directly, and npm packs it with the
 * mode it has on disk. Workflow artifacts drop modes, so restore it here.
 */
export function restoreShimMode(cliDir: string): string {
  const shim = path.join(cliDir, "bin", "vize-content-mapper");
  fs.chmodSync(shim, 0o755);
  return shim;
}

/** Places the Windows content-mapper entry beside `bin/vize-content-mapper`. */
export function stageLauncher(cliDir: string, source: string): string {
  const target = path.join(cliDir, "bin", LAUNCHER_NAME);
  fs.copyFileSync(source, target);
  fs.chmodSync(target, 0o755);
  return target;
}

function findFiles(directory: string, name: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...findFiles(entryPath, name));
    else if (entry.name === name) found.push(entryPath);
  }
  return found;
}

function findOne(directory: string, name: string): string | undefined {
  const found = findFiles(directory, name);
  if (found.length > 1) throw new Error(`${name} appears ${found.length} times in ${directory}`);
  return found[0];
}

/** Stages every downloaded executable; with `requireAll`, every package needs one. */
export function stage(
  nativeDir: string,
  artifactsDir: string,
  cliDir: string,
  requireAll: boolean,
): string[] {
  const missing: string[] = [];
  const platformsDir = path.join(nativeDir, "npm");
  for (const platform of fs.readdirSync(platformsDir).sort()) {
    const platformDir = path.join(platformsDir, platform);
    if (!fs.statSync(platformDir).isDirectory()) continue;
    const source = findOne(artifactsDir, artifactName(platform));
    if (source === undefined) missing.push(artifactName(platform));
    else printLine(`Staged ${stageNativeExecutable(platformDir, source)}`);
    const tools = findOne(artifactsDir, toolsArtifactName(platform));
    if (tools === undefined) missing.push(toolsArtifactName(platform));
    else printLine(`Staged ${stageToolsExecutable(platformDir, tools)}`);
    const lsp = findOne(artifactsDir, lspArtifactName(platform));
    if (lsp === undefined) missing.push(lspArtifactName(platform));
    else printLine(`Staged ${stageLspExecutable(platformDir, lsp)}`);
    const mapper = findOne(artifactsDir, mapperArtifactName(platform));
    if (mapper === undefined) missing.push(mapperArtifactName(platform));
    else printLine(`Staged ${stageMapperExecutable(platformDir, mapper)}`);
  }
  const launcher = findOne(artifactsDir, LAUNCHER_NAME);
  if (launcher === undefined) missing.push(LAUNCHER_NAME);
  else printLine(`Staged ${stageLauncher(cliDir, launcher)}`);
  printLine(`Made ${restoreShimMode(cliDir)} executable`);
  if (requireAll && missing.length > 0)
    throw new Error(`Missing native CLI artifacts: ${missing.join(", ")}`);
  return missing;
}

/**
 * CI lanes that build only their host binding: ship `executable` in each
 * platform package that holds a built binding and, on Windows, build the
 * content-mapper entry for this host into the `vize` package.
 */
export function stageHost(nativeDir: string, executable: string, cliDir: string): number {
  const platformsDir = path.join(nativeDir, "npm");
  let staged = 0;
  for (const platform of fs.readdirSync(platformsDir).sort()) {
    const platformDir = path.join(platformsDir, platform);
    if (!fs.existsSync(path.join(platformDir, `vize-vitrine.${platform}.node`))) continue;
    printLine(`Staged ${stageNativeExecutable(platformDir, executable)}`);
    const tools = path.join(path.dirname(executable), toolsExecutableName(platform));
    if (fs.existsSync(tools)) printLine(`Staged ${stageToolsExecutable(platformDir, tools)}`);
    const lsp = path.join(path.dirname(executable), lspExecutableName(platform));
    if (fs.existsSync(lsp)) printLine(`Staged ${stageLspExecutable(platformDir, lsp)}`);
    const mapper = path.join(path.dirname(executable), mapperExecutableName(platform));
    if (fs.existsSync(mapper)) printLine(`Staged ${stageMapperExecutable(platformDir, mapper)}`);
    staged += 1;
  }
  if (staged === 0) throw new Error(`No built platform package under ${platformsDir}`);
  restoreShimMode(cliDir);
  if (process.platform !== "win32") return 0;
  return buildLauncher(path.join(cliDir, "bin", LAUNCHER_NAME));
}

/** Summarizes only the binaries in the staged platform packs, not tarball size. */
function reportNativePackageSizes(nativeDir: string): void {
  try {
    const platformsDir = path.join(nativeDir, "npm");
    const rows: string[] = [];
    for (const platform of Object.values(platforms).sort()) {
      const size = (filename: string): number | undefined => {
        const stats = fs.statSync(path.join(platformsDir, platform, filename), {
          throwIfNoEntry: false,
        });
        return stats?.isFile() ? stats.size : undefined;
      };
      const addon = size(`vize-vitrine.${platform}.node`);
      // A host build only fills its own platform pack. The other dirs have manifests only.
      if (addon === undefined) continue;
      const executables = [
        executableName(platform),
        toolsExecutableName(platform),
        lspExecutableName(platform),
        mapperExecutableName(platform),
      ].map(size);
      const total = executables.reduce<number>((sum, bytes) => sum + (bytes ?? 0), addon);
      rows.push(
        `| ${platform} | ${addon} | ${executables.map((bytes) => bytes ?? "—").join(" | ")} | ${total} |`,
      );
    }
    if (rows.length === 0) return;
    const report = [
      "### Native platform package binaries",
      "",
      "Raw bytes of staged binaries only (not npm archive size). — = not staged.",
      "",
      "| Platform | Add-on (.node) | vize | vize-tools | vize-lsp | vize-content-mapper | Total staged |",
      "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
      ...rows,
    ].join("\n");
    printLine(report);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) fs.appendFileSync(summary, `\n${report}\n`);
  } catch (error) {
    console.warn("Could not report native platform package sizes:", error);
  }
}

function build(target: string, crossCompile: boolean): number {
  const platform = platformOf(target);
  const cargoTarget = crossCompile ? glibcFloorTarget(target) : target;
  // Cross builds link through cargo-zigbuild, as the addon's napi build does.
  const status = runCommand("cargo", [
    crossCompile ? "zigbuild" : "build",
    "--locked",
    "--release",
    "-p",
    "vize",
    "--features",
    NATIVE_CLI_FEATURES,
    "--bin",
    "vize",
    "--bin",
    "vize-tools",
    "--bin",
    "vize-lsp",
    "--bin",
    "vize-content-mapper",
    "--target",
    cargoTarget,
  ]);
  if (status !== 0) return status;
  const built = path.join("target", target, "release", executableName(platform));
  const output = path.join(".artifacts", "vize-native", "cli", artifactName(platform));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.copyFileSync(built, output);
  const toolsBuilt = path.join("target", target, "release", toolsExecutableName(platform));
  const toolsOutput = path.join(".artifacts", "vize-native", "cli", toolsArtifactName(platform));
  fs.copyFileSync(toolsBuilt, toolsOutput);
  const lspBuilt = path.join("target", target, "release", lspExecutableName(platform));
  const lspOutput = path.join(".artifacts", "vize-native", "cli", lspArtifactName(platform));
  fs.copyFileSync(lspBuilt, lspOutput);
  const mapperBuilt = path.join("target", target, "release", mapperExecutableName(platform));
  const mapperOutput = path.join(".artifacts", "vize-native", "cli", mapperArtifactName(platform));
  fs.copyFileSync(mapperBuilt, mapperOutput);
  if (isLinuxGnuTarget(target)) {
    for (const executable of [built, toolsBuilt, lspBuilt, mapperBuilt]) {
      const verified = runCommand("node", [
        "tools/ci/commands/github/verify-glibc-symbols.ts",
        executable,
      ]);
      if (verified !== 0) return verified;
    }
  }
  printLine(`Built ${output}`);
  printLine(`Built ${toolsOutput}`);
  printLine(`Built ${lspOutput}`);
  printLine(`Built ${mapperOutput}`);
  if (target !== LAUNCHER_TARGET) return 0;
  return buildLauncher(path.join(".artifacts", "vize-native", "launcher", LAUNCHER_NAME), target);
}

function buildLauncher(output: string, target?: string): number {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const status = runCommand("rustc", launcherArguments(output, target));
  if (status === 0) printLine(`Built ${output}`);
  return status;
}

export function main(args: readonly string[]): number {
  const [command, ...rest] = args;
  const flag = (index: number, name: string) =>
    rest.length === index || (rest.length === index + 1 && rest[index] === name);
  if (command === "build" && flag(1, "--cross-compile"))
    return build(rest[0]!, rest[1] === "--cross-compile");
  if (command === "build-launcher" && (rest.length === 1 || rest.length === 2))
    return buildLauncher(rest[0]!, rest[1]);
  if (command === "stage-host" && rest.length === 3) {
    const status = stageHost(rest[0]!, rest[1]!, rest[2]!);
    if (status === 0) reportNativePackageSizes(rest[0]!);
    return status;
  }
  if (command === "stage" && flag(3, "--require-all")) {
    stage(rest[0]!, rest[1]!, rest[2]!, rest[3] === "--require-all");
    reportNativePackageSizes(rest[0]!);
    return 0;
  }
  printLine(usage);
  return 1;
}

if (isEntrypoint(import.meta.url)) runEntrypoint(() => main(commandArguments()));
