import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { root } from "./lsp/paths.ts";

// vue-tsc is the independent oracle of the canon contract tests. Spawning it on
// every PR and merge group costs seconds per case and times out on loaded
// runners, so its verdicts are pinned. A pin is keyed by exactly what vue-tsc
// reads: every workspace file it can see, the node_modules link it resolves
// through, the vue-tsc package (its path names the vue-tsc and TypeScript
// versions) and the argv. The package graph its program loaded (vue, @vue/*,
// TypeScript libs) is re-verified link by link before a pin is trusted.

const require = createRequire(import.meta.url);

export const pinDirectory = path.join(root, "tests/tooling/fixtures/vue-tsc-oracle");
export const vueTscArgv = ["--noEmit", "--pretty", "false"];
/** Written for vize only; vue-tsc's program never contains it (checked on record). */
const vizeOnlyFiles = new Set(["vite.config.mjs"]);

export type OracleResult = { status: number; stdout: string; stderr: string };
export type OracleRun = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  pid?: number;
  error?: Error;
  pin: string;
};
export type OracleInputs = {
  key: string;
  vueTsc: string;
  modules: Record<string, string>;
  files: Record<string, string>;
  vizeOnly: string[];
};
export type OraclePin = {
  schema: "vize.vue-tsc-oracle.pin";
  version: 1;
  argv: string[];
  vueTsc: string;
  modules: Record<string, string>;
  files: Record<string, string>;
  vizeOnly: string[];
  resolution: string;
  result: OracleResult;
};
export type Resolution = {
  schema: "vize.vue-tsc-oracle.resolution";
  version: 1;
  links: [string, string | null][];
};

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const real = (file: string) => fs.realpathSync(file);
const realRoot = real(root);
const fromRoot = (file: string) => {
  const relative = path.relative(realRoot, real(file)).replaceAll("\\", "/");
  const outside = relative === ".." || relative.startsWith("../") || path.isAbsolute(relative);
  assert.ok(!outside, `${file} is outside the checkout`);
  return relative;
};

export function vueTscPackage(): string {
  return path.dirname(require.resolve("vue-tsc/package.json"));
}

/** The installed vue-tsc package; its pnpm path names the vue-tsc and TypeScript versions. */
export const currentVueTsc = () => fromRoot(vueTscPackage());

function walk(directory: string, base: string, files: Record<string, string>, vizeOnly: string[]) {
  for (const entry of fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(base, absolute).replaceAll("\\", "/");
    if (relative === "node_modules") continue;
    if (vizeOnlyFiles.has(relative)) {
      vizeOnly.push(relative);
      continue;
    }
    assert.ok(!entry.isSymbolicLink(), `vue-tsc oracle input ${relative} is a symlink`);
    if (entry.isDirectory()) walk(absolute, base, files, vizeOnly);
    else {
      assert.ok(entry.isFile(), `vue-tsc oracle input ${relative} is not a regular file`);
      const bytes = fs.readFileSync(absolute);
      const text = bytes.toString("utf8");
      assert.ok(Buffer.from(text, "utf8").equals(bytes), `${relative} is not UTF-8 text`);
      // A file may name its own workspace (an absolute import); key the
      // relation, not the temporary directory name.
      files[relative] = normalize(text, base);
    }
  }
}

/**
 * The node_modules links of a workspace: "" when node_modules itself is a link,
 * otherwise every linked entry (scoped names included) and its checkout target.
 */
function moduleLinks(
  directory: string,
  prefix: string,
  links: Record<string, string>,
  vizeOnly: string[],
) {
  const absolute = path.join(directory, prefix);
  if (prefix === "node_modules/.vize") {
    vizeOnly.push(prefix);
    return links;
  }
  const stat = fs.lstatSync(absolute, { throwIfNoEntry: false });
  if (!stat) return links;
  if (stat.isSymbolicLink()) links[prefix.slice("node_modules/".length)] = fromRoot(absolute);
  else {
    assert.ok(stat.isDirectory(), `vue-tsc oracle ${prefix} must be a link or a directory`);
    for (const entry of fs.readdirSync(absolute).sort())
      moduleLinks(directory, `${prefix}/${entry}`, links, vizeOnly);
  }
  return links;
}

export function oracleKey(
  vueTsc: string,
  modules: Record<string, string>,
  files: Record<string, string>,
) {
  return sha256(JSON.stringify({ argv: vueTscArgv, vueTsc, modules, files }));
}

/** Every input vue-tsc can observe in `directory`, and the pin key they hash to. */
export function oracleInputs(directory: string): OracleInputs {
  const files: Record<string, string> = {};
  const vizeOnly: string[] = [];
  walk(directory, directory, files, vizeOnly);
  const modules = moduleLinks(directory, "node_modules", {}, vizeOnly);
  const vueTsc = currentVueTsc();
  return { key: oracleKey(vueTsc, modules, files), vueTsc, modules, files, vizeOnly };
}

const pinPath = (key: string) => path.join(pinDirectory, `${key}.json`);
const resolutionPath = (key: string) => path.join(pinDirectory, "resolutions", `${key}.json`);

export function readPin(key: string): OraclePin | undefined {
  const file = pinPath(key);
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8")) as OraclePin;
}

export function listPins(): string[] {
  if (!fs.existsSync(pinDirectory)) return [];
  return fs
    .readdirSync(pinDirectory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length))
    .sort();
}

const linkTargets = new Map<string, string | null>();
function linkTarget(link: string): string | null {
  let target = linkTargets.get(link);
  if (target === undefined) {
    const absolute = path.join(realRoot, link);
    target = fs.existsSync(absolute) ? fromRoot(absolute) : null;
    linkTargets.set(link, target);
  }
  return target;
}

const verifiedResolutions = new Set<string>();
/** Fails unless every package link the pinned program resolved still resolves identically. */
export function verifyResolution(key: string, pin: string): void {
  if (verifiedResolutions.has(key)) return;
  const file = resolutionPath(key);
  assert.ok(fs.existsSync(file), `vue-tsc oracle pin ${pin} names missing resolution ${key}`);
  const resolution = JSON.parse(fs.readFileSync(file, "utf8")) as Resolution;
  for (const [link, target] of resolution.links)
    assert.equal(
      linkTarget(link),
      target,
      `vue-tsc oracle pin ${pin} was recorded against ${link} -> ${target}; ` +
        "installed packages changed, refresh the pins: " +
        "node tools/commands/fixtures/vue-tsc-oracle-pins.ts refresh",
    );
  verifiedResolutions.add(key);
}

/** The pinned verdict for `directory`; fails clearly when no pin matches its inputs. */
export function pinnedRun(directory: string): OracleRun {
  const inputs = oracleInputs(directory);
  const pin = readPin(inputs.key);
  assert.ok(
    pin,
    `vue-tsc oracle has no pin ${inputs.key} for inputs ` +
      `[${Object.keys(inputs.files).join(", ")}] (vue-tsc ${inputs.vueTsc}). Record it with ` +
      "VIZE_VUE_TSC_ORACLE=record node --test <this test file>, then commit " +
      "tests/tooling/fixtures/vue-tsc-oracle.",
  );
  assert.deepEqual(pin.files, inputs.files, `vue-tsc oracle pin ${inputs.key} inputs`);
  assert.deepEqual(pin.argv, vueTscArgv);
  verifyResolution(pin.resolution, inputs.key);
  return {
    status: pin.result.status,
    signal: null,
    stdout: denormalize(pin.result.stdout, directory),
    stderr: denormalize(pin.result.stderr, directory),
    pin: inputs.key,
  };
}

function cli(): string {
  return path.join(vueTscPackage(), "bin/vue-tsc.js");
}

export function liveRun(directory: string, extra: string[] = []): OracleRun {
  const result = spawnSync(process.execPath, [cli(), ...vueTscArgv, ...extra], {
    cwd: directory,
    encoding: "utf8",
    timeout: 60_000,
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    pid: result.pid,
    error: result.error,
    pin: oracleInputs(directory).key,
  };
}

export function liveRunAsync(directory: string, extra: string[] = []): Promise<OracleRun> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli(), ...vueTscArgv, ...extra], { cwd: directory });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill("SIGKILL"), 300_000);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: null, signal: null, stdout, stderr, error, pin: "" });
    });
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, stdout, stderr, pid: child.pid, pin: "" });
    });
  });
}

const directoryForms = (directory: string) =>
  [...new Set([real(directory), path.resolve(directory)])].sort((a, b) => b.length - a.length);

export function normalize(output: string, directory: string): string {
  let text = output;
  for (const form of directoryForms(directory)) text = text.replaceAll(form, "<dir>");
  for (const form of [...new Set([realRoot, path.resolve(root)])])
    text = text.replaceAll(form, "<root>");
  return text;
}

export function denormalize(output: string, directory: string): string {
  return output.replaceAll("<dir>", real(directory)).replaceAll("<root>", realRoot);
}

/** Package root of a program file under some node_modules directory. */
function packageRoot(file: string): string {
  const parts = file.split("/");
  const index = parts.lastIndexOf("node_modules");
  assert.ok(index >= 0 && index + 1 < parts.length, `vue-tsc read ${file} outside node_modules`);
  const width = parts[index + 1].startsWith("@") ? 2 : 1;
  return parts.slice(0, index + 1 + width).join("/");
}

/**
 * Lists the program vue-tsc builds for `directory` and returns the resolution
 * graph that produced it: for every loaded package name, the target of that
 * name in every node_modules directory involved (null when absent).
 */
export function programResolution(directory: string, program: string): Resolution {
  const self = real(directory);
  const inputs = oracleInputs(directory).files;
  const packages = new Set<string>([fromRoot(vueTscPackage())]);
  for (const line of program.split(/\r?\n/u)) {
    if (!path.isAbsolute(line) || !fs.existsSync(line)) continue;
    const file = real(line);
    if (file === self || file.startsWith(self + path.sep)) {
      const relative = path.relative(self, file).replaceAll("\\", "/");
      assert.ok(
        Object.hasOwn(inputs, relative),
        `vue-tsc reads ${relative}, which is not a pin input`,
      );
      continue;
    }
    packages.add(packageRoot(fromRoot(file)));
  }
  const names = new Set<string>();
  const containers = new Set<string>(["node_modules", "tests/node_modules"]);
  for (const directory of packages) {
    const parts = directory.split("/");
    const index = parts.lastIndexOf("node_modules");
    names.add(parts.slice(index + 1).join("/"));
    containers.add(parts.slice(0, index + 1).join("/"));
  }
  const links: [string, string | null][] = [];
  for (const container of [...containers].sort())
    for (const name of [...names].sort()) {
      const link = `${container}/${name}`;
      links.push([link, linkTarget(link)]);
    }
  return { schema: "vize.vue-tsc-oracle.resolution", version: 1, links };
}

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text);
  fs.renameSync(temporary, file);
}

export const resolutionKey = (resolution: Resolution) => sha256(JSON.stringify(resolution.links));

export function writeResolution(resolution: Resolution): string {
  const key = resolutionKey(resolution);
  writeJson(resolutionPath(key), resolution);
  return key;
}

/** Records a successful live verdict for `directory` as its pin. */
export function recordPin(directory: string, run: OracleRun, program: string): OraclePin {
  assert.equal(run.error, undefined);
  assert.ok(run.status === 0 || run.status === 2, run.stdout + run.stderr);
  const inputs = oracleInputs(directory);
  const pin: OraclePin = {
    schema: "vize.vue-tsc-oracle.pin",
    version: 1,
    argv: vueTscArgv,
    vueTsc: inputs.vueTsc,
    modules: inputs.modules,
    files: inputs.files,
    vizeOnly: inputs.vizeOnly,
    resolution: writeResolution(programResolution(directory, program)),
    result: {
      status: run.status,
      stdout: normalize(run.stdout, directory),
      stderr: normalize(run.stderr, directory),
    },
  };
  writePin(inputs.key, pin);
  return pin;
}

export function writePin(key: string, pin: OraclePin): void {
  writeJson(pinPath(key), pin);
  const ledger = process.env.VIZE_VUE_TSC_ORACLE_LEDGER;
  if (ledger) fs.appendFileSync(ledger, `${key}\n`);
}

export function removePin(key: string): void {
  fs.rmSync(pinPath(key), { force: true });
}

/** The program file list for `directory`, as vue-tsc builds it. */
export function listProgram(directory: string): string {
  const run = liveRun(directory, ["--listFilesOnly"]);
  assert.equal(run.error, undefined);
  // Syntax diagnostics still print (nonzero status); the program is every listed path.
  assert.notEqual(run.status, null, run.stdout + run.stderr);
  return run.stdout;
}

export function pinnedResolutions(): string[] {
  const directory = path.join(pinDirectory, "resolutions");
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -5));
}
