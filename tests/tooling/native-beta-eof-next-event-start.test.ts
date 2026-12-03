import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { serialize } from "node:v8";
import { gunzipSync } from "node:zlib";
import { readNativeTrace, nativeOwnerTerminalState } from "./support/native-beta-dto/native-io.ts";
import {
  observeAcknowledgedRootWarning,
  observeRootWatchWarning,
} from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";

type Args = Parameters<typeof observeAcknowledgedRootWarning>;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const bytes = gunzipSync(
  fs.readFileSync(
    new URL(
      "../_fixtures/tooling/native-eof-next-event-start/47198874693-before-7.0.2.json.gz",
      import.meta.url,
    ),
  ),
);
assert.equal(bytes.length, 15_057_951);
assert.equal(hash(bytes), "c86eafc81f073c4990fc9ac3fcabf5e73df9441d3debeaecf150e44007390094");
function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  assert(typeof value === "string");
  return value;
}
function array(value: unknown): unknown[] {
  assert(Array.isArray(value));
  return value;
}
const capture = object(JSON.parse(bytes.toString("utf8")));

async function fixture(): Promise<Args> {
  const row = object(capture.context),
    api = object(capture.api);
  const context = {
    source: text(row.source),
    role: text(row.role),
    sdkVersion: text(row.sdkVersion),
    sdkSha256: text(row.sdkSha256),
    sdkExecutable: text(row.sdkExecutable),
    projectRoots: array(row.projectRoots).map(text),
  };
  assert.equal(api.precedingNonProtocolBytes, 5);
  const root = fs.mkdtempSync(path.join(tmpdir(), "vize-actual-eof-event-"));
  try {
    for (const value of array(capture.traces)) {
      const trace = object(value),
        file = text(trace.file),
        data = Buffer.from(text(trace.text));
      assert.match(file, /^syscalls\.[0-9]+$/u);
      assert.equal(hash(data), text(trace.sha256));
      fs.writeFileSync(path.join(root, file), data, { flag: "wx" });
    }
    // Parse the original complete native-owner files; no reconstructed actor rows or mint API.
    const trace = await readNativeTrace(root, context.sdkExecutable);
    assert.equal(trace.leaders.length, 1);
    return [
      array(capture.client),
      array(capture.server),
      context,
      trace.records,
      trace.eofReads.filter((event) => event.fd === 0),
      nativeOwnerTerminalState(trace, trace.leaders[0]!.pid),
      { client: array(api.client), server: array(api.server), precedingNonProtocolBytes: 5 },
    ];
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
function boundEvent(args: Args) {
  const eof = args[4][0]!,
    bound = eof.completion!.returnedBy!;
  const row = args[3].find(
    (event) => event.tid === eof.tid && event.startedLine === bound.line && event.at === bound.at,
  );
  assert(row);
  assert(row.startedLine! < row.line);
  return row;
}

test("the actual next resumed write is the EOF upper bound at its original start line", async () => {
  const args = await fixture(),
    event = boundEvent(args),
    before = serialize(args);
  assert.notEqual(event.line, args[4][0]!.completion!.returnedBy!.line);
  const result = observeAcknowledgedRootWarning(...args);
  assert.deepEqual(observeRootWatchWarning(...args), result);
  assert.equal(result.kind, "acknowledged-root-header-warning");
  assert.equal(result.completedStderr.bytes, 129);
  assert.equal(result.nativeStdinEof.completion!.returnedAt, null);
  assert.equal(result.nativeStdinEof.completion!.returnedBy!.basis, "next-same-thread-event");
  for (const key of [
    "nativeQualification",
    "candidateFunctionalPass",
    "lifecyclePass",
    "registrationPass",
  ] as const)
    assert.equal(result[key], false);
  assert.deepEqual(serialize(args), before);
});

test("completion rows, foreign events and invented exact return timestamps cannot replace the source bound", async () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "missing original start",
      (a) => {
        delete boundEvent(a).startedLine;
      },
    ],
    [
      "wrong original start",
      (a) => {
        boundEvent(a).startedLine! += 1;
      },
    ],
    [
      "foreign event thread",
      (a) => {
        boundEvent(a).tid += 1_000_000;
      },
    ],
    [
      "foreign event time",
      (a) => {
        boundEvent(a).at = "9999999999.000000";
      },
    ],
    [
      "completion line as next-event entry",
      (a) => {
        a[4][0]!.completion!.returnedBy!.line = boundEvent(a).line;
      },
    ],
    [
      "return time as next-event entry",
      (a) => {
        a[4][0]!.completion!.returnedBy!.at = boundEvent(a).completion!.returnedAt!;
      },
    ],
    [
      "invented exact EOF return",
      (a) => {
        a[4][0]!.completion!.returnedAt = a[4][0]!.completion!.returnedBy!.at;
      },
    ],
    [
      "foreign source",
      (a) => {
        a[2].source = "0".repeat(40);
      },
    ],
    [
      "candidate",
      (a) => {
        a[2].role = "after";
      },
    ],
    [
      "other SDK",
      (a) => {
        a[2].sdkVersion = "7.1.0-beta";
      },
    ],
    [
      "foreign image",
      (a) => {
        a[2].sdkSha256 = "0".repeat(64);
      },
    ],
  ];
  for (const [name, mutate] of mutations) {
    const args = await fixture();
    mutate(args);
    assert.throws(() => observeAcknowledgedRootWarning(...args), assert.AssertionError, name);
  }
});
