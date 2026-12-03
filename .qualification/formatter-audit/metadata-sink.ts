/** FD-first bounded official metadata evidence. No network, parser or auth.
 * Actual bytes and safe HTTP evidence precede all UTF8/JSON/source validation.
 * An interrupted journal remains incomplete: it never invents a kill outcome.
 * Files are exclusive and retained even on write/fsync/close/deadline failure. */
import assert from "node:assert/strict";
import { createHash, type Hash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  writeSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

export type MetadataLabel = "run" | "artifacts" | "jobs";
const LABELS: readonly string[] = ["run", "artifacts", "jobs"];
const MAX_BYTES = 2 * 1024 * 1024,
  CHUNK = 64 * 1024;
/** Reserved inside the reader's existing 64MiB protocol allowance before HTTP.
 * A complete record is admitted before its first write; partial writes consume
 * that whole reservation. Segmentation can cause refusal, never extra storage. */
export const METADATA_JOURNAL_BYTES_PER_LABEL = 256 * 1024;
export const METADATA_JOURNAL_ALLOWANCE_BYTES = 3 * METADATA_JOURNAL_BYTES_PER_LABEL;
const MAX_JOURNAL_EVENTS = 256;
const HEADERS = [
  "content-type",
  "content-length",
  "content-encoding",
  "transfer-encoding",
] as const;
type SafeHeader = string | null | { rejected: true; bytes: number; sha256: string };
export type SafeMetadataHeaders = Record<(typeof HEADERS)[number], SafeHeader>;
type Kind = "raw" | "journal" | "owner";
/** Fault seam only. Real files/descriptors are always opened by this module.
 * Production omits this; tests can fail after an actual partial FD write/close. */
export interface MetadataSinkIO {
  write(fd: number, bytes: Uint8Array, offset: number, length: number, kind: Kind): number;
  fsync(fd: number, kind: Kind): void;
  close(fd: number, kind: Kind): void;
}
export interface DurableMetadataState {
  label: MetadataLabel;
  rawPath: string;
  journalPath: string;
  httpStatus: number | null;
  headers: SafeMetadataHeaders;
  bytes: number | null;
  sha256: string | null;
  actualFileVerified: boolean;
  rawCreated: boolean;
  rawEOF: boolean;
  rawFsynced: boolean;
  rawClosed: boolean;
  rawWriteFailed: boolean;
  rawCloseFailed: boolean;
  journalFailed: boolean;
  journalLimitReached: boolean;
  finalReceiptWritten: boolean;
  complete: boolean;
  deadlineMs: number;
  authentication: "pending";
  hardKillOutcome: "unknown";
  stage: string;
}
interface Session {
  state: DurableMetadataState;
  raw: number | null;
  journal: number | null;
  hash: Hash;
  confirmedBytes: number;
  journalReservedBytes: number;
  journalEvents: number;
  dev: bigint | null;
  ino: bigint | null;
}
export interface SafeMetadataFinal {
  phase: string;
  complete: boolean;
  officialRequests: number;
  officialStatus: number | null;
  failureKind: string | null;
}
const digest = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
function time(deadlineMs: number) {
  assert(
    Number.isSafeInteger(deadlineMs) && Date.now() < deadlineMs,
    "original metadata sink deadline reached",
  );
  assert(
    deadlineMs - Date.now() <= 25 * 60 * 1000,
    "metadata sink deadline exceeds original work budget",
  );
}
function safeHeaders(headers: Headers): SafeMetadataHeaders {
  const safe = (name: (typeof HEADERS)[number]): SafeHeader => {
    const value = headers.get(name);
    if (value === null) return null;
    const accepted =
      name === "content-type"
        ? /^application\/(?:json|vnd\.github\+json)(?:;\s*charset=utf-8)?$/iu.test(value)
        : name === "content-length"
          ? /^(0|[1-9]\d{0,6})$/u.test(value) && Number(value) <= MAX_BYTES
          : name === "content-encoding"
            ? /^(?:identity|gzip|deflate|br)$/u.test(value)
            : /^(?:chunked|identity)$/u.test(value);
    return accepted
      ? value
      : { rejected: true, bytes: Buffer.byteLength(value), sha256: digest(value) };
  };
  return {
    "content-type": safe("content-type"),
    "content-length": safe("content-length"),
    "content-encoding": safe("content-encoding"),
    "transfer-encoding": safe("transfer-encoding"),
  };
}

export class DurableMetadataSink {
  readonly outputDirectory: string;
  readonly deadlineMs: number;
  private readonly sessions = new Map<MetadataLabel, Session>();
  private readonly io: MetadataSinkIO;
  constructor(outputDirectory: string, deadlineMs: number, faults: Partial<MetadataSinkIO> = {}) {
    time(deadlineMs);
    assert(
      typeof outputDirectory === "string" &&
        isAbsolute(outputDirectory) &&
        outputDirectory === resolve(outputDirectory) &&
        !outputDirectory.includes("\0"),
      "one normalized physical metadata owner required",
    );
    const info = lstatSync(outputDirectory);
    assert(
      info.isDirectory() &&
        !info.isSymbolicLink() &&
        realpathSync(outputDirectory) === outputDirectory,
      "metadata owner aliases refused",
    );
    this.outputDirectory = outputDirectory;
    this.deadlineMs = deadlineMs;
    this.io = {
      write: (fd, bytes, offset, length) => writeSync(fd, bytes, offset, length),
      fsync: (fd) => fsyncSync(fd),
      close: (fd) => closeSync(fd),
      ...faults,
    };
  }
  assertDeadline(deadlineMs: number) {
    assert.equal(deadlineMs, this.deadlineMs, "metadata sink cannot renew original deadline");
    time(deadlineMs);
  }
  private session(label: MetadataLabel): Session {
    assert(LABELS.includes(label), "fixed official metadata label required");
    const session = this.sessions.get(label);
    assert(session, "metadata intent must precede HTTP");
    return session;
  }
  private emit(session: Session, event: string, transport?: SafeMetadataFinal) {
    time(this.deadlineMs);
    assert(session.journal !== null && !session.state.journalFailed, "durable journal unavailable");
    const bytes = Buffer.from(
      JSON.stringify({
        schema: "vize.audit-durable-metadata",
        version: 1,
        event,
        ...session.state,
        finalReceiptWritten: event === "final",
        ...(transport ? { transport } : {}),
      }) + "\n",
    );
    try {
      if (
        session.journalEvents >= MAX_JOURNAL_EVENTS ||
        bytes.length > METADATA_JOURNAL_BYTES_PER_LABEL - session.journalReservedBytes
      ) {
        session.state.journalLimitReached = true;
        throw new Error("fixed metadata journal allowance reached");
      }
      // Reserve the entire record before any write, including a write that
      // throws after changing the actual FD. Never reclaim failed reservations.
      session.journalReservedBytes += bytes.length;
      session.journalEvents++;
      for (let offset = 0; offset < bytes.length;) {
        time(this.deadlineMs);
        const n = this.io.write(session.journal, bytes, offset, bytes.length - offset, "journal");
        assert(
          Number.isSafeInteger(n) && n > 0 && n <= bytes.length - offset,
          "incomplete metadata journal write",
        );
        offset += n;
      }
      time(this.deadlineMs);
      this.io.fsync(session.journal, "journal");
    } catch (error) {
      session.state.journalFailed = true;
      throw error;
    }
  }
  begin(label: MetadataLabel): void {
    time(this.deadlineMs);
    assert(
      LABELS.includes(label) && !this.sessions.has(label),
      "fixed metadata label may be attempted once",
    );
    const state: DurableMetadataState = {
      label,
      rawPath: join(this.outputDirectory, `${label}.raw`),
      journalPath: join(this.outputDirectory, `${label}.metadata.jsonl`),
      httpStatus: null,
      headers: {
        "content-type": null,
        "content-length": null,
        "content-encoding": null,
        "transfer-encoding": null,
      },
      bytes: 0,
      sha256: digest(""),
      actualFileVerified: false,
      rawCreated: false,
      rawEOF: false,
      rawFsynced: false,
      rawClosed: false,
      rawWriteFailed: false,
      rawCloseFailed: false,
      journalFailed: false,
      journalLimitReached: false,
      finalReceiptWritten: false,
      complete: false,
      deadlineMs: this.deadlineMs,
      authentication: "pending",
      hardKillOutcome: "unknown",
      stage: "intent",
    };
    const session: Session = {
      state,
      raw: null,
      journal: null,
      hash: createHash("sha256"),
      confirmedBytes: 0,
      journalReservedBytes: 0,
      journalEvents: 0,
      dev: null,
      ino: null,
    };
    this.sessions.set(label, session);
    time(this.deadlineMs);
    session.journal = openSync(
      state.journalPath,
      constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    this.emit(session, "intent");
    time(this.deadlineMs);
    session.raw = openSync(
      state.rawPath,
      constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    state.rawCreated = true;
    const image = fstatSync(session.raw, { bigint: true });
    session.dev = image.dev;
    session.ino = image.ino;
    assert(image.isFile() && image.size === 0n);
    time(this.deadlineMs);
    this.io.fsync(session.raw, "raw");
    state.rawFsynced = true;
    time(this.deadlineMs);
    const owner = openSync(
      this.outputDirectory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    try {
      time(this.deadlineMs);
      this.io.fsync(owner, "owner");
    } finally {
      this.io.close(owner, "owner");
    }
    state.stage = "raw-opened";
    state.actualFileVerified = true;
    this.emit(session, "raw-opened");
  }
  recordResponse(label: MetadataLabel, status: number, headers: Headers): void {
    time(this.deadlineMs);
    const session = this.session(label);
    assert(Number.isInteger(status) && status >= 0 && status <= 599, "safe HTTP status required");
    session.state.httpStatus = status;
    session.state.headers = safeHeaders(headers);
    session.state.stage = "response";
    this.emit(session, "response");
  }
  append(label: MetadataLabel, bytes: Uint8Array): void {
    time(this.deadlineMs);
    const session = this.session(label),
      state = session.state;
    assert(
      session.raw !== null && !state.rawEOF && !state.rawWriteFailed && !state.journalFailed,
      "raw metadata FD unavailable",
    );
    assert(
      bytes instanceof Uint8Array &&
        bytes.byteLength <= CHUNK &&
        session.confirmedBytes + bytes.byteLength <= MAX_BYTES,
      "bounded metadata chunk required",
    );
    try {
      for (let offset = 0; offset < bytes.length;) {
        time(this.deadlineMs);
        state.rawFsynced = false;
        state.actualFileVerified = false;
        const n = this.io.write(session.raw, bytes, offset, bytes.length - offset, "raw");
        assert(
          Number.isSafeInteger(n) && n > 0 && n <= bytes.length - offset,
          "incomplete raw metadata write",
        );
        session.hash.update(bytes.subarray(offset, offset + n));
        session.confirmedBytes += n;
        offset += n;
        state.bytes = session.confirmedBytes;
        state.sha256 = session.hash.copy().digest("hex");
        state.actualFileVerified = false;
      }
      time(this.deadlineMs);
      this.io.fsync(session.raw, "raw");
      state.rawFsynced = true;
      state.stage = "body-prefix";
    } catch (error) {
      state.rawWriteFailed = true;
      throw error;
    }
    this.emit(session, "body-prefix");
  }
  /** Verify the actual owned FD/path, not transport received-byte counters. */
  private verifyActual(session: Session) {
    time(this.deadlineMs);
    const state = session.state;
    if (!state.rawCreated) return;
    const pathImage = lstatSync(state.rawPath, { bigint: true });
    assert(
      pathImage.isFile() &&
        !pathImage.isSymbolicLink() &&
        pathImage.dev === session.dev &&
        pathImage.ino === session.ino,
      "metadata raw inode changed",
    );
    assert(pathImage.size <= BigInt(MAX_BYTES));
    state.bytes = Number(pathImage.size);
    const fd = openSync(state.rawPath, constants.O_RDONLY | constants.O_NOFOLLOW),
      hash = createHash("sha256"),
      chunk = Buffer.alloc(CHUNK);
    try {
      const image = fstatSync(fd, { bigint: true });
      assert.equal(image.dev, session.dev);
      assert.equal(image.ino, session.ino);
      assert.equal(image.size, pathImage.size);
      let offset = 0;
      while (offset < state.bytes) {
        time(this.deadlineMs);
        const n = readSync(fd, chunk, 0, Math.min(CHUNK, state.bytes - offset), offset);
        assert(n > 0);
        hash.update(chunk.subarray(0, n));
        offset += n;
      }
      const after = fstatSync(fd, { bigint: true });
      assert.equal(after.size, pathImage.size);
      assert.equal(after.mtimeNs, image.mtimeNs);
      state.sha256 = hash.digest("hex");
      state.actualFileVerified = true;
    } finally {
      closeSync(fd);
    }
  }
  private closeRaw(session: Session) {
    if (session.raw === null) return;
    const fd = session.raw;
    session.raw = null;
    try {
      this.io.close(fd, "raw");
      session.state.rawClosed = true;
    } catch (error) {
      session.state.rawCloseFailed = true;
      try {
        const image = fstatSync(fd, { bigint: true });
        if (image.dev === session.dev && image.ino === session.ino) {
          closeSync(fd);
          session.state.rawClosed = true;
        }
      } catch (probe) {
        if (probe instanceof Error && "code" in probe && probe.code === "EBADF")
          session.state.rawClosed = true;
      }
      throw error;
    }
  }
  endBody(label: MetadataLabel): void {
    time(this.deadlineMs);
    const session = this.session(label);
    assert(session.raw !== null);
    session.state.rawEOF = true;
    session.state.stage = "body-eof";
    time(this.deadlineMs);
    this.io.fsync(session.raw, "raw");
    session.state.rawFsynced = true;
    this.verifyActual(session);
    assert.equal(
      session.state.bytes,
      session.confirmedBytes,
      "actual raw FD byte count differs from received chunks",
    );
    assert.equal(
      session.state.sha256,
      session.hash.copy().digest("hex"),
      "actual raw FD bytes differ from received chunks",
    );
    this.closeRaw(session);
    session.state.stage = "body-closed";
    this.emit(session, "body-closed");
  }
  finish(label: MetadataLabel, result: SafeMetadataFinal): void {
    const session = this.session(label),
      state = session.state;
    assert(/^[a-z-]{1,64}$/u.test(result.phase) && typeof result.complete === "boolean");
    assert(
      Number.isSafeInteger(result.officialRequests) &&
        result.officialRequests >= 0 &&
        result.officialRequests <= 1,
    );
    assert(
      result.officialStatus === null ||
        (Number.isInteger(result.officialStatus) &&
          result.officialStatus >= 0 &&
          result.officialStatus <= 599),
    );
    assert(result.failureKind === null || /^[A-Za-z_]{1,64}$/u.test(result.failureKind));
    const safe: SafeMetadataFinal = {
      phase: result.phase,
      complete: result.complete,
      officialRequests: result.officialRequests,
      officialStatus: result.officialStatus,
      failureKind: result.failureKind,
    };
    if (Date.now() < this.deadlineMs) {
      if (session.raw !== null) {
        try {
          time(this.deadlineMs);
          this.io.fsync(session.raw, "raw");
          state.rawFsynced = true;
        } catch {
          state.rawFsynced = false;
        }
      }
      try {
        this.verifyActual(session);
      } catch {
        state.actualFileVerified = false;
        state.sha256 = null;
      }
    } else if (state.rawWriteFailed && !state.actualFileVerified) {
      state.bytes = null;
      state.sha256 = null;
    }
    if (session.raw !== null) {
      try {
        this.closeRaw(session);
      } catch {
        /* flags retained */
      }
    }
    state.complete =
      result.complete &&
      state.rawEOF &&
      state.rawFsynced &&
      state.rawClosed &&
      state.actualFileVerified &&
      !state.rawWriteFailed &&
      !state.rawCloseFailed &&
      !state.journalFailed;
    state.stage = state.complete ? "json-decoded-auth-pending" : "incomplete";
    try {
      if (Date.now() < this.deadlineMs && !state.journalFailed && session.journal !== null) {
        this.emit(session, "final", safe);
        state.finalReceiptWritten = true;
      }
    } catch (error) {
      state.complete = false;
      throw error;
    } finally {
      if (session.journal !== null) {
        const fd = session.journal;
        session.journal = null;
        try {
          this.io.close(fd, "journal");
        } catch {
          state.journalFailed = true;
          state.complete = false;
        }
      }
      if (!state.finalReceiptWritten || state.journalFailed) state.complete = false;
    }
  }
  state(label: MetadataLabel): DurableMetadataState {
    return structuredClone(this.session(label).state);
  }
  states(): DurableMetadataState[] {
    return [...this.sessions.values()].map((session) => structuredClone(session.state));
  }
}
export function createDurableMetadataSink(
  outputDirectory: string,
  deadlineMs: number,
  faults: Partial<MetadataSinkIO> = {},
): DurableMetadataSink {
  return new DurableMetadataSink(outputDirectory, deadlineMs, faults);
}
