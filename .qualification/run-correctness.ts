/** Prospective focused Rust correctness runner. Never a performance observer. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertActualTestElf,
  assertOneActualTest,
  object,
  parseManifest,
  sha,
} from "./correctness-contract.ts";

interface Evidence {
  path: string;
  bytes: number;
  sha256: string;
}
function save(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
function git(root: string, args: string[]): Buffer {
  const result = spawnSync("git", ["-C", root, ...args], { maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stderr.toString("utf8"));
  return result.stdout;
}
function image(path: string): Evidence {
  const bytes = readFileSync(path);
  return { path, bytes: bytes.length, sha256: sha(bytes) };
}
function retainElf(path: string, output: string) {
  const physical = realpathSync(path),
    before = statSync(physical, { bigint: true });
  const bytes = readFileSync(physical),
    after = statSync(physical, { bigint: true });
  assert.equal(before.size, after.size);
  assert.equal(before.mtimeNs, after.mtimeNs);
  assert.equal(BigInt(bytes.length), before.size);
  assert(bytes.length >= 64);
  assert.equal(bytes.subarray(0, 4).toString("hex"), "7f454c46");
  assert.equal(bytes[4], 2);
  assert.equal(bytes[5], 1);
  assert.equal(bytes.readUInt16LE(18), 62);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, bytes, { flag: "wx" });
  chmodSync(output, 0o755);
  return {
    source: physical,
    sourceMtimeNs: before.mtimeNs.toString(),
    retained: image(output),
    executable: true,
    elf: "ELF64 little-endian x86_64",
  };
}

export function main(): void {
  const [sourceArg, outArg, ...extra] = process.argv.slice(2);
  assert(sourceArg && outArg && extra.length === 0, "source-checkout fresh-evidence-directory");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const source = realpathSync(sourceArg),
    out = resolve(outArg);
  const directory = dirname(fileURLToPath(import.meta.url));
  const manifestBytes = readFileSync(join(directory, "correctness.json"));
  const manifest = parseManifest(JSON.parse(manifestBytes.toString("utf8")) as unknown);
  assert(!existsSync(out), "refuse to overwrite a correctness packet");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "manifest.json"), manifestBytes);
  const actualSource = git(source, ["rev-parse", "HEAD"]).toString().trim();
  assert.equal(actualSource, manifest.source);
  assert.equal(git(source, ["rev-parse", "HEAD^{tree}"]).toString().trim(), manifest.tree);
  assert.equal(git(source, ["status", "--porcelain", "--untracked-files=no"]).length, 0);
  for (const row of [
    ...manifest.oracles,
    ...manifest.locks,
    ...manifest.tests.map((test) => ({ path: test.source, sha256: test.sourceSha256 })),
  ])
    assert.equal(sha(git(source, ["show", `HEAD:${row.path}`])), row.sha256, row.path);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    RUSTUP_TOOLCHAIN: manifest.rust,
    CARGO_BUILD_JOBS: "2",
    VIZE_TEST_REQUIRE_TSGO: "1",
    INSTA_UPDATE: "no",
  };
  for (const key of Object.keys(env))
    if (key.startsWith("INSTA_") && key !== "INSTA_UPDATE") delete env[key];
  delete env.VIZE_TEST_DISABLE_TSGO;
  const backend = realpathSync(
    join(source, "node_modules/@typescript/typescript-linux-x64/lib/tsc"),
  );
  env.CORSA_PATH = backend;
  assert.equal(sha(readFileSync(backend)), manifest.runtime.corsaSha256);
  assert(statSync(backend).mode & 0o111, "pinned backend must be executable");
  const require = createRequire(join(source, "tests/package.json"));
  const vuePackage = realpathSync(require.resolve("vue/package.json"));
  const vueBytes = readFileSync(vuePackage),
    vue: unknown = JSON.parse(vueBytes.toString("utf8"));
  object(vue);
  assert.equal(vue.version, manifest.runtime.vueVersion);
  assert.equal(sha(vueBytes), manifest.runtime.vuePackageJsonSha256);
  const runtime = {
    corsa: retainElf(backend, join(out, "native/corsa-7.0.2")),
    vue: { source: vuePackage, version: vue.version, sha256: sha(vueBytes) },
  };
  writeFileSync(join(out, "native/vue-package.json"), vueBytes, { flag: "wx" });

  function run(label: string, executable: string, args: string[], timeout: number) {
    const result = spawnSync(executable, args, {
      cwd: source,
      env,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout,
      killSignal: "SIGKILL",
    });
    const stdout = join(out, `${label}.stdout.txt`),
      stderr = join(out, `${label}.stderr.txt`);
    writeFileSync(stdout, result.stdout ?? "", { flag: "wx" });
    writeFileSync(stderr, result.stderr ?? "", { flag: "wx" });
    const record = {
      command: [executable, ...args],
      cwd: source,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      stdout: image(stdout),
      stderr: image(stderr),
      environment: {
        RUSTUP_TOOLCHAIN: env.RUSTUP_TOOLCHAIN,
        CARGO_BUILD_JOBS: env.CARGO_BUILD_JOBS,
        CORSA_PATH: env.CORSA_PATH,
        VIZE_TEST_REQUIRE_TSGO: env.VIZE_TEST_REQUIRE_TSGO,
        VIZE_TEST_DISABLE_TSGO: env.VIZE_TEST_DISABLE_TSGO ?? null,
        INSTA_UPDATE: env.INSTA_UPDATE,
      },
    };
    save(join(out, `${label}.process.json`), record);
    assert.equal(record.error, null);
    assert.equal(record.signal, null);
    assert.equal(record.status, 0, result.stderr);
    return { record, stdout: result.stdout ?? "" };
  }
  const version = run("corsa-version", backend, ["--version"], 10_000);
  assert.equal(version.stdout.trim(), manifest.runtime.corsaVersion);
  const rustc = run("rustc", "rustc", ["--version", "--verbose"], 10_000);
  assert(rustc.stdout.startsWith(`rustc ${manifest.rust} `));
  const built = run(
    "rust-build",
    "cargo",
    [
      "test",
      "--locked",
      "-p",
      "vize_canon",
      "--lib",
      "--no-run",
      "--message-format=json-render-diagnostics",
    ],
    26 * 60_000,
  );
  const artifacts: unknown[] = built.stdout
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("{"))
    .map((line): unknown => JSON.parse(line))
    .filter((value) => {
      object(value);
      return (
        value.reason === "compiler-artifact" &&
        value.executable !== null &&
        typeof value.target === "object" &&
        value.target !== null &&
        Reflect.get(value.target, "name") === "vize_canon"
      );
    });
  assert.equal(artifacts.length, 1);
  const artifact = artifacts[0];
  assertActualTestElf(artifact);
  const executable = realpathSync(artifact.executable);
  const testElf = retainElf(executable, join(out, "native/vize-canon-test"));
  const listed = run("rust-test-list", executable, ["--list"], 30_000);
  const lines = listed.stdout.split(/\r?\n/u);
  for (const test of manifest.tests)
    assert.equal(lines.filter((line) => line === `${test.name}: test`).length, 1);
  const tests = manifest.tests.map((test, index) => {
    const result = run(
      `test-${String(index).padStart(2, "0")}`,
      executable,
      [test.name, "--exact", "--nocapture", "--test-threads=1"],
      90_000,
    );
    assertOneActualTest(result.stdout, test.name);
    return { name: test.name, result: "PASS", process: result.record };
  });
  assert.equal(tests.length, 16);
  assert.equal(sha(readFileSync(executable)), testElf.retained.sha256);
  assert.equal(sha(readFileSync(backend)), runtime.corsa.retained.sha256);
  assert.equal(git(source, ["rev-parse", "HEAD"]).toString().trim(), manifest.source);
  assert.equal(git(source, ["status", "--porcelain", "--untracked-files=no"]).length, 0);
  save(join(out, "correctness-receipt.json"), {
    schema: 1,
    gate: "source-correctness",
    status: "PASS",
    source: manifest.source,
    tree: manifest.tree,
    parent: manifest.parent,
    manifestSha256: sha(manifestBytes),
    testCount: tests.length,
    tests,
    runtime,
    compilerArtifact: artifact,
    compilerProcess: built.record,
    testElf,
    rustc: { text: rustc.stdout, process: rustc.record },
    scope: manifest.scope,
    interpretation: "actual focused Rust/backend correctness only; no performance verdict",
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
