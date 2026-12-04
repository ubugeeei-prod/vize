import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  asArray,
  asRecord,
  asString,
  asStringArray,
  parseJson,
} from "../../tools/support/json-value.ts";
import {
  assertSameSource,
  decode,
  guardedOutput,
  hash,
  gitBlob,
  observeSource,
  type SourceObservation,
  type SourceOptions,
} from "./source-identity.ts";

export type BuildOptions = Omit<SourceOptions, "label"> & {
  role: "base" | "head";
  targetDir: string;
};
type Artifact = {
  packageId: string;
  manifest: string;
  name: string;
  kind: string[];
  source: string;
  features: string[];
  profile: Record<string, unknown>;
  filenames: string[];
  executable: string | null;
  fresh: boolean;
};
type ObservedElf = {
  state: string;
  original: string;
  path?: string;
  sha256?: string;
  bytes?: number;
  mode?: number;
  physical?: ReturnType<typeof physical>;
  error?: string;
  retentionError?: string;
};
export type BuildRole = {
  role: "base" | "head";
  revision: string;
  tree: string;
  source: SourceObservation;
  elf: { path: string; sha256: string; bytes: number; mode: number };
  toolchain: { cargo: string; rustc: string };
  artifacts: Artifact[];
  cliVersion: string;
};
const buildArgv = [
  "cargo",
  "build",
  "--locked",
  "--release",
  "-p",
  "vize",
  "--message-format=json-render-diagnostics",
];
const explain = (error: unknown) =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);
const physical = (stat: fs.BigIntStats) => ({
  dev: String(stat.dev),
  ino: String(stat.ino),
  mode: String(stat.mode),
  size: String(stat.size),
  mtimeNs: String(stat.mtimeNs),
  ctimeNs: String(stat.ctimeNs),
});

/** Closed Cargo stream: malformed/unknown rows and missing/early finish markers refuse. */
export function cargoArtifacts(raw: Buffer): Artifact[] {
  const rows = decode(raw)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => asRecord(parseJson(line)));
  assert(rows.length > 0, "actual Cargo JSON is required");
  const artifacts: Artifact[] = [];
  let finished = false;
  for (const [index, row] of rows.entries()) {
    const reason = asString(row.reason);
    assert(!finished, "no Cargo message may follow the terminal build-finished marker");
    if (reason === "build-finished") {
      assert.equal(row.success, true);
      assert.equal(index, rows.length - 1);
      finished = true;
      continue;
    }
    if (reason === "compiler-message") {
      asString(row.package_id);
      const target = asRecord(row.target),
        message = asRecord(row.message);
      asString(target.name);
      asString(target.src_path);
      asStringArray(target.kind);
      asString(message.message);
      asString(message.level);
      asArray(message.spans);
      asArray(message.children);
      assert(message.rendered === null || typeof message.rendered === "string");
      continue;
    }
    if (reason === "build-script-executed") {
      asString(row.package_id);
      asString(row.out_dir);
      asStringArray(row.linked_libs);
      asStringArray(row.linked_paths);
      asStringArray(row.cfgs);
      for (const item of asArray(row.env)) {
        const pair = asStringArray(item);
        assert.equal(pair.length, 2);
      }
      continue;
    }
    assert.equal(reason, "compiler-artifact", "unreviewed Cargo reason");
    const target = asRecord(row.target),
      profile = asRecord(row.profile);
    assert.equal(typeof row.fresh, "boolean");
    assert.equal(row.fresh, false, "independent empty targets must compile every Cargo artifact");
    assert.equal(typeof profile.test, "boolean");
    assert.equal(profile.test, false, "a test artifact cannot qualify shipping code");
    asString(profile.opt_level);
    assert.equal(typeof profile.debug_assertions, "boolean");
    assert.equal(typeof profile.overflow_checks, "boolean");
    const features = asStringArray(row.features);
    assert.equal(new Set(features).size, features.length);
    assert(!features.some((feature) => feature === "profiling"));
    assert(row.executable === null || typeof row.executable === "string");
    const kind = asStringArray(target.kind);
    assert(
      kind.length > 0 &&
        kind.every((value) =>
          [
            "lib",
            "rlib",
            "dylib",
            "staticlib",
            "cdylib",
            "proc-macro",
            "bin",
            "custom-build",
          ].includes(value),
        ),
    );
    artifacts.push({
      packageId: asString(row.package_id),
      manifest: asString(row.manifest_path),
      name: asString(target.name),
      kind,
      source: asString(target.src_path),
      features: [...features].sort(),
      profile,
      filenames: asStringArray(row.filenames),
      executable: row.executable,
      fresh: row.fresh,
    });
  }
  assert(finished, "a successful final build-finished is mandatory");
  return artifacts;
}

/** Observe the closed expected path even when Cargo/admission fails; this grants no admission. */
function preserveElf(original: string, output: string): ObservedElf {
  const result: ObservedElf = { state: "missing", original };
  try {
    const before = fs.lstatSync(original, { bigint: true, throwIfNoEntry: false });
    if (!before) return result;
    assert(before.isFile() && !before.isSymbolicLink(), "ELF output must be a regular file");
    assert.equal(fs.realpathSync(original), path.resolve(original));
    const input = fs.openSync(original, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    let destination: number | undefined;
    const digest = createHash("sha256"),
      buffer = Buffer.alloc(1024 * 1024);
    let bytes = 0;
    try {
      destination = fs.openSync(output, "wx", Number(before.mode) & 0o777);
      result.path = output;
      assert.deepEqual(physical(fs.fstatSync(input, { bigint: true })), physical(before));
      for (;;) {
        const count = fs.readSync(input, buffer, 0, buffer.length, null);
        if (count === 0) break;
        const chunk = buffer.subarray(0, count);
        fs.writeFileSync(destination, chunk);
        digest.update(chunk);
        bytes += count;
      }
      assert.deepEqual(physical(fs.fstatSync(input, { bigint: true })), physical(before));
      assert.deepEqual(physical(fs.lstatSync(original, { bigint: true })), physical(before));
      assert.equal(fs.fstatSync(destination, { bigint: true }).size, BigInt(bytes));
      fs.fchmodSync(destination, Number(before.mode) & 0o777);
      result.path = output;
      result.bytes = bytes;
      result.mode = Number(before.mode) & 0o777;
      result.physical = physical(before);
      result.sha256 = digest.digest("hex");
      assert.equal(BigInt(bytes), before.size);
      result.state = "observed-regular";
    } finally {
      if (destination !== undefined) fs.closeSync(destination);
      fs.closeSync(input);
    }
  } catch (error) {
    result.state = "observation-failed";
    result.error = explain(error);
    if (result.path) {
      try {
        const saved = fs.lstatSync(result.path);
        assert(saved.isFile() && !saved.isSymbolicLink());
        result.bytes = saved.size;
        result.mode = saved.mode & 0o777;
        result.sha256 = hash(fs.readFileSync(result.path));
      } catch (error) {
        result.retentionError = explain(error);
      }
    }
  }
  return result;
}

function validateEnvironment(env: NodeJS.ProcessEnv) {
  assert.equal(env.HOME, process.env.HOME, "HOME must be preserved");
  assert.equal(env.RUSTUP_TOOLCHAIN, "1.100.0");
  assert.equal(env.CARGO_BUILD_JOBS, "8");
  assert.equal(env.CARGO_INCREMENTAL, "0");
  for (const key of [
    "RUSTC",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "RUSTC_BOOTSTRAP",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_RUSTC",
    "CARGO_BUILD_RUSTC_WRAPPER",
    "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
  ])
    assert(!env[key], `unreviewed compiler override ${key}`);
  assert(!Object.keys(env).some((key) => key.startsWith("CARGO_PROFILE_")));
  for (const [, value] of Object.entries(env).filter(
    ([key]) => key === "RUSTFLAGS" || key.endsWith("_RUSTFLAGS"),
  )) {
    assert(value !== undefined);
    const tokens = value.split(/[\s\u001f]+/u).filter(Boolean);
    for (let index = 0; index < tokens.length; index++) {
      let token = tokens[index]!;
      if (token === "-C") token += tokens[++index] ?? "";
      assert(
        token.startsWith("-Clink-arg="),
        "only declared linker flags may supplement release profile",
      );
    }
  }
}

function validateArtifacts(artifacts: Artifact[], source: SourceObservation, target: string) {
  const manifestBytes = fs.readFileSync(source.manifest);
  assert.equal(hash(manifestBytes), source.manifestSha256);
  const entries = new Map(
    decode(manifestBytes)
      .trimEnd()
      .split("\n")
      .map((line) => {
        const row = asRecord(parseJson(line));
        return [asString(row.path), row];
      }),
  );
  for (const artifact of artifacts) {
    for (const filename of artifact.filenames) {
      assert(path.relative(target, filename).startsWith(`release${path.sep}`));
      assert.equal(fs.realpathSync(filename), path.resolve(filename));
      assert(fs.lstatSync(filename).isFile());
    }
    if (!artifact.manifest.startsWith(source.sourceRoot + path.sep)) continue;
    for (const filename of [artifact.manifest, artifact.source]) {
      assert.equal(fs.realpathSync(filename), path.resolve(filename));
      const row = entries.get(path.relative(source.sourceRoot, filename).split(path.sep).join("/"));
      assert(
        row && row.kind === "regular-file",
        "a local compiler source needs observed regular tracked bytes",
      );
      assert.equal(gitBlob(fs.readFileSync(filename)), row.gitBlob);
    }
  }
  assertShippingRows(artifacts, source.sourceRoot, target);
}

/** Pure metadata control only; filesystem/source/ELF admission is separately mandatory. */
export function assertShippingRows(
  artifacts: Artifact[],
  sourceRoot: string,
  target: string,
): void {
  const required = [
    { name: "vize", kind: "bin", file: "main.rs", features: ["default", "glyph", "maestro"] },
    {
      name: "vize_maestro",
      kind: "lib",
      file: "lib.rs",
      features: ["default", "glyph", "native", "retained-program"],
    },
  ];
  for (const expected of required) {
    const selected = artifacts.filter(
      (artifact) =>
        artifact.name === expected.name &&
        artifact.kind.length === 1 &&
        artifact.kind[0] === expected.kind,
    );
    assert.equal(selected.length, 1, `one actual ${expected.name} ${expected.kind} artifact`);
    const artifact = selected[0]!;
    assert.equal(artifact.fresh, false);
    assert.equal(artifact.profile.test, false);
    assert.equal(artifact.manifest, path.join(sourceRoot, "crates", expected.name, "Cargo.toml"));
    assert.equal(
      artifact.source,
      path.join(sourceRoot, "crates", expected.name, "src", expected.file),
    );
    assert.deepEqual(artifact.features, expected.features);
    assert.equal(artifact.profile.opt_level, "3");
    assert.equal(artifact.profile.debuginfo, 0);
    assert.equal(artifact.profile.debug_assertions, false);
    assert.equal(artifact.profile.overflow_checks, false);
    if (expected.kind === "bin") {
      assert.equal(artifact.executable, path.join(target, "release", "vize"));
      assert(artifact.filenames.includes(artifact.executable));
    }
  }
}

export async function buildRole(options: BuildOptions): Promise<BuildRole> {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.0");
  assert(options.role === "base" || options.role === "head");
  validateEnvironment(options.env);
  const target = path.resolve(options.targetDir);
  assert(
    !fs.lstatSync(target, { throwIfNoEntry: false }),
    "each role requires a previously nonexistent target",
  );
  assert.equal(fs.realpathSync(path.dirname(target)), path.dirname(target));
  assert(!target.startsWith(path.resolve(options.sourceRoot) + path.sep));
  const evidence = path.resolve(options.evidence);
  assert(evidence !== target && !evidence.startsWith(target + path.sep));
  assert(!target.startsWith(evidence + path.sep), "Cargo targets are outside archived evidence");
  fs.mkdirSync(options.evidence, { recursive: true });
  const source = await observeSource({ ...options, label: `${options.role}-before` });
  const env = { ...options.env, CARGO_TARGET_DIR: target };
  const command = (label: string, argv: string[]) =>
    guardedOutput({ ...options, env, label, argv });
  let result: BuildRole | undefined, primary: unknown, secondary: unknown;
  let elf: ObservedElf | undefined;
  let artifacts: Artifact[] | undefined;
  try {
    const toolchain = {
      cargo: decode(await command(`${options.role}-cargo-version`, ["cargo", "--version"])).trim(),
      rustc: decode(
        await command(`${options.role}-rustc-version`, ["rustc", "--version", "--verbose"]),
      ).trim(),
    };
    assert.match(toolchain.cargo, /^cargo 1\.100\.0\s/u);
    assert.match(toolchain.rustc, /^rustc 1\.100\.0\s/u);
    assert(toolchain.rustc.includes("host: x86_64-unknown-linux-gnu"));
    let raw: Buffer;
    try {
      raw = await command(`${options.role}-cargo-build`, buildArgv);
    } finally {
      elf = preserveElf(
        path.join(target, "release", "vize"),
        path.join(options.evidence, `${options.role}.elf`),
      );
      fs.writeFileSync(
        path.join(options.evidence, `${options.role}-elf-observation.json`),
        JSON.stringify(elf, null, 2) + "\n",
        { flag: "wx" },
      );
    }
    artifacts = cargoArtifacts(raw);
    validateArtifacts(artifacts, source, target);
    assert(elf.state === "observed-regular" && elf.path && elf.sha256 && elf.bytes && elf.mode);
    assert.equal(hash(fs.readFileSync(path.join(target, "release", "vize"))), elf.sha256);
    assert.equal(hash(fs.readFileSync(elf.path)), elf.sha256);
    assert((elf.mode & 0o111) !== 0);
    const cliVersion = decode(
      await command(`${options.role}-version`, [elf.path, "--version"]),
    ).trim();
    const manifest = decode(fs.readFileSync(path.join(options.sourceRoot, "Cargo.toml")));
    const version = /\[workspace\.package\][\s\S]*?^version = "([^"]+)"/mu.exec(manifest)?.[1];
    assert(version);
    assert.equal(cliVersion, `vize ${version}-dev`);
    result = {
      role: options.role,
      revision: source.revision,
      tree: source.tree,
      source,
      elf: { path: elf.path, sha256: elf.sha256, bytes: elf.bytes, mode: elf.mode },
      toolchain,
      artifacts,
      cliVersion,
    };
  } catch (error) {
    primary = error;
  }
  try {
    const after = await observeSource({ ...options, label: `${options.role}-after` });
    assertSameSource(source, after);
  } catch (error) {
    if (primary === undefined) primary = error;
    else secondary = error;
  }
  fs.writeFileSync(
    path.join(options.evidence, `${options.role}-build.json`),
    JSON.stringify(
      {
        state: primary === undefined && result ? "admitted" : "refused",
        result,
        elf,
        artifacts,
        buildArgv,
        target,
        source,
        buildEnvironment: Object.fromEntries(
          Object.entries(env).filter(
            ([key]) =>
              /^(?:CARGO|RUST|HOME$|GOMAXPROCS$|PATH$)/u.test(key) &&
              !/(?:TOKEN|PASSWORD|SECRET|CREDENTIAL|AUTH)/u.test(key),
          ),
        ),
        error: primary === undefined ? null : explain(primary),
        poststateError: secondary === undefined ? null : explain(secondary),
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  if (primary !== undefined) throw primary;
  assert(result);
  return result;
}
