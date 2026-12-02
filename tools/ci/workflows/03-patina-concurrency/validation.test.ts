import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertAdversarial,
  assertBlocks,
  assertCentral,
  assertCorpus,
  assertMeter,
  assertNativeIdentity,
  assertPacket,
  assertReceipt,
  assertResources,
  assertSafeQualification,
  assertSourceIdentity,
  json,
} from "./validation.ts";

const home = path.dirname(fileURLToPath(import.meta.url));
const hash = "a".repeat(64);
const token = "b".repeat(32);
const packet = (index = 0) => ({
  filename: `source-${index}.vue`,
  diagnostics: [],
  errorCount: 0,
  warningCount: 0,
});

test("full packet guards reject count drift, invalid locations and lost diagnostics", () => {
  assertPacket(packet());
  assert.throws(() => assertPacket({ ...packet(), errorCount: 1 }));
  const diagnostic = {
    rule: "rule",
    message: "message",
    severity: "warning",
    help: null,
    fix: null,
    location: { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 } },
  };
  const value = { ...packet(), warningCount: 1, diagnostics: [diagnostic] };
  assertPacket(value);
  assert.throws(() => assertPacket({ ...value, diagnostics: [] }));
  assert.throws(() =>
    assertPacket({
      ...value,
      diagnostics: [
        {
          ...diagnostic,
          location: { ...diagnostic.location, start: { line: 0, column: 1, offset: 0 } },
        },
      ],
    }),
  );
});

test("corpus guards refuse missing files, duplicate workers and reordered worker positions", () => {
  const workers = Array.from({ length: 8 }, (_, index) => ({
    index,
    status: 0,
    signal: null,
    goBudget: null,
    result: {
      helperSha256: hash,
      nativeToken: token,
      rows: Array.from({ length: index === 0 ? 72 : 71 }, (_, position) => ({
        shard: index,
        position,
        milliseconds: 10,
        packet: packet(index + position * 8),
      })),
    },
  }));
  const rows = workers
    .flatMap((worker) => worker.result.rows)
    .sort((a, b) => a.packet.filename.localeCompare(b.packet.filename));
  const value = { condition: "A1", helperSha256: hash, cpus: 16, shards: 8, workers, rows };
  assertCorpus(value);
  assert.throws(() => assertCorpus({ ...value, rows: rows.slice(1) }));
  assert.throws(() =>
    assertCorpus({ ...value, workers: [workers[0], workers[0], ...workers.slice(2)] }),
  );
  const changed = structuredClone(value);
  changed.workers[0]!.result.rows[0]!.position = 1;
  assert.throws(() => assertCorpus(changed));
});

test("observer qualification rejects all gaps, absent cadence, incomplete IO and reused PID lifetimes", () => {
  const cpu = {
    pid: 42,
    startTicks: 120,
    selfUserTicks: 10,
    selfSystemTicks: 2,
    waitedChildUserTicks: 500,
    waitedChildSystemTicks: 50,
  };
  const io = {
    rchar: 10,
    wchar: 20,
    syscr: 2,
    syscw: 3,
    read_bytes: 0,
    write_bytes: 0,
    cancelled_write_bytes: 0,
  };
  const value = {
    pid: 42,
    startTicks: 120,
    rows: 3,
    validCpuIoRows: 2,
    counterGaps: 1,
    cadenceRows: 1,
    clockTicksPerSecond: 100,
    first: cpu,
    last: cpu,
    firstIo: io,
    lastIo: io,
    qualified: true,
    captureChanged: false,
  };
  assertMeter(value, 42); // A partial gap remains visible and does not erase valid samples.
  assert.throws(() => assertMeter({ ...value, validCpuIoRows: 0, counterGaps: 3 }, 42));
  assert.throws(() => assertMeter({ ...value, cadenceRows: 0 }, 42));
  assert.throws(() => assertMeter({ ...value, lastIo: { read_bytes: 0 } }, 42));
  assert.throws(() => assertMeter({ ...value, last: { ...cpu, startTicks: 121 } }, 42));
  assert.throws(() => assertMeter({ ...value, last: { ...cpu, pid: 43 } }, 42));
  assert.throws(() => assertMeter({ ...value, last: { ...cpu, selfUserTicks: 9 } }, 42));
});

test("receipt, resource and native identity guards reject missing or fabricated measurements", () => {
  assertReceipt({
    commandStartedAt: 10,
    commandFinishedAt: 11,
    commandReturnCode: 0,
    observationWalltimeSeconds: { source: 0.1 },
    observerFileHash: { bytes: 12, seconds: 0.01 },
  });
  assert.throws(() =>
    assertReceipt({ commandStartedAt: 10, commandFinishedAt: 9, commandReturnCode: 0 }),
  );
  assert.throws(() =>
    assertResources({
      interval_ms: 50,
      samples: 0,
      sampled_native_actors: 0,
      actors: [],
      peaks: {},
    }),
  );
  assertNativeIdentity({ kind: "native", token });
  assert.throws(() => assertNativeIdentity({ kind: "wasm", token }));
  assert.throws(() => assertNativeIdentity({ kind: "native", token: "unknown" }));
  assert.throws(() => assertSourceIdentity({ head: "unknown", tree: "unknown" }));
  assert.throws(() =>
    assertAdversarial(Array.from({ length: 14 }, () => ({ name: "same", packet: packet() }))),
  );
});

test("frozen protocols require all36 passes, both six-block cohorts and all4 safe contexts", () => {
  const central = json(path.join(home, "central-protocol.json"));
  assertCentral(central);
  assert.throws(() => assertCentral({ ...central, fixedPasses: 18 }));
  assert.throws(() => assertCentral({ ...central, expectedNativePackets: 10242 }));
  const blocks = json(path.join(home, "protocol.json"));
  assertBlocks(blocks);
  assert.throws(() => assertBlocks({ ...blocks, blocks: blocks.blocks.slice(1) }));
  assert.throws(() => assertBlocks({ ...blocks, cohorts: blocks.cohorts.slice(1) }));
  const safe = json(path.join(home, "safe-base-qualification.json"));
  assertSafeQualification(safe, central.source.finalBase);
  assert.throws(() =>
    assertSafeQualification({ ...Object(safe), contexts: [] }, central.source.finalBase),
  );
});
