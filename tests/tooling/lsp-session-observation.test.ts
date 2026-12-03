/** Simulated streams/events only; these controls never spawn a product/native/OS child. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithoutStdio,
} from "node:child_process";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import {
  attachLspObservation as attachSourceObservation,
  beforeObservedLspSpawn,
  observeLspClientFrame,
  sessionObservationFaults,
  type LspSessionObservation,
  type ObservableLspProcess,
} from "./support/lsp/session-observation.ts";

class SimulatedProcess extends EventEmitter implements ObservableLspProcess {
  readonly pid = 12345;
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
}
function attachLspObservation(child: ObservableLspProcess, observer?: LspSessionObservation): void {
  attachSourceObservation(child, observer, process.hrtime.bigint());
}
function observation(changes: Partial<LspSessionObservation> = {}): LspSessionObservation {
  return {
    beforeSpawn: () => {},
    spawned: () => {},
    client: () => {},
    server: () => {},
    stderr: () => {},
    processError: () => {},
    closed: () => {},
    ...changes,
  };
}

test("actual ChildProcess types fit the readonly observer input without a cast or child launch", () => {
  const typed: (child: ChildProcessWithoutNullStreams, observer?: LspSessionObservation) => void =
    attachSourceObservation;
  assert.equal(typeof typed, "function");
});
test("evaluated all-pipe spawn options retain the original non-null stream return type without execution", () => {
  const typed: (
    command: string,
    args: string[],
    options: SpawnOptionsWithoutStdio,
  ) => ChildProcessWithoutNullStreams = spawn;
  assert.equal(typeof typed, "function");
});

test("absent observation leaves the existing streams and lifecycle listeners untouched", () => {
  const child = new SimulatedProcess();
  beforeObservedLspSpawn();
  attachLspObservation(child);
  observeLspClientFrame(child, "original");
  assert.equal(child.listenerCount("close"), 0);
  assert.equal(child.stdout.listenerCount("data"), 0);
  assert.equal(child.stderr.listenerCount("data"), 0);
});
test("actual monotonic hook clocks and closed code/signal are exposed in event order", () => {
  const rows: Array<{ stage: string; ns: bigint }> = [];
  const observer = observation({
    beforeSpawn: (ns) => {
      rows.push({ stage: "before", ns });
    },
    spawned: (value) => {
      assert.equal(value.pid, 12345);
      rows.push({ stage: "spawn", ns: value.ns });
    },
    client: (_, ns) => {
      rows.push({ stage: "client", ns });
    },
    server: (_, ns) => {
      rows.push({ stage: "server", ns });
    },
    closed: (value) => {
      assert.equal(value.code, 0);
      assert.equal(value.signal, null);
      rows.push({ stage: "close", ns: value.ns });
    },
  });
  const child = new SimulatedProcess();
  beforeObservedLspSpawn(observer);
  attachLspObservation(child, observer);
  observeLspClientFrame(child, "request");
  child.stdout.emit("data", Buffer.from("response"));
  child.emit("close", 0, null);
  assert.deepEqual(
    rows.map((row) => row.stage),
    ["before", "spawn", "client", "server", "close"],
  );
  for (let index = 1; index < rows.length; index += 1)
    assert(rows[index]!.ns >= rows[index - 1]!.ns);
  assert.deepEqual(sessionObservationFaults(observer), []);
});
test("private server/stderr buffer copies protect every byte seen by original listeners", () => {
  const child = new SimulatedProcess(),
    observer = observation({
      server: (bytes) => {
        assert.equal(bytes.byteOffset, 0);
        assert.equal(bytes.buffer.byteLength, bytes.byteLength);
        new Uint8Array(bytes.buffer).fill(0);
      },
      stderr: (bytes) => {
        assert.equal(bytes.byteOffset, 0);
        assert.equal(bytes.buffer.byteLength, bytes.byteLength);
        new Uint8Array(bytes.buffer).fill(0);
      },
    });
  attachLspObservation(child, observer);
  const actualServer: Buffer[] = [],
    actualStderr: Buffer[] = [];
  child.stdout.on("data", (bytes: Buffer) => actualServer.push(Buffer.from(bytes)));
  child.stderr.on("data", (bytes: Buffer) => actualStderr.push(Buffer.from(bytes)));
  const server = Buffer.from([0, 255, 239, 187, 191, 10]),
    stderr = Buffer.from("original stderr\r\n");
  child.stdout.emit("data", server);
  child.stderr.emit("data", stderr);
  assert.deepEqual(actualServer, [server]);
  assert.deepEqual(actualStderr, [stderr]);
  assert.equal(server[1], 255);
  assert.deepEqual(sessionObservationFaults(observer), []);
});
test("client observation receives exact UTF8 bytes without mutation of the original string write", () => {
  const child = new SimulatedProcess(),
    rows: Buffer[] = [],
    original = "Content-Length: 8\r\n\r\n雪\ud800",
    observer = observation({
      client: (bytes) => {
        rows.push(Buffer.from(bytes));
        assert.equal(bytes.byteOffset, 0);
        assert.equal(bytes.buffer.byteLength, bytes.byteLength);
        new Uint8Array(bytes.buffer).fill(0);
      },
    });
  attachLspObservation(child, observer);
  observeLspClientFrame(child, original);
  assert.deepEqual(rows, [Buffer.from(original, "utf8")]);
  assert(original.endsWith("雪\ud800"));
  assert.deepEqual(sessionObservationFaults(observer), []);
});
test("spawn intent is supplied after pre-spawn callback work and retained separately from delivery", () => {
  const child = new SimulatedProcess();
  let callbackFinished = 0n,
    recorded = 0n,
    delivered = 0n;
  const observer = observation({
    beforeSpawn: () => {
      callbackFinished = process.hrtime.bigint();
    },
    spawned: (value) => {
      recorded = value.spawnIntentNs;
      delivered = value.ns;
    },
  });
  beforeObservedLspSpawn(observer);
  const intent = process.hrtime.bigint();
  attachSourceObservation(child, observer, intent);
  assert.equal(recorded, intent);
  assert(recorded >= callbackFinished);
  assert(delivered >= intent);
  assert.deepEqual(sessionObservationFaults(observer), []);
});
test("missing and future intent clocks fail observation without fabricating a timestamp", () => {
  for (const intent of [undefined, process.hrtime.bigint() + 1000000000000n]) {
    const child = new SimulatedProcess();
    let delivered = false,
      core = false;
    const observer = observation({
      spawned: () => {
        delivered = true;
      },
    });
    attachSourceObservation(child, observer, intent);
    child.stdout.on("data", () => {
      core = true;
    });
    child.stdout.emit("data", Buffer.from("original"));
    assert.equal(delivered, false);
    assert.equal(core, true);
    assert.equal(sessionObservationFaults(observer)[0]!.stage, "spawned");
  }
});
test("each exposed byte buffer has a distinct exact-size backing store", () => {
  const stores: ArrayBufferLike[] = [],
    child = new SimulatedProcess(),
    observer = observation({
      client: (bytes) => {
        stores.push(bytes.buffer);
      },
      server: (bytes) => {
        stores.push(bytes.buffer);
      },
      stderr: (bytes) => {
        stores.push(bytes.buffer);
      },
    });
  attachLspObservation(child, observer);
  observeLspClientFrame(child, "one");
  observeLspClientFrame(child, "two");
  child.stdout.emit("data", Buffer.from("srv"));
  child.stderr.emit("data", Buffer.from("err"));
  assert.equal(new Set(stores).size, 4);
  assert(stores.every((store) => store.byteLength === 3));
});
test("all synchronous observer failures retain identity while original events keep running", () => {
  const error = new Error("observer failure"),
    fail = () => {
      throw error;
    },
    observer = observation({
      beforeSpawn: fail,
      spawned: fail,
      client: fail,
      server: fail,
      stderr: fail,
      processError: fail,
      closed: fail,
    });
  const child = new SimulatedProcess(),
    core: string[] = [];
  beforeObservedLspSpawn(observer);
  attachLspObservation(child, observer);
  child.stdout.on("data", () => core.push("server"));
  child.stderr.on("data", () => core.push("stderr"));
  child.once("error", () => core.push("error"));
  child.once("close", () => core.push("close"));
  observeLspClientFrame(child, "request");
  core.push("write");
  child.stdout.emit("data", Buffer.from("server"));
  child.stderr.emit("data", Buffer.from("stderr"));
  child.emit("error", new Error("original error"));
  child.emit("close", 1, "SIGTERM");
  assert.deepEqual(core, ["write", "server", "stderr", "error", "close"]);
  const faults = sessionObservationFaults(observer);
  assert.equal(faults.length, 7);
  for (const fault of faults) assert.equal(fault.firstError, error);
});
test("undefined thrown values stay present and repeated faults keep bounded per-stage metadata", () => {
  const child = new SimulatedProcess(),
    observer = observation({
      client: () => {
        throw undefined;
      },
    });
  attachLspObservation(child, observer);
  for (let index = 0; index < 1000; index += 1) observeLspClientFrame(child, "request");
  const faults = sessionObservationFaults(observer);
  assert.equal(faults.length, 1);
  assert.equal(faults[0]!.occurrences, 1000);
  assert(Object.hasOwn(faults[0]!, "firstError"));
  assert.equal(faults[0]!.firstError, undefined);
});
test("observer identity snapshots are immutable and preserve the original native error", () => {
  const error = new Error("original native error"),
    child = new SimulatedProcess(),
    observer = observation({
      spawned: (value) => {
        Object.assign(value, { pid: -1 });
      },
      processError: (value) => {
        Object.assign(value, { message: "mutated" });
      },
    });
  attachLspObservation(child, observer);
  let original: Error | undefined;
  child.once("error", (value: Error) => {
    original = value;
  });
  child.emit("error", error);
  assert.equal(original, error);
  assert.equal(error.message, "original native error");
  assert.equal(sessionObservationFaults(observer).length, 2);
});
test("duplicate attachment and cross-process reuse fail observation without extra listeners", () => {
  const first = new SimulatedProcess(),
    second = new SimulatedProcess(),
    observer = observation();
  attachLspObservation(first, observer);
  const listeners = first.stdout.listenerCount("data");
  attachLspObservation(first, observer);
  attachLspObservation(second, observer);
  assert.equal(first.stdout.listenerCount("data"), listeners);
  assert.equal(second.stdout.listenerCount("data"), 0);
  assert.equal(sessionObservationFaults(observer)[0]!.occurrences, 2);
});
test("fault snapshots cannot clear or overwrite the owner's retained original fault", () => {
  const observer = observation({
    beforeSpawn: () => {
      throw new Error("retained");
    },
  });
  beforeObservedLspSpawn(observer);
  const first = sessionObservationFaults(observer);
  assert.throws(() => Object.assign(first[0]!, { occurrences: 0 }));
  first.slice().pop();
  assert.equal(sessionObservationFaults(observer)[0]!.occurrences, 1);
});
test("asynchronous observer callbacks are refused immediately and their rejection is contained", async () => {
  const child = new SimulatedProcess(),
    observer = observation({
      client: async () => {
        throw new Error("async observer failure");
      },
    });
  attachLspObservation(child, observer);
  observeLspClientFrame(child, "original");
  assert.equal(sessionObservationFaults(observer).length, 1);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sessionObservationFaults(observer)[0]!.occurrences, 2);
});
test("private non-UTF8 data stays literal and callback failure cannot change event delivery", () => {
  const child = new SimulatedProcess(),
    captured: Buffer[] = [],
    observer = observation({
      server: (bytes) => {
        captured.push(bytes);
        throw new Error("after capture");
      },
    });
  attachLspObservation(child, observer);
  const bytes = Buffer.from([255, 0, 128]),
    seen: Buffer[] = [];
  child.stdout.on("data", (value: Buffer) => seen.push(value));
  child.stdout.emit("data", bytes);
  assert.deepEqual(captured, [bytes]);
  assert.deepEqual(seen, [bytes]);
  assert.notEqual(captured[0], bytes);
  assert.equal(sessionObservationFaults(observer)[0]!.stage, "server");
});
test("attempted writes after actual close remain observable until the original client settles", () => {
  const child = new SimulatedProcess(),
    bytes: Buffer[] = [],
    observer = observation({
      client: (value) => {
        bytes.push(value);
      },
    });
  attachLspObservation(child, observer);
  child.emit("close", 0, null);
  observeLspClientFrame(child, "late original attempted write");
  assert.deepEqual(bytes, [Buffer.from("late original attempted write")]);
});
