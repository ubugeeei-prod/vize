/** Prospective focused Rust correctness runner. Never a performance observer. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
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
  cargoRows,
  object,
  parseManifest,
  sha,
} from "./correctness-contract.ts";
import { captureProcess } from "./capture-process.ts";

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

export async function main(): Promise<void> {
  const [sourceArg, outArg, ...extra] = process.argv.slice(2);
  assert(sourceArg && outArg && extra.length === 0, "source-checkout fresh-evidence-directory");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const source = realpathSync(sourceArg),
    out = resolve(outArg);
  const deadline = Number(process.env.CANON_CORRECTNESS_DEADLINE_MS);
  assert(
    Number.isSafeInteger(deadline) && deadline > Date.now(),
    "absolute work deadline is required",
  );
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
  const sourceImages = new Map<string, Evidence>();
  for (const row of [
    ...manifest.oracles,
    ...manifest.locks,
    ...manifest.tests.map((test) => ({ path: test.source, sha256: test.sourceSha256 })),
  ]) {
    const bytes = git(source, ["show", `HEAD:${row.path}`]);
    assert.equal(sha(bytes), row.sha256, row.path);
    if (!sourceImages.has(row.path)) {
      const path = join(out, "source-images", row.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes, { flag: "wx" });
      sourceImages.set(row.path, image(path));
    }
  }
  save(
    join(out, "source-images.json"),
    [...sourceImages].map(([sourcePath, retained]) => ({ sourcePath, retained })),
  );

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
    declarations: [] as { package: string; source: string; retained: Evidence }[],
  };
  writeFileSync(join(out, "native/vue-package.json"), vueBytes, { flag: "wx" });
  let providerRequire = createRequire(vuePackage);
  for (const name of [
    "vue",
    "@vue/runtime-dom",
    "@vue/runtime-core",
    "@vue/reactivity",
    "@vue/shared",
  ]) {
    const packageFile =
      name === "vue" ? vuePackage : realpathSync(providerRequire.resolve(`${name}/package.json`));
    const declarationPackage: unknown = JSON.parse(readFileSync(packageFile, "utf8"));
    object(declarationPackage);
    assert.equal(declarationPackage.name, name);
    assert.equal(declarationPackage.version, manifest.runtime.vueVersion);
    providerRequire = createRequire(packageFile);
    const packageRoot = dirname(packageFile);
    const files: string[] = [];
    function declarations(directory: string, prefix: string): void {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === "node_modules") continue;
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) declarations(join(directory, entry.name), path);
        else if (entry.isFile() && (path === "package.json" || /\.d\.(?:ts|mts|cts)$/u.test(path)))
          files.push(path);
      }
    }
    declarations(packageRoot, "");
    assert(files.length > 1, `${name} declarations are required`);
    for (const relative of files.sort()) {
      const original = join(packageRoot, relative),
        path = join(out, "vue-declarations", name, relative);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, readFileSync(original), { flag: "wx" });
      runtime.declarations.push({ package: name, source: original, retained: image(path) });
    }
  }
  save(join(out, "vue-declarations.json"), runtime.declarations);

  async function run(label: string, executable: string, args: string[], timeout: number) {
    const remaining = deadline - Date.now();
    assert(remaining > 5_000, "work deadline reached; retain partial packet");
    const stdout = join(out, `${label}.stdout.txt`),
      stderr = join(out, `${label}.stderr.txt`);
    const result = await captureProcess(executable, args, {
      cwd: source,
      env,
      timeout: Math.min(timeout, remaining - 5_000),
      stdout,
      stderr,
    });
    const record = {
      command: [executable, ...args],
      cwd: source,
      status: result.status,
      signal: result.signal,
      error: result.error,
      workDeadlineMs: deadline,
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
    assert.equal(record.status, 0, readFileSync(stderr, "utf8"));
    return { record, stdout: readFileSync(stdout, "utf8") };
  }
  const version = await run("corsa-version", backend, ["--version"], 10_000);
  assert.equal(version.stdout.trim(), manifest.runtime.corsaVersion);
  const rustc = await run("rustc", "rustc", ["--version", "--verbose"], 10_000);
  assert(rustc.stdout.startsWith(`rustc ${manifest.rust} `));
  const built = await run(
    "rust-build",
    "cargo",
    [
      "test",
      "--locked",
      "--profile",
      manifest.profile,
      "-p",
      "vize_canon",
      "--lib",
      "--no-run",
      "--message-format=json-render-diagnostics",
    ],
    18 * 60_000,
  );
  const artifacts: unknown[] = cargoRows(built.stdout).filter((value) => {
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
  const listed = await run("rust-test-list", executable, ["--list"], 30_000);
  const lines = listed.stdout.split(/\r?\n/u);
  for (const test of manifest.tests)
    assert.equal(lines.filter((line) => line === `${test.name}: test`).length, 1);
  const tests: {
    name: string;
    result: "PASS";
    process: Awaited<ReturnType<typeof run>>["record"];
  }[] = [];
  for (const [index, test] of manifest.tests.entries()) {
    const result = await run(
      `test-${String(index).padStart(2, "0")}`,
      executable,
      [test.name, "--exact", "--nocapture", "--test-threads=1"],
      90_000,
    );
    assertOneActualTest(result.stdout, test.name);
    tests.push({ name: test.name, result: "PASS", process: result.record });
  }
  assert.equal(tests.length, 16);
  assert.equal(sha(readFileSync(executable)), testElf.retained.sha256);
  assert.equal(sha(readFileSync(backend)), runtime.corsa.retained.sha256);
  for (const declaration of runtime.declarations)
    assert.equal(sha(readFileSync(declaration.source)), declaration.retained.sha256);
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
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
