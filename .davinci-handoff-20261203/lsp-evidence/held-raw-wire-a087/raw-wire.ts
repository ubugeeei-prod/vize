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
type Close = Parameters<LspSessionObservation["closed"]>[0];

export class RawWireCapture {
  readonly directory: string;
  readonly observation: LspSessionObservation;
  private readonly writer: Writer;
  private readonly fds = new Map<Label, number>();
  private readonly identities = new Map<Label, Identity>();
  private readonly counts = new Map<Label, Count>();
  private readonly faults = new Map<string, Fault>();
  private readonly directoryIdentity: Identity;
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

  /** Explicit writer injection is only for fault controls; the actual consumer must use the default. */
  constructor(directory: string, writer: Writer = systemWrite) {
    this.writer = writer;
    this.directory = path.resolve(directory);
    assert.equal(this.directory, directory);
    assert.equal(
      fs.realpathSync(path.dirname(directory)),
      path.dirname(directory),
      "physical parent required",
    );
    assert(!fs.existsSync(directory), "fresh owned raw directory required");
    fs.mkdirSync(directory, { mode: 0o700 });
    this.directoryIdentity = fs.lstatSync(directory, { bigint: true });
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
      durable(path.join(directory, "intent.json"), this.intentBytes);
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
          durable(path.join(directory, "process-start.json"), this.startBytes);
        }),
      client: (bytes, ns) => this.guard("client", () => this.append("client", bytes, ns)),
      server: (bytes, ns) => this.guard("server", () => this.append("server", bytes, ns)),
      stderr: (bytes, ns) => this.guard("stderr", () => this.append("stderr", bytes, ns)),
      processError: (value, ns) =>
        this.guard("process-error", () => {
          this.clock(ns);
          this.errorBytes = json({ ...value, ns: ns.toString() });
          durable(path.join(directory, "process-error.json"), this.errorBytes);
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
          durable(path.join(directory, "direct-status.json"), this.directBytes);
        }),
    };
  }

  private file(label: Label): string {
    return path.join(this.directory, label === "chunks" ? "chunks.jsonl" : `${label}.bin`);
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

  private retainedMetadata(name: string, expected: Buffer | null): boolean {
    try {
      assert(expected, `observed ${name} required`);
      const fd = fs.openSync(
        path.join(this.directory, name),
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
      );
      try {
        const stat = fs.fstatSync(fd);
        assert(stat.isFile() && stat.size === expected.length);
        assert.deepEqual(fs.readFileSync(fd), expected);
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
    try {
      const actual = fs.lstatSync(this.directory, { bigint: true });
      assert(
        actual.isDirectory() &&
          actual.dev === this.directoryIdentity.dev &&
          actual.ino === this.directoryIdentity.ino &&
          actual.mode === this.directoryIdentity.mode,
      );
    } catch (error) {
      this.note("directory-identity", error);
    }
    const intentRetained = this.retainedMetadata("intent.json", this.intentBytes);
    const startRetained = this.retainedMetadata("process-start.json", this.startBytes);
    const statusRetained = this.retainedMetadata("direct-status.json", this.directBytes);
    const errorRetained =
      this.errorBytes === null || this.retainedMetadata("process-error.json", this.errorBytes);
    const rows: Record<string, unknown> = {};
    for (const label of labels) {
      const count = this.counts.get(label),
        identity = this.identities.get(label);
      assert(count && identity);
      const expected = count.hash.digest("hex"),
        file = this.file(label);
      try {
        const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW),
          hash = createHash("sha256");
        let actualBytes = 0;
        try {
          const actual = fs.fstatSync(fd, { bigint: true });
          assert(
            actual.isFile() &&
              actual.dev === identity.dev &&
              actual.ino === identity.ino &&
              actual.mode === identity.mode,
          );
          const buffer = Buffer.alloc(64 * 1024);
          for (;;) {
            assert(Date.now() < deadlineMs, "post-packet hashing deadline exhausted");
            const length = fs.readSync(fd, buffer, 0, buffer.length, null);
            if (length === 0) break;
            hash.update(buffer.subarray(0, length));
            actualBytes += length;
          }
        } finally {
          fs.closeSync(fd);
        }
        const actualSha = hash.digest("hex");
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
    const faults = [...this.faults.values()].map((fault) => ({
      stage: fault.stage,
      count: fault.count,
      error:
        fault.error instanceof Error
          ? { name: fault.error.name, message: fault.error.message }
          : { thrownType: typeof fault.error },
    }));
    const value = {
      schema: "vize.lsp.raw-fd-custody.v1",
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
      chunkRows: this.sequence,
      faults,
      hookFaults: hookFaults.map((fault) => ({
        stage: fault.stage,
        occurrences: fault.occurrences,
      })),
      rawCustodyComplete:
        intentRetained &&
        startRetained &&
        statusRetained &&
        errorRetained &&
        faults.length === 0 &&
        hookFaults.length === 0,
      productOutcomeAdmitted: false,
      qualification: false,
    };
    durable(path.join(this.directory, "custody.json"), json(value));
    return value;
  }
}
