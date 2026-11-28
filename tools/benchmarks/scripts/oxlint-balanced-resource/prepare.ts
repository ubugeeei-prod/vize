import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { designManifest, SPEC } from "./design.ts";
import { frozenSource, identifyFile, sha256 } from "./invariants.ts";
import type { FileIdentity } from "./invariants.ts";
import type { Plan } from "./model.ts";
import { authenticateNative } from "./native.ts";
import { installed, validateProvider } from "./providers.ts";
import { nativeSourceClosure } from "./native-source.ts";
import { GENERATED_SLOTS, verifyProducerSlot } from "./producer-slots.ts";
import { assertOwnedProviderClean } from "./source-clean.ts";

export const helper = path.dirname(fileURLToPath(import.meta.url));
function json(file: string, value: unknown): void {
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
function command(
  out: string,
  name: string,
  executable: string,
  args: readonly string[],
  cwd: string,
  env = process.env,
): string {
  assert.ok(
    !/cargo|rustc|rustup|napi|publish|release/.test(executable),
    "native builds and publication have no command capability",
  );
  const result = spawnSync(executable, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 600000,
    maxBuffer: 32 * 1024 * 1024,
  });
  json(path.join(out, `command-${name}.json`), {
    executable,
    args,
    cwd,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, `${name} failed; complete command packet retained`);
  return result.stdout;
}
function git(out: string, name: string, cwd: string, ...args: string[]): string {
  return command(out, name, "/usr/bin/git", args, cwd);
}
export function tracked(cwd: string, ownedProvider?: string): readonly unknown[] {
  const clean = spawnSync("/usr/bin/git", ["status", "--porcelain"], { cwd, encoding: "utf8" });
  assert.equal(clean.status, 0);
  if (ownedProvider) assertOwnedProviderClean(clean.stdout, cwd, ownedProvider);
  else assert.equal(clean.stdout, "", "tracked source tree or untracked source membership changed");
  const result = spawnSync("/usr/bin/git", ["ls-files", "--stage", "-z"], {
    cwd,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(result.status, 0);
  return result.stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const match = /^(\d{6}) ([a-f0-9]{40}) 0\t([\s\S]+)$/.exec(entry);
      assert.ok(match, "unmerged/unknown tracked source entry");
      const [, mode, blob, file] = match;
      assert.ok(file);
      const filename = path.join(cwd, file);
      if (mode === "160000") return { path: filename, mode, gitlink: blob };
      if (mode === "120000") {
        assert.ok(lstatSync(filename).isSymbolicLink());
        return { path: filename, mode, target: readlinkSync(filename) };
      }
      assert.ok(mode === "100644" || mode === "100755");
      assert.ok(lstatSync(filename).isFile());
      return { mode, ...identifyFile(filename) };
    });
}
function link(target: string, filename: string): void {
  assert.ok(!existsSync(filename), `fresh checkout/provider expected at ${filename}`);
  mkdirSync(path.dirname(filename), { recursive: true });
  symlinkSync(target, filename);
}
export function assertEnvironment(): void {
  assert.equal(process.version, SPEC.node);
  assert.equal(process.platform, SPEC.platform);
  assert.equal(process.arch, SPEC.arch);
  assert.deepEqual(
    process.execArgv,
    [],
    "runtime/GC options are not part of the reviewed comparison",
  );
  for (const key of [
    "NODE_OPTIONS",
    "NODE_PATH",
    "NAPI_RS_NATIVE_LIBRARY_PATH",
    "NAPI_RS_FORCE_WASI",
    "NODE_V8_COVERAGE",
    "NODE_COMPILE_CACHE",
    "VIZE_BALANCED_IMAGE",
    "VIZE_BALANCED_RECEIPT",
    "VIZE_BALANCED_COUNTERS",
    "VIZE_BALANCED_NATIVE_WRAPPER",
    "VIZE_BALANCED_PREFLIGHT_SOURCE",
    "VIZE_BALANCED_PREFLIGHT_FILENAMES",
    "VIZE_BALANCED_PREFLIGHT_IDENTITIES",
  ])
    assert.ok(!process.env[key], `unexpected runtime override ${key}`);
  assert.equal(process.env.RUNNER_OS, "macOS");
  assert.equal(process.env.RUNNER_ARCH, "ARM64");
}
export function invocationIdentity(): Readonly<Record<string, string>> {
  const identity: Record<string, string> = {};
  for (const name of [
    "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT",
    "GITHUB_JOB",
    "GITHUB_WORKFLOW_SHA",
    "GITHUB_REPOSITORY",
    "RUNNER_NAME",
  ]) {
    const value = process.env[name];
    assert.ok(value, `${name} is required to distinguish this exact hosted attempt`);
    identity[name] = value;
  }
  assert.match(identity.GITHUB_RUN_ID!, /^\d+$/);
  assert.match(identity.GITHUB_RUN_ATTEMPT!, /^[1-9]\d*$/);
  assert.equal(identity.GITHUB_WORKFLOW_SHA, process.env.DRIVER_SHA);
  assert.equal(identity.GITHUB_REPOSITORY, "ubugeeei-prod/vize");
  return identity;
}
export async function prepare(base: string, head: string, output: string): Promise<void> {
  assertEnvironment();
  const driver = realpathSync(path.join(helper, "../../../.."));
  const sources = { A: realpathSync(base), B: realpathSync(head) };
  assert.equal(path.dirname(sources.A), path.dirname(sources.B));
  assert.equal(sources.A.length, sources.B.length, "source checkout paths must have equal length");
  assert.ok(!existsSync(output), "preserve an earlier attempt; output must be fresh");
  mkdirSync(output, { recursive: true });
  const out = realpathSync(output);
  const driverSha = git(out, "driver-sha", driver, "rev-parse", "HEAD").trim();
  assert.match(driverSha, /^[a-f0-9]{40}$/);
  assert.equal(
    driverSha,
    process.env.DRIVER_SHA,
    "checkout must equal the dispatched immutable driver",
  );
  assert.equal(git(out, "driver-clean", driver, "status", "--porcelain"), "");
  for (const variant of ["A", "B"] as const) {
    assert.equal(
      git(out, `${variant}-sha`, sources[variant], "rev-parse", "HEAD").trim(),
      variant === "A" ? SPEC.base : SPEC.head,
    );
    assert.equal(git(out, `${variant}-clean`, sources[variant], "status", "--porcelain"), "");
  }
  json(path.join(out, "design-before-setup.json"), designManifest());
  const native = await authenticateNative(out);
  const receipt = JSON.parse(readFileSync(native.receipt, "utf8")) as {
    sourceFiles: Record<string, string>;
  };
  for (const variant of ["A", "B"] as const) {
    git(
      out,
      `fetch-native-source-${variant}`,
      sources[variant],
      "fetch",
      "--no-tags",
      "--depth=1",
      "origin",
      SPEC.native.source,
    );
    nativeSourceClosure(sources[variant], variant, Object.keys(receipt.sourceFiles), out);
  }
  const slotProofs = [];
  const generatedDirectory = path.join(out, "native-generated-source");
  mkdirSync(generatedDirectory);
  for (const [file, expected] of Object.entries(receipt.sourceFiles)) {
    const bytes = git(
      out,
      `native-source-${sha256(file).slice(0, 12)}`,
      sources.B,
      "show",
      `${SPEC.native.source}:${file}`,
    );
    const generated = GENERATED_SLOTS.has(file as "npm/native/index.js" | "npm/native/index.d.ts");
    const basename = path.basename(file);
    const artifact = generated
      ? identifyFile(path.join(path.dirname(native.image), basename))
      : null;
    const diff = generated
      ? identifyFile(path.join(helper, "native-generated", basename + ".diff"))
      : null;
    slotProofs.push(verifyProducerSlot(file, { sha256: sha256(bytes) }, expected, artifact, diff));
    if (generated) {
      writeFileSync(path.join(generatedDirectory, basename + ".git675"), bytes);
      cpSync(
        path.join(path.dirname(native.image), basename),
        path.join(generatedDirectory, basename + ".artifact675"),
      );
      cpSync(
        path.join(helper, "native-generated", basename + ".diff"),
        path.join(generatedDirectory, basename + ".diff"),
      );
    }
  }
  assert.equal(slotProofs.filter((proof) => "artifactSha256" in proof).length, 2);
  json(path.join(generatedDirectory, "source-slot-authorities.json"), {
    slots: slotProofs,
    actualJsBuildEntryAndTypes:
      "A/B immutable Git source, separately archived in native-entry; common image generated declarations are reference-only",
    sdkOrNativeBeforeAfterCredit: false,
  });
  const build = path.join(out, "build-provider");
  const host = path.join(out, "host-provider");
  const npm = realpathSync(path.join(path.dirname(process.execPath), "npm"));
  assert.equal(
    command(out, "npm-version", process.execPath, [npm, "--version"], out).trim(),
    SPEC.npm,
  );
  const npmrc = path.join(out, "npmrc");
  writeFileSync(
    npmrc,
    "ignore-scripts=true\naudit=false\nfund=false\nregistry=https://registry.npmjs.org/\n",
  );
  for (const [name, target] of [
    ["build-provider", build],
    ["host", host],
  ] as const) {
    validateProvider(path.join(helper, name));
    mkdirSync(target);
    for (const file of ["package.json", "package-lock.json"])
      cpSync(path.join(helper, name, file), path.join(target, file));
    command(
      out,
      `install-${name}`,
      process.execPath,
      [npm, "ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", target],
      target,
      { ...process.env, npm_config_ignore_scripts: "true", npm_config_userconfig: npmrc },
    );
  }
  const buildModules = path.join(build, "node_modules");
  link(buildModules, path.join(driver, "node_modules"));
  const packages = {
    A: path.join(sources.A, "npm/linter/oxlint"),
    B: path.join(sources.B, "npm/linter/oxlint"),
  };
  for (const variant of ["A", "B"] as const) {
    link(buildModules, path.join(sources[variant], "node_modules"));
    link(
      path.join(sources[variant], "npm/native"),
      path.join(packages[variant], "node_modules/@vizejs/native"),
    );
    const guardLog = path.join(out, `build-${variant}-processes.jsonl`);
    // This is the exact JS entrypoint selected by pinned `vp pack`; it avoids
    // an unobserved native CLI subprocess and keeps child-command denial closed.
    command(
      out,
      `pack-${variant}`,
      process.execPath,
      [
        "--require",
        path.join(helper, "build-guard.cts"),
        path.join(buildModules, "vite-plus/dist/pack-bin.js"),
      ],
      packages[variant],
      {
        ...process.env,
        VIZE_BALANCED_BUILD_LOG: guardLog,
        VP_COMMAND: "pack",
        JS_RUNTIME_VERSION: process.versions.node,
        JS_RUNTIME_NAME: process.release.name,
        NODE_PACKAGE_MANAGER: "vite-plus",
      },
    );
    const ledger = readFileSync(guardLog, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.equal(ledger.length, 1);
    assert.ok(!("denied" in ledger[0]!));
    assertOwnedProviderClean(
      git(out, `${variant}-after-pack-clean`, sources[variant], "status", "--porcelain"),
      sources[variant],
      buildModules,
    );
    cpSync(path.join(packages[variant], "dist"), path.join(out, "bundles", variant), {
      recursive: true,
    });
    const entry = path.join(out, "native-entry", variant);
    mkdirSync(entry, { recursive: true });
    for (const file of [
      "package.json",
      "index.js",
      "index.d.ts",
      "native-binding.js",
      "native-binding-identity.js",
      "native-targets.js",
    ])
      cpSync(path.join(sources[variant], "npm/native", file), path.join(entry, file));
    cpSync(native.receipt, path.join(entry, "common-image-build-token-receipt.json"));
  }
  const sourceManifests = {
    A: path.join(out, "source-A.json"),
    B: path.join(out, "source-B.json"),
  };
  for (const variant of ["A", "B"] as const)
    json(sourceManifests[variant], tracked(sources[variant], buildModules));
  const providerManifest = path.join(out, "providers.json");
  json(providerManifest, [...installed(build), ...installed(host)]);
  const driverManifest = path.join(out, "driver-source.json");
  json(driverManifest, tracked(driver, buildModules));
  const engine = realpathSync(path.join(host, "node_modules/oxlint/bin/oxlint"));
  assert.equal(
    command(out, "host-version", process.execPath, [engine, "--version"], out).trim(),
    `Version: ${SPEC.oxlint}`,
  );
  const corpus = path.join(out, "corpus");
  mkdirSync(path.join(corpus, "node_modules/oxlint/bin"), { recursive: true });
  symlinkSync(engine, path.join(corpus, "node_modules/oxlint/bin/oxlint"));
  mkdirSync(path.join(corpus, ".git"));
  writeFileSync(path.join(corpus, ".gitignore"), "node_modules/\n");
  mkdirSync(path.join(corpus, "jsx-1000"));
  const source = frozenSource();
  writeFileSync(path.join(corpus, "expected-source.txt"), source);
  for (let index = 0; index < SPEC.input.files; index++)
    writeFileSync(path.join(corpus, "jsx-1000", `${index}.jsx`), source);
  const expectedNativeFilenames = path.join(out, "expected-native-filenames.json");
  json(
    expectedNativeFilenames,
    Array.from({ length: SPEC.input.files }, (_, index) =>
      path.join(corpus, "jsx-1000", `${index}.jsx`),
    ),
  );
  const authorities = [
    identifyFile(process.execPath),
    identifyFile(native.image),
    identifyFile(native.receipt),
    identifyFile(engine),
    identifyFile(expectedNativeFilenames),
    identifyFile(npm),
    ...[
      ...Object.values(sourceManifests),
      providerManifest,
      driverManifest,
      path.join(out, "design-before-setup.json"),
    ].map(identifyFile),
    ...installed(helper).filter(
      (file): file is FileIdentity =>
        "sha256" in file && !file.path.includes(`${path.sep}node_modules${path.sep}`),
    ),
    ...Object.values(packages).flatMap((pkg) =>
      installed(path.join(pkg, "dist")).filter((file): file is FileIdentity => "sha256" in file),
    ),
    ...["bundles", "native-entry", "native-generated-source"].flatMap((directory) =>
      installed(path.join(out, directory)).filter((file): file is FileIdentity => "sha256" in file),
    ),
  ];
  assert.ok(lstatSync(native.image).isFile());
  const plan: Plan = {
    schema: "vize.oxlint.balanced-resource-execution.v1",
    designSha256: designManifest().sha256,
    driver,
    driverSha,
    sources,
    packages,
    engine,
    ...native,
    preload: path.join(helper, "preload.cts"),
    corpus,
    expectedNativeFilenames,
    out,
    authorities,
    sourceManifests,
    providerManifest,
    driverManifest,
    workflow: invocationIdentity(),
    machine: {
      runnerName: process.env.RUNNER_NAME,
      runnerClass: SPEC.runnerClass,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpus: os.cpus(),
      release: os.release(),
      version: os.version(),
      env: { locale: "C", threads: SPEC.input.threads },
      sourceReleaseCredit: false,
      noNativeRebuild: true,
      comparisonScope: SPEC.comparisonScope,
      maximumRssScope: SPEC.maximumRssScope,
      nativeBeforeAfterCredit: false,
    },
  };
  json(path.join(out, "plan.json"), plan);
}
