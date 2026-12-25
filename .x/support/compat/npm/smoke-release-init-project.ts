/**
 * Project-level assertions for the fresh-project release smoke (#3956).
 *
 * Split from the driver so the flow of a matrix cell -- author, install, init,
 * install the plan, check -- reads as one page, and the contracts each step has
 * to satisfy live next to the reason they exist.
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import type { PackageManager, ProjectManifest } from "./smoke-release-init-managers.ts";
import {
  machineCheckReport,
  type CheckReport,
  type CheckReportFile,
  type MachineCheckReport,
} from "./smoke-release-init-outcome.ts";
import { normalizeReportedFile } from "./smoke-release-init-paths.ts";
import type { ProjectShape } from "./smoke-release-init-shapes.ts";
import { satisfiesVersionRange } from "./smoke-release-semver.ts";
import {
  renderOutput,
  run,
  runResult,
  type ProcessResult,
  type RunOptions,
} from "./smoke-process.ts";

/** The packed release a fresh-project cell installs from. */
export interface FreshProjectContext {
  readonly installDir: string;
  readonly repoRoot: string;
  readonly tempDir: string;
  readonly versions: ReadonlyMap<string, string>;
}

/** The package.json fields the smoke reads back. */
export interface PackageJson extends ProjectManifest {
  readonly name?: string;
  readonly version?: string;
  readonly scripts?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

export type InitMode = "dry" | "apply" | "rerun";

type DetectionField =
  | "detection"
  | "bootstrappedDetection"
  | "reconfiguredDetection"
  | "bootstrappedReconfiguredDetection";

interface InitPlan {
  readonly verb: string;
  readonly detection: readonly string[];
  readonly features: readonly string[];
  readonly created: readonly string[];
  readonly updated: readonly string[];
  readonly scripts: readonly string[];
  readonly command: string | null;
  readonly editors: boolean;
}

/** Overrides that would let the host, not the installed package, pick Corsa. */
const CORSA_ENV_VARS = ["CORSA_PATH", "CORSA_EXECUTABLE", "TSGO_PATH", "TSGO_EXECUTABLE"];

/** SGR escape sequences, built without embedding a control character in source. */
const ANSI_SGR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "gu");

const EDITOR_REPORT = [
  "[vize init] editor integrations shipped with Vize:",
  "  VS Code: ubugeeei.vize (recommended in .vscode/extensions.json)",
  "  Zed: language_tools/editors/zed",
  "  Neovim: language_tools/editors/nvim",
  "  Vim: language_tools/editors/vim",
  "  Helix: language_tools/editors/helix",
  "  Emacs: language_tools/editors/emacs",
];

export function managerBinary(manager: PackageManager): string {
  return process.env[manager.binaryEnv] || manager.binary;
}

export function managerCommand(
  manager: PackageManager,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): { readonly command: string; readonly args: readonly string[] } {
  const envBinary = process.env[manager.binaryEnv];
  if (envBinary !== undefined) {
    return { command: envBinary, args };
  }
  if (manager.corepackSpec !== undefined) {
    // Node's spawnSync does not resolve Windows .cmd shims by their extensionless
    // name. runResult routes the explicit batch file through cmd.exe.
    return {
      command: platform === "win32" ? "corepack.cmd" : "corepack",
      args: [manager.corepackSpec, ...args],
    };
  }
  return { command: manager.binary, args };
}

/** Code-unit order, so the comparison is locale-independent across runners. */
export function byCodeUnit(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Environment for every command run inside the fresh project.
 *
 * The Corsa overrides are stripped so the run proves the *installed* CLI's own
 * discovery of `typescript@7`; a host that exported `CORSA_PATH`
 * would otherwise hide a packaging failure.
 */
export function projectEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env, ...extra };
  for (const name of CORSA_ENV_VARS) {
    if (!(name in extra)) delete env[name];
  }
  return env;
}

export function managerEnv(
  manager: PackageManager,
  extra: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const env = projectEnv({ ...manager.environment, ...extra });
  if (manager.corepackSpec !== undefined && !("COREPACK_ENABLE_PROJECT_SPEC" in extra)) {
    env.COREPACK_ENABLE_PROJECT_SPEC = "0";
  }
  return env;
}

export function runManager(
  manager: PackageManager,
  args: readonly string[],
  options: RunOptions = {},
): string {
  const runner = managerCommand(manager, args);
  return run(runner.command, runner.args, {
    ...options,
    env: managerEnv(manager, options.env),
  });
}

function isOutside(base: string, target: string): boolean {
  const relative = path.relative(base, target);
  return relative !== "" && (path.isAbsolute(relative) || relative.startsWith(".."));
}

export function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, source] of Object.entries(files)) {
    const filename = path.join(root, relative);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, source);
  }
}

export function snapshotFiles(
  root: string,
  names: readonly string[],
): Record<string, string | null> {
  return Object.fromEntries(
    names.map((name) => {
      const filename = path.join(root, name);
      return [name, fs.existsSync(filename) ? fs.readFileSync(filename, "utf8") : null];
    }),
  );
}

export function readJson(filename: string): PackageJson {
  return JSON.parse(fs.readFileSync(filename, "utf8")) as PackageJson;
}

function resolveShapeField(
  shape: ProjectShape,
  name: DetectionField,
  manager: PackageManager,
): readonly string[] {
  const value = shape[name];
  if (value === undefined) throw new Error(`${shape.id} has no ${name}`);
  return value(manager);
}

/**
 * Proves the project is genuinely fresh before `init` touches it.
 *
 * A `node_modules` or `package.json` in any ancestor would let Node resolve
 * `vize` from outside the project, which is exactly the workspace link the
 * issue's first acceptance criterion rules out.
 */
export function assertFreshProject(
  projectRoot: string,
  context: Pick<FreshProjectContext, "installDir" | "repoRoot" | "tempDir">,
  initialAbsentFiles: readonly string[] = [],
): void {
  assert.ok(
    isOutside(context.installDir, projectRoot),
    `${projectRoot} is inside the install tree`,
  );
  assert.ok(isOutside(context.repoRoot, projectRoot), `${projectRoot} is inside the Vize checkout`);
  for (
    let directory = path.dirname(projectRoot);
    directory.startsWith(context.tempDir);
    directory = path.dirname(directory)
  ) {
    for (const leaked of ["node_modules", "package.json"]) {
      assert.equal(
        fs.existsSync(path.join(directory, leaked)),
        false,
        `${path.join(directory, leaked)} would leak into the fresh project`,
      );
    }
    if (directory === context.tempDir) break;
  }
  for (const name of initialAbsentFiles) {
    assert.equal(fs.existsSync(path.join(projectRoot, name)), false, `${name} exists before init`);
  }
  assert.equal(fs.existsSync(path.join(projectRoot, "node_modules")), false);
}

function planLines(
  verb: string,
  { features, created, updated, scripts, command }: InitPlan,
): string[] {
  const lines = ["[vize init] plan:", ...features];
  for (const filename of created) lines.push(`[vize init] ${verb} create ${filename}`);
  for (const filename of updated) lines.push(`[vize init] ${verb} update ${filename}`);
  if (scripts.length > 0) lines.push(`[vize init] ${verb} add scripts: ${scripts.join(", ")}`);
  if (command !== null) lines.push(`[vize init] ${verb} run: ${command}`);
  if (created.length + updated.length + (command === null ? 0 : 1) === 0) {
    lines.push("[vize init] nothing to do; the project is already configured");
  }
  return lines;
}

/**
 * The complete stdout `vize init` must produce, for each of the three runs a
 * cell performs: the dry run, the run that applies the plan, and the re-run that
 * proves idempotency.
 */
export function expectedInitOutput(
  shape: ProjectShape,
  projectRoot: string,
  manager: PackageManager,
  mode: InitMode,
  options: {
    readonly bootstrapped?: boolean;
    readonly workspaceDetection?: readonly string[];
    /** The packed release. A prerelease names itself, because npm's `latest` is older. */
    readonly version?: string;
  } = {},
): string {
  const suffix = options.version?.includes("-") ? `@${options.version}` : "";
  const dependencies = shape.plannedDependencies.map((name) => `${name}${suffix}`).join(" ");
  const installer = shape.id === "vite-plus-vue-ts" ? "vp" : manager.detectedPackageManager;
  const installCommand = `${installer} ${manager.installArgs.join(" ")} ${dependencies}`;
  const detectionField =
    options.bootstrapped && shape.bootstrappedDetection !== undefined
      ? "bootstrappedDetection"
      : "detection";
  const reconfiguredDetectionField =
    options.bootstrapped && shape.bootstrappedReconfiguredDetection !== undefined
      ? "bootstrappedReconfiguredDetection"
      : "reconfiguredDetection";
  const applied = {
    detection: resolveShapeField(shape, detectionField, manager),
    features: shape.features,
    created: shape.createdFiles,
    updated: shape.updatedFiles,
    scripts: shape.addedScripts,
  };
  const plans: Readonly<Record<InitMode, InitPlan>> = {
    dry: { ...applied, verb: "would", command: installCommand, editors: false },
    apply: { ...applied, verb: "will", command: null, editors: true },
    rerun: {
      verb: "will",
      detection: resolveShapeField(shape, reconfiguredDetectionField, manager),
      features: shape.reconfiguredFeatures,
      created: [],
      updated: [],
      scripts: [],
      command: null,
      editors: true,
    },
  };
  const plan = plans[mode];
  return [
    `[vize init] detected in ${projectRoot}:`,
    ...plan.detection,
    ...(options.workspaceDetection ?? []),
    ...planLines(plan.verb, plan),
    ...(plan.editors ? EDITOR_REPORT : []),
    "",
  ].join("\n");
}

/**
 * Proves binary discovery resolved inside the fresh project.
 *
 * The installed tree must resolve inside the fresh project, must carry the
 * packed version, and must have brought the Corsa runtime the CLI declares as
 * an optional dependency -- the release-only failure an `--omit=optional`
 * install or a trimmed tarball would cause.
 */
export function assertProjectLocalToolchain(
  context: Pick<FreshProjectContext, "installDir" | "repoRoot" | "versions">,
  projectRoot: string,
  shape: Pick<ProjectShape, "plannedDependencies">,
): void {
  const nodeModules = path.join(projectRoot, "node_modules");
  const realProjectRoot = fs.realpathSync(projectRoot);
  const installedRoots = new Map<string, string>();
  for (const name of shape.plannedDependencies) {
    const installed = path.join(nodeModules, ...name.split("/"));
    assert.ok(fs.existsSync(installed), `${name} is missing from the fresh project`);
    const resolved = fs.realpathSync(installed);
    assert.ok(isOutside(context.repoRoot, resolved), `${name} resolved into the Vize checkout`);
    assert.ok(isOutside(context.installDir, resolved), `${name} resolved into the install tree`);
    assert.ok(
      !isOutside(realProjectRoot, resolved),
      `${name} resolved outside the fresh project: ${resolved}`,
    );
    assert.equal(readJson(path.join(resolved, "package.json")).version, context.versions.get(name));
    installedRoots.set(name, resolved);
  }
  const vizeRoot = installedRoots.get("vize");
  assert.ok(typeof vizeRoot === "string", "fresh project did not install vize");
  const vizeBin = projectLocalVizeBin(projectRoot);
  assert.ok(fs.existsSync(vizeBin), "fresh project did not install project-local vize bin");
  assert.ok(
    !isOutside(realProjectRoot, fs.realpathSync(vizeBin)),
    `vize bin resolved outside the fresh project: ${vizeBin}`,
  );
  const vizeRequire = createRequire(path.join(vizeRoot, "package.json"));
  const corsaPackage = `@typescript/typescript-${process.platform}-${process.arch}`;
  const vizePackageJson = readJson(path.join(vizeRoot, "package.json"));
  const declaredCorsaRange = vizePackageJson.optionalDependencies?.[corsaPackage];
  assert.ok(
    typeof declaredCorsaRange === "string",
    `installed vize does not declare optional dependency ${corsaPackage}`,
  );
  const corsaManifest = vizeRequire.resolve(`${corsaPackage}/package.json`);
  const corsaPackageJson = readJson(corsaManifest);
  const corsaVersion = corsaPackageJson.version;
  assert.equal(corsaPackageJson.name, corsaPackage);
  assert.ok(
    satisfiesVersionRange(corsaVersion ?? "", declaredCorsaRange),
    `${corsaPackage}@${corsaVersion} does not satisfy installed vize optional dependency ${declaredCorsaRange}`,
  );
  assert.ok(
    typeof corsaVersion === "string" && Number.parseInt(corsaVersion.split(".")[0] ?? "", 10) >= 7,
    "installed vize did not bring TypeScript 7 for Corsa",
  );
  assert.ok(
    !isOutside(realProjectRoot, fs.realpathSync(corsaManifest)),
    "installed vize did not bring project-local TypeScript 7 for Corsa",
  );
}

/** Runs the `vize:check` script `init` generated, through the project's manager. */
export function runGeneratedCheck(
  projectRoot: string,
  manager: PackageManager,
  extra: readonly string[],
  env: NodeJS.ProcessEnv = {},
): ProcessResult {
  const runner = managerCommand(manager, manager.runScriptArgs("vize:check", extra));
  return runResult(runner.command, runner.args, {
    cwd: projectRoot,
    env: managerEnv(manager, env),
  });
}

export function projectLocalVizeBin(projectRoot: string): string {
  return path.join(projectRoot, "node_modules", "vize", "bin", "vize");
}

export function runProjectLocalCheck(
  projectRoot: string,
  extra: readonly string[],
  env: NodeJS.ProcessEnv = {},
  runtime = process.execPath,
  vizeBin = projectLocalVizeBin(projectRoot),
): ProcessResult {
  return runResult(runtime, [vizeBin, "check", ...extra], {
    cwd: projectRoot,
    env: projectEnv(env),
  });
}

export function checkReport(
  projectRoot: string,
  runtime = process.execPath,
  vizeBin = projectLocalVizeBin(projectRoot),
): MachineCheckReport {
  const args = [vizeBin, "check", "--format", "json", "--quiet"];
  const result = runResult(runtime, args, {
    cwd: projectRoot,
    env: projectEnv(),
  });
  return machineCheckReport(runtime, args, projectRoot, result);
}

export function reportedDiagnostics(
  report: Pick<CheckReport, "files">,
  projectRoot: string,
): CheckReportFile[] {
  return report.files
    .filter((file) => file.diagnostics.length > 0)
    .map((file) => ({
      file: normalizeReportedFile(file.file, projectRoot),
      diagnostics: file.diagnostics,
    }));
}

/**
 * A `CORSA_PATH` that does not exist must fail closed and name that path.
 * SGR sequences are stripped and path separators normalised before comparing.
 */
export function assertMissingCorsaGuidance(
  projectRoot: string,
  manager: PackageManager,
  runtime = process.execPath,
  vizeBin = projectLocalVizeBin(projectRoot),
): void {
  const missing = path.join(projectRoot, "no-such-corsa-runtime");
  const direct = runProjectLocalCheck(
    projectRoot,
    ["--quiet"],
    { CORSA_PATH: missing },
    runtime,
    vizeBin,
  );
  assert.notEqual(direct.status, 0, "a missing Corsa runtime silently disabled type checking");
  const message = renderOutput(direct).replaceAll(ANSI_SGR, "").replaceAll("\\", "/");
  assert.equal(
    message,
    [
      "Error: error: native TypeScript runtime not found",
      "",
      `Configured Corsa executable does not exist: ${missing.replaceAll("\\", "/")}`,
      "",
      "Correct the configured path, or set typeChecker.corsaPath, CORSA_PATH, or TSGO_PATH to an existing native executable.",
    ].join("\n"),
  );
  const scripted = runGeneratedCheck(projectRoot, manager, [], { CORSA_PATH: missing });
  assert.notEqual(scripted.status, 0, "the generated script hid the missing Corsa runtime");
}
