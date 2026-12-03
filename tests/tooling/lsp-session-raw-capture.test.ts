import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  assert.equal(result.faults.filter((fault) => fault.stage.startsWith("verify-")).length, 4);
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
