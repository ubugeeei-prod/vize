/** Correctness-only role isolation and actual Cargo/CLI custody; never invokes Cargo or the CLI. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export type Role = "base" | "head";
export type RoleTargets = { parent: string; base: string; head: string };
export type Attempt = {
  role: Role;
  revision: string;
  source: string;
  target: string;
  built: string;
  local: string;
  retained: string;
  bytes: number;
  sha256: string;
};
export type CargoCustody = Attempt & {
  fresh: false;
  actualFeatures: string[];
  expectedFeatures: string[];
  manifestSha256: string;
  sourceMainSha256: string;
  cargoJsonSha256: string;
  messages: number;
  compilerArtifact: Record<string, unknown>;
  buildFinished: Record<string, unknown>;
  verified: true;
};
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
function exactDirectory(directory: string): void {
  const info = fs.lstatSync(directory);
  assert(info.isDirectory() && !info.isSymbolicLink());
  assert.equal(fs.realpathSync(directory), directory);
}
export function createRoleTargets(parent: string): RoleTargets {
  const physicalParent = fs.realpathSync(path.dirname(path.resolve(parent)));
  const resolved = path.join(physicalParent, path.basename(parent));
  assert(!fs.existsSync(resolved), "new independent role target parent");
  fs.mkdirSync(resolved, { mode: 0o700 });
  const result = {
    parent: resolved,
    base: path.join(resolved, "base"),
    head: path.join(resolved, "head"),
  };
  for (const role of ["base", "head"] as const) fs.mkdirSync(result[role], { mode: 0o700 });
  assert.notEqual(result.base, result.head);
  assertEmptyRoleTarget(result, "base");
  assertEmptyRoleTarget(result, "head");
  return result;
}
export function assertEmptyRoleTarget(targets: RoleTargets, role: Role): void {
  exactDirectory(targets.parent);
  exactDirectory(targets[role]);
  assert.equal(path.dirname(targets[role]), targets.parent);
  assert.equal(path.basename(targets[role]), role);
  assert.notEqual(targets.base, targets.head);
  assert.deepEqual(
    fs.readdirSync(targets[role]),
    [],
    `${role} target is independently still empty before build`,
  );
}
function regular(file: string): Buffer {
  const named = fs.lstatSync(file);
  assert(named.isFile() && !named.isSymbolicLink(), `regular owned binary ${file}`);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = fs.fstatSync(fd);
    assert.equal(before.dev, named.dev);
    assert.equal(before.ino, named.ino);
    const bytes = fs.readFileSync(fd),
      after = fs.fstatSync(fd);
    for (const key of ["dev", "ino", "size", "mtimeMs", "ctimeMs"] as const)
      assert.equal(after[key], before[key]);
    assert.equal(bytes.length, before.size);
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}
/** Retain attempted executable bytes BEFORE interpreting any optional Cargo metadata. */
export function retainAttemptedCli(options: {
  role: Role;
  revision: string;
  source: string;
  target: string;
  evidence: string;
}): Attempt {
  const source = fs.realpathSync(options.source),
    target = fs.realpathSync(options.target);
  exactDirectory(target);
  assert.equal(target, path.resolve(options.target));
  const built = path.join(target, "ci/vize");
  exactDirectory(path.dirname(built));
  assert.equal(fs.realpathSync(built), built);
  const bytes = regular(built);
  const local = path.join(source, "target/ci/vize"),
    retained = path.join(options.evidence, "binaries", `${options.role}-vize`);
  for (const file of [retained, local]) {
    assert(!fs.existsSync(file), "new byte-exact retained CLI copy");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes, { flag: "wx", mode: 0o555 });
    fs.chmodSync(file, 0o555);
    assert.equal(hash(regular(file)), hash(bytes));
  }
  const result: Attempt = {
    role: options.role,
    revision: options.revision,
    source,
    target,
    built,
    local,
    retained,
    bytes: bytes.length,
    sha256: hash(bytes),
  };
  fs.writeFileSync(
    path.join(options.evidence, "binaries", `${options.role}-attempted-cli.json`),
    `${JSON.stringify({ ...result, verified: false, authority: "actual attempted ELF retained before Cargo metadata validation" }, null, 2)}\n`,
    { flag: "wx" },
  );
  assertRetainedCli(result);
  return result;
}
export function assertRetainedCli(attempt: Attempt, requireTarget = true): void {
  for (const file of [attempt.local, attempt.retained, ...(requireTarget ? [attempt.built] : [])]) {
    const bytes = regular(file);
    assert.equal(bytes.length, attempt.bytes);
    assert.equal(hash(bytes), attempt.sha256, "target/local/artifact actual CLI bytes must match");
  }
}
export function defaultFeatures(manifest: string): string[] {
  const sections = manifest.match(/^\[features\]\s*\n([\s\S]*?)(?=^\[|$(?![\s\S]))/mu);
  assert(sections?.[1], "owning Cargo features section");
  const matches = [...sections[1].matchAll(/^default\s*=\s*(\[[^\n]*\])\s*$/gmu)];
  assert.equal(matches.length, 1, "one literal owning default feature list");
  const parsed: unknown = JSON.parse(matches[0]![1]!);
  assert(strings(parsed));
  assert.equal(new Set(parsed).size, parsed.length);
  for (const feature of parsed)
    assert(sections[1].includes(`${feature} =`), `owning feature definition ${feature}`);
  return ["default", ...parsed].sort();
}
export function attestNormalCli(attempt: Attempt, stdoutPath: string): CargoCustody {
  const raw = regular(stdoutPath),
    manifestPath = path.join(attempt.source, "crates/vize/Cargo.toml"),
    sourceMain = path.join(attempt.source, "crates/vize/src/main.rs");
  const manifest = regular(manifestPath),
    expectedFeatures = defaultFeatures(manifest.toString("utf8"));
  const rows: Record<string, unknown>[] = [];
  for (const line of new TextDecoder("utf-8", { fatal: true }).decode(raw).trimEnd().split("\n")) {
    const value: unknown = JSON.parse(line);
    assert(object(value) && typeof value.reason === "string", "every complete Cargo JSON message");
    rows.push(value);
  }
  const bins = rows.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      object(row.target) &&
      row.target.name === "vize" &&
      strings(row.target.kind) &&
      row.target.kind.includes("bin"),
  );
  assert.equal(bins.length, 1, "one actual normal CLI compiler-artifact");
  const artifact = bins[0]!;
  assert.equal(
    artifact.fresh,
    false,
    "independent role CLI must be compiled, never a reused fresh artifact",
  );
  assert(object(artifact.target));
  assert.deepEqual(artifact.target.kind, ["bin"]);
  assert.equal(
    artifact.target.src_path,
    sourceMain,
    "actual Cargo target must belong to this role source",
  );
  assert.equal(fs.realpathSync(sourceMain), sourceMain);
  assert.equal(
    artifact.manifest_path,
    manifestPath,
    "actual Cargo package manifest belongs to role",
  );
  assert.equal(artifact.executable, attempt.built, "actual executable stays in unique role target");
  assert(strings(artifact.filenames) && artifact.filenames.includes(attempt.built));
  assert(strings(artifact.features));
  assert.equal(new Set(artifact.features).size, artifact.features.length);
  assert.deepEqual(
    [...artifact.features].sort(),
    expectedFeatures,
    "actual Cargo default features derive from owning manifest",
  );
  assert(
    object(artifact.profile) && artifact.profile.test === false,
    "normal CLI, never test artifact",
  );
  const finished = rows.filter((row) => row.reason === "build-finished");
  assert.equal(finished.length, 1);
  assert.equal(finished[0]!.success, true);
  exactDirectory(attempt.target);
  assertRetainedCli(attempt);
  return {
    ...attempt,
    fresh: false,
    actualFeatures: artifact.features,
    expectedFeatures,
    manifestSha256: hash(manifest),
    sourceMainSha256: hash(regular(sourceMain)),
    cargoJsonSha256: hash(raw),
    messages: rows.length,
    compilerArtifact: artifact,
    buildFinished: finished[0]!,
    verified: true,
  };
}
export function removeCompletedBaseTarget(targets: RoleTargets, receipt: CargoCustody): void {
  assert.equal(receipt.verified, true);
  assert.equal(receipt.fresh, false);
  assert.equal(receipt.role, "base");
  assert.equal(receipt.target, targets.base);
  exactDirectory(targets.parent);
  exactDirectory(targets.base);
  assertRetainedCli(receipt);
  assertEmptyRoleTarget(targets, "head");
  fs.rmSync(targets.base, { recursive: true, force: false });
  assertRetainedCli(receipt, false);
  assertEmptyRoleTarget(targets, "head");
}
export function attestTestLauncher(
  target: string,
  stderrPath: string,
): { executable: string; bytes: number; sha256: string; target: string; stderrSha256: string } {
  exactDirectory(target);
  const raw = regular(stderrPath),
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  const matches = [
    ...text.matchAll(/\bRunning(?:\u001b\[[0-9;]*m)* unittests [^\r\n]* \(([^)\r\n]+)\)/gu),
  ];
  assert.equal(matches.length, 1, "one actual Cargo library test launcher");
  const executable = matches[0]![1]!;
  const local = path.relative(target, executable);
  assert(
    path.isAbsolute(executable) &&
      local &&
      !path.isAbsolute(local) &&
      local !== ".." &&
      !local.startsWith(`..${path.sep}`),
    "actual test launcher belongs to this role target",
  );
  assert.equal(fs.realpathSync(executable), executable);
  const bytes = regular(executable);
  return { executable, bytes: bytes.length, sha256: hash(bytes), target, stderrSha256: hash(raw) };
}
