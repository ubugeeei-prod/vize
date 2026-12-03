import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CausalJournal, evidence, type Evidence, type Event } from "./causal-journal.ts";
import { causalBounds, compareCausal, compareOrderedServer } from "./causal-order.ts";
import { decode, type Message, type Session } from "./packets.ts";
import { EVIDENCE, save, sha, readJson, record } from "./common.ts";
import { PHASES } from "./layouts.ts";
import { spawn } from "node:child_process";
import { Budget, Lifetime, bootId, uptimeMs } from "./deadline.ts";
import { sessionMirror } from "./session-mirror.ts";

const controlsRoot = path.join(EVIDENCE, "causal-controls");
fs.mkdirSync(controlsRoot, { recursive: true });
const root = fs.mkdtempSync(path.join(controlsRoot, "attempt-"));
const frame = (packet: Message) => {
  const body = Buffer.from(JSON.stringify(packet));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
};
const uri = "file:///controlled.vue",
  plan = { documents: [uri], target: uri };
let serial = 0,
  negatives = 0;
const negativeNames = [
  "early-before-change",
  "after-dependent-action",
  "after-next-phase",
  "stale-version",
  "foreign-uri",
  "stale-selected-occurrence",
  "wrong-passive-cursor",
  "duplicate-publication",
  "missing-publication",
  "changed-nested-packet",
  "changed-array-order",
  "changed-symbol-document",
  "integer-string-id-mismatch",
  "reverse-request-orphan",
  "within-response-swap",
  "within-notification-swap",
  "forbidden-cross-channel-inversion",
  "extra-notification",
  "invalid-event-schema",
  "incomplete-frame",
  "journal-write-failure",
  "changed-client-wire",
  "historical-missing-chronology",
];
function refusal(run: () => unknown, inputs: unknown): void {
  const name = negativeNames[negatives];
  assert.ok(name);
  const directory = path.join(root, "refusals", `${negatives}-${name}`);
  save(path.join(directory, "inputs.json"), inputs);
  let rejected: unknown;
  try {
    run();
  } catch (error) {
    rejected = error;
  }
  save(path.join(directory, "outcome.json"), {
    name,
    rejected: rejected !== undefined,
    error: rejected instanceof Error ? `${rejected.name}: ${rejected.message}` : String(rejected),
    stack: rejected instanceof Error ? rejected.stack : null,
  });
  assert.ok(rejected !== undefined, `${name}: refusal required`);
  negatives++;
}
function synthetic(after: boolean) {
  const directory = path.join(root, String(serial++));
  const journal = new CausalJournal(directory);
  const client: Message[] = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", method: "initialized", params: {} },
  ];
  const server: Message[] = [];
  let id = 1,
    notificationOrdinal = -1;
  const session: Session = {
    initialize: async () => null,
    shutdown: async () => {},
    kill: async () => {},
    waitForClosed: async () => {},
    exitedGracefully: true,
    notificationObservers: [],
    responseObservers: [],
    request(method, params) {
      client.push({ jsonrpc: "2.0", id: ++id, method, params: checked(params) });
      return Promise.resolve(null);
    },
    notify(method, params) {
      client.push({ jsonrpc: "2.0", method, params: checked(params) });
    },
  };
  const emit = (packet: Message) => {
    server.push(packet);
    journal.receive(frame(packet));
    if (typeof packet.method === "string" && !Object.hasOwn(packet, "id")) notificationOrdinal++;
  };
  const reply = () => emit({ jsonrpc: "2.0", id, result: null });
  const publication = (version: number) =>
    emit({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri, version, diagnostics: [{ message: "whole", data: [1, 2] }] },
    });
  const request = (phase: string, role: string, method: string) => {
    void journal.request(session, method, { textDocument: { uri } }, phase, role);
  };
  emit({ jsonrpc: "2.0", id: 1, result: {} });
  journal.begin("open-0", uri, 1, 0);
  journal.notify(
    session,
    "textDocument/didOpen",
    { textDocument: { uri, version: 1, text: "unchanged" } },
    "open-0",
    "open",
  );
  publication(1);
  journal.selected("open-0", notificationOrdinal);
  request("open-0", "action", "textDocument/codeAction");
  reply();
  journal.end("open-0");
  for (const [i, phase] of PHASES.entries()) {
    const version = i + 2;
    request(phase, "before", "textDocument/documentSymbol");
    reply();
    journal.begin(phase, uri, version, notificationOrdinal + 1);
    if (phase !== "initial")
      journal.notify(session, "workspace/didChangeWatchedFiles", { changes: [] }, phase, "watch");
    journal.notify(
      session,
      "textDocument/didChange",
      { textDocument: { uri, version }, contentChanges: [{ text: "unchanged" }] },
      phase,
      "change",
    );
    request(phase, "following", "textDocument/documentSymbol");
    if (!after) publication(version);
    reply();
    if (after) publication(version);
    journal.selected(phase, notificationOrdinal);
    request(phase, "action", "textDocument/codeAction");
    reply();
    journal.end(phase);
  }
  client.push({ jsonrpc: "2.0", id: ++id, method: "shutdown" });
  reply();
  client.push({ jsonrpc: "2.0", method: "exit" });
  const serverBytes = Buffer.concat(server.map(frame));
  return {
    client: Buffer.concat(client.map(frame)),
    serverBytes,
    causal: journal.finish(serverBytes),
  };
}
function checked(value: unknown): Message {
  record(value); // Controlled test parameters are JSON objects.
  const copied: unknown = JSON.parse(JSON.stringify(value));
  record(copied);
  // The same complete JSON runtime guard used by the actual controller.
  json(copied);
  return copied;
}
import { json } from "./common.ts";
const original = synthetic(false),
  alternate = synthetic(true);
compareCausal(alternate, original, plan);
for (const [name, value] of [
  ["original", original],
  ["alternate", alternate],
] as const) {
  const directory = path.join(root, name);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "client.bin"), value.client);
  fs.writeFileSync(path.join(directory, "server.bin"), value.serverBytes);
  save(path.join(directory, "causal.json"), value.causal);
}
assert.throws(() => assert.deepEqual(decode(alternate.serverBytes), decode(original.serverBytes)));
const rebuild = (events: Event[]) => {
  let offset = 0,
    ordinal = 0;
  const chunks: Buffer[] = [];
  for (const [seq, event] of events.entries()) {
    event.seq = seq;
    if (event.type === "server") {
      const bytes = frame(event.packet);
      event.ordinal = ordinal++;
      event.start = offset;
      offset += bytes.length;
      event.end = offset;
      event.hash = sha(bytes);
      chunks.push(bytes);
    }
  }
  return {
    client: Buffer.from(original.client),
    serverBytes: Buffer.concat(chunks),
    causal: { version: 1 as const, events },
  };
};
const mutate = (change: (events: Event[]) => void) => {
  const events = structuredClone(original.causal.events);
  change(events);
  const actual = rebuild(events);
  refusal(() => compareCausal(actual, original, plan), {
    events: actual.causal,
    clientBase64: actual.client.toString("base64"),
    serverBase64: actual.serverBytes.toString("base64"),
  });
};
function selectedEvent(events: Event[]): number {
  return events.findIndex(
    (e) =>
      e.type === "server" &&
      e.packet.method === "textDocument/publishDiagnostics" &&
      objectParams(e.packet).version === 2,
  );
}
function objectParams(packet: Message): Message {
  const p = packet.params;
  record(p);
  json(p);
  return p;
}
const move = (events: Event[], target: (e: Event) => boolean) => {
  const [publication] = events.splice(selectedEvent(events), 1);
  assert.ok(publication);
  const index = events.findIndex(target);
  assert.ok(index >= 0);
  events.splice(index, 0, publication);
};
mutate((events) =>
  move(events, (e) => e.type === "call" && e.phase === "initial" && e.role === "change"),
);
mutate((events) => move(events, (e) => e.type === "server" && e.packet.id === 5)); // After dependent action issuance: receive cannot be claimed retrospectively.
mutate((events) => move(events, (e) => e.type === "end" && e.phase === "marker-changed"));
mutate((events) => {
  const p = events[selectedEvent(events)];
  assert.ok(p?.type === "server");
  objectParams(p.packet).version = 1;
});
mutate((events) => {
  const p = events[selectedEvent(events)];
  assert.ok(p?.type === "server");
  objectParams(p.packet).uri = "file:///foreign.vue";
});
mutate((events) => {
  const p = events.find((e) => e.type === "selected" && e.phase === "initial");
  assert.ok(p?.type === "selected");
  p.notificationOrdinal = 0;
});
mutate((events) => {
  const p = events.find((e) => e.type === "begin" && e.phase === "initial");
  assert.ok(p?.type === "begin");
  p.cursor++;
});
mutate((events) => {
  const index = selectedEvent(events);
  const item = events[index];
  assert.ok(item);
  events.splice(index, 0, structuredClone(item));
});
mutate((events) => {
  events.splice(selectedEvent(events), 1);
});
mutate((events) => {
  const p = events[selectedEvent(events)];
  assert.ok(p?.type === "server");
  objectParams(p.packet).diagnostics = [{ message: "changed nested packet", data: [1, 2] }];
});
mutate((events) => {
  const p = events[selectedEvent(events)];
  assert.ok(p?.type === "server");
  objectParams(p.packet).diagnostics = [{ message: "whole", data: [2, 1] }];
});
mutate((events) => {
  const p = events.find(
    (e) => e.type === "call" && e.phase === "initial" && e.role === "following",
  );
  assert.ok(p?.type === "call");
  p.params = { textDocument: { uri: "file:///other.vue" } };
});
mutate((events) => {
  const p = events.find((e) => e.type === "server" && e.packet.id === 4);
  assert.ok(p?.type === "server");
  p.packet.id = "4";
});
mutate((events) => {
  const p = events.find((e) => e.type === "server" && e.packet.id === 4);
  assert.ok(p?.type === "server");
  p.packet = { jsonrpc: "2.0", id: "reverse", method: "workspace/configuration", params: {} };
});
const server = decode(original.serverBytes);
const bounds = causalBounds(original.causal, original.client, original.serverBytes, plan);
function wordReject(change: (word: Message[]) => void) {
  const word = structuredClone(server);
  change(word);
  refusal(() => compareOrderedServer(word, server, new Map(), bounds.allowed), {
    actual: word,
    original: server,
    originalAllowances: [...bounds.allowed],
  });
}
wordReject((word) => {
  [word[0], word[2]] = [word[2]!, word[0]!];
});
wordReject((word) => {
  [word[1], word[4]] = [word[4]!, word[1]!];
});
wordReject((word) => {
  const p = word.splice(1, 1)[0];
  assert.ok(p);
  word.splice(3, 0, p);
});
wordReject((word) => {
  word.push({ jsonrpc: "2.0", method: "window/logMessage", params: { message: "extra" } });
});
const invalid: unknown = {
  version: 1,
  events: [{ seq: 0, type: "server", ordinal: 0, start: 0, end: 1, hash: "x", packet: {} }],
};
refusal(() => evidence(invalid), invalid);
// Actual short writes retain complete durable JSONL bytes.
const short = new CausalJournal(path.join(root, "short"), (fd, bytes) =>
  fs.writeSync(fd, bytes.subarray(0, 3)),
);
short.receive(frame({ jsonrpc: "2.0", id: 1, result: null }));
short.finish(frame({ jsonrpc: "2.0", id: 1, result: null }));
const partial = new CausalJournal(path.join(root, "partial"));
const partialBytes = Buffer.from('Content-Length: 30\r\n\r\n{"jsonrpc":');
partial.receive(partialBytes);
fs.writeFileSync(path.join(root, "partial/raw.bin"), partialBytes);
refusal(() => partial.finish(partialBytes), { rawBase64: partialBytes.toString("base64") });
assert.ok(fs.existsSync(path.join(root, "partial/terminal.json")));
const failedDirectory = path.join(root, "failed-write");
const failedWriter = new CausalJournal(failedDirectory, () => {
  throw new Error("controlled durable journal failure");
});
const failedRaw = frame({ jsonrpc: "2.0", id: 1, result: null });
fs.writeFileSync(path.join(failedDirectory, "raw.bin"), failedRaw);
refusal(
  () => {
    const errors: unknown[] = [];
    try {
      failedWriter.receive(failedRaw);
    } catch (error) {
      errors.push(error);
    }
    try {
      failedWriter.finish(failedRaw);
    } catch (error) {
      errors.push(error);
    }
    assert.deepEqual(fs.readFileSync(path.join(failedDirectory, "raw.bin")), failedRaw);
    assert.equal(errors.length, 2);
    throw new AggregateError(errors, "original journal failure and later retention failure", {
      cause: errors[0],
    });
  },
  { rawBase64: failedRaw.toString("base64") },
);
// A real Node child splits frames across writes. The same passive mirror path
// used by the prospective controller feeds and seals the durable causal journal.
const actualDirectory = path.join(root, "actual-child");
const actualJournal = new CausalJournal(path.join(actualDirectory, "causal"));
const actualBytes = Buffer.concat([
  frame({ jsonrpc: "2.0", id: 1, result: null }),
  frame({ jsonrpc: "2.0", method: "window/logMessage", params: { message: "complete" } }),
]);
const now = Date.now();
const owner = new Lifetime(
  new Budget({
    schema: "vize.root.correctness.job-budget",
    version: 1,
    mode: "host-control",
    initialWallMs: now,
    initialUptimeMs: uptimeMs(),
    jobStartedMs: now,
    workDeadlineMs: now + 10_000,
    hardDeadlineMs: now + 20_000,
    bootId: bootId(),
  }),
  path.join(actualDirectory, "lifetime"),
);
const actor = spawn(
  process.execPath,
  [
    "-e",
    `const b=Buffer.from(${JSON.stringify(actualBytes.toString("base64"))},'base64');process.stdout.write(b.subarray(0,8));setImmediate(()=>process.stdout.write(b.subarray(8)));`,
  ],
  { stdio: ["pipe", "pipe", "pipe"] },
);
try {
  const mirror = sessionMirror({ process: actor }, actualDirectory, owner, undefined, (chunk) =>
    actualJournal.receive(chunk),
  );
  const copied = await mirror.finish();
  assert.deepEqual(copied.stdout, actualBytes);
  const result = actualJournal.finish(copied.stdout);
  assert.equal(result.events.filter((e) => e.type === "server").length, 2);
  assert.equal(actor.exitCode, 0);
  assert.equal(actor.signalCode, null);
} finally {
  owner.dispose();
  if (actor.exitCode === null) actor.kill("SIGKILL");
}

// Complete preserved historical A/A traces are a diagnostic word fixture only.
// They have no merged causal journal, so cannot be submitted to compareCausal.
const fixture = path.resolve(".qualification/root-correctness/causal-fixture");
const provenance = readJson(path.join(fixture, "provenance.json"));
record(provenance);
record(provenance.files);
for (const [file, pin] of Object.entries(provenance.files)) {
  record(pin);
  assert.equal(sha(fs.readFileSync(path.join(fixture, file))), pin.sha256);
}
assert.equal(provenance.run, 47005224731);
assert.equal(provenance.retrospectiveCausalCredit, false);
const historicalPhases = readJson(path.join(fixture, "full-phases.json"));
assert.ok(Array.isArray(historicalPhases));
assert.equal(historicalPhases.length, 6);
const actualClient = fs.readFileSync(path.join(fixture, "client.bin"));
const first = decode(fs.readFileSync(path.join(fixture, "A1-server.bin"))),
  second = decode(fs.readFileSync(path.join(fixture, "A2-server.bin")));
assert.equal(decode(actualClient).filter((p) => Object.hasOwn(p, "id")).length, 18);
assert.equal(first.length, 29);
assert.equal(second.length, 29);
assert.throws(() => assert.deepEqual(first, second));
const diagnosticAllowance = (word: Message[]) => {
  const reply = word.findIndex((p) => p.id === 10 && p.method === undefined);
  const notice = word.findIndex(
    (p) => p.method === "textDocument/publishDiagnostics" && objectParams(p).version === 4,
  );
  assert.ok(reply >= 0 && notice >= 0);
  return new Map([[notice, reply]]);
};
compareOrderedServer(second, first, diagnosticAllowance(second), diagnosticAllowance(first));
const changedClient = Buffer.from(original.client);
const changedAt = changedClient.indexOf("initialize");
assert.ok(changedAt >= 0);
changedClient[changedAt] = "I".charCodeAt(0);
refusal(() => compareCausal({ ...original, client: changedClient }, original, plan), {
  clientBase64: changedClient.toString("base64"),
});
const opened = decode(actualClient).find((packet) => packet.method === "textDocument/didOpen");
assert.ok(opened);
const document = objectParams(opened).textDocument;
record(document);
assert.equal(typeof document.uri, "string");
assert.ok(typeof document.uri === "string");
const historicalUri = document.uri;
refusal(
  () =>
    causalBounds(
      { version: 1, events: [] },
      actualClient,
      fs.readFileSync(path.join(fixture, "A1-server.bin")),
      { documents: [historicalUri], target: historicalUri },
    ),
  { authority: "historical word fixture has no prospective event journal" },
);
assert.equal(negatives, 23);
save(path.join(EVIDENCE, "causal-controls.json"), {
  negatives,
  syntheticPhases: 5,
  allowedFollowingResponseCrossings: 5,
  historicalFullServerMessages: [29, 29],
  historicalClientRequests: 18,
  historicalFixtureCausalCredit: false,
  originalFailurePreserved: true,
  shortWritesReconciled: true,
  partialJournalRetainedAndRejected: true,
  actualPassiveChildFrames: 2,
  productExecutions: 0,
  rustBuilds: 0,
  retainedControlDirectory: root,
  negativeNames,
});
console.log(JSON.stringify({ negatives, historicalDiagnosticOnly: true, productExecutions: 0 }));
