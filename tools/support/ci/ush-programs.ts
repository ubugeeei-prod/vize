// Repository scripts are written in ush (https://github.com/ubugeeei-prod/ush). Each
// program `<dir>/<name>.ush` ships with its POSIX sh build at `<dir>/compiled/<name>.sh`,
// so CI runners and contributors run it with `sh` alone and need ush only to edit it.
// Modules under a `lib/` directory are inlined into the programs that import them and
// have no build of their own.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const compiledDirectory = "compiled";

/** The flake input pins the one ush release whose output is committed. */
const flakePin = /url = "github:ubugeeei-prod\/ush\/v(\d+\.\d+\.\d+)";/u;

export interface UshSync {
  readonly programs: readonly string[];
  readonly updated: readonly string[];
  /** Why the programs were left as committed, when the pinned ush is not on PATH. */
  readonly skipped?: string;
}

function isLibrary(source: string): boolean {
  return source.split("/").includes("lib");
}

/** The committed build of a program, relative to the repository root. */
export function compiledTarget(source: string): string {
  const name = path.posix.basename(source, ".ush") + ".sh";
  return path.posix.join(path.posix.dirname(source), compiledDirectory, name);
}

function trackedFiles(root: string, pattern: string): string[] {
  return execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", pattern],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file && existsSync(path.join(root, file)));
}

export function listUshPrograms(root: string): string[] {
  return trackedFiles(root, "*.ush")
    .filter((source) => !isLibrary(source))
    .sort();
}

export function pinnedUshVersion(root: string): string {
  const flake = readFileSync(path.join(root, "flake.nix"), "utf8");
  const version = flakePin.exec(flake)?.[1];
  if (!version) throw new Error("flake.nix must pin the ush input to a release tag");
  return version;
}

function installedUshVersion(): string | undefined {
  const result = spawnSync("ush", ["--version"], { encoding: "utf8" });
  if (result.error || result.status !== 0) return undefined;
  return /^ush (\S+)$/mu.exec(result.stdout)?.[1];
}

/** Builds that no longer have a program, such as those left by a rename. */
function orphanedBuilds(root: string, programs: readonly string[]): string[] {
  const targets = new Set(programs.map(compiledTarget));
  return trackedFiles(root, `*/${compiledDirectory}/*.sh`).filter((file) => !targets.has(file));
}

/**
 * Builds that call the optional ush runtime, as `std::int::sub` or `std::string::length`
 * do. They stop with exit 127 wherever ush is not installed, as on most runners and
 * contributors' machines, so the portable std or shell arithmetic must do instead.
 * ush emits this entry point only into a build that reaches the runtime.
 */
export function runtimeDependentBuilds(root: string, programs: readonly string[]): string[] {
  return programs
    .filter((source) => readBuild(root, source)?.includes("\n__ush_std_host() {"))
    .map(compiledTarget);
}

/**
 * Why the ush on PATH cannot compile the programs, or undefined when it is the pin.
 * Another version would rewrite every committed build, so it counts as absent.
 */
export function unusableUsh(pinned: string, installed: string | undefined): string | undefined {
  if (installed === pinned) return undefined;
  const found = installed === undefined ? "ush is not on PATH" : `ush ${installed} is on PATH`;
  return (
    `ush programs compile with ush ${pinned}, but ${found}. Enter \`nix develop\`, or put the ` +
    `v${pinned} release on PATH: https://github.com/ubugeeei-prod/ush/releases/tag/v${pinned}`
  );
}

/**
 * Compile every program, or with `check` verify that each committed build is current.
 * Writing without the pinned ush on PATH only warns, so contributors who never touch a
 * `.ush` file can still regenerate the Pkl outputs; checking always needs it.
 */
export function syncUshPrograms(root: string, check: boolean): UshSync {
  const programs = listUshPrograms(root);
  const orphans = orphanedBuilds(root, programs);
  if (orphans.length)
    throw new Error(`Delete builds whose ush program is gone:\n${orphans.join("\n")}`);
  if (!programs.length) return { programs, updated: [] };

  const unusable = unusableUsh(pinnedUshVersion(root), installedUshVersion());
  if (unusable) {
    if (check) throw new Error(unusable);
    return { programs, updated: [], skipped: unusable };
  }

  const before = new Map(programs.map((source) => [source, readBuild(root, source)]));
  const result = spawnSync(
    "ush",
    [
      "compile",
      "--checked-in",
      ...(check ? ["--check"] : []),
      "--out-dir",
      compiledDirectory,
      ...programs,
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const fix = check
      ? "\nRegenerate them with `node tools/commands/generate/repository-config.ts`."
      : "";
    throw new Error(`${result.stderr.trim() || "ush compile failed"}${fix}`);
  }
  const runtime = runtimeDependentBuilds(root, programs);
  if (runtime.length)
    throw new Error(
      `These builds need the ush runtime, which most runners lack:\n${runtime.join("\n")}`,
    );
  const updated = programs.filter((source) => readBuild(root, source) !== before.get(source));
  return { programs, updated: updated.map(compiledTarget) };
}

function readBuild(root: string, source: string): string | undefined {
  const file = path.join(root, compiledTarget(source));
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}
