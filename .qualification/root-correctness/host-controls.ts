import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BASE, EVIDENCE, RECIPE, captured, json, record, readJson, save, sha } from "./common.ts";
import { Journal, decode, reconcile, closeAndRetain, type Session } from "./packets.ts";
import { LAYOUTS, materialize, policy } from "./layouts.ts";
import { ownedCache } from "./cache.ts";

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vize-root-host-controls-"));
let negatives = 0;
let layoutStates = 0;
const frame = (value: unknown) => {
  const body = Buffer.from(JSON.stringify(value));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
};
const hash = "a".repeat(64);
const client = Buffer.concat([
  frame({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  frame({ jsonrpc: "2.0", id: 2, method: "shutdown" }),
  frame({ jsonrpc: "2.0", method: "exit" }),
]);
const server = Buffer.concat([
  frame({ jsonrpc: "2.0", id: 1, result: {} }),
  frame({ jsonrpc: "2.0", id: 2, result: null }),
]);
function capture(): Record<string, unknown> {
  const streams: Record<string, unknown> = {};
  for (const [name, bytes] of [
    ["client", client],
    ["server", server],
    ["stderr", Buffer.alloc(0)],
  ] as const) {
    fs.writeFileSync(path.join(fixture, `${name}.bin`), bytes);
    streams[name] = {
      path: `${name}.bin`,
      capturedBytes: bytes.length,
      observedBytes: bytes.length,
      sha256: sha(bytes),
      truncated: false,
      ...(name === "stderr"
        ? {}
        : { framing: { state: "complete", messageCount: decode(bytes).length } }),
    };
  }
  return {
    schema: "vize.lsp.session.observation",
    version: 1,
    state: "process-closed",
    sourceRevision: BASE,
    binary: {
      sourceRevision: BASE,
      binarySha256: hash,
      binaryPath: "target/ci/vize",
      cliVersion: "vize 0.474.0-dev",
    },
    buildReceipt: {
      schema: "vize.differential.build",
      version: 1,
      recipe: RECIPE,
      sourceRevision: BASE,
      binarySha256: hash,
      binaryPath: "target/ci/vize",
    },
    versionProbe: {
      exitStatus: 0,
      signal: null,
      processError: null,
      stdoutBase64: Buffer.from("vize 0.474.0-dev\n").toString("base64"),
    },
    process: { exitStatus: 0, signal: null, error: null },
    streams,
  };
}
function accept(value: unknown): void {
  save(path.join(fixture, "observation.json"), value);
  reconcile(fixture, BASE, hash);
}
function reject(mutate: (value: Record<string, unknown>) => void): void {
  const value = capture();
  mutate(value);
  assert.throws(() => accept(value));
  negatives++;
}
accept(capture());
for (const [key, value] of [
  ["schema", "wrong"],
  ["version", 2],
  ["state", "awaiting-process-close"],
  ["sourceRevision", "b".repeat(40)],
])
  reject((row) => {
    assert.ok(typeof key === "string");
    row[key] = value;
  });
for (const [group, key, value] of [
  ["binary", "binarySha256", "b".repeat(64)],
  ["binary", "binaryPath", "fallback-vize"],
  ["buildReceipt", "recipe", "cargo run"],
  ["buildReceipt", "sourceRevision", "b".repeat(40)],
  ["versionProbe", "exitStatus", 7],
  ["versionProbe", "signal", "SIGTERM"],
  ["versionProbe", "processError", "launch failed"],
  ["versionProbe", "stdoutBase64", Buffer.from("other version").toString("base64")],
  ["process", "exitStatus", 7],
  ["process", "signal", "SIGKILL"],
  ["process", "error", "transport failure"],
] as const)
  reject((row) => {
    const object = row[group];
    record(object);
    object[key] = value;
  });
for (const [key, value] of [
  ["capturedBytes", 1],
  ["observedBytes", 1],
  ["sha256", hash],
  ["truncated", true],
  ["path", "../escape.bin"],
] as const)
  reject((row) => {
    record(row.streams);
    const stream = row.streams.server;
    record(stream);
    stream[key] = value;
  });
reject((row) => {
  record(row.streams);
  const stream = row.streams.server;
  record(stream);
  record(stream.framing);
  stream.framing.messageCount = 99;
});
for (const bytes of [
  Buffer.from("Content-Length: 20\r\n\r\n{}"),
  Buffer.from("Content-Length: 1\r\n\r\n\xff", "binary"),
  frame([]),
  frame({ jsonrpc: "1.0", id: 1, result: null }),
  Buffer.from("junk"),
]) {
  assert.throws(() => decode(bytes));
  negatives++;
}
for (const [name, args, expectedSignal] of [
  [
    "exit7",
    [
      "-e",
      "process.stdout.write(Buffer.from([0xff,0x61]));process.stderr.write(Buffer.from([0xfe]));process.exit(7)",
    ],
    null,
  ],
  [
    "signal",
    [
      "-e",
      "process.stdout.write(Buffer.from([0xff,0x61]));process.stderr.write(Buffer.from([0xfe]));process.kill(process.pid,'SIGTERM')",
    ],
    "SIGTERM",
  ],
] as const) {
  assert.throws(() => captured(process.execPath, [...args], fixture, `host-${name}`));
  const directory = path.join(EVIDENCE, "commands", `host-${name}`);
  assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), Buffer.from([0xff, 0x61]));
  assert.deepEqual(fs.readFileSync(path.join(directory, "stderr.bin")), Buffer.from([0xfe]));
  const outcome = readJson(path.join(directory, "outcome.json"));
  record(outcome);
  assert.equal(outcome.signal, expectedSignal);
  assert.equal(outcome.status, expectedSignal === null ? 7 : null);
  negatives++;
}

const callbacks: Session["notificationObservers"] = [];
const fake: Session = {
  notificationObservers: callbacks,
  responseObservers: [],
  async initialize() {
    return null;
  },
  async request() {
    return null;
  },
  notify() {},
  async shutdown() {},
  async waitForClosed() {},
  async kill() {},
  exitedGracefully: true,
};
const journal = new Journal(fake);
const notify = callbacks[0];
assert.ok(notify);
const stale = { uri: "file:///same.vue", version: 2, diagnostics: [] };
notify("textDocument/publishDiagnostics", stale);
const cursor = journal.cursor();
let resolved = false;
const pending = journal.publication(cursor, stale.uri, stale.version).then((packet) => {
  resolved = true;
  return packet;
});
await new Promise<void>((resolve) => setImmediate(resolve));
assert.equal(resolved, false, "same-version stale backlog cannot satisfy a new phase");
notify("textDocument/publishDiagnostics", { ...stale, diagnostics: [{ source: "fresh" }] });
const fresh = await pending;
record(fresh.params);
assert.deepEqual(fresh.params.diagnostics, [{ source: "fresh" }]);

for (const graceful of [true, false]) {
  const source = path.join(fixture, graceful ? "graceful-source" : "forced-source");
  const destination = path.join(source, "target/differential/lsp-sessions/actual-close");
  fs.mkdirSync(path.join(source, "target/ci"), { recursive: true });
  const binaryBytes = Buffer.from("controlled host bytes, never executed");
  fs.writeFileSync(path.join(source, "target/ci/vize"), binaryBytes);
  let cleanupCalls = 0;
  const controlled: Session = {
    ...fake,
    notificationObservers: [],
    responseObservers: [],
    exitedGracefully: graceful,
    async shutdown() {
      const row = capture();
      record(row.binary);
      record(row.buildReceipt);
      row.binary.binarySha256 = sha(binaryBytes);
      row.buildReceipt.binarySha256 = sha(binaryBytes);
      fs.mkdirSync(destination, { recursive: true });
      for (const name of ["client", "server", "stderr"])
        fs.copyFileSync(path.join(fixture, `${name}.bin`), path.join(destination, `${name}.bin`));
      save(path.join(destination, "observation.json"), row);
      for (const packet of decode(server))
        for (const observer of controlled.responseObservers) observer(packet);
    },
    async kill() {
      cleanupCalls++;
    },
  };
  const observed = new Journal(controlled);
  const lane = graceful ? "host-close-graceful" : "host-close-forced";
  const close = closeAndRetain(controlled, observed, source, [], lane, BASE, []);
  if (graceful) {
    await close;
    assert.equal(cleanupCalls, 0);
  } else {
    await assert.rejects(close, /forced cleanup never qualifies/);
    assert.equal(cleanupCalls, 1);
    negatives++;
  }
  const saved = path.join(EVIDENCE, "sessions", lane);
  assert.deepEqual(fs.readFileSync(path.join(saved, "actual-close/server.bin")), server);
  const terminal = readJson(path.join(saved, "terminal.json"));
  record(terminal);
  assert.equal(terminal.forcedCleanup, !graceful);
}

// Independent transcription of the old document decision over actual fixture
// names. This checks the host's declared fixture/policy contrasts only; it is
// not runtime credit for the Rust source or filesystem cache.
function originalRoot(source: string, boundary: string): string {
  let directory = path.dirname(source);
  let pkg: string | undefined;
  let vite: string | undefined;
  while (directory === boundary || directory.startsWith(`${boundary}${path.sep}`)) {
    const names = fs.readdirSync(directory);
    const typescript = names.some((name) => /^(tsconfig|jsconfig)(\..*)?\.json$/.test(name));
    if (typescript) return pkg && vite ? vite : directory;
    if (!vite && !pkg && names.some((name) => name.startsWith("vite.config."))) vite = directory;
    if (!pkg && names.includes("package.json")) pkg = directory;
    if (directory === boundary) break;
    directory = path.dirname(directory);
  }
  return vite ?? pkg ?? boundary;
}
function actionPolicy(source: string, boundary: string): boolean {
  const owner = originalRoot(source, boundary);
  const text = fs.readFileSync(path.join(owner, "vite.config.mjs"), "utf8");
  const match = /^export default ([\s\S]*);\n$/.exec(text);
  assert.ok(match?.[1]);
  const value: unknown = JSON.parse(match[1]);
  record(value);
  record(value.vue);
  record(value.vue.languageServer);
  assert.equal(value.vue.languageServer.editor, true);
  assert.ok(typeof value.vue.languageServer.codeActions === "boolean");
  return value.vue.languageServer.codeActions;
}
for (const name of LAYOUTS) {
  const layout = materialize(name, path.join(fixture, "layouts"));
  const boundary = layout.roots.find((root) => layout.target.path.startsWith(`${root}${path.sep}`));
  assert.ok(boundary);
  assert.equal(actionPolicy(layout.target.path, boundary), layout.target.actions);
  layoutStates++;
  layout.mutateMarker(false);
  assert.equal(actionPolicy(layout.target.path, boundary), !layout.target.actions);
  layoutStates++;
  layout.mutateMarker(true);
  assert.equal(actionPolicy(layout.target.path, boundary), layout.target.actions);
  layoutStates++;
  policy(layout.ownerConfig, !layout.target.actions);
  assert.equal(actionPolicy(layout.target.path, boundary), !layout.target.actions);
  layoutStates++;
  policy(layout.ownerConfig, layout.target.actions);
  assert.equal(actionPolicy(layout.target.path, boundary), layout.target.actions);
  layoutStates++;
}
await ownedCache(fixture, "host-control-owner", async () => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(process.env.VIZE_CANON_CACHE_ROOT && fs.existsSync(process.env.VIZE_CANON_CACHE_ROOT));
});
await assert.rejects(ownedCache(os.tmpdir(), "host-control-outside", async () => undefined));
negatives++;
save(path.join(EVIDENCE, "host-controls.json"), {
  negatives,
  staleSameVersionBacklogRejected: true,
  rawExit7SignalAndInvalidUtf8Retained: true,
  forcedCloseRawRetainedAndRejected: true,
  layoutStates,
  fixtureDecisionAuthority: "host-only old-loop transcription",
  productExecutionsRun: 0,
  rustBuildsRun: 0,
});
fs.rmSync(fixture, { recursive: true, force: true });
console.log(JSON.stringify({ negatives, layoutStates, productExecutionsRun: 0, rustBuildsRun: 0 }));
