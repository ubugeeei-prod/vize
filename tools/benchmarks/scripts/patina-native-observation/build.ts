import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { createHash } from "node:crypto";
import { exactSha, hash, logged, readJson, text, write } from "./shared.ts";

export const driverFiles = [
  "tools/benchmarks/observers/patina-native.rs",
  "tools/benchmarks/observers/patina-native-v2.rs",
  "tools/benchmarks/observers/patina-native-resource.rs",
  "tools/benchmarks/scripts/patina-native-observation.ts",
  ...[
    "build",
    "observe",
    "plan",
    "plan-v2",
    "coverage-v2",
    "report",
    "shared",
    "owned-resource",
    "controls.test",
    "plan-v2.test",
    "child-resource.test",
    "build-layout.test",
  ].map((name) => `tools/benchmarks/scripts/patina-native-observation/${name}.ts`),
  "tools/config/pkl/workflows/performance/03-patina-native.pkl",
  ".github/workflows/03-patina-native.yml",
] as const;

// Private script/CSS callbacks are not exposed by Linter::rules(). Bind their
// unchanged preset/constructor/catalog sources in addition to public instances.
const privateCatalogFiles = [
  "crates/vize_patina/src/preset.rs",
  "crates/vize_patina/src/linter/config/constructors.rs",
  "crates/vize_patina/src/linter/script_rules/registry.rs",
  "crates/vize_patina/src/linter/script_rules/registry/names.rs",
  "crates/vize_patina/src/linter/script_rules/registry/rules.rs",
  "crates/vize_patina/src/linter/css_rules.rs",
] as const;

export type Built = {
  side: "base" | "head";
  source: string;
  root: string;
  normal: string;
  heap: string;
  resource: string | null;
  normalHash: string;
  heapHash: string;
  driverHash: string;
  receipt: string;
};

export async function driverIdentity(root: string) {
  assert.equal(
    text("git", ["status", "--porcelain", "--untracked-files=all"], root),
    "",
    "dirty driver source",
  );
  const files = Object.fromEntries(
    await Promise.all(driverFiles.map(async (file) => [file, await hash(join(root, file))])),
  );
  return {
    revision: exactSha(text("git", ["rev-parse", "HEAD"], root)),
    files,
    sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"),
  };
}

function artifact(messages: any[], name: string, target: string) {
  const artifacts = messages.filter(
    (message) =>
      message.reason === "compiler-artifact" &&
      message.target?.name === name &&
      message.target.kind.includes("lib") &&
      !message.profile.test &&
      message.profile.opt_level === "3" &&
      message.profile.debug_assertions === false,
  );
  assert.equal(artifacts.length, 1, `ambiguous actual ${name} Cargo artifact`);
  const item = artifacts[0],
    paths = item.filenames.filter((file: string) => file.endsWith(".rlib"));
  assert.equal(paths.length, 1, `missing unique ${name} rlib`);
  const path = realpathSync(paths[0]);
  assert.ok(
    !relative(realpathSync(target), path).startsWith(".."),
    "foreign/stale target artifact",
  );
  return { ...item, actual_rlib: path };
}

export function dependencyDirectories(messages: any[], target: string): string[] {
  const owned = realpathSync(target);
  const paths = messages
    .filter(
      (message) =>
        message.reason === "compiler-artifact" &&
        message.target.kind.some((kind: string) =>
          ["lib", "rlib", "dylib", "cdylib", "staticlib", "proc-macro"].includes(kind),
        ),
    )
    .flatMap((message) => message.filenames as string[])
    .filter((file) => /\.(?:rlib|so|dylib|dll)$/u.test(file))
    .map((file) => {
      const actual = realpathSync(file);
      assert.ok(!relative(owned, actual).startsWith(".."), "foreign dependency artifact");
      return dirname(actual);
    });
  assert.ok(paths.length > 0, "missing actual dependency directories");
  return [...new Set(paths)].sort();
}

export async function build(
  side: "base" | "head",
  root: string,
  source: string,
  driver: string,
  out: string,
  driverInfo: Awaited<ReturnType<typeof driverIdentity>>,
  epoch: string,
): Promise<Built> {
  source = exactSha(source);
  assert.equal(text("git", ["rev-parse", "HEAD"], root), source);
  assert.equal(
    text("git", ["status", "--porcelain", "--untracked-files=all"], root),
    "",
    "dirty product source",
  );
  for (const key of [
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
  ])
    assert.ok(!process.env[key], `unreviewed compiler override ${key}`);
  for (const key of Object.keys(process.env))
    assert.ok(!key.startsWith("CARGO_PROFILE_"), `unreviewed profile override ${key}`);
  const target = resolve(
    process.env.RUNNER_TEMP!,
    `patina-native-${side}-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
  );
  assert.ok(!existsSync(target), "refuse stale build target");
  mkdirSync(target, { recursive: true });
  const directory = join(out, "build", side);
  mkdirSync(directory, { recursive: true });
  const compiler = text("rustc", ["-vV"]);
  assert.match(compiler, /^rustc 1\.100\.0\b/u);
  assert.match(compiler, /host: x86_64-unknown-linux-gnu/u);
  const environment = {
    ...process.env,
    CARGO_TARGET_DIR: target,
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    SOURCE_DATE_EPOCH: epoch,
  };
  const recipe = [
    "build",
    "--locked",
    "--release",
    "-p",
    "vize",
    "--bin",
    "vize",
    "--message-format=json",
    "--verbose",
  ];
  logged("cargo", recipe, join(directory, "cargo"), { cwd: root, env: environment });
  const messages = readFileSync(join(directory, "cargo.stdout"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  assert.ok(
    messages.some((message) => message.reason === "build-finished" && message.success === true),
  );
  const artifacts = ["vize_patina", "vize_l0", "serde_json", "libc"].map((name) =>
    artifact(messages, name, target),
  );
  // Cargo owns the layout. Newer Cargo emits per-package output directories;
  // neither a conventional deps directory nor a guessed target walk is authority.
  const dependencies = dependencyDirectories(messages, target);
  const native = [
    ...new Set(
      messages
        .filter((message) => message.reason === "build-script-executed")
        .flatMap((message) => message.linked_paths),
    ),
  ] as string[];
  const artifactReceipts = await Promise.all(
    artifacts.map(async (entry) => ({ ...entry, sha256: await hash(entry.actual_rlib) })),
  );
  const normal = join(directory, "patina-observer"),
    heap = join(directory, "patina-observer-heap");
  const observer = join(driver, "tools/benchmarks/observers/patina-native-v2.rs");
  const commonFlags = [
    "--edition=2024",
    "--crate-name",
    "patina_native_observer",
    "-C",
    "opt-level=3",
    "-C",
    "lto=fat",
    "-C",
    "codegen-units=1",
    "-C",
    "panic=unwind",
    "-C",
    "debug-assertions=no",
    "-C",
    "overflow-checks=no",
    ...dependencies.flatMap((path) => ["-L", `dependency=${path}`]),
    ...native.flatMap((path) => ["-L", path]),
  ];
  const externFlags = (names: readonly string[]) =>
    artifacts
      .filter((entry) => names.includes(entry.target.name))
      .flatMap((entry) => ["--extern", `${entry.target.name}=${entry.actual_rlib}`]);
  const flags = [...commonFlags, ...externFlags(["vize_patina", "vize_l0", "serde_json"])];
  const observerEnv = {
    ...environment,
    PATINA_OBSERVER_SOURCE_SHA: source,
    PATINA_OBSERVER_DRIVER_SHA256: driverInfo.sha256,
  };
  for (const [binary, extra] of [
    [normal, []],
    [heap, ["--cfg", "patina_observer_heap"]],
  ] as const) {
    logged("rustc", [observer, ...flags, ...extra, "-o", binary], `${binary}.build`, {
      cwd: root,
      env: observerEnv,
    });
    chmodSync(binary, 0o555);
  }
  // One unchanged external process observer is used for both product arms.
  // It links only existing libc/serde_json artifacts from the baseline graph.
  const resource = side === "base" ? join(directory, "patina-resource-observer") : null;
  if (resource) {
    const resourceFlags = [...commonFlags, ...externFlags(["serde_json", "libc"])];
    const crateName = resourceFlags.indexOf("--crate-name");
    assert.ok(crateName >= 0);
    resourceFlags[crateName + 1] = "patina_native_resource";
    const args = [
      join(driver, "tools/benchmarks/observers/patina-native-resource.rs"),
      ...resourceFlags,
      "-o",
      resource,
    ];
    logged("rustc", args, `${resource}.build`, { cwd: root, env: observerEnv });
    chmodSync(resource, 0o555);
  }
  assert.equal(
    text("git", ["status", "--porcelain", "--untracked-files=all"], root),
    "",
    "build changed product source",
  );
  const normalHash = await hash(normal),
    heapHash = await hash(heap);
  const receipt = join(directory, "source-build.json");
  write(receipt, {
    schema: "vize.patina.native-build.v1",
    side,
    source,
    root: realpathSync(root),
    driver: driverInfo,
    compiler,
    cargo: text("cargo", ["--version"]),
    recipe,
    normalFlags: flags,
    profile: "source-owned [profile.release]; fat LTO, 1 codegen unit; no overrides",
    lock_sha256: await hash(join(root, "Cargo.lock")),
    manifest_sha256: await hash(join(root, "Cargo.toml")),
    cargo_config_sha256: await hash(join(root, ".cargo/config.toml")),
    private_catalogs: Object.fromEntries(
      await Promise.all(
        privateCatalogFiles.map(async (file) => [file, await hash(join(root, file))]),
      ),
    ),
    source_date_epoch: epoch,
    cargo_build_jobs: "8",
    target,
    artifacts: artifactReceipts,
    dependency_search_paths: dependencies,
    native_link_search_paths: native,
    normal: { path: normal, sha256: normalHash, bytes: statSync(normal).size },
    heap: { path: heap, sha256: heapHash, bytes: statSync(heap).size },
    resource: resource
      ? { path: resource, sha256: await hash(resource), bytes: statSync(resource).size }
      : null,
  });
  return {
    side,
    source,
    root,
    normal,
    heap,
    resource,
    normalHash,
    heapHash,
    driverHash: driverInfo.sha256,
    receipt,
  };
}

export function validateBuildPair(base: Built, head: Built) {
  const a = readJson(base.receipt),
    b = readJson(head.receipt);
  for (const field of [
    "compiler",
    "cargo",
    "lock_sha256",
    "manifest_sha256",
    "cargo_config_sha256",
    "source_date_epoch",
    "cargo_build_jobs",
  ])
    assert.equal(a[field], b[field], `different build input ${field}`);
  assert.deepEqual(a.recipe, b.recipe);
  assert.deepEqual(a.private_catalogs, b.private_catalogs, "private callback catalogs changed");
  assert.equal(a.driver.sha256, b.driver.sha256);
}
