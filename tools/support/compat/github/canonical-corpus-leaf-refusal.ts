import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { posix, relative, sep } from "node:path";
import type {
  CorpusNode,
  MetadataEntry,
  PhysicalEntry,
  RejectedPath,
} from "./canonical-corpus-types.ts";

type Resolved = CorpusNode & { followed: number; allowed: boolean };
const regular = (mode: string) => mode === "100644" || mode === "100755";
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const gitBlob = (bytes: Uint8Array) =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

// This is a raw evidence capture, not an admission flag. Qualification below
// independently checks the failed stat, physical mode and every authored byte.
export function captureLeafRefusal(
  root: string,
  physicalPath: string,
  resolved: Resolved,
  observed: MetadataEntry,
  physical: PhysicalEntry[],
): void {
  if (!resolved.allowed || !regular(resolved.mode) || posix.extname(observed.path) === ".vue")
    return;
  const source = relative(realpathSync(root), physicalPath).split(sep).join("/");
  if (source !== resolved.path) return; // A terminal symlink cannot obtain leaf authority.
  const census = physical.find((entry) => entry.path === source);
  assert(census, "Refused leaf is absent from the initial physical census");
  const before = lstatSync(physicalPath);
  assert(before.isFile(), "Refused non-Vue leaf is not a physical regular file");
  const descriptor = openSync(
    physicalPath,
    constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
  );
  try {
    const opened = fstatSync(descriptor);
    assert(
      opened.isFile() && opened.dev === before.dev && opened.ino === before.ino,
      "Refused leaf changed while opening its whole bytes",
    );
    const actual: PhysicalEntry = {
      path: source,
      mode: opened.mode,
      size: opened.size,
      mtimeMs: opened.mtimeMs,
      ctimeMs: opened.ctimeMs,
    };
    assert.deepEqual(actual, census, "Refused leaf differs from the initial physical census");
    const bytes = readFileSync(descriptor);
    const after = fstatSync(descriptor);
    assert.equal(after.size, opened.size, "Refused leaf size changed during whole-byte read");
    assert.equal(after.mtimeMs, opened.mtimeMs, "Refused leaf modified during whole-byte read");
    assert.equal(
      after.ctimeMs,
      opened.ctimeMs,
      "Refused leaf metadata changed during whole-byte read",
    );
    observed.leafRefusal = {
      physical: actual,
      bytesBase64: bytes.toString("base64"),
      sha256: digest(bytes),
    };
    assert.equal(
      gitBlob(bytes),
      resolved.id,
      "Refused leaf whole bytes differ from the committed blob",
    );
  } finally {
    closeSync(descriptor);
  }
}

// No directory, Vue input or terminal symlink can obtain this authority. A
// smaller logical follow count alone is deliberately insufficient evidence.
export function verifyLeafRefusal(
  observed: MetadataEntry,
  rejected: RejectedPath,
  resolved: Resolved,
  terminal: CorpusNode | undefined,
  firstRejected: number,
): void {
  assert.equal(observed.path, rejected.path, "Leaf refusal belongs to another logical path");
  assert.equal(observed.followed, rejected.followed, "Leaf refusal follow count changed");
  assert.equal(resolved.followed, rejected.followed, "Leaf refusal committed follows changed");
  assert(
    resolved.allowed && resolved.followed > 0 && resolved.followed + 1 < firstRejected,
    "Leaf refusal is not an earlier owned prefix",
  );
  assert(
    terminal && regular(terminal.mode) && regular(resolved.mode) && terminal.path === resolved.path,
    "Leaf refusal is not a committed regular leaf",
  );
  assert.notEqual(
    posix.extname(posix.basename(observed.path)),
    ".vue",
    "Unreadable committed Vue input",
  );
  assert.equal(rejected.code, "ELOOP", "Foreign leaf refusal");
  const error = observed.error;
  assert(
    error && error.code === "ELOOP" && error.syscall === "stat",
    "Missing actual leaf stat refusal",
  );
  assert(Number.isSafeInteger(error.errno) && error.errno! < 0, "Missing leaf metadata errno");
  assert(
    typeof error.path === "string" &&
      error.path.startsWith("/") &&
      error.path.endsWith(`/${observed.path}`),
    "Foreign leaf metadata error path",
  );
  assert.equal(typeof error.message, "string", "Missing raw leaf metadata error message");
  assert.equal(observed.isDirectory, undefined, "Refused leaf claims successful metadata");
  assert.equal(observed.leafRefusalError, undefined, "Leaf proof read failed");
  const proof = observed.leafRefusal;
  assert(proof && typeof proof.bytesBase64 === "string", "Missing whole-byte leaf refusal proof");
  const bytes = Buffer.from(proof.bytesBase64, "base64");
  assert.equal(bytes.toString("base64"), proof.bytesBase64, "Malformed leaf proof bytes");
  assert.equal(
    gitBlob(bytes),
    resolved.id,
    "Leaf refusal whole bytes differ from the committed blob",
  );
  assert.equal(digest(bytes), proof.sha256, "Leaf refusal whole-byte digest changed");
  const entry = proof.physical;
  assert(entry && entry.path === resolved.path, "Leaf proof has another physical source");
  assert(Number.isSafeInteger(entry.mode) && entry.mode > 0, "Invalid raw physical leaf mode");
  assert.equal(entry.mode & 0o170000, 0o100000, "Leaf proof is not a physical regular file");
  assert.equal(
    entry.mode & 0o111 ? "100755" : "100644",
    resolved.mode,
    "Leaf executable mode changed",
  );
  assert.equal(entry.targetBase64, undefined, "A symlink cannot provide regular leaf authority");
  assert.equal(entry.size, bytes.length, "Leaf proof size differs from whole bytes");
  assert(
    Number.isFinite(entry.mtimeMs) && Number.isFinite(entry.ctimeMs),
    "Missing raw physical leaf times",
  );
}
