import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  parseJson,
} from "../../tools/support/json-value.ts";
import {
  hash,
  timedMessages,
  type Chunk,
} from "../../tests/performance/support/current-baseline/wire.ts";
import { disposition, type Fixture, type Row } from "./plan.ts";

export const endpointNames = [
  "initializeNs",
  "firstLinkedNs",
  "warmP95Ns",
  "postEditNs",
  "sampledMaxRssKiB",
] as const;
export type Values = Record<(typeof endpointNames)[number], string>;
export type Sample = { row: Row; values: Values; sampling: unknown };
const positive = (value: string): bigint => {
  assert(/^[1-9]\d*$/.test(value));
  return BigInt(value);
};
const delta = (a: string, b: string): string => {
  const value = BigInt(b) - BigInt(a);
  assert(value > 0n);
  return value.toString();
};
const read = (root: string, name: string): Buffer => {
  const file = path.join(root, name);
  assert(fs.lstatSync(file).isFile());
  assert.equal(fs.realpathSync(file), path.resolve(file));
  return fs.readFileSync(file);
};
const json = (root: string, name: string): unknown =>
  parseJson(new TextDecoder("utf-8", { fatal: true }).decode(read(root, name)));
const jsonl = (root: string, name: string): unknown[] => {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(read(root, name));
  assert(text.endsWith("\n"));
  return text.trimEnd().split("\n").map(parseJson);
};

export function readSample(options: {
  root: string;
  row: Row;
  fixture: Fixture;
  protocolHash: string;
  revision: string;
  elfSha256: string;
  initialize: unknown;
}): Sample {
  const { root, row, fixture, protocolHash, revision, elfSha256 } = options;
  const command = path.join(root, "command");
  assert.deepEqual(read(command, "session.status"), Buffer.from("0\n"));
  const exit = asRecord(json(command, "session.exit.json")),
    group = asRecord(json(command, "session.group.json"));
  assert.equal(exit.code, 0);
  assert.equal(exit.signal, null);
  assert.equal(exit.spawnError, null);
  assert.equal(exit.deadlineFired, false);
  assert.equal(group.drained, true);
  assert.equal(group.neededCleanup, false);
  assert.equal(asRecord(json(root, "capture.json")).passed, true);
  for (const stream of ["stdout", "stderr"])
    assert(read(command, `session.${stream}`).length <= 64 * 1024 * 1024);
  const output = path.join(root, "observer"),
    outcome = asRecord(json(output, "outcome.json"));
  assert.equal(outcome.protocolHash, protocolHash);
  assert.deepEqual(outcome.row, row);
  assert.deepEqual(outcome.selection, disposition(row));
  assert.deepEqual(outcome.errors, []);
  assert.equal(outcome.exitedGracefully, true);
  assert.equal(outcome.stdoutEOFObserved, true);
  const process = asRecord(json(output, "process.json"));
  assert.equal(process.exitStatus, 0);
  assert.equal(process.signal, null);
  assert.equal(process.processError, null);
  assert.deepEqual(process.sampler, { code: 0, signal: null, error: null });
  const launch = asRecord(json(output, "launch.json")),
    receipt = asRecord(launch.receipt),
    expected = asRecord(launch.expected);
  assert.equal(receipt.recipe, "cargo build --release -p vize");
  for (const value of [receipt, expected]) {
    assert.equal(value.sourceRevision, revision);
    assert.equal(value.binarySha256, elfSha256);
    assert.equal(value.binaryPath, "target/ci/vize");
  }
  const probe = asRecord(launch.versionProbe);
  assert.equal(probe.exitStatus, 0);
  assert.equal(probe.signal, null);
  assert.equal(probe.processError, null);
  const probeText = asString(probe.stdoutBase64),
    probeBytes = Buffer.from(probeText, "base64");
  assert.equal(probeBytes.toString("base64"), probeText);
  assert.equal(
    new TextDecoder("utf-8", { fatal: true }).decode(probeBytes).trim(),
    receipt.cliVersion,
  );
  const records = jsonl(output, "chunks.jsonl").map((value) => asRecord(value)),
    streams = asRecord(process.streams);
  const timed = (stream: "client" | "server") => {
    const bytes = read(output, `${stream}.bin`),
      meta = asRecord(streams[stream]);
    assert.equal(meta.bytes, bytes.length);
    assert.equal(meta.sha256, hash(bytes));
    const chunks: Chunk[] = records
      .filter((record) => record.stream === stream)
      .map((record) => ({
        start: asNumber(record.start),
        end: asNumber(record.end),
        ns: asString(record.ns),
      }));
    return timedMessages(bytes, chunks);
  };
  const client = timed("client"),
    server = timed("server");
  const stderr = read(output, "stderr.bin"),
    stderrMeta = asRecord(streams.stderr);
  assert.equal(stderr.length, stderrMeta.bytes);
  assert.equal(hash(stderr), stderrMeta.sha256);
  let stderrOffset = 0,
    stderrNs = -1n;
  for (const record of records.filter((record) => record.stream === "stderr")) {
    assert.equal(record.start, stderrOffset);
    stderrOffset = asNumber(record.end);
    assert(
      Number.isSafeInteger(stderrOffset) &&
        stderrOffset > asNumber(record.start) &&
        stderrOffset <= stderr.length,
    );
    const ns = BigInt(asString(record.ns));
    assert(ns >= stderrNs);
    stderrNs = ns;
  }
  assert.equal(stderrOffset, stderr.length);
  assert(
    records.every((record) => ["client", "server", "stderr"].includes(asString(record.stream))),
  );
  assert.equal(client.length, 136);
  assert.equal(server.length, 135);
  const responses = server.filter((entry) => entry.message.method === undefined);
  assert.deepEqual(
    responses.map((entry) => entry.message.id),
    Array.from({ length: 132 }, (_, i) => i + 1),
  );
  assert.deepEqual(responses[0]!.message, options.initialize);
  const uri = asString(asRecord(asRecord(client[2]!.message.params).textDocument).uri);
  const config = asRecord(json(root, "config.json")),
    workspace = asString(config.workspace);
  const initialized = client[0]!.message,
    params = asRecord(initialized.params),
    pid = asNumber(params.processId);
  assert(Number.isSafeInteger(pid) && pid > 0);
  assert.equal(pid, outcome.observerPid);
  assert.equal(uri, pathToFileURL(path.join(workspace, "App.vue")).href);
  const { native } = disposition(row);
  assert.deepEqual(initialized, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      processId: pid,
      rootUri: pathToFileURL(workspace).href,
      capabilities: {
        textDocument: {
          completion: { completionItem: { documentationFormat: ["markdown", "plaintext"] } },
        },
      },
      initializationOptions: {
        editor: true,
        lint: false,
        typecheck: false,
        ecosystem: false,
        ...(native === undefined ? {} : { nativeLinkedEditing: native }),
      },
      workspaceFolders: [{ uri: pathToFileURL(workspace).href, name: path.basename(workspace) }],
    },
  });
  assert.deepEqual(client[1]!.message, { jsonrpc: "2.0", method: "initialized", params: {} });
  assert.deepEqual(client[2]!.message, {
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: {
      textDocument: { uri, languageId: "vue", version: 1, text: fixture.before.toString("utf8") },
    },
  });
  for (let index = 2; index <= 131; index++) {
    const request = client[index === 131 ? 133 : index + 1]!,
      after = index === 131;
    const position = after
      ? fixture.afterRequest.position
      : index === 2 || (index - 3) % 2 === 0
        ? fixture.beforeRequest.position
        : fixture.beforeRequest.closingPosition;
    assert.deepEqual(request.message, {
      jsonrpc: "2.0",
      id: index,
      method: "textDocument/linkedEditingRange",
      params: { textDocument: { uri }, position },
    });
    assert.deepEqual(responses[index - 1]!.message, {
      jsonrpc: "2.0",
      id: index,
      result: after ? fixture.afterRequest.result : fixture.beforeRequest.result,
    });
  }
  assert.deepEqual(client[132]!.message, {
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: fixture.after.toString("utf8") }],
    },
  });
  assert.deepEqual(client[134]!.message, { jsonrpc: "2.0", id: 132, method: "shutdown" });
  assert.deepEqual(client[135]!.message, { jsonrpc: "2.0", method: "exit" });
  assert.deepEqual(responses[131]!.message, { jsonrpc: "2.0", id: 132, result: null });
  const notifications = server
    .filter((entry) => entry.message.method !== undefined)
    .map((entry) => entry.message);
  assert.deepEqual(
    outcome.responses,
    responses.map((entry) => entry.message),
  );
  assert.deepEqual(
    outcome.notifications,
    notifications.map((entry) => ({ method: entry.method, params: entry.params })),
  );
  assert.deepEqual(notifications, [
    {
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: { message: "vize_maestro LSP server initialized", type: 3 },
    },
    ...[1, 2].map((version) => ({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { diagnostics: [], uri, version },
    })),
  ]);
  const start = asRecord(json(output, "process-start.json")),
    rss = jsonl(output, "rss.jsonl").map((value) => asRecord(value));
  const first = rss[0]!,
    finish = rss.at(-1)!;
  assert.equal(first.kind, "start");
  assert.equal(first.intervalMs, 50);
  assert.equal(first.deadlineMs, 330000);
  assert.equal(first.pid, start.pid);
  assert.equal(first.startTicks, start.startTicks);
  assert.equal(finish.kind, "finish");
  assert.equal(finish.stopped, true);
  assert.equal(finish.failure, null);
  assert.deepEqual(finish.survivorsBeforeForcedCleanup, []);
  const samples = rss.slice(1, -1);
  assert(samples.length >= 2);
  let max = 0,
    last = BigInt(asString(first.ns)),
    seenRoot = false;
  const gaps: string[] = [];
  for (const sample of samples) {
    assert.equal(sample.kind, "sample");
    const ns = BigInt(asString(sample.ns));
    assert(ns >= last);
    gaps.push((ns - last).toString());
    last = ns;
    let sum = 0;
    const identities = new Set<string>();
    for (const member of asArray(sample.members).map((value) => asRecord(value))) {
      const key = `${asNumber(member.pid)}:${asString(member.startTicks)}`;
      assert(!identities.has(key));
      identities.add(key);
      const value = asNumber(member.rssKiB);
      assert(Number.isSafeInteger(value) && value >= 0);
      sum += value;
      if (member.pid === start.pid) {
        seenRoot = true;
        assert.equal(member.startTicks, start.startTicks);
        assert.equal(member.executableSha256, elfSha256);
      }
    }
    assert(Number.isSafeInteger(sum));
    max = Math.max(max, sum);
  }
  assert(seenRoot && max > 0);
  assert.deepEqual(samples.at(-1)!.members, []);
  assert(BigInt(asString(finish.ns)) >= last);
  assert(BigInt(asString(samples[0]!.ns)) >= BigInt(asString(start.spawnNs)));
  const warm = Array.from({ length: 128 }, (_, index) =>
    delta(client[index + 4]!.ns, responses[index + 2]!.ns),
  ).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
  return {
    row,
    values: {
      initializeNs: delta(asString(start.spawnNs), responses[0]!.ns),
      firstLinkedNs: delta(client[2]!.ns, responses[1]!.ns),
      warmP95Ns: warm[121]!,
      postEditNs: delta(client[132]!.ns, responses[130]!.ns),
      sampledMaxRssKiB: String(max),
    },
    sampling: {
      count: samples.length,
      gapsNs: gaps,
      firstSampleLagNs: (
        BigInt(asString(samples[0]!.ns)) - BigInt(asString(start.spawnNs))
      ).toString(),
      scanMs: samples.map((sample) => sample.scanMs),
      scope: "same instrumented session; sampled known-tree sum, not true peak/PSS",
    },
  };
}

export function ratioBounds(pairs: Array<{ a: string; b: string }>) {
  assert.equal(pairs.length, 12);
  const sorted = pairs
    .map(({ a, b }) => ({ n: positive(b), d: positive(a) }))
    .sort((a, b) => (a.n * b.d < b.n * a.d ? -1 : a.n * b.d > b.n * a.d ? 1 : 0));
  const lower = sorted[0]!,
    upper = sorted[11]!;
  return {
    lower: { numerator: String(lower.n), denominator: String(lower.d) },
    upper: { numerator: String(upper.n), denominator: String(upper.d) },
    state:
      upper.n <= upper.d
        ? "upper-bound-nonincreasing"
        : lower.n > lower.d
          ? "conditional-median-increase"
          : "UNRESOLVED",
  };
}

export function assess(rows: Row[], samples: Sample[]) {
  assert.equal(rows.length, 160);
  assert.equal(samples.length, 160);
  assert.deepEqual(
    samples.map((sample) => sample.row),
    rows,
  );
  const bounds: unknown[] = [];
  let upperBoundsPass = true;
  for (const cell of new Set(rows.map((row) => row.cell)))
    for (const endpoint of endpointNames) {
      const pairs = Array.from({ length: 12 }, (_, index) => {
        const pair = samples.filter(
          (sample) =>
            sample.row.cell === cell &&
            sample.row.cohort === "candidate" &&
            sample.row.pair === index + 1,
        );
        assert.equal(pair.length, 2);
        const a = pair.find((sample) => sample.row.logicalSide === "A"),
          b = pair.find((sample) => sample.row.logicalSide === "B");
        assert(a && b);
        return { a: a.values[endpoint], b: b.values[endpoint] };
      });
      const result = ratioBounds(pairs);
      if (result.state !== "upper-bound-nonincreasing") upperBoundsPass = false;
      bounds.push({ cell, endpoint, pairs, ...result });
    }
  assert.equal(bounds.length, 20);
  return {
    upperBoundsPass,
    bounds,
    controls: samples.filter((sample) => sample.row.cohort !== "candidate"),
    rootReviewRequired: true,
    scopedPerformanceQualified: false,
    performanceQualified: false,
    defaultActivationQualified: false,
    meaning:
      "Conditional registered paired-median bounds under declared SAME-method sign assumptions; AA/HH descriptive only, no correction or override. Separate CLI/source/other holds remain.",
  };
}
