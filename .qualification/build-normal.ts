/** Validation-only raw-byte adapter for the unchanged normal ci-opt Cargo recipe. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runRawCommand } from "./raw-command.ts";
import { strictUtf8 } from "./raw-bytes.ts";
import { object, sha } from "./cache-campaign-schema.ts";

export const NORMAL_BUILD_ARGS = [
  "build",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize",
  "--message-format=json-render-diagnostics",
  "--config",
  'profile.ci-opt.inherits="release"',
  "--config",
  'profile.ci-opt.lto="thin"',
  "--config",
  "profile.ci-opt.codegen-units=16",
  "--config",
  'profile.ci-opt.package.vize.strip="symbols"',
];
const compilerKeys = [
  "RUSTC",
  "RUSTC_WRAPPER",
  "RUSTC_WORKSPACE_WRAPPER",
  "RUSTFLAGS",
  "CARGO_ENCODED_RUSTFLAGS",
  "CARGO_BUILD_TARGET",
  "CARGO_BUILD_BUILD_DIR",
  "CARGO_PROFILE_CI_OPT_LTO",
  "CARGO_PROFILE_CI_OPT_CODEGEN_UNITS",
  "CARGO_PROFILE_CI_OPT_STRIP",
  "CARGO_PROFILE_CI_OPT_DEBUG",
  "CARGO_PROFILE_CI_OPT_OPT_LEVEL",
];
function save(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
function git(root: string, args: string[]): string {
  return strictUtf8(
    execFileSync("git", ["-C", root, ...args], { maxBuffer: 16 * 1024 * 1024 }),
  ).trim();
}
function profileSource(root: string): string | null {
  const path = join(root, "Cargo.toml");
  if (!existsSync(path)) return null;
  let selected = false;
  return strictUtf8(readFileSync(path))
    .split("\n")
    .filter((line) => {
      if (line.startsWith("[")) selected = /^\[profile\.(?:release|ci-opt)(?:\.|\])/u.test(line);
      return selected;
    })
    .join("\n");
}
export function normalArtifact(
  bytes: Uint8Array,
): Record<string, unknown> & { executable: string; features: string[] } {
  const rows: unknown[] = strictUtf8(bytes)
    .split(/\r?\n/u)
    .filter((line) => line.trim().length > 0)
    .map((line): unknown => JSON.parse(line));
  const matches = rows.filter((value) => {
    object(value, "Cargo event");
    if (value.reason !== "compiler-artifact") return false;
    object(value.target, "Cargo target");
    return (
      value.target.name === "vize" &&
      Array.isArray(value.target.kind) &&
      value.target.kind.includes("bin")
    );
  });
  assert.equal(matches.length, 1);
  const artifact = matches[0];
  object(artifact, "normal CLI artifact");
  assert(typeof artifact.executable === "string");
  assert.equal(artifact.fresh, false);
  object(artifact.profile, "normal profile");
  assert.equal(artifact.profile.debug_assertions, false);
  assert.equal(artifact.profile.test, false);
  assert(
    Array.isArray(artifact.features) &&
      artifact.features.every((value) => typeof value === "string"),
  );
  const features: string[] = artifact.features.map((value) => String(value));
  assert(!features.includes("profiling"));
  return { ...artifact, executable: artifact.executable, features };
}

export async function buildNormal(options: {
  sourceRoot: string;
  targetDir: string;
  binary: string;
  receipt: string;
  role: string;
}) {
  const sourceRoot = realpathSync(options.sourceRoot),
    targetDir = resolve(options.targetDir),
    binary = resolve(options.binary),
    receiptPath = resolve(options.receipt),
    expected = join(targetDir, "ci-opt", "vize");
  assert(!existsSync(targetDir));
  assert(!existsSync(binary));
  assert(!existsSync(receiptPath));
  const sourceSha = git(sourceRoot, ["rev-parse", "HEAD"]),
    treeSha = git(sourceRoot, ["rev-parse", "HEAD^{tree}"]);
  assert.equal(git(sourceRoot, ["status", "--porcelain", "--untracked-files=no"]), "");
  mkdirSync(dirname(receiptPath), { recursive: true });
  save(`${receiptPath}.expected-native.json`, {
    sourceSha,
    treeSha,
    targetDir,
    binary: expected,
    role: options.role,
  });
  const env = { ...process.env, CARGO_TARGET_DIR: targetDir },
    startedAt = new Date().toISOString();
  let built: Awaited<ReturnType<typeof runRawCommand>>;
  try {
    built = await runRawCommand({
      command: ["cargo", ...NORMAL_BUILD_ARGS],
      cwd: sourceRoot,
      env,
      stdout: `${receiptPath}.stdout.jsonl`,
      stderr: `${receiptPath}.stderr.txt`,
      receipt: `${receiptPath}.process.json`,
      timeoutMs: 30 * 60_000,
    });
  } finally {
    // The expected fresh target is source-owned and known before JSON parsing. Keep any actual bytes even on a failed observer.
    if (existsSync(expected)) {
      const before = statSync(expected, { bigint: true }),
        bytes = readFileSync(expected),
        after = statSync(expected, { bigint: true });
      assert.equal(before.size, after.size);
      assert.equal(before.mtimeNs, after.mtimeNs);
      assert.equal(BigInt(bytes.length), before.size);
      const path = join(dirname(receiptPath), "native", options.role);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes, { flag: "wx" });
      chmodSync(path, 0o755);
      save(`${receiptPath}.observed-native.json`, {
        source: expected,
        retained: { path, bytes: bytes.length, sha256: sha(bytes) },
        interpretation: "observed bytes only; normal source/profile admission follows separately",
      });
    }
  }
  assert.equal(built.record.error, null);
  assert.equal(built.record.signal, null);
  assert.equal(built.record.status, 0);
  assert.equal(built.group.error, null);
  assert.equal(built.group.directClosed, true);
  assert.equal(built.group.finalization.residualAtClose, false);
  assert.equal(built.group.finalization.confirmed, true);
  const artifact = normalArtifact(built.stdout);
  assert.equal(resolve(artifact.executable), expected);
  object(artifact.profile, "profile artifact");
  assert.equal(git(sourceRoot, ["rev-parse", "HEAD"]), sourceSha);
  assert.equal(git(sourceRoot, ["status", "--porcelain", "--untracked-files=no"]), "");
  if (expected !== binary) {
    mkdirSync(dirname(binary), { recursive: true });
    writeFileSync(binary, readFileSync(expected), { flag: "wx" });
    chmodSync(binary, statSync(expected).mode & 0o777);
  }
  const versions = async (label: string, command: string[]): Promise<string> => {
    const result = await runRawCommand({
      command,
      cwd: sourceRoot,
      env,
      stdout: `${receiptPath}.${label}.stdout`,
      stderr: `${receiptPath}.${label}.stderr`,
      receipt: `${receiptPath}.${label}.process.json`,
      timeoutMs: 10_000,
    });
    assert.equal(result.record.error, null);
    assert.equal(result.record.signal, null);
    assert.equal(result.record.status, 0);
    assert.equal(result.group.error, null);
    assert.equal(result.group.directClosed, true);
    assert.equal(result.group.finalization.residualAtClose, false);
    assert.equal(result.group.finalization.confirmed, true);
    return strictUtf8(result.stdout).trim();
  };
  const receipt = {
    schemaVersion: 1,
    role: options.role,
    sourceSha,
    treeSha,
    manifests: Object.fromEntries(
      ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ".cargo/config"].map((name) => [
        name,
        existsSync(join(sourceRoot, name)) ? sha(readFileSync(join(sourceRoot, name))) : null,
      ]),
    ),
    sourceRoot,
    targetDir,
    targetStartedEmpty: true,
    binary,
    binarySha256: sha(readFileSync(binary)),
    binaryBytes: statSync(binary).size,
    cargoArtifact: {
      executable: expected,
      fresh: artifact.fresh,
      packageId: artifact.package_id ?? null,
      features: artifact.features,
    },
    compilerEnvironment: Object.fromEntries(
      compilerKeys.map((key) => [key, process.env[key] ?? null]),
    ),
    allocation: false,
    profile: { name: "ci-opt", source: profileSource(sourceRoot), artifact: artifact.profile },
    cargo: {
      executable: "cargo",
      args: [...NORMAL_BUILD_ARGS],
      version: await versions("cargo-version", ["cargo", "--version"]),
    },
    rustc: await versions("rustc-version", [process.env.RUSTC ?? "rustc", "-Vv"]),
    startedAt,
    finishedAt: new Date().toISOString(),
    rawProcess: { path: `${receiptPath}.process.json`, streams: built.streams },
  };
  save(receiptPath, receipt);
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      "source-root": { type: "string" },
      "target-dir": { type: "string" },
      binary: { type: "string" },
      role: { type: "string" },
      receipt: { type: "string" },
    },
  });
  assert(
    values["source-root"] && values["target-dir"] && values.binary && values.role && values.receipt,
  );
  await buildNormal({
    sourceRoot: values["source-root"],
    targetDir: values["target-dir"],
    binary: values.binary,
    role: values.role,
    receipt: values.receipt,
  });
}
