/** Raw process/image custody precedes parsing or refusal; no native module is loaded here. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
} from "node:fs";
import path from "node:path";
import type { PreparedReleaseCapture } from "./release-build-capture.mts";
import {
  releaseSave,
  releaseSource,
  releaseProvider,
  releaseFileIdentity,
  releaseCompilerEnvironment,
  retainReleaseFile,
  releaseDigest,
  type RetainedFile,
} from "./release-build-source.mts";

export const releaseReportingSuffix = ["--", "--message-format=json-render-diagnostics"] as const;
const target = "x86_64-unknown-linux-gnu";
const nodeName = "vize-vitrine.linux-x64-gnu.node";
function retainedStream(file: string) {
  const fd = openSync(file, "r"),
    hash = createHash("sha256"),
    buffer = Buffer.alloc(64 * 1024);
  let bytes = 0;
  try {
    for (;;) {
      const count = readSync(fd, buffer);
      if (count === 0) break;
      bytes += count;
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    closeSync(fd);
  }
  return { path: file, bytes, sha256: hash.digest("hex") };
}
function expectedOwnerArgs(outputDir: string) {
  return [
    "exec",
    "napi",
    "build",
    "--platform",
    "--release",
    "--manifest-path",
    "../../crates/vize_vitrine/Cargo.toml",
    "-p",
    "vize_vitrine",
    "--features",
    "napi,legacy",
    "--output-dir",
    outputDir,
    "--no-js",
  ];
}
function cargoArtifact(bytes: Buffer) {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const records = text
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("{"))
    .map((line): unknown => JSON.parse(line));
  const objects = records.filter(
    (row): row is Record<string, unknown> =>
      row !== null && typeof row === "object" && !Array.isArray(row),
  );
  assert.equal(objects.length, records.length, "Cargo records must be objects");
  const completed = objects.filter((row) => row.reason === "build-finished");
  assert.equal(completed.length, 1);
  assert.equal(completed[0]!.success, true);
  const artifacts = objects.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      row.target &&
      typeof row.target === "object" &&
      "name" in row.target &&
      row.target.name === "vize_vitrine",
  );
  assert.equal(artifacts.length, 1);
  const artifact = artifacts[0]!;
  assert.equal(artifact.fresh, false);
  assert.deepEqual(artifact.features, ["default", "glyph", "legacy", "napi"]);
  assert(artifact.profile && typeof artifact.profile === "object");
  const profile = artifact.profile as Record<string, unknown>;
  assert.equal(profile.opt_level, "3");
  assert.equal(profile.test, false);
  assert.equal(profile.debuginfo, 0);
  assert.equal(profile.debug_assertions, false);
  assert.equal(profile.overflow_checks, false);
  assert(
    artifact.target &&
      typeof artifact.target === "object" &&
      "kind" in artifact.target &&
      "crate_types" in artifact.target,
  );
  assert.deepEqual(artifact.target.kind, ["cdylib", "rlib"]);
  assert.deepEqual(artifact.target.crate_types, ["cdylib", "rlib"]);
  assert(
    Array.isArray(artifact.filenames) &&
      artifact.filenames.every((file) => typeof file === "string"),
  );
  return artifact;
}
function imagesBeforeDecode(capture: PreparedReleaseCapture, outputDir: string) {
  const generated = existsSync(outputDir)
    ? readdirSync(outputDir)
        .filter((name) => name.endsWith(".node"))
        .sort()
    : [];
  const candidates = [
    {
      source: path.join(capture.request.targetDir, target, "release/libvize_vitrine.so"),
      name: "cargo/libvize_vitrine.so",
    },
    ...generated.map((name) => ({ source: path.join(outputDir, name), name: `package/${name}` })),
  ];
  const images: RetainedFile[] = [];
  const errors: { source: string; retained: string; error: string }[] = [];
  for (const candidate of candidates)
    if (existsSync(candidate.source)) {
      const retained = path.join(capture.request.directory, "attempted-native", candidate.name);
      try {
        images.push(retainReleaseFile(candidate.source, retained));
      } catch (error) {
        errors.push({ source: candidate.source, retained, error: String(error) });
      }
    }
  releaseSave(path.join(capture.request.directory, "attempted-native.json"), {
    candidates,
    images,
    errors,
    interpretation: "observed attempted bytes before Cargo decoding; no build admission",
  });
  return { images, errors };
}
export type ReleaseBuildRunner = (
  command: string,
  args: readonly string[],
  options: SpawnSyncOptions,
) => SpawnSyncReturns<Buffer>;
export function runCapturedReleaseBuild(
  capture: PreparedReleaseCapture,
  outputDir: string,
  ownerArgs: readonly string[],
  environment: NodeJS.ProcessEnv,
  run: ReleaseBuildRunner = spawnSync,
) {
  assert.deepEqual(ownerArgs, expectedOwnerArgs(outputDir));
  assert.equal(
    environment,
    capture.environment,
    "the exact normal owner environment object is forwarded",
  );
  const args = [...ownerArgs, ...releaseReportingSuffix];
  const directory = capture.request.directory;
  const stdoutPath = path.join(directory, "cargo.stdout.bin"),
    stderrPath = path.join(directory, "cargo.stderr.bin");
  mkdirSync(directory, { recursive: true });
  const stdout = openSync(stdoutPath, "wx", 0o600),
    stderr = openSync(stderrPath, "wx", 0o600);
  let result: SpawnSyncReturns<Buffer> | undefined;
  let thrown: unknown;
  const errors: unknown[] = [];
  try {
    result = run("pnpm", args, {
      cwd: capture.nativeDir,
      env: environment,
      stdio: ["inherit", stdout, stderr],
    });
  } catch (error) {
    thrown = error;
  } finally {
    // Direct status is durable before stream decoding, image validation or refusal.
    try {
      releaseSave(path.join(directory, "process.json"), {
        ownerCommand: ["pnpm", ...ownerArgs],
        actualCommand: ["pnpm", ...args],
        reportingOnlyExtension: releaseReportingSuffix,
        rationale:
          "standard NAPI Option.Rest forwards only the machine-readable reporting option; no compiler option/feature/profile change",
        cwd: capture.nativeDir,
        environmentBefore: capture.compilerEnvironment,
        environmentAfter: releaseCompilerEnvironment(environment),
        status: result?.status ?? null,
        signal: result?.signal ?? null,
        error: result?.error?.message ?? null,
        thrown: thrown instanceof Error ? thrown.stack : thrown == null ? null : String(thrown),
        stdout: stdoutPath,
        stderr: stderrPath,
      });
    } catch (error) {
      errors.push(error);
    }
    for (const fd of [stdout, stderr]) {
      try {
        fsyncSync(fd);
      } catch (error) {
        errors.push(error);
      } finally {
        try {
          closeSync(fd);
        } catch (error) {
          errors.push(error);
        }
      }
    }
  }
  // Attempt both images even when outcome persistence failed. No JSON decoding,
  // validation or success decision may precede this copy attempt.
  let images: RetainedFile[] = [];
  try {
    const attempted = imagesBeforeDecode(capture, outputDir);
    images = attempted.images;
    errors.push(...attempted.errors);
  } catch (error) {
    errors.push(error);
  }
  let after: ReturnType<typeof releaseSource> | undefined;
  let provider: ReturnType<typeof releaseProvider> | undefined;
  // Failed builds still retain the exact after-source and provider bytes. Their
  // validation failure is recorded independently of the original child status.
  try {
    after = releaseSource(capture.nativeDir, path.join(directory, "after-cargo"));
  } catch (error) {
    errors.push(error);
  }
  try {
    provider = releaseProvider(capture.nativeDir, path.join(directory, "after-provider"));
  } catch (error) {
    errors.push(error);
  }
  const streams = { stdout: retainedStream(stdoutPath), stderr: retainedStream(stderrPath) };
  releaseSave(path.join(directory, "streams.json"), streams);
  if (errors.length > 0) {
    releaseSave(path.join(directory, "capture-errors.json"), {
      errors: errors.map(String),
      originalStatus: result?.status ?? null,
    });
    throw new AggregateError(
      errors,
      "release capture failed after raw outcome and attempted native copy retention",
    );
  }
  if (thrown !== undefined) throw thrown;
  assert(result);
  if (result.status !== 0) return result;
  try {
    assert.equal(result.signal, null);
    assert.equal(result.error, undefined);
    assert(
      streams.stdout.bytes <= 64 * 1024 * 1024,
      "Cargo JSON decode retains the owner's original 64 MiB bound; raw bytes remain retained",
    );
    const raw = readFileSync(stdoutPath);
    assert.equal(releaseDigest(raw), streams.stdout.sha256);
    assert(after && provider);
    assert.deepEqual(releaseCompilerEnvironment(environment), capture.compilerEnvironment);
    assert.equal(images.length, 2, "both actual Cargo and platform images must have been retained");
    assert.equal(images[1]!.source, path.join(outputDir, nodeName));
    assert.equal(images[0]!.sha256, images[1]!.sha256);
    const token = environment.VIZE_NATIVE_BUILD_TOKEN!;
    for (const image of images) {
      const bytes = readFileSync(image.retained);
      assert.deepEqual(bytes.subarray(0, 4), Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
      assert.notEqual(
        bytes.indexOf(Buffer.from(token)),
        -1,
        "actual image must embed this normal build's token",
      );
    }
    const artifact = cargoArtifact(raw);
    assert(
      (artifact.filenames as string[]).includes(images[0]!.source),
      "genuine Cargo event must identify the source-owned image already copied",
    );
    assert.equal(
      artifact.manifest_path,
      path.resolve(capture.nativeDir, "../../crates/vize_vitrine/Cargo.toml"),
    );
    assert.equal(
      (artifact.target as Record<string, unknown>).src_path,
      path.resolve(capture.nativeDir, "../../crates/vize_vitrine/src/lib.rs"),
    );
    assert.deepEqual(after.source, capture.before.source);
    assert.deepEqual(releaseFileIdentity(after.files), releaseFileIdentity(capture.before.files));
    assert.deepEqual(
      releaseFileIdentity(after.wrappers),
      releaseFileIdentity(capture.before.wrappers),
    );
    assert.deepEqual(
      releaseFileIdentity(provider.files),
      releaseFileIdentity(capture.provider.files),
    );
    releaseSave(path.join(directory, "cargo-admission.json"), {
      schema: "vize.normal-native-release-cargo",
      version: 1,
      source: capture.before.source,
      artifact,
      images,
      profile: capture.before.releaseProfile,
      environment: releaseCompilerEnvironment(environment),
      nativeBuildToken: token,
      normalWrapperSnapshot: capture.before.wrappers,
      interpretation:
        "source-owned optimized build observation; copied-package loader and correctness/performance qualification remain separate",
    });
  } catch (error) {
    releaseSave(path.join(directory, "capture-refusal.json"), {
      error: error instanceof Error ? error.stack : String(error),
      originalStatus: result.status,
      images,
    });
    throw error;
  }
  return result;
}
export function finishCapturedReleaseBuild(capture: PreparedReleaseCapture) {
  const directory = capture.request.directory;
  const normal = retainReleaseFile(
    path.join(capture.nativeDir, nodeName),
    path.join(directory, "installed-package", nodeName),
  );
  const attempted = readFileSync(path.join(directory, "attempted-native/package", nodeName));
  assert.equal(
    normal.sha256,
    releaseDigest(attempted),
    "normal owner installation must retain the exact captured .node bytes",
  );
  const admitted: unknown = JSON.parse(
    readFileSync(path.join(directory, "cargo-admission.json"), "utf8"),
  );
  assert(
    admitted &&
      typeof admitted === "object" &&
      "schema" in admitted &&
      "nativeBuildToken" in admitted,
  );
  assert.equal(admitted.schema, "vize.normal-native-release-cargo");
  assert.equal(admitted.nativeBuildToken, capture.environment.VIZE_NATIVE_BUILD_TOKEN);
  const after = releaseSource(capture.nativeDir, path.join(directory, "after-install"));
  assert.deepEqual(after.source, capture.before.source);
  assert.deepEqual(releaseFileIdentity(after.files), releaseFileIdentity(capture.before.files));
  assert.deepEqual(
    releaseFileIdentity(after.wrappers),
    releaseFileIdentity(capture.before.wrappers),
  );
  releaseSave(path.join(directory, "build-receipt.json"), {
    schema: "vize.normal-native-release-build",
    version: 1,
    request: capture.request,
    native: normal,
    token: capture.environment.VIZE_NATIVE_BUILD_TOKEN,
    sourceBefore: capture.before.source,
    sourceAfter: after.source,
    wrappers: after.wrappers,
    cargoReceipt: path.join(directory, "cargo-admission.json"),
    interpretation:
      "normal installed image retained; no native loading or performance/correctness admission",
  });
}
