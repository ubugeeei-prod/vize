/** File custody at a closed recipe path never grants compiler, ABI or product admission. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export interface ExpectedBuildProduct {
  target: string;
  profile: "ci-opt" | "release";
  expectedPath: string;
  directory: string;
  candidatePath: string;
  receiptPath: string;
}
interface FileIdentity {
  bytes: number;
  mode: number;
  dev: number;
  ino: number;
  mtimeMs: number;
  ctimeMs: number;
}
export interface ObservedBuildProduct {
  schema: "vize.observed-build-product.v1";
  expectedPath: string;
  candidatePath: string;
  receiptPath: string;
  retentionDeadlineMs: number;
  state: "absent" | "retained" | "read-refused" | "refused" | "partial";
  original: FileIdentity | null;
  candidate: {
    bytes: number;
    mode: number | null;
    identity: FileIdentity | null;
    sha256: string;
    fsynced: boolean;
  } | null;
  failure: { operation: string; error: string; code: string | null } | null;
  compilerAdmission: false;
  abiAdmission: false;
  productAdmission: false;
}
function identity(stat: fs.Stats): FileIdentity {
  return {
    bytes: stat.size,
    mode: stat.mode,
    dev: stat.dev,
    ino: stat.ino,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
  };
}
function exclusiveJson(file: string, value: unknown): void {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
function requireTime(deadline: number): void {
  assert.ok(
    Number.isSafeInteger(deadline) && Date.now() < deadline,
    "build product retention deadline exhausted",
  );
}
function closedPath(target: string, profile: "ci-opt" | "release"): string {
  assert.ok(path.isAbsolute(target) && path.resolve(target) === target);
  assert.ok(profile === "ci-opt" || profile === "release");
  return path.join(
    target,
    profile === "release" ? "x86_64-unknown-linux-gnu/release/vize" : "ci-opt/vize",
  );
}
function check(spec: ExpectedBuildProduct): void {
  assert.equal(spec.expectedPath, closedPath(spec.target, spec.profile));
  assert.equal(spec.candidatePath, path.join(spec.directory, "candidate.bytes"));
  assert.equal(spec.receiptPath, path.join(spec.directory, "observation.json"));
}
export function prepareObservedBuildProduct(
  target: string,
  profile: "ci-opt" | "release",
  directory: string,
): ExpectedBuildProduct {
  assert.ok(path.isAbsolute(directory) && path.resolve(directory) === directory);
  assert.ok(!fs.existsSync(directory), "fresh archived candidate directory required");
  const spec = {
    target,
    profile,
    expectedPath: closedPath(target, profile),
    directory,
    candidatePath: path.join(directory, "candidate.bytes"),
    receiptPath: path.join(directory, "observation.json"),
  };
  assert.ok(
    !spec.expectedPath.startsWith(directory + path.sep) && !directory.startsWith(target + path.sep),
  );
  fs.mkdirSync(directory, { mode: 0o700 });
  exclusiveJson(path.join(directory, "product-intent.json"), {
    ...spec,
    expectedPathAuthority: "closed role target/profile recipe before launch",
    compilerAdmission: false,
    abiAdmission: false,
    productAdmission: false,
  });
  return spec;
}
/** Absent/refused/partial states remain archived observations, never fallback product acceptance. */
export function retainObservedBuildProduct(
  spec: ExpectedBuildProduct,
  retentionDeadlineMs: number,
): ObservedBuildProduct {
  check(spec);
  const result: ObservedBuildProduct = {
    schema: "vize.observed-build-product.v1",
    expectedPath: spec.expectedPath,
    candidatePath: spec.candidatePath,
    receiptPath: spec.receiptPath,
    retentionDeadlineMs,
    state: "refused",
    original: null,
    candidate: null,
    failure: null,
    compilerAdmission: false,
    abiAdmission: false,
    productAdmission: false,
  };
  let source: number | null = null,
    output: number | null = null,
    bytes = 0,
    synced = false;
  let operation = "stat",
    eof = false;
  const hash = createHash("sha256");
  try {
    requireTime(retentionDeadlineMs);
    const before = fs.lstatSync(spec.expectedPath);
    result.original = identity(before);
    assert.ok(
      before.isFile() && !before.isSymbolicLink(),
      "expected product must be a physical regular file",
    );
    operation = "read-open";
    source = fs.openSync(spec.expectedPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    assert.deepEqual(
      identity(fs.fstatSync(source)),
      result.original,
      "same expected product at no-follow open",
    );
    operation = "write-open";
    output = fs.openSync(spec.candidatePath, "wx", 0o600);
    const buffer = Buffer.alloc(64 * 1024);
    while (true) {
      requireTime(retentionDeadlineMs);
      operation = "read";
      const size = fs.readSync(source, buffer, 0, buffer.length, null);
      if (size === 0) {
        eof = true;
        break;
      }
      let offset = 0;
      while (offset < size) {
        requireTime(retentionDeadlineMs);
        operation = "write";
        const written = fs.writeSync(output, buffer, offset, size - offset);
        assert.ok(written > 0);
        hash.update(buffer.subarray(offset, offset + written));
        offset += written;
        bytes += written;
      }
    }
    requireTime(retentionDeadlineMs);
    operation = "identity";
    assert.deepEqual(
      identity(fs.fstatSync(source)),
      result.original,
      "expected product changed while retaining bytes",
    );
    assert.deepEqual(
      identity(fs.lstatSync(spec.expectedPath)),
      result.original,
      "expected path changed while retaining bytes",
    );
    assert.equal(bytes, before.size);
    fs.fchmodSync(output, before.mode & 0o7777);
    result.state = "retained";
  } catch (error: unknown) {
    const code =
      error instanceof Error && "code" in error && typeof error.code === "string"
        ? error.code
        : null;
    result.state =
      operation === "stat" && code === "ENOENT"
        ? "absent"
        : output !== null
          ? "partial"
          : operation === "read-open"
            ? "read-refused"
            : "refused";
    result.failure = { operation, error: String(error), code };
  } finally {
    if (output !== null) {
      try {
        fs.fsyncSync(output);
        synced = true;
      } catch (error: unknown) {
        result.state = "partial";
        result.failure ??= { operation: "fsync", error: String(error), code: null };
      }
      let retainedIdentity: FileIdentity | null = null;
      try {
        retainedIdentity = identity(fs.fstatSync(output));
        assert.equal(retainedIdentity.bytes, bytes);
      } catch (error: unknown) {
        result.state = "partial";
        result.failure ??= { operation: "output-identity", error: String(error), code: null };
      }
      result.candidate = {
        bytes,
        mode: retainedIdentity?.mode ?? null,
        identity: retainedIdentity,
        sha256: hash.digest("hex"),
        fsynced: synced,
      };
      try {
        fs.closeSync(output);
      } catch (error: unknown) {
        result.state = "partial";
        result.failure ??= { operation: "close", error: String(error), code: null };
      }
    }
    if (source !== null)
      try {
        fs.closeSync(source);
      } catch (error: unknown) {
        result.state = "partial";
        result.failure ??= { operation: "source-close", error: String(error), code: null };
      }
  }
  if (result.state === "retained") {
    if (
      !eof ||
      !result.original ||
      !result.candidate?.fsynced ||
      result.candidate.bytes !== result.original.bytes ||
      result.candidate.mode !== result.original.mode ||
      Date.now() >= retentionDeadlineMs
    ) {
      result.state = "partial";
      result.failure ??= {
        operation: "retained-identity/deadline",
        error: "complete stable durable candidate not established within retention deadline",
        code: null,
      };
    }
  }
  exclusiveJson(spec.receiptPath, result);
  return result;
}
function fileHash(file: string, retentionDeadlineMs: number): string {
  const hash = createHash("sha256"),
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const buffer = Buffer.alloc(64 * 1024);
    while (true) {
      requireTime(retentionDeadlineMs);
      const size = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (size === 0) break;
      hash.update(buffer.subarray(0, size));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}
/** Caller must first finish every original compiler/profile/glibc admission gate. */
export function linkObservedBuildProduct(
  spec: ExpectedBuildProduct,
  observed: ObservedBuildProduct | null,
  binary: string,
): void {
  check(spec);
  assert.ok(observed !== null && observed.state === "retained");
  assert.equal(observed.expectedPath, spec.expectedPath);
  assert.equal(observed.candidatePath, spec.candidatePath);
  assert.ok(observed.original && observed.candidate && observed.candidate.fsynced);
  assert.equal(observed.candidate.mode, observed.original.mode);
  const original = fs.lstatSync(spec.expectedPath),
    retained = fs.lstatSync(spec.candidatePath);
  assert.ok(
    original.isFile() &&
      retained.isFile() &&
      !original.isSymbolicLink() &&
      !retained.isSymbolicLink(),
  );
  assert.deepEqual(
    [original.dev, original.ino, original.size, original.mode],
    [observed.original.dev, observed.original.ino, observed.original.bytes, observed.original.mode],
  );
  assert.deepEqual(
    [retained.size, retained.mode],
    [observed.candidate.bytes, observed.original.mode],
  );
  assert.equal(
    fileHash(spec.expectedPath, observed.retentionDeadlineMs),
    observed.candidate.sha256,
  );
  assert.equal(
    fileHash(spec.candidatePath, observed.retentionDeadlineMs),
    observed.candidate.sha256,
  );
  fs.linkSync(spec.candidatePath, binary);
  const linked = fs.lstatSync(binary);
  assert.deepEqual(
    [linked.dev, linked.ino, linked.size, linked.mode],
    [retained.dev, retained.ino, retained.size, retained.mode],
  );
  assert.equal(fileHash(binary, observed.retentionDeadlineMs), observed.candidate.sha256);
}
