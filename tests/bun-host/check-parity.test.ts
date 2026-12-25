/**
 * `bun check` reports what `tsc` reports for Vue files.
 *
 * Every pinned typechecker project that names the Vize content mapper is
 * checked by TypeScript and by Bun's own type checker, with the source-built
 * mapper behind the shipped `vize` package entry. The diagnostic lines must be
 * equal.
 *
 * VIZE_BUN_HOST_EXECUTABLE is the Bun under test and VIZE_BUN_HOST_BINARIES the
 * folder with `vize-content-mapper`. A missing one is an error. Set
 * VIZE_BUN_HOST_PROJECTS=few for a short run. Run `npm ci --ignore-scripts` in
 * this folder first; it installs the `tsc` of the version Bun targets.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const windows = process.platform === "win32";
const suffix = windows ? ".exe" : "";
const root = path.resolve(import.meta.dirname, "../..");
const pinned = path.join(root, "tests/_fixtures/differential/typechecker");
const modules = path.join(import.meta.dirname, "node_modules");
const few = process.env.VIZE_BUN_HOST_PROJECTS === "few";
/** A short run still covers clean projects, errors in templates and several files. */
const FEW = 6;
/** Fewer projects than this means that the walk below lost some. */
const KNOWN_PROJECTS = 100;
const DIAGNOSTIC = /^(?:.*\(\d+,\d+\): )?(?:error|warning) TS\d+: .*$/u;

function existing(name: string, value: string | undefined): string {
  assert.ok(value && fs.existsSync(value), `${name} must exist, but is ${value}`);
  return path.resolve(value);
}

const bun = existing("VIZE_BUN_HOST_EXECUTABLE", process.env.VIZE_BUN_HOST_EXECUTABLE);
const binaries = existing("VIZE_BUN_HOST_BINARIES", process.env.VIZE_BUN_HOST_BINARIES);
const checker = `@typescript/typescript-${process.platform}-${process.arch}`;
const tsc = existing("tsc", path.join(modules, checker, `lib/tsc${suffix}`));
let stage = "";

interface Project {
  readonly name: string;
  readonly directory: string;
  readonly config: string;
}

interface Report {
  readonly status: number | null;
  readonly diagnostics: readonly string[];
  readonly output: string;
}

function platformPackage(): string {
  const { arch, platform } = process;
  if (platform === "win32") return `native-win32-${arch}-msvc`;
  if (platform === "linux") return `native-linux-${arch}-gnu`;
  return `native-${platform}-${arch}`;
}

/** Installs the shipped `vize` files beside the source-built mapper. */
function stagePackages(): void {
  const cli = path.join(root, "cli/npm/vize");
  const manifest = JSON.parse(fs.readFileSync(path.join(cli, "package.json"), "utf8")) as {
    version: string;
    files: string[];
  };
  const installed = path.join(stage, "node_modules");
  const needed = ["vue", "@vue", "@babel", "@types", "csstype", "entities", "estree-walker"];
  for (const name of needed.filter((name) => fs.existsSync(path.join(modules, name)))) {
    fs.cpSync(path.join(modules, name), path.join(installed, name), { recursive: true });
  }
  const target = path.join(installed, "vize");
  fs.mkdirSync(target);
  fs.copyFileSync(path.join(cli, "package.json"), path.join(target, "package.json"));
  for (const entry of manifest.files.filter((entry) => entry === "bin" || entry.endsWith("ts"))) {
    fs.cpSync(path.join(cli, entry), path.join(target, entry), { recursive: true });
  }
  if (windows) {
    const entry = path.join(target, "bin/vize-content-mapper.exe");
    assert.ok(fs.existsSync(entry), "build the Windows entry with native-cli.ts build-launcher");
  }
  for (const name of ["native", platformPackage()]) {
    const directory = path.join(installed, "@vizejs", name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(
      path.join(directory, "package.json"),
      JSON.stringify({ name: `@vizejs/${name}`, version: manifest.version }),
    );
  }
  const mapper = `vize-content-mapper${suffix}`;
  const executable = path.join(installed, "@vizejs", platformPackage(), mapper);
  fs.copyFileSync(path.join(binaries, mapper), executable);
  fs.chmodSync(executable, 0o755);
}

function files(directory: string): string[] {
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** Copies each pinned project, drops the `.txt` of its files and lists its configs. */
function stageProjects(): Project[] {
  const projects: Project[] = [];
  for (const name of fs.readdirSync(pinned).sort()) {
    const source = path.join(pinned, name);
    if (!fs.statSync(source).isDirectory()) continue;
    const configs = files(source).filter(
      (file) =>
        /^tsconfig.*\.json(?:\.txt)?$/u.test(path.basename(file)) &&
        fs.readFileSync(file, "utf8").includes("contentMappers"),
    );
    if (configs.length === 0) continue;
    const directory = path.join(stage, "projects", name);
    fs.cpSync(source, directory, { recursive: true });
    for (const file of files(directory)) {
      if (file.endsWith(".txt")) fs.renameSync(file, file.slice(0, -".txt".length));
    }
    for (const config of configs.sort()) {
      projects.push({
        name,
        directory,
        config: path.relative(source, config).replace(/\.txt$/u, ""),
      });
    }
    if (few && projects.length >= FEW) break;
  }
  return projects;
}

async function check(command: string, args: string[], directory: string): Promise<Report> {
  const child = spawn(command, args, { cwd: directory, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, 120_000);
  const [status, signal] = await new Promise<[number | null, NodeJS.Signals | null]>(
    (resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve([code, signal]));
    },
  );
  clearTimeout(timer);
  // Diagnostics printed before a kill can match, so a run that did not finish fails here.
  if (timedOut || signal !== null || status === null) {
    const reason = timedOut ? "timed out" : `ended by ${signal ?? "an unknown signal"}`;
    const run = `${command} ${args.join(" ")} in ${directory}`;
    throw new Error(`${run} ${reason}\n${output.slice(0, 2_000)}`);
  }
  const diagnostics = output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => DIAGNOSTIC.test(line))
    .sort();
  return { status, diagnostics, output };
}

function checkBoth({ config, directory }: Project): Promise<[Report, Report]> {
  const shared = ["-p", config, "--noEmit", "--runExternalCode"];
  return Promise.all([
    check(tsc, [...shared, "--pretty", "false"], directory),
    check(bun, ["check", "--no-script", ...shared, "--no-pretty", "--all"], directory),
  ]);
}

before(() => {
  stage = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-bun-check-")));
  stagePackages();
});

after(() => fs.rmSync(stage, { recursive: true, force: true }));

test("both checkers are the pinned releases", () => {
  const version = (command: string) => spawnSync(command, ["--version"], { encoding: "utf8" });
  assert.equal(version(bun).stdout.trim(), "1.5.0");
  assert.equal(version(tsc).stdout.trim(), "Version 7.1.2");
});

test("a wrong prop in a template is an error in both", async () => {
  const directory = path.join(stage, "projects/control");
  fs.mkdirSync(directory, { recursive: true });
  const write = (name: string, text: string) => fs.writeFileSync(path.join(directory, name), text);
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: { module: "preserve", strict: true, types: [] },
      contentMappers: [{ package: "vize", extensions: [".vue"] }],
      include: ["*.vue"],
    }),
  );
  write("Child.vue", '<script setup lang="ts">\ndefineProps<{ count: number }>();\n</script>\n');
  write(
    "App.vue",
    '<script setup lang="ts">\nimport Child from "./Child.vue";\n</script>\n\n<template>\n  <Child count="one" />\n</template>\n',
  );
  const expected = [
    "App.vue(6,10): error TS2322: Type 'string' is not assignable to type 'number'.",
  ];
  for (const report of await checkBoth({ name: "control", directory, config: "tsconfig.json" })) {
    assert.deepEqual(report.diagnostics, expected, report.output);
    assert.notEqual(report.status, 0);
  }
});

test("bun check reports the lines that tsc reports", async () => {
  const projects = stageProjects();
  assert.ok(projects.length >= (few ? FEW : KNOWN_PROJECTS), `${projects.length} projects`);
  const different: unknown[] = [];
  let lines = 0;
  const queue = [...projects];
  const worker = async () => {
    for (let project = queue.shift(); project; project = queue.shift()) {
      const [typescript, bunReport] = await checkBoth(project);
      lines += typescript.diagnostics.length;
      const label = `${project.name}/${project.config}`;
      // A checker exits nonzero exactly when it prints a diagnostic line.
      for (const report of [typescript, bunReport]) {
        if ((report.status === 0) !== (report.diagnostics.length === 0)) {
          different.push({ label, status: report.status, output: report.output.slice(0, 2_000) });
        }
      }
      if (typescript.diagnostics.join("\n") !== bunReport.diagnostics.join("\n")) {
        different.push({ label, tsc: typescript.diagnostics, bun: bunReport.diagnostics });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, os.availableParallelism()) }, worker));
  assert.deepEqual(different, []);
  process.stdout.write(`${projects.length} projects, ${lines} diagnostic lines, all equal\n`);
});
