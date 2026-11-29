/** The one private Linux release recipe; no generic dirty-checkout admission. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const PRIVATE_RELEASE_RECIPE = Object.freeze({
  schema: "vize.private-linux-release-recipe.v1",
  nativeCommand: Object.freeze([
    "node",
    "tools/support/github/build-napi-package.ts",
    "npm/native",
    "../../crates/vize_vitrine/Cargo.toml",
    "vize_vitrine",
    "x86_64-unknown-linux-gnu",
    "--cross-compile",
  ]),
  syncCommand: Object.freeze(["node", "npm/native/scripts/sync-entrypoint.mjs"]),
  cliCommand: Object.freeze(["vp", "run", "--filter", "./npm/cli", "build"]),
  profile: Object.freeze({
    name: "release",
    optLevel: 3,
    lto: "fat",
    codegenUnits: 1,
    panic: "unwind",
    incremental: false,
  }),
  profileEnvironment: Object.freeze({
    CARGO_PROFILE_RELEASE_OPT_LEVEL: "3",
    CARGO_PROFILE_RELEASE_LTO: "fat",
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "1",
    CARGO_PROFILE_RELEASE_PANIC: "unwind",
    CARGO_PROFILE_RELEASE_INCREMENTAL: "false",
    CARGO_PROFILE_RELEASE_DEBUG: "false",
    CARGO_PROFILE_RELEASE_DEBUG_ASSERTIONS: "false",
    CARGO_PROFILE_RELEASE_OVERFLOW_CHECKS: "false",
  }),
  rustToolchain: "1.100.0",
  target: "x86_64-unknown-linux-gnu",
  features: "napi,legacy",
});

export const PRIVATE_BINDINGS = ["npm/native/index.d.ts", "npm/native/index.js"] as const;
export const PRIVATE_SDK = [
  "npm/cli/content-mapper-helpers.d.cts",
  "npm/cli/content-mapper-helpers.d.mts",
  "npm/cli/content-mapper-helpers.d.ts",
  "npm/cli/generated/content-mapper-types.d.ts",
] as const;
export const PRIVATE_EMITTERS = [
  "crates/vize_canon/src/virtual_ts/scope/closures.rs",
  "crates/vize_canon/src/virtual_ts/scope/native_prop_names.rs",
  "crates/vize_canon/src/virtual_ts/scope/native_prop_names/isolation.rs",
] as const;

export type PrivateReleaseSource = {
  schema: "vize.private-release-source.v1";
  source: string;
  tree: string;
  releaseSource: string;
  version: "0.474.0";
  sourceFiles: Record<string, string>;
  sdkSources: Record<string, string>;
  emitterSources: Record<string, string>;
};
export type PrivateBinding = {
  beforeText: string;
  afterText: string;
  beforeSha256: string;
  afterSha256: string;
};
type PrivateAuthority = {
  providerKind: "private-release";
  producerDriver: string;
  privateSource: PrivateReleaseSource;
  sourceHead: string;
  source: string;
  tree: string;
  releaseSource: string;
  runId: number;
  attempt: number;
  image: { filename: string; sha256: string; bytes: number; token: string };
  members: Record<string, { path: string; sha256: string }>;
  emitterSources: Record<string, string>;
};
const hash = (value: string | Uint8Array): string =>
  createHash("sha256").update(value).digest("hex");
const sha = (value: unknown): void => assert.match(String(value), /^[a-f0-9]{64}$/u);
const revision = (value: unknown): void => assert.match(String(value), /^[a-f0-9]{40}$/u);
function exactKeys(value: any, keys: readonly string[]): void {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(
    Object.keys(value).sort(),
    [...keys].sort(),
    "unknown or missing private-release field",
  );
}
function fileHashes(value: any, roster?: readonly string[]): void {
  assert.ok(
    value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0,
  );
  if (roster) exactKeys(value, roster);
  for (const [file, digest] of Object.entries(value)) {
    assert.ok(!file.startsWith("/") && !file.includes("\\") && !file.includes("\0"));
    assert.ok(file.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
    sha(digest);
  }
}

export function validatePrivateSource(value: any): asserts value is PrivateReleaseSource {
  exactKeys(value, [
    "schema",
    "source",
    "tree",
    "releaseSource",
    "version",
    "sourceFiles",
    "sdkSources",
    "emitterSources",
  ]);
  assert.equal(value.schema, "vize.private-release-source.v1");
  for (const key of ["source", "tree", "releaseSource"]) revision(value[key]);
  assert.equal(value.version, "0.474.0");
  fileHashes(value.sourceFiles);
  fileHashes(value.sdkSources, PRIVATE_SDK);
  fileHashes(value.emitterSources, PRIVATE_EMITTERS);
  for (const file of [
    ...PRIVATE_BINDINGS,
    "Cargo.toml",
    "npm/cli/package.json",
    "npm/native/package.json",
    "tools/support/github/build-napi-package.ts",
    "tools/support/github/native-build-receipt.ts",
    "npm/native/scripts/sync-entrypoint.mjs",
  ])
    sha(value.sourceFiles[file]);
  const all = { ...value.sourceFiles };
  for (const hashes of [value.sdkSources, value.emitterSources])
    for (const [file, digest] of Object.entries(hashes)) {
      if (Object.hasOwn(all, file))
        assert.equal(all[file], digest, "conflicting frozen source hash");
      all[file] = digest;
    }
}

export function validatePrivateReleaseAuthority(value: any): asserts value is PrivateAuthority {
  exactKeys(value, [
    "schema",
    "ready",
    "repository",
    "sourceHead",
    "source",
    "tree",
    "releaseSource",
    "runId",
    "attempt",
    "artifact",
    "members",
    "packs",
    "image",
    "emitterSources",
    "buildProfile",
    "providerKind",
    "producerDriver",
    "privateSource",
  ]);
  assert.equal(value.providerKind, "private-release");
  revision(value.producerDriver);
  validatePrivateSource(value.privateSource);
  for (const key of ["source", "tree", "releaseSource"])
    assert.equal(value[key], value.privateSource[key]);
  assert.equal(
    value.sourceHead,
    value.privateSource.source,
    "private producer checks out the frozen source directly",
  );
  assert.deepEqual(value.emitterSources, value.privateSource.emitterSources);
  exactKeys(value.members, [
    "source",
    "producer",
    "archive-platform",
    "archive-native",
    "archive-cli",
    "release-build",
    "private-build",
  ]);
  exactKeys(value.packs, ["platform", "native", "cli"]);
  exactKeys(value.artifact, ["id", "name", "digest"]);
  exactKeys(value.image, ["filename", "sha256", "bytes", "token"]);
  for (const member of Object.values(value.members)) exactKeys(member, ["path", "sha256"]);
  for (const pack of Object.values(value.packs))
    exactKeys(pack, ["filename", "sha256", "integrity"]);
  for (const key of ["release-build", "private-build"]) {
    assert.ok(value.members[key], `missing private release member: ${key}`);
    const path = value.members[key].path;
    assert.ok(
      typeof path === "string" &&
        path.length > 0 &&
        !path.startsWith("/") &&
        !path.includes("\\") &&
        !path.includes("\0"),
    );
    assert.ok(
      path.split("/").every((part: string) => part !== "" && part !== "." && part !== ".."),
    );
    sha(value.members[key].sha256);
  }
}

/** Reconstruct precisely the tracked two-file patch from the embedded original/generated bytes. */
export function privateBindingPatch(bindings: Record<string, PrivateBinding>): string {
  exactKeys(bindings, PRIVATE_BINDINGS);
  const root = mkdtempSync(join(tmpdir(), "vize-private-binding-diff-"));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ATTR_NOSYSTEM: "1",
    LC_ALL: "C",
  });
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.autocrlf=false",
        "-c",
        "core.filemode=false",
        "-c",
        "diff.algorithm=myers",
        ...args,
      ],
      { cwd: root, env, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
    );
  try {
    git("-c", "init.templateDir=", "init", "--quiet", "--object-format=sha1");
    for (const file of PRIVATE_BINDINGS) {
      const binding = bindings[file]!;
      exactKeys(binding, ["beforeText", "afterText", "beforeSha256", "afterSha256"]);
      for (const key of ["beforeText", "afterText"] as const)
        assert.ok(typeof binding[key] === "string" && !binding[key].includes("\0"));
      assert.equal(hash(binding.beforeText), binding.beforeSha256);
      assert.equal(hash(binding.afterText), binding.afterSha256);
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), binding.beforeText);
      chmodSync(join(root, file), 0o644);
    }
    git("add", "--", ...PRIVATE_BINDINGS);
    for (const file of PRIVATE_BINDINGS) writeFileSync(join(root, file), bindings[file]!.afterText);
    return git(
      "diff",
      "--binary",
      "--full-index",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--unified=3",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function validatePrivateReleaseProducer(
  authority: any,
  source: any,
  producer: any,
  releaseBuild: any,
  privateBuild: any,
): void {
  validatePrivateReleaseAuthority(authority);
  exactKeys(privateBuild, [
    "schema",
    "sourceConfiguration",
    "producerDriver",
    "recipe",
    "initialWorkingDiff",
    "workingDiff",
    "toolchain",
    "bindings",
    "workingPatch",
  ]);
  assert.equal(privateBuild.schema, "vize.private-linux-release-build.v1");
  assert.deepEqual(privateBuild.sourceConfiguration, authority.privateSource);
  assert.equal(privateBuild.producerDriver, authority.producerDriver);
  assert.deepEqual(privateBuild.recipe, PRIVATE_RELEASE_RECIPE, "unreviewed release recipe");
  assert.equal(
    privateBuild.initialWorkingDiff,
    hash(""),
    "private producer must start entirely clean",
  );
  exactKeys(privateBuild.toolchain, ["rustc", "cargo", "node", "nodeSha256"]);
  assert.match(privateBuild.toolchain.rustc, /^rustc 1\.100\.0(?:\s|$)/u);
  assert.match(privateBuild.toolchain.cargo, /^cargo 1\.100\.0(?:\s|$)/u);
  assert.equal(privateBuild.toolchain.node, "v24.14.1");
  sha(privateBuild.toolchain.nodeSha256);
  const patch = privateBindingPatch(privateBuild.bindings);
  for (const file of PRIVATE_BINDINGS)
    assert.equal(
      privateBuild.bindings[file].beforeSha256,
      authority.privateSource.sourceFiles[file],
    );
  assert.equal(
    privateBuild.workingPatch,
    patch,
    "tracked changes differ from exact generated bindings",
  );
  assert.equal(privateBuild.workingDiff, hash(patch));
  assert.equal(source.workingDiff, hash(patch));
  assert.equal(source.source, authority.source);
  assert.equal(source.tree, authority.tree);
  exactKeys(releaseBuild, [
    "schema",
    "source",
    "releaseVersion",
    "rustTarget",
    "nodeFile",
    "bytes",
    "sha256",
    "nativeBuildToken",
  ]);
  assert.equal(releaseBuild.schema, "vize.nativeBuildReceipt.v1");
  assert.equal(releaseBuild.source, authority.source);
  assert.equal(releaseBuild.releaseVersion, authority.privateSource.version);
  assert.equal(releaseBuild.rustTarget, PRIVATE_RELEASE_RECIPE.target);
  assert.equal(releaseBuild.nodeFile, authority.image.filename);
  assert.equal(releaseBuild.bytes, authority.image.bytes);
  assert.equal(releaseBuild.sha256, authority.image.sha256);
  assert.equal(releaseBuild.nativeBuildToken, authority.image.token);
  assert.equal(producer.schema, "vize.native-image-build-token.v1");
  assert.equal(producer.source, authority.source);
  assert.equal(String(producer.runId), String(authority.runId));
  assert.equal(String(producer.runAttempt), String(authority.attempt));
  assert.equal(producer.platform, "linux");
  assert.equal(producer.arch, "x64");
  assert.equal(producer.node, privateBuild.toolchain.node);
  assert.equal(producer.identity.kind, "native");
  assert.equal(producer.identity.token, authority.image.token);
  assert.deepEqual(producer.binary, {
    filename: authority.image.filename,
    bytes: authority.image.bytes,
    sha256: authority.image.sha256,
  });
  exactKeys(source, ["source", "tree", "workingDiff", "producerNode"]);
  assert.equal(source.producerNode, privateBuild.toolchain.node);
}

function selectedTarMembers(archive: string, wanted: string[]): Record<string, Buffer> {
  const encoded = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `
import base64, json, pathlib, sys, tarfile
wanted, result, seen = set(json.loads(sys.argv[2])), {}, set()
with tarfile.open(sys.argv[1], 'r:gz') as tar:
    for member in tar:
        p = pathlib.PurePosixPath(member.name)
        assert not p.is_absolute() and '..' not in p.parts and '\\\\' not in member.name
        assert p.parts and p.parts[0] == 'package' and member.name not in seen
        seen.add(member.name)
        if member.isdir(): continue
        assert member.isfile(), 'regular package member required'
        if member.name in wanted:
            result[member.name] = base64.b64encode(tar.extractfile(member).read()).decode()
assert set(result) == wanted, 'missing reviewed package member'
print(json.dumps(result))
`,
        archive,
        JSON.stringify(wanted),
      ],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    ),
  );
  return Object.fromEntries(
    Object.entries(encoded).map(([file, bytes]) => [file, Buffer.from(String(bytes), "base64")]),
  );
}

export function validatePrivateReleasePackages(authority: any, stage: string): void {
  validatePrivateReleaseAuthority(authority);
  const privateBuild = JSON.parse(readFileSync(join(stage, "private-build.json"), "utf8"));
  const sdkMembers = PRIVATE_SDK.map((file) => `package/${file.slice("npm/cli/".length)}`);
  const cli = selectedTarMembers(join(stage, "packs/cli.tgz"), [
    "package/package.json",
    ...sdkMembers,
  ]);
  const manifest = JSON.parse(cli["package/package.json"]!.toString("utf8"));
  assert.equal(manifest.name, "vize");
  assert.equal(manifest.version, authority.privateSource.version);
  assert.deepEqual(manifest.typescript.contentMapper.exec, [
    "node",
    "./bin/vize",
    "content-mapper",
  ]);
  for (let index = 0; index < PRIVATE_SDK.length; index++)
    assert.equal(
      hash(cli[sdkMembers[index]!]!),
      authority.privateSource.sdkSources[PRIVATE_SDK[index]!],
      "packed SDK differs from frozen source",
    );
  const native = selectedTarMembers(join(stage, "packs/native.tgz"), [
    "package/package.json",
    "package/index.js",
    "package/index.d.ts",
  ]);
  const nativeManifest = JSON.parse(native["package/package.json"]!.toString("utf8"));
  assert.equal(nativeManifest.name, "@vizejs/native");
  assert.equal(nativeManifest.version, authority.privateSource.version);
  for (const file of PRIVATE_BINDINGS)
    assert.deepEqual(
      native[`package/${file.slice("npm/native/".length)}`],
      Buffer.from(privateBuild.bindings[file].afterText),
      "packed native binding differs from generated receipt",
    );
  const platform = selectedTarMembers(join(stage, "packs/platform.tgz"), ["package/package.json"]);
  const platformManifest = JSON.parse(platform["package/package.json"]!.toString("utf8"));
  assert.equal(platformManifest.name, "@vizejs/native-linux-x64-gnu");
  assert.equal(platformManifest.version, authority.privateSource.version);
  assert.equal(platformManifest.main, authority.image.filename);
}
