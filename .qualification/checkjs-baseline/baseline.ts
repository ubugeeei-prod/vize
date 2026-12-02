/** Four source-bound baseline observations; no build, timing or parity authority. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  array,
  env,
  fatalUtf8,
  number,
  object,
  packet,
  parseJson,
  save,
  sha,
  string,
} from "./protocol.ts";
import { retainNativeCache, validateNativeCache } from "./cache-evidence.ts";
import { retainAttempt } from "./capture.ts";
import { generatedRequests, retainGenerated } from "./generated.ts";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
const TREE = "f3acb5eab85933160eafb049f044261ac3e4e519";
interface Input {
  path: string;
  stored: string;
  sha256: string;
  bytes: number;
}
interface Dataset {
  name: string;
  files: Input[];
  configs: Record<string, Input>;
  expectedCheckedFiles: string[];
  oracle: { path: string; sha256: string };
  inputFreeze: { path: string; sha256: string };
}
interface Plan {
  raw: Record<string, unknown>;
  datasets: Dataset[];
  source: string;
  tree: string;
  binary: Record<string, unknown>;
  provider: Record<string, unknown>;
  hash: string;
}
function relative(value: unknown): string {
  const name = string(value);
  assert.ok(name.length && !path.isAbsolute(name) && !name.split(/[\\/]/u).includes(".."));
  return name;
}
function input(value: unknown, name?: string): Input {
  const row = object(value);
  return {
    path: name ?? relative(row.path),
    stored: relative(row.stored),
    sha256: string(row.sha256),
    bytes: number(row.bytes),
  };
}
export function readPlan(): Plan {
  const bytes = fs.readFileSync(path.join(ROOT, "plan.candidate.json"));
  assert.equal(sha(bytes), env("PLAN_SHA256"));
  const raw = object(parseJson(fatalUtf8(bytes)));
  assert.equal(raw.schema, "vize.checkJs609BaselineCapture.v1");
  assert.equal(raw.reviewed, true, "root must review this bounded protocol before execution");
  assert.equal(raw.source, SOURCE);
  assert.equal(raw.tree, TREE);
  assert.equal(raw.observations, 4);
  assert.equal(raw.timeoutSeconds, 60);
  const datasets = array(raw.datasets).map((value): Dataset => {
    const row = object(value),
      config = object(row.configs),
      oracle = object(row.oracle),
      frozen = object(row.inputFreeze);
    return {
      name: relative(row.name),
      files: array(row.files).map((value) => input(value)),
      configs: Object.fromEntries(
        ["check-off", "check-on"].map((mode) => [mode, input(config[mode], "tsconfig.json")]),
      ),
      expectedCheckedFiles: array(row.expectedCheckedFiles).map(relative),
      oracle: { path: relative(oracle.path), sha256: string(oracle.sha256) },
      inputFreeze: { path: relative(frozen.path), sha256: string(frozen.sha256) },
    };
  });
  assert.deepEqual(
    datasets.map((row) => row.name),
    ["core", "successor"],
  );
  for (const data of datasets) {
    assert.equal(new Set(data.files.map((row) => row.path)).size, data.files.length);
    assert.deepEqual(data.expectedCheckedFiles, data.files.map((row) => row.path).sort());
    for (const row of [...data.files, ...Object.values(data.configs)]) {
      const content = fs.readFileSync(path.join(ROOT, row.stored));
      assert.equal(content.length, row.bytes);
      assert.equal(sha(content), row.sha256);
    }
    assert.equal(sha(fs.readFileSync(path.join(ROOT, data.oracle.path))), data.oracle.sha256);
    assert.equal(
      sha(fs.readFileSync(path.join(ROOT, data.inputFreeze.path))),
      data.inputFreeze.sha256,
    );
    for (const [mode, row] of Object.entries(data.configs)) {
      const config = object(parseJson(fatalUtf8(fs.readFileSync(path.join(ROOT, row.stored)))));
      const options = object(config.compilerOptions);
      assert.equal(options.strict, true);
      assert.equal(options.allowJs, true);
      assert.equal(options.checkJs, mode === "check-on");
    }
  }
  const inherited = object(raw.inheritedCustody);
  assert.equal(
    sha(fs.readFileSync(path.join(ROOT, relative(inherited.path)))),
    string(inherited.sha256),
  );
  return {
    raw,
    datasets,
    source: SOURCE,
    tree: TREE,
    binary: object(raw.binary),
    provider: object(raw.provider),
    hash: sha(bytes),
  };
}
/** The ordinary JSON schema stays exact; source output uses its separate save API. */
export function parseObservation(
  stdout: Buffer,
  checked: string[],
): {
  full: Record<string, unknown>;
  diagnosticPacket: ReturnType<typeof packet>;
} {
  const full = object(parseJson(fatalUtf8(stdout)));
  return { full, diagnosticPacket: packet(fatalUtf8(stdout), checked) };
}
interface Vector {
  file: string;
  line: number;
  column: number;
  code: number;
  message: string;
  severity: string;
}
function vectors(value: ReturnType<typeof packet>): Vector[] {
  return value.files.flatMap((row) =>
    row.diagnostics.map((text) => {
      const match = /^(error|warning):(\d+):(\d+) \[TS(\d+)\] ([\s\S]*)$/u.exec(text);
      assert.ok(match, "unknown full diagnostic form; retain raw observation and refuse");
      return {
        file: row.file,
        line: Number(match[2]),
        column: Number(match[3]),
        code: Number(match[4]),
        message: match[5]!,
        severity: match[1]!,
      };
    }),
  );
}
function ordered(rows: Vector[]): Vector[] {
  return [...rows].sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.column - b.column ||
      a.code - b.code ||
      a.message.localeCompare(b.message),
  );
}
export function verifyBinary(directory: string, plan: Plan): string {
  const binary = path.join(directory, relative(plan.binary.file)),
    bytes = fs.readFileSync(binary);
  assert.ok(fs.lstatSync(binary).isFile() && !fs.lstatSync(binary).isSymbolicLink());
  assert.equal(bytes.length, plan.binary.bytes);
  assert.equal(sha(bytes), plan.binary.sha256);
  assert.equal(bytes.subarray(0, 6).toString("hex"), "7f454c460201");
  assert.equal(bytes.readUInt16LE(18), 62);
  const buildBytes = fs.readFileSync(path.join(directory, "build.json"));
  assert.equal(sha(buildBytes), plan.binary.buildReceiptSha256);
  const build = object(parseJson(fatalUtf8(buildBytes)));
  assert.equal(build.sourceSha, plan.source);
  assert.equal(build.treeSha, plan.tree);
  assert.equal(build.binarySha256, plan.binary.sha256);
  assert.equal(build.binaryBytes, plan.binary.bytes);
  assert.equal(build.allocation, false);
  assert.equal(object(build.profile).name, "ci-opt");
  assert.deepEqual(array(object(build.cargoArtifact).features).map(string).sort(), [
    "default",
    "glyph",
    "maestro",
  ]);
  fs.chmodSync(binary, 0o755);
  return fs.realpathSync(binary);
}
function noAmbientSdk(project: string): void {
  let directory = project;
  while (true) {
    assert.ok(
      !fs.existsSync(path.join(directory, "node_modules/vize")),
      "ambient SDK changes the source policy corpus",
    );
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
}
function outside(directory: string, ancestor: string): void {
  const relative = path.relative(fs.realpathSync(ancestor), fs.realpathSync(directory));
  assert.ok(
    relative.startsWith("..") || path.isAbsolute(relative),
    "projects must be outside driver and source ancestry",
  );
}
function executeVersion(executable: string, expected: string, output: string): void {
  fs.mkdirSync(output, { recursive: true });
  const result = spawnSync(executable, ["--version"], { timeout: 10000, maxBuffer: 1 << 20 });
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(output, "stdout.txt"), stdout);
  fs.writeFileSync(path.join(output, "stderr.txt"), stderr);
  save(path.join(output, "process.json"), {
    command: [executable, "--version"],
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  });
  assert.ok(!result.error && !result.signal);
  assert.equal(result.status, 0);
  assert.equal(stderr.length, 0);
  assert.equal(fatalUtf8(stdout).trim(), expected);
}
function collect(plan: Plan): void {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const evidence = env("EVIDENCE"),
    runner = fs.realpathSync(env("RUNNER_TEMP"));
  const workspace = fs.realpathSync(env("GITHUB_WORKSPACE")),
    home = env("HOME");
  const binary = verifyBinary(env("BASELINE_ARTIFACT_DIR"), plan),
    corsa = fs.realpathSync(env("CORSA_PATH"));
  const vue = fs.realpathSync(env("VUE_PACKAGE_ROOT")),
    vueBytes = fs.readFileSync(path.join(vue, "package.json"));
  assert.equal(sha(vueBytes), plan.provider.vuePackageJsonSha256);
  assert.equal(sha(fs.readFileSync(corsa)), plan.provider.corsaSha256);
  save(path.join(evidence, "source-provider-receipt.json"), {
    source: plan.source,
    tree: plan.tree,
    binary,
    sha256: plan.binary.sha256,
    profile: "ci-opt normal default allocator",
    corsa,
    corsaSha256: plan.provider.corsaSha256,
    vue,
    vuePackageJsonSha256: sha(vueBytes),
    planSha256: plan.hash,
    localBuilds: 0,
    timings: 0,
    inheritedCorpusDoesNotQualifyThisPolicy: true,
  });
  executeVersion(binary, string(plan.binary.versionOutput), path.join(evidence, "version/cli"));
  executeVersion(
    corsa,
    string(plan.provider.corsaVersionOutput),
    path.join(evidence, "version/corsa"),
  );
  const results: unknown[] = [],
    failures: { id: string; reason: string }[] = [];
  for (const dataset of plan.datasets)
    for (const mode of ["check-off", "check-on"]) {
      const id = dataset.name + "/" + mode,
        raw = path.join(evidence, "observations", id);
      fs.mkdirSync(raw, { recursive: true });
      try {
        const project = path.join(runner, "checkjs609-projects", dataset.name, mode),
          cache = path.join(runner, "checkjs609-cache", dataset.name, mode);
        assert.ok(!fs.existsSync(project) && !fs.existsSync(cache));
        fs.mkdirSync(project, { recursive: true });
        outside(project, workspace);
        outside(project, ROOT);
        for (const row of dataset.files) {
          const destination = path.join(project, row.path);
          fs.mkdirSync(path.dirname(destination), { recursive: true });
          fs.copyFileSync(path.join(ROOT, row.stored), destination);
          assert.equal(sha(fs.readFileSync(destination)), row.sha256);
        }
        const config = dataset.configs[mode]!;
        fs.copyFileSync(path.join(ROOT, config.stored), path.join(project, "tsconfig.json"));
        fs.mkdirSync(path.join(project, "node_modules"));
        fs.symlinkSync(vue, path.join(project, "node_modules/vue"), "dir");
        noAmbientSdk(project);
        for (const directory of ["canon", "xdg", "tmp"])
          fs.mkdirSync(path.join(cache, directory), { recursive: true });
        const before = retainNativeCache(cache, path.join(raw, "cache-before"));
        assert.deepEqual(validateNativeCache(before, true).witness, {
          receipts: [],
          buildInfo: [],
        });
        const args = [
          "check",
          ".",
          "--quiet",
          "--format",
          "json",
          "--no-config",
          "--tsconfig",
          path.join(project, "tsconfig.json"),
          "--corsa-path",
          corsa,
          "--servers",
          "1",
        ];
        for (const file of generatedRequests(dataset.expectedCheckedFiles))
          args.push("--save-virtual-ts-for", path.join(project, file));
        const environment: NodeJS.ProcessEnv = {
          HOME: home,
          PATH: env("PATH"),
          NO_COLOR: "1",
          LANG: "C",
          LC_ALL: "C",
          GOMAXPROCS: "1",
          RAYON_NUM_THREADS: "1",
          VIZE_CANON_CACHE_ROOT: path.join(cache, "canon"),
          XDG_CACHE_HOME: path.join(cache, "xdg"),
          TMPDIR: path.join(cache, "tmp"),
          TMP: path.join(cache, "tmp"),
          TEMP: path.join(cache, "tmp"),
        };
        const result = spawnSync(binary, args, {
          cwd: project,
          env: environment,
          timeout: 60000,
          maxBuffer: 1 << 27,
        });
        const retained = retainAttempt(
          raw,
          cache,
          { id, command: [binary, ...args], cwd: project, environment },
          result,
        );
        const generated = retainGenerated(project, dataset.expectedCheckedFiles, raw);
        const { stdout, stderr } = retained;
        const native = validateNativeCache(retained.native);
        assert.ok(!result.error && !result.signal);
        assert.equal(stderr.length, 0);
        const observed = parseObservation(stdout, dataset.expectedCheckedFiles);
        assert.equal(result.status, Number(observed.diagnosticPacket.errorCount > 0));
        save(path.join(raw, "full-packet.json"), observed.full);
        save(path.join(raw, "diagnostic-packet.json"), observed.diagnosticPacket);
        assert.equal(generated.length, dataset.expectedCheckedFiles.length + 1);
        assert.ok(
          generated.every((row) => row.present && row.bytes && row.sha256),
          "every requested source and exported shared constant output required",
        );
        const reference = object(
          parseJson(fatalUtf8(fs.readFileSync(path.join(ROOT, dataset.oracle.path)))),
        );
        const record = array(reference.results)
          .map(object)
          .find((row) => row.mode === mode);
        assert.ok(record);
        const expected = array(record.diagnostics).map((value) => {
          const row = object(value);
          return {
            file: relative(row.file),
            line: number(row.line),
            column: number(row.column),
            code: number(row.code),
            message: string(row.message),
            severity: "error",
          };
        });
        const actual = ordered(vectors(observed.diagnosticPacket)),
          independent = ordered(expected);
        const parityObserved = JSON.stringify(actual) === JSON.stringify(independent);
        const observation = {
          id,
          source: plan.source,
          raw,
          fileCount: observed.diagnosticPacket.fileCount,
          errorCount: observed.diagnosticPacket.errorCount,
          warningCount: observed.diagnosticPacket.warningCount,
          completeActual: actual,
          completeIndependent: independent,
          parityObserved,
          parityQualified: false,
          nativeFiles: native.witness,
          generated,
          timedSamples: 0,
        };
        save(path.join(raw, "observation.json"), observation);
        results.push(observation);
        for (const row of dataset.files)
          assert.equal(sha(fs.readFileSync(path.join(project, row.path))), row.sha256);
        assert.equal(sha(fs.readFileSync(path.join(project, "tsconfig.json"))), config.sha256);
        noAmbientSdk(project);
      } catch (error) {
        const failure = {
          id,
          reason: error instanceof Error ? (error.stack ?? error.message) : String(error),
        };
        failures.push(failure);
        save(path.join(raw, "refusal.json"), failure);
      }
    }
  save(path.join(evidence, "capture-status.json"), {
    source: plan.source,
    planSha256: plan.hash,
    observations: results,
    expectedObservations: 4,
    failures,
    parityQualified: false,
    newSourceQualified: false,
    timedSamples: 0,
    localBuilds: 0,
  });
  assert.equal(env("HOME"), home);
  assert.equal(sha(fs.readFileSync(binary)), plan.binary.sha256);
  assert.equal(sha(fs.readFileSync(corsa)), plan.provider.corsaSha256);
  assert.equal(
    sha(fs.readFileSync(path.join(vue, "package.json"))),
    plan.provider.vuePackageJsonSha256,
  );
  assert.deepEqual(
    failures,
    [],
    "retain all four observation outcomes; refusals do not authorize qualification",
  );
  assert.equal(results.length, 4);
}
export function main(): void {
  const plan = readPlan();
  if (process.argv[2] === "admit")
    save(path.join(env("EVIDENCE"), "admission.json"), {
      source: plan.source,
      tree: plan.tree,
      planSha256: plan.hash,
      observations: 4,
      builds: 0,
      timedSamples: 0,
      parityQualified: false,
    });
  else if (process.argv[2] === "collect") collect(plan);
  else throw new Error("expected admit or collect");
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
