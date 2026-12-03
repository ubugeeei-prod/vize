/** Driver-only opaque FD custody. No product decoding or outcome/qualification authority. */
import assert from "node:assert/strict";
import { createHash, type Hash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { LspObservationFault, LspSessionObservation } from "./session-observation.ts";

type Stream = "client" | "server" | "stderr";
type Label = Stream | "chunks";
type Writer = (fd: number, bytes: Buffer, offset: number, length: number) => number;
const streams: readonly Stream[] = ["client", "server", "stderr"];
const labels: readonly Label[] = [...streams, "chunks"];
const systemWrite: Writer = (fd, bytes, offset, length) => fs.writeSync(fd, bytes, offset, length);
export function writeAll(fd: number, bytes: Buffer, writer: Writer = systemWrite): void {
  let offset = 0;
  while (offset < bytes.length) {
    const written = writer(fd, bytes, offset, bytes.length - offset);
    assert(
      Number.isSafeInteger(written) && written > 0 && written <= bytes.length - offset,
      "raw FD must make bounded positive write progress",
    );
    offset += written;
  }
}
function durable(file: string, bytes: Buffer): void {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    writeAll(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
const json = (value: unknown): Buffer => Buffer.from(JSON.stringify(value) + "\n");
interface Fault {
  stage: string;
  error: unknown;
  count: number;
}
interface Count {
  observed: number;
  hash: Hash;
}
interface Identity {
  dev: bigint;
  ino: bigint;
  mode: bigint;
}
interface FileVersion extends Identity {
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}
function sameVersion(actual: FileVersion, expected: FileVersion): boolean {
  return (
    sameIdentity(actual, expected) &&
    actual.size === expected.size &&
    actual.mtimeNs === expected.mtimeNs &&
    actual.ctimeNs === expected.ctimeNs
  );
}
function versionReceipt(value: FileVersion) {
  return {
    dev: value.dev.toString(),
    ino: value.ino.toString(),
    mode: value.mode.toString(),
    size: value.size.toString(),
    mtimeNs: value.mtimeNs.toString(),
    ctimeNs: value.ctimeNs.toString(),
  };
}
interface DirectoryIdentity {
  path: string;
  identity: Identity;
}
function physicalDirectories(directory: string): DirectoryIdentity[] {
  const names: string[] = [];
  for (let current = directory; ; current = path.dirname(current)) {
    names.unshift(current);
    if (current === path.dirname(current)) break;
  }
  // Walk from the physical root: refuse each symlink before considering any descendant.
  return names.map((name) => {
    const identity = fs.lstatSync(name, { bigint: true });
    assert(identity.isDirectory(), "physical directory ancestors required");
    return { path: name, identity };
  });
}
function sameIdentity(actual: Identity, expected: Identity): boolean {
  return (
    actual.dev === expected.dev && actual.ino === expected.ino && actual.mode === expected.mode
  );
}
type Close = Parameters<LspSessionObservation["closed"]>[0];

export class RawWireCapture {
  readonly directory: string;
  readonly observation: LspSessionObservation;
  private readonly writer: Writer;
  private readonly fds = new Map<Label, number>();
  private readonly identities = new Map<Label, Identity>();
  private readonly counts = new Map<Label, Count>();
  private readonly faults = new Map<string, Fault>();
  private readonly verifiedVersions = new Map<string, FileVersion>();
  private readonly directories: readonly DirectoryIdentity[];
  private readonly now: () => number;
  private direct: Close | null = null;
  private directBytes: Buffer | null = null;
  private startBytes: Buffer | null = null;
  private errorBytes: Buffer | null = null;
  private readonly intentBytes: Buffer;
  private prehook: bigint | null = null;
  private intent: bigint | null = null;
  private lastClock = -1n;
  private sequence = 0;
  private sealed = false;

  /** Writer/clock injection is only for controls; the actual consumer must use both defaults. */
  constructor(directory: string, writer: Writer = systemWrite, now: () => number = Date.now) {
    this.writer = writer;
    this.now = now;
    this.directory = path.resolve(directory);
    assert.equal(this.directory, directory);
    assert.equal(
      fs.realpathSync(path.dirname(directory)),
      path.dirname(directory),
      "physical parent required",
    );
    const ancestors = physicalDirectories(path.dirname(directory));
    assert(!fs.existsSync(directory), "fresh owned raw directory required");
    fs.mkdirSync(directory, { mode: 0o700 });
    this.directories = [
      ...ancestors,
      { path: directory, identity: fs.lstatSync(directory, { bigint: true }) },
    ];
    this.intentBytes = json({
      schema: "vize.lsp.raw-fd-intent.v1",
      createdAtMs: Date.now(),
      pid: process.pid,
      streams,
      meaning: "original attempted client writes and actual server/stderr chunks; no decoding",
      qualification: false,
    });
    try {
      for (const label of labels) {
        const fd = fs.openSync(this.file(label), "wx", 0o600);
        this.fds.set(label, fd);
        this.identities.set(label, fs.fstatSync(fd, { bigint: true }));
        this.counts.set(label, { observed: 0, hash: createHash("sha256") });
      }
      this.saveMetadata("intent.json", this.intentBytes);
    } catch (error) {
      for (const fd of this.fds.values()) {
        try {
          fs.closeSync(fd);
        } catch {
          /* Setup failed before any server admission. */
        }
      }
      throw error;
    }
    this.observation = {
      beforeSpawn: (ns) =>
        this.guard("prehook", () => {
          this.clock(ns);
          assert.equal(this.prehook, null);
          this.prehook = ns;
        }),
      spawned: (value) =>
        this.guard("spawn", () => {
          this.clock(value.ns);
          assert(
            this.prehook !== null &&
              value.spawnIntentNs >= this.prehook &&
              value.spawnIntentNs <= value.ns,
          );
          assert.equal(this.intent, null);
          this.intent = value.spawnIntentNs;
          this.startBytes = json({
            pid: value.pid,
            spawnIntentNs: value.spawnIntentNs.toString(),
            callbackNs: value.ns.toString(),
            prehookNs: this.prehook.toString(),
          });
          this.saveMetadata("process-start.json", this.startBytes);
        }),
      client: (bytes, ns) => this.guard("client", () => this.append("client", bytes, ns)),
      server: (bytes, ns) => this.guard("server", () => this.append("server", bytes, ns)),
      stderr: (bytes, ns) => this.guard("stderr", () => this.append("stderr", bytes, ns)),
      processError: (value, ns) =>
        this.guard("process-error", () => {
          this.clock(ns);
          this.errorBytes = json({ ...value, ns: ns.toString() });
          this.saveMetadata("process-error.json", this.errorBytes);
        }),
      closed: (value) =>
        this.guard("close", () => {
          this.clock(value.ns);
          assert.equal(this.direct, null);
          this.direct = value;
          this.directBytes = json({
            pid: value.pid,
            code: value.code,
            signal: value.signal,
            closeNs: value.ns.toString(),
            spawnIntentNs: this.intent?.toString() ?? null,
            countsAtClose: Object.fromEntries(
              streams.map((stream) => [stream, this.counts.get(stream)?.observed]),
            ),
          });
          // Original capture/parser close listeners run only after this synchronous FD write.
          this.saveMetadata("direct-status.json", this.directBytes);
        }),
    };
  }

  private file(label: Label): string {
    return path.join(this.directory, label === "chunks" ? "chunks.jsonl" : `${label}.bin`);
  }
  private assertOwnedDirectory(): void {
    for (const entry of this.directories) {
      const actual = fs.lstatSync(entry.path, { bigint: true });
      assert(
        actual.isDirectory() && sameIdentity(actual, entry.identity),
        "owned physical directory identity required",
      );
    }
  }
  private saveMetadata(name: string, bytes: Buffer): void {
    this.assertOwnedDirectory();
    durable(path.join(this.directory, name), bytes);
  }
  private assertDeadline(deadlineMs: number): void {
    const now = this.now();
    assert(
      Number.isSafeInteger(now) && now < deadlineMs,
      "post-packet verification deadline exhausted",
    );
  }
  private openRegular(file: string, expected?: Identity): number {
    this.assertOwnedDirectory();
    const before = fs.lstatSync(file, { bigint: true });
    assert(
      before.isFile() && (expected === undefined || sameIdentity(before, expected)),
      "original regular file required",
    );
    // O_NONBLOCK prevents blocking on a FIFO raced in before the subsequent fstat refusal.
    const fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    );
    try {
      const actual = fs.fstatSync(fd, { bigint: true });
      assert(
        actual.isFile() && sameIdentity(actual, before),
        "unchanged regular file descriptor required",
      );
      return fd;
    } catch (error) {
      fs.closeSync(fd);
      throw error;
    }
  }
  private verifyStableRead(
    file: string,
    fd: number,
    before: FileVersion,
    deadlineMs: number,
  ): void {
    this.assertDeadline(deadlineMs);
    const after = fs.fstatSync(fd, { bigint: true });
    assert(
      after.isFile() && sameVersion(after, before),
      "retained descriptor changed during verification",
    );
    this.assertOwnedDirectory();
    const named = fs.lstatSync(file, { bigint: true });
    assert(
      named.isFile() && sameVersion(named, after),
      "retained named path changed during verification",
    );
    this.assertDeadline(deadlineMs);
    this.verifiedVersions.set(file, named);
  }
  private note(stage: string, error: unknown): void {
    const prior = this.faults.get(stage);
    if (prior) prior.count += 1;
    else this.faults.set(stage, { stage, error, count: 1 });
  }
  private guard(stage: string, action: () => void): void {
    try {
      action();
    } catch (error) {
      this.note(stage, error);
      throw error;
    }
  }
  private clock(ns: bigint): void {
    assert(!this.sealed, "cannot observe after original audit settlement/seal");
    assert(ns >= 0n && ns >= this.lastClock, "monotonic original observation clock required");
    this.lastClock = ns;
  }
  private writeObserved(label: Label, bytes: Buffer): void {
    const count = this.counts.get(label),
      fd = this.fds.get(label);
    assert(count && fd !== undefined);
    assert(Number.isSafeInteger(count.observed + bytes.length), "exact raw byte count required");
    count.observed += bytes.length;
    count.hash.update(bytes);
    writeAll(fd, bytes, this.writer);
  }
  private append(stream: Stream, bytes: Buffer, ns: bigint): void {
    this.clock(ns);
    if (stream !== "client")
      assert.equal(this.direct, null, "actual pipe data cannot follow stdio close");
    const count = this.counts.get(stream);
    assert(count);
    const start = count.observed;
    this.writeObserved(stream, bytes);
    this.writeObserved(
      "chunks",
      json({ sequence: ++this.sequence, stream, start, end: count.observed, ns: ns.toString() }),
    );
  }

  private retainedMetadata(name: string, expected: Buffer | null, deadlineMs: number): boolean {
    try {
      this.assertDeadline(deadlineMs);
      assert(expected, `observed ${name} required`);
      const file = path.join(this.directory, name),
        fd = this.openRegular(file);
      try {
        const stat = fs.fstatSync(fd, { bigint: true });
        assert(stat.isFile() && stat.size === BigInt(expected.length));
        const bytes = Buffer.alloc(expected.length + 1);
        let offset = 0;
        while (offset < bytes.length) {
          this.assertDeadline(deadlineMs);
          const length = fs.readSync(fd, bytes, offset, bytes.length - offset, null);
          this.assertDeadline(deadlineMs);
          if (length === 0) break;
          offset += length;
        }
        assert.equal(offset, expected.length);
        assert.deepEqual(bytes.subarray(0, offset), expected);
        this.verifyStableRead(file, fd, stat, deadlineMs);
        this.assertDeadline(deadlineMs);
      } finally {
        fs.closeSync(fd);
      }
      return true;
    } catch (error) {
      this.note(`verify-${name}`, error);
      return false;
    }
  }

  /** Caller must bind actual original audit/finally settlement and the SAME hook-module fault ledger. */
  seal(originalSettled: boolean, hookFaults: readonly LspObservationFault[], deadlineMs: number) {
    assert(originalSettled, "original audit must settle before FD closure");
    assert(this.direct && this.directBytes, "actual direct stdio-close observation required");
    assert(
      Number.isSafeInteger(deadlineMs) && deadlineMs > 0,
      "finite explicit post-packet deadline required",
    );
    assert(!this.sealed);
    this.sealed = true;
    for (const [label, fd] of this.fds) {
      try {
        fs.fsyncSync(fd);
      } catch (error) {
        this.note(`fsync-${label}`, error);
      }
      try {
        fs.closeSync(fd);
      } catch (error) {
        this.note(`close-${label}`, error);
      }
    }
    let directoryAdmitted = false;
    try {
      this.assertOwnedDirectory();
      directoryAdmitted = true;
    } catch (error) {
      this.note("directory-identity", error);
    }
    // Refusal is terminal for every content open/write through this namespace.
    const intentRetained =
      directoryAdmitted && this.retainedMetadata("intent.json", this.intentBytes, deadlineMs);
    const startRetained =
      directoryAdmitted && this.retainedMetadata("process-start.json", this.startBytes, deadlineMs);
    const statusRetained =
      directoryAdmitted &&
      this.retainedMetadata("direct-status.json", this.directBytes, deadlineMs);
    const errorRetained =
      directoryAdmitted &&
      (this.errorBytes === null ||
        this.retainedMetadata("process-error.json", this.errorBytes, deadlineMs));
    const rows: Record<string, unknown> = {};
    for (const label of labels) {
      const count = this.counts.get(label),
        identity = this.identities.get(label);
      assert(count && identity);
      const expected = count.hash.digest("hex"),
        file = this.file(label);
      if (!directoryAdmitted) {
        rows[label] = {
          file,
          observedBytes: count.observed,
          observedSha256: expected,
          complete: false,
          namespaceRefused: true,
        };
        continue;
      }
      try {
        this.assertDeadline(deadlineMs);
        const hash = createHash("sha256"),
          fd = this.openRegular(file, identity);
        let actualBytes = 0;
        try {
          const before = fs.fstatSync(fd, { bigint: true });
          const buffer = Buffer.alloc(64 * 1024);
          for (;;) {
            this.assertDeadline(deadlineMs);
            const length = fs.readSync(fd, buffer, 0, buffer.length, null);
            this.assertDeadline(deadlineMs);
            if (length === 0) break;
            hash.update(buffer.subarray(0, length));
            actualBytes += length;
          }
          this.verifyStableRead(file, fd, before, deadlineMs);
        } finally {
          fs.closeSync(fd);
        }
        const actualSha = hash.digest("hex");
        this.assertDeadline(deadlineMs);
        rows[label] = {
          file,
          dev: identity.dev.toString(),
          ino: identity.ino.toString(),
          mode: identity.mode.toString(),
          bytes: actualBytes,
          sha256: actualSha,
          observedBytes: count.observed,
          observedSha256: expected,
        };
        assert.equal(actualBytes, count.observed);
        assert.equal(actualSha, expected);
      } catch (error) {
        this.note(`verify-${label}`, error);
        rows[label] ??= {
          file,
          observedBytes: count.observed,
          observedSha256: expected,
          complete: false,
        };
      }
    }
    const faultRows = () =>
      [...this.faults.values()].map((fault) => ({
        stage: fault.stage,
        count: fault.count,
        error:
          fault.error instanceof Error
            ? { name: fault.error.name, message: fault.error.message }
            : { thrownType: typeof fault.error },
      }));
    const value = {
      schema: "vize.lsp.raw-fd-custody.v2",
      originalSettled,
      intentPersisted: intentRetained,
      processStartPersisted: startRetained,
      directStatusPersisted: statusRetained,
      processErrorPersisted: errorRetained,
      direct: {
        pid: this.direct.pid,
        code: this.direct.code,
        signal: this.direct.signal,
        closeNs: this.direct.ns.toString(),
        spawnIntentNs: this.intent?.toString() ?? null,
      },
      files: rows,
      verifiedVersions: [...this.verifiedVersions].map(([file, version]) => ({
        file,
        ...versionReceipt(version),
      })),
      chunkRows: this.sequence,
      faults: faultRows(),
      hookFaults: hookFaults.map((fault) => ({
        stage: fault.stage,
        occurrences: fault.occurrences,
      })),
      // The disk snapshot never grants admission before its own persistence finishes.
      rawCustodyComplete: false,
      custodyFilePersisted: false,
      sealReturnedAtMs: null as number | null,
      verificationDeadlineMs: deadlineMs,
      productOutcomeAdmitted: false,
      qualification: false,
    };
    if (directoryAdmitted) {
      try {
        try {
          this.assertDeadline(deadlineMs);
        } catch (error) {
          this.note("final-deadline", error);
        }
        this.saveMetadata("custody.json", json(value));
        value.custodyFilePersisted = true;
      } catch (error) {
        this.note("custody-persistence", error);
      }
    }
    if (directoryAdmitted) {
      try {
        this.assertDeadline(deadlineMs);
        this.assertOwnedDirectory();
        for (const [file, expected] of this.verifiedVersions) {
          this.assertDeadline(deadlineMs);
          const actual = fs.lstatSync(file, { bigint: true });
          assert(
            actual.isFile() && sameVersion(actual, expected),
            "retained file version changed after verification",
          );
          this.assertDeadline(deadlineMs);
        }
        this.assertOwnedDirectory();
        this.assertDeadline(deadlineMs);
      } catch (error) {
        this.note("final-retained-stability", error);
      }
    }
    const returnedAtMs = this.now();
    value.sealReturnedAtMs = returnedAtMs;
    if (!Number.isSafeInteger(returnedAtMs) || returnedAtMs >= deadlineMs)
      this.note("final-deadline", new Error("post-packet verification deadline exhausted"));
    value.faults = faultRows();
    value.rawCustodyComplete =
      value.custodyFilePersisted &&
      intentRetained &&
      startRetained &&
      statusRetained &&
      errorRetained &&
      value.faults.length === 0 &&
      hookFaults.length === 0;
    return value;
  }
}
