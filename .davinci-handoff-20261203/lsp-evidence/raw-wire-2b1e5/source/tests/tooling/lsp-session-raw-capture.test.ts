import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test, { type TestContext } from "node:test";
import { RawWireCapture, writeAll } from "./support/lsp/session-raw-capture.ts";
import {
  attachLspObservation,
  beforeObservedLspSpawn,
  observeLspClientFrame,
  sessionObservationFaults,
  type LspObservationFault,
} from "./support/lsp/session-observation.ts";

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
function root(t: TestContext): string {
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "lsp-raw-control-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}
function capture(t: TestContext): RawWireCapture {
  return new RawWireCapture(path.join(root(t), "raw"));
}
function start(value: RawWireCapture): void {
  value.observation.beforeSpawn(1n);
  value.observation.spawned({ pid: 123, ns: 3n, spawnIntentNs: 2n });
}
function close(value: RawWireCapture, ns = 20n, code: number | null = 0): void {
  value.observation.closed({ pid: 123, ns, code, signal: null });
}
function seal(value: RawWireCapture, faults: readonly LspObservationFault[] = []) {
  return value.seal(true, faults, Date.now() + 10_000);
}
function read(value: RawWireCapture, file: string): Buffer {
  return fs.readFileSync(path.join(value.directory, file));
}
class Child extends EventEmitter {
  readonly pid = 456;
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
}

test("partial FD writes preserve every byte and reject non-progress", () => {
  const source = Buffer.from([0, 0xff, 0xc3, 0x28, 10]),
    parts: Buffer[] = [];
  writeAll(0, source, (_fd, bytes, offset, length) => {
    const count = Math.min(2, length);
    parts.push(Buffer.from(bytes.subarray(offset, offset + count)));
    return count;
  });
  assert.deepEqual(Buffer.concat(parts), source);
  for (const result of [0, -1, Number.NaN, 1.5, 6])
    assert.throws(() => writeAll(0, source, () => result), /positive write progress/);
});

test("opaque bytes, empty chunks, clocks and nonzero status are retained without product admission", (t) => {
  const value = capture(t);
  start(value);
  const a = Buffer.from([0xff, 0, 0xc3, 0x28]),
    b = Buffer.from([10, 0xfe]);
  value.observation.client(Buffer.from("frame"), 4n);
  value.observation.server(a, 5n);
  value.observation.server(Buffer.alloc(0), 6n);
  value.observation.stderr(b, 7n);
  close(value, 8n, 124);
  const result = seal(value);
  assert(result.rawCustodyComplete);
  assert.equal(result.productOutcomeAdmitted, false);
  assert.equal(result.qualification, false);
  assert.equal(result.direct.code, 124);
  assert.equal(result.direct.spawnIntentNs, "2");
  assert.deepEqual(read(value, "server.bin"), a);
  assert.deepEqual(read(value, "stderr.bin"), b);
  assert.equal(result.chunkRows, 4);
  const rows: unknown[] = read(value, "chunks.jsonl")
    .toString("utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
  assert.deepEqual(rows, [
    { sequence: 1, stream: "client", start: 0, end: 5, ns: "4" },
    { sequence: 2, stream: "server", start: 0, end: 4, ns: "5" },
    { sequence: 3, stream: "server", start: 4, end: 4, ns: "6" },
    { sequence: 4, stream: "stderr", start: 0, end: 2, ns: "7" },
  ]);
});

test("actual hook order writes raw bytes and direct status before original listeners; late client cleanup survives", (t) => {
  const value = capture(t),
    child = new Child();
  beforeObservedLspSpawn(value.observation);
  attachLspObservation(child, value.observation, process.hrtime.bigint());
  const opaque = Buffer.from([0xff, 0, 0xfe]);
  child.stdout.on("data", (bytes: Buffer) => assert.deepEqual(read(value, "server.bin"), bytes));
  child.once("close", () => {
    assert.equal(
      (JSON.parse(read(value, "direct-status.json").toString("utf8")) as { code: number }).code,
      7,
    );
    assert.throws(() => value.seal(false, [], Date.now() + 10_000), /audit must settle/);
  });
  observeLspClientFrame(child, "original request");
  child.stdout.write(opaque);
  child.emit("close", 7, null);
  observeLspClientFrame(child, "original finally write after close");
  const result = seal(value, sessionObservationFaults(value.observation));
  assert(result.rawCustodyComplete);
  assert.equal(result.direct.pid, child.pid);
  assert.deepEqual(read(value, "server.bin"), opaque);
  assert.equal(
    read(value, "client.bin").toString("utf8"),
    "original requestoriginal finally write after close",
  );
});

test("raw FD recording has no original supplemental 16 MiB capture cap", (t) => {
  const value = capture(t);
  start(value);
  const bytes = Buffer.alloc(16 * 1024 * 1024 + 17, 0xa5);
  value.observation.server(bytes, 4n);
  close(value);
  const result = seal(value);
  assert(result.rawCustodyComplete);
  assert.equal(fs.statSync(path.join(value.directory, "server.bin")).size, bytes.length);
  assert.equal(sha(read(value, "server.bin")), sha(bytes));
});

test("capture accepts genuinely short writes for both opaque bytes and chunk metadata", (t) => {
  const value = new RawWireCapture(path.join(root(t), "raw"), (fd, bytes, offset, length) =>
    fs.writeSync(fd, bytes, offset, Math.min(2, length)),
  );
  start(value);
  value.observation.client(Buffer.from("abcdefg"), 4n);
  close(value);
  assert(seal(value).rawCustodyComplete);
  assert.equal(read(value, "client.bin").toString("utf8"), "abcdefg");
});

test("raw write failure stays a capture refusal while the original hook caller proceeds", (t) => {
  const value = new RawWireCapture(path.join(root(t), "raw"), () => 0),
    child = new Child();
  beforeObservedLspSpawn(value.observation);
  attachLspObservation(child, value.observation, process.hrtime.bigint());
  let originalProceeded = false;
  observeLspClientFrame(child, "must be retained");
  originalProceeded = true;
  child.emit("close", 0, null);
  const result = seal(value, sessionObservationFaults(value.observation));
  assert(originalProceeded);
  assert(!result.rawCustodyComplete);
  assert(result.hookFaults.some((fault) => fault.stage === "client"));
  assert(result.faults.some((fault) => fault.stage === "verify-client"));
  assert.equal(fs.statSync(path.join(value.directory, "client.bin")).size, 0);
  assert(fs.existsSync(path.join(value.directory, "direct-status.json")));
});

test("partial write followed by failure retains the actual prefix and refuses complete custody", (t) => {
  let first = true;
  const value = new RawWireCapture(path.join(root(t), "raw"), (fd, bytes, offset) => {
    if (first) {
      first = false;
      return fs.writeSync(fd, bytes, offset, 2);
    }
    throw new Error("synthetic ENOSPC");
  });
  start(value);
  assert.throws(() => value.observation.client(Buffer.from("abcdef"), 4n), /ENOSPC/);
  close(value);
  assert(!seal(value).rawCustodyComplete);
  assert.equal(read(value, "client.bin").toString("utf8"), "ab");
});

for (const file of [
  "client.bin",
  "chunks.jsonl",
  "intent.json",
  "process-start.json",
  "direct-status.json",
]) {
  test(`retained corruption of ${file} refuses custody and keeps the physical bytes`, (t) => {
    const value = capture(t);
    start(value);
    value.observation.client(Buffer.from("frame"), 4n);
    close(value);
    fs.appendFileSync(path.join(value.directory, file), Buffer.from([0xff]));
    assert(!seal(value).rawCustodyComplete);
    assert.equal(read(value, file).at(-1), 0xff);
  });
}

test("same-byte replacement of a stream cannot replace original FD identity", (t) => {
  const value = capture(t);
  start(value);
  value.observation.server(Buffer.from("payload"), 4n);
  close(value);
  const file = path.join(value.directory, "server.bin"),
    bytes = read(value, "server.bin");
  fs.renameSync(file, file + ".original");
  fs.writeFileSync(file, bytes);
  const result = seal(value);
  assert(!result.rawCustodyComplete);
  assert(result.faults.some((fault) => fault.stage === "verify-server"));
  assert.deepEqual(fs.readFileSync(file + ".original"), bytes);
});

test("raw file mode changes cannot silently alter capture custody", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  fs.chmodSync(path.join(value.directory, "server.bin"), 0o640);
  const result = seal(value);
  assert(!result.rawCustodyComplete);
  assert(result.faults.some((fault) => fault.stage === "verify-server"));
});

test("fresh directory and raw FD permissions are retained", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  assert(seal(value).rawCustodyComplete);
  assert.equal(fs.statSync(value.directory).mode & 0o777, 0o700);
  for (const name of [
    "client.bin",
    "server.bin",
    "stderr.bin",
    "chunks.jsonl",
    "direct-status.json",
    "custody.json",
  ])
    assert.equal(fs.statSync(path.join(value.directory, name)).mode & 0o777, 0o600);
});

test("symlink substitution refuses raw custody without following the link", (t) => {
  const value = capture(t);
  start(value);
  value.observation.stderr(Buffer.from("stderr"), 4n);
  close(value);
  const file = path.join(value.directory, "stderr.bin");
  fs.renameSync(file, file + ".original");
  fs.symlinkSync(file + ".original", file);
  assert(!seal(value).rawCustodyComplete);
  assert(fs.lstatSync(file).isSymbolicLink());
});

test("hash deadline exhaustion retains raw/status and fails without an unbounded stream read", (t) => {
  const value = capture(t);
  start(value);
  value.observation.server(Buffer.from([0xff]), 4n);
  close(value);
  const result = value.seal(true, [], Date.now() - 1);
  assert(!result.rawCustodyComplete);
  for (const label of ["client", "server", "stderr", "chunks"])
    assert(result.faults.some((fault) => fault.stage === `verify-${label}`));
  assert.deepEqual(read(value, "server.bin"), Buffer.from([0xff]));
  assert(fs.existsSync(path.join(value.directory, "direct-status.json")));
});

test("observer failure ledger independently refuses otherwise exact raw custody", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  const result = seal(value, [
    { stage: "client", firstError: new Error("hook failure"), occurrences: 1 },
  ]);
  assert(!result.rawCustodyComplete);
  assert.equal(result.faults.length, 0);
  assert.equal(result.hookFaults.length, 1);
});

test("premature seal leaves descriptors alive until actual close and original settlement", (t) => {
  const value = capture(t);
  start(value);
  assert.throws(() => seal(value), /stdio-close/);
  value.observation.server(Buffer.from("after premature seal"), 4n);
  close(value);
  assert.throws(() => value.seal(false, [], Date.now() + 10_000), /audit must settle/);
  value.observation.client(Buffer.from("finally"), 21n);
  assert(seal(value).rawCustodyComplete);
  assert.throws(() => seal(value));
});

test("missing actual spawn and nonmonotonic/post-close pipe events cannot qualify", (t) => {
  const missing = capture(t);
  close(missing);
  assert(!seal(missing).rawCustodyComplete);
  const value = capture(t);
  start(value);
  value.observation.server(Buffer.from("ok"), 4n);
  assert.throws(() => value.observation.client(Buffer.from("bad clock"), 3n), /monotonic/);
  close(value);
  assert.throws(() => value.observation.server(Buffer.from("bad late"), 21n), /stdio close/);
  const result = seal(value);
  assert(!result.rawCustodyComplete);
  assert.equal(result.faults.length, 2);
  assert.equal(read(value, "server.bin").toString("utf8"), "ok");
});

test("spawn failure evidence preserves primitive error and null PID/direct status without success credit", (t) => {
  const value = capture(t);
  value.observation.beforeSpawn(1n);
  value.observation.spawned({ pid: null, ns: 3n, spawnIntentNs: 2n });
  value.observation.processError({ name: "Error", message: "spawn ENOENT" }, 4n);
  value.observation.closed({ pid: null, code: -2, signal: null, ns: 5n });
  const result = seal(value);
  assert(result.rawCustodyComplete);
  assert.equal(result.direct.pid, null);
  assert.equal(result.productOutcomeAdmitted, false);
  assert.deepEqual(JSON.parse(read(value, "process-error.json").toString("utf8")) as unknown, {
    name: "Error",
    message: "spawn ENOENT",
    ns: "4",
  });
});

test("process-error corruption also refuses otherwise exact raw custody", (t) => {
  const value = capture(t);
  start(value);
  value.observation.processError({ name: "Error", message: "original error" }, 4n);
  close(value);
  fs.appendFileSync(path.join(value.directory, "process-error.json"), "changed");
  const result = seal(value);
  assert(!result.rawCustodyComplete);
  assert(!result.processErrorPersisted);
});

test("fresh physical directory is mandatory and original files are never overwritten", (t) => {
  const parent = root(t),
    existing = path.join(parent, "existing");
  fs.mkdirSync(existing);
  fs.writeFileSync(path.join(existing, "server.bin"), "original");
  assert.throws(() => new RawWireCapture(existing), /fresh owned/);
  assert.equal(fs.readFileSync(path.join(existing, "server.bin"), "utf8"), "original");
  const link = path.join(parent, "link");
  fs.symlinkSync(parent, link);
  assert.throws(() => new RawWireCapture(path.join(link, "raw")), /physical parent/);
});

for (const file of ["server.bin", "direct-status.json"]) {
  test(`FIFO substitution of ${file} refuses before a blocking content open`, (t) => {
    const value = capture(t);
    start(value);
    value.observation.server(Buffer.from("original"), 4n);
    close(value);
    const target = path.join(value.directory, file);
    fs.renameSync(target, target + ".original");
    execFileSync("/usr/bin/mkfifo", [target], { timeout: 1000 });
    assert(fs.lstatSync(target).isFIFO());
    const result = seal(value);
    assert(!result.rawCustodyComplete);
    assert(fs.lstatSync(target).isFIFO());
    assert(
      result.faults.some(
        (fault) =>
          fault.stage === (file === "server.bin" ? "verify-server" : "verify-direct-status.json"),
      ),
    );
  });
  test(`FIFO raced in after ${file} pre-lstat is nonblocking and refused by post-open fstat`, (t) => {
    const value = capture(t);
    start(value);
    value.observation.server(Buffer.from("original"), 4n);
    close(value);
    const target = path.join(value.directory, file),
      actual = fs.openSync;
    let substituted = false;
    t.mock.method(fs, "openSync", (name: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
      if (name === target && typeof flags === "number" && !substituted) {
        substituted = true;
        fs.renameSync(target, target + ".original");
        execFileSync("/usr/bin/mkfifo", [target], { timeout: 1000 });
        assert(
          (flags & fs.constants.O_NONBLOCK) !== 0,
          "raced FIFO open must not block the control itself",
        );
      }
      return actual(name, flags, mode);
    });
    const result = seal(value);
    assert(substituted);
    assert(!result.rawCustodyComplete);
    assert(fs.lstatSync(target).isFIFO());
    assert(
      result.faults.some(
        (fault) =>
          fault.stage === (file === "server.bin" ? "verify-server" : "verify-direct-status.json"),
      ),
    );
  });
}

test("replaced ancestor refuses every content open and custody write through that namespace", (t) => {
  const parent = root(t),
    holder = path.join(parent, "holder");
  fs.mkdirSync(holder);
  const value = new RawWireCapture(path.join(holder, "raw"));
  start(value);
  close(value);
  fs.renameSync(holder, holder + ".original");
  fs.mkdirSync(holder + ".external");
  fs.mkdirSync(path.join(holder + ".external", "raw"));
  fs.symlinkSync(holder + ".external", holder);
  let opens = 0;
  const intercepted = t.mock.method(fs, "openSync", () => {
    opens += 1;
    throw new Error("forbidden refused-namespace content open");
  });
  const result = seal(value);
  intercepted.mock.restore();
  assert(!result.rawCustodyComplete);
  assert(!result.custodyFilePersisted);
  assert.equal(opens, 0);
  assert.deepEqual(fs.readdirSync(path.join(holder + ".external", "raw")), []);
  assert(fs.existsSync(path.join(holder + ".original", "raw", "direct-status.json")));
});

for (const stage of ["spawn", "error", "close"]) {
  test(`callback ${stage} metadata refuses a replaced raw directory before creating external files`, (t) => {
    const value = capture(t);
    if (stage === "spawn") value.observation.beforeSpawn(1n);
    else start(value);
    const moved = value.directory + ".original",
      outside = value.directory + ".external";
    fs.renameSync(value.directory, moved);
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, value.directory);
    if (stage === "spawn")
      assert.throws(
        () => value.observation.spawned({ pid: 123, ns: 3n, spawnIntentNs: 2n }),
        /physical directory identity/,
      );
    if (stage === "error")
      assert.throws(
        () => value.observation.processError({ name: "Error", message: "original" }, 4n),
        /physical directory identity/,
      );
    assert.throws(() => close(value), /physical directory identity/);
    value.observation.client(Buffer.from("original finally bytes"), 21n);
    const result = seal(value);
    assert(!result.rawCustodyComplete);
    assert(!result.custodyFilePersisted);
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(fs.readFileSync(path.join(moved, "client.bin"), "utf8"), "original finally bytes");
  });
}

test("callback refuses a symlinked ancestor even when the final directory inode is unchanged", (t) => {
  const parent = root(t),
    holder = path.join(parent, "holder");
  fs.mkdirSync(holder);
  const value = new RawWireCapture(path.join(holder, "raw"));
  start(value);
  fs.renameSync(holder, holder + ".moved");
  fs.symlinkSync(holder + ".moved", holder);
  assert.throws(() => close(value), /physical directory identity/);
  assert(!seal(value).rawCustodyComplete);
  assert(!fs.existsSync(path.join(holder + ".moved", "raw", "direct-status.json")));
});

/** A real read is performed first, then the deterministic clock advances at the selected IO boundary. */
function afterRead(
  t: TestContext,
  effect: (fd: number, result: number, requested: number) => void,
): void {
  const actual = fs.readSync;
  function intercepted(
    fd: number,
    buffer: NodeJS.ArrayBufferView,
    offset: number,
    length: number,
    position: fs.ReadPosition | null,
  ): number;
  function intercepted(
    fd: number,
    buffer: NodeJS.ArrayBufferView,
    options?: fs.ReadOptions,
  ): number;
  function intercepted(
    fd: number,
    buffer: NodeJS.ArrayBufferView,
    offsetOrOptions?: number | fs.ReadOptions,
    length?: number,
    position?: fs.ReadPosition | null,
  ): number {
    const result =
      typeof offsetOrOptions === "number"
        ? actual(
            fd,
            buffer,
            offsetOrOptions,
            length ?? buffer.byteLength - offsetOrOptions,
            position ?? null,
          )
        : actual(fd, buffer, offsetOrOptions);
    effect(fd, result, length ?? buffer.byteLength);
    return result;
  }
  t.mock.method(fs, "readSync", intercepted);
}

for (const target of ["direct-status.json", "chunks.jsonl"]) {
  test(`deadline advancing at ${target} final EOF cannot return complete custody`, (t) => {
    let now = 100;
    const value = new RawWireCapture(path.join(root(t), "raw"), undefined, () => now);
    start(value);
    value.observation.server(Buffer.from("raw"), 4n);
    close(value);
    const inode = fs.statSync(path.join(value.directory, target), { bigint: true }).ino;
    afterRead(t, (fd, result) => {
      if (result === 0 && fs.fstatSync(fd, { bigint: true }).ino === inode) now = 200;
    });
    const result = value.seal(true, [], 200);
    assert(!result.rawCustodyComplete);
    assert(
      result.faults.some(
        (fault) =>
          fault.stage ===
          (target === "chunks.jsonl" ? "verify-chunks" : "verify-direct-status.json"),
      ),
    );
    assert.equal(result.sealReturnedAtMs, 200);
  });
}

test("deadline crossing during receipt persistence cannot leave a positive disk snapshot or returned admission", (t) => {
  const directory = path.join(root(t), "raw");
  const value = new RawWireCapture(directory, undefined, () =>
    fs.existsSync(path.join(directory, "custody.json")) ? 200 : 100,
  );
  start(value);
  close(value);
  const result = value.seal(true, [], 200);
  assert(!result.rawCustodyComplete);
  assert(result.custodyFilePersisted);
  assert(result.faults.some((fault) => fault.stage === "final-deadline"));
  const disk: unknown = JSON.parse(read(value, "custody.json").toString("utf8"));
  assert.equal((disk as { rawCustodyComplete: unknown }).rawCustodyComplete, false);
});

test("successful raw custody requires post-persistence return; disk snapshot remains nonadmitting", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  const result = seal(value);
  assert(result.rawCustodyComplete && result.custodyFilePersisted);
  assert(
    result.sealReturnedAtMs !== null && result.sealReturnedAtMs < result.verificationDeadlineMs,
  );
  const disk: unknown = JSON.parse(read(value, "custody.json").toString("utf8"));
  assert.equal((disk as { rawCustodyComplete: unknown }).rawCustodyComplete, false);
});

test("metadata verification requests at most expected length plus one byte", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  const file = path.join(value.directory, "direct-status.json"),
    size = fs.statSync(file).size;
  const inode = fs.statSync(file, { bigint: true }).ino;
  let witnessed = false;
  afterRead(t, (fd, _result, requested) => {
    if (fs.fstatSync(fd, { bigint: true }).ino === inode) {
      witnessed = true;
      assert(requested <= size + 1);
    }
  });
  assert(seal(value).rawCustodyComplete);
  assert(witnessed);
});

for (const target of ["server.bin", "direct-status.json"]) {
  for (const mutation of ["same-inode overwrite", "same-byte path replacement"]) {
    test(`${target} ${mutation} immediately after EOF cannot leave complete retained-byte custody`, (t) => {
      const value = capture(t);
      start(value);
      value.observation.server(Buffer.from("original bytes"), 4n);
      close(value);
      const file = path.join(value.directory, target),
        original = fs.readFileSync(file),
        inode = fs.statSync(file, { bigint: true }).ino;
      let changed = false;
      afterRead(t, (fd, result) => {
        if (!changed && result === 0 && fs.fstatSync(fd, { bigint: true }).ino === inode) {
          changed = true;
          if (mutation === "same-inode overwrite") {
            fs.writeFileSync(file, Buffer.alloc(original.length, 0x5a));
            fs.utimesSync(file, 1, 1);
            assert.equal(fs.statSync(file, { bigint: true }).ino, inode);
          } else {
            fs.renameSync(file, file + ".original");
            fs.writeFileSync(file, original);
            assert.notEqual(fs.statSync(file, { bigint: true }).ino, inode);
          }
        }
      });
      const result = seal(value);
      assert(changed);
      assert(!result.rawCustodyComplete);
      assert(
        result.faults.some(
          (fault) =>
            fault.stage ===
            (target === "server.bin" ? "verify-server" : "verify-direct-status.json"),
        ),
      );
      assert.deepEqual(
        fs.readFileSync(file),
        mutation === "same-inode overwrite" ? Buffer.alloc(original.length, 0x5a) : original,
      );
    });
  }
}

test("a previously verified stream changing during a later file read refuses final custody", (t) => {
  const value = capture(t);
  start(value);
  value.observation.server(Buffer.from("original bytes"), 4n);
  close(value);
  const chunks = path.join(value.directory, "chunks.jsonl"),
    server = path.join(value.directory, "server.bin");
  const inode = fs.statSync(chunks, { bigint: true }).ino;
  let changed = false;
  afterRead(t, (fd, result) => {
    if (!changed && result === 0 && fs.fstatSync(fd, { bigint: true }).ino === inode) {
      changed = true;
      fs.writeFileSync(server, "different byte");
      fs.utimesSync(server, 1, 1);
    }
  });
  const result = seal(value);
  assert(changed);
  assert(!result.rawCustodyComplete);
  assert(result.faults.some((fault) => fault.stage === "final-retained-stability"));
  assert.equal(fs.readFileSync(server, "utf8"), "different byte");
});

test("metadata changed during receipt persistence refuses final retained-version admission", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  const actual = fs.fsyncSync;
  let changed = false;
  t.mock.method(fs, "fsyncSync", (fd: number) => {
    actual(fd);
    if (!changed && fs.existsSync(path.join(value.directory, "custody.json"))) {
      changed = true;
      fs.writeFileSync(path.join(value.directory, "intent.json"), "changed after verification");
    }
  });
  const result = seal(value);
  assert(changed);
  assert(!result.rawCustodyComplete);
  assert(result.faults.some((fault) => fault.stage === "final-retained-stability"));
});

test("directory replacement during receipt persistence refuses before final named-content probes", (t) => {
  const value = capture(t);
  start(value);
  close(value);
  const actual = fs.fsyncSync,
    moved = value.directory + ".moved",
    outside = value.directory + ".outside";
  let changed = false;
  t.mock.method(fs, "fsyncSync", (fd: number) => {
    actual(fd);
    if (!changed && fs.existsSync(path.join(value.directory, "custody.json"))) {
      changed = true;
      fs.renameSync(value.directory, moved);
      fs.mkdirSync(outside);
      fs.symlinkSync(outside, value.directory);
    }
  });
  const result = seal(value);
  assert(changed);
  assert(!result.rawCustodyComplete);
  assert(result.faults.some((fault) => fault.stage === "final-retained-stability"));
  assert.deepEqual(fs.readdirSync(outside), []);
  assert(fs.existsSync(path.join(moved, "custody.json")));
});
