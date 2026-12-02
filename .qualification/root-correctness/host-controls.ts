import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { BASE, EVIDENCE, RECIPE, captured, json, record, readJson, save, sha } from "./common.ts";
import {
  Journal,
  decode,
  reconcile,
  closeAndRetain,
  wireInventory,
  type Session,
} from "./packets.ts";
import { Budget, Lifetime } from "./deadline.ts";
import { sessionMirror } from "./session-mirror.ts";
import { installNativeObserver } from "./preload-observer.ts";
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
  const owner = new Lifetime(Budget.control(), path.join(EVIDENCE, "host-lifetimes", name));
  try {
    await assert.rejects(
      captured(process.execPath, [...args], fixture, `host-${name}`, process.env, { owner }),
    );
  } finally {
    owner.dispose();
  }
  const directory = path.join(EVIDENCE, "commands", `host-${name}`);
  assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), Buffer.from([0xff, 0x61]));
  assert.deepEqual(fs.readFileSync(path.join(directory, "stderr.bin")), Buffer.from([0xfe]));
  const outcome = readJson(path.join(directory, "outcome.json"));
  record(outcome);
  assert.equal(outcome.signal, expectedSignal);
  assert.equal(outcome.status, expectedSignal === null ? 7 : null);
  negatives++;
}

const packets = (...values: unknown[]) => decode(Buffer.concat(values.map(frame)));
wireInventory(
  packets(
    { jsonrpc: "2.0", id: 1, method: "one" },
    { jsonrpc: "2.0", id: "1", method: "two" },
    { jsonrpc: "2.0", id: "server", result: null },
  ),
  packets(
    { jsonrpc: "2.0", id: 1, result: null },
    { jsonrpc: "2.0", id: "1", result: null },
    { jsonrpc: "2.0", id: "server", method: "workspace/configuration" },
  ),
);
for (const [clientPackets, serverPackets] of [
  [packets(), packets({ jsonrpc: "2.0", id: "orphan", result: null })],
  [
    packets({ jsonrpc: "2.0", id: 1, method: "one" }),
    packets({ jsonrpc: "2.0", id: "1", result: null }),
  ],
  [
    packets(
      { jsonrpc: "2.0", id: "duplicate", method: "one" },
      { jsonrpc: "2.0", id: "duplicate", method: "two" },
    ),
    packets(),
  ],
  [
    packets({ jsonrpc: "2.0", id: 1, method: "one" }),
    packets({ jsonrpc: "2.0", id: 1, result: null }, { jsonrpc: "2.0", id: 1, result: null }),
  ],
  [packets(), packets({ jsonrpc: "2.0", id: "server", method: "workspace/configuration" })],
  [packets({ jsonrpc: "2.0", id: 1, result: null }), packets()],
] as const) {
  assert.throws(
    () => wireInventory([...clientPackets], [...serverPackets]),
    /orphan|missing|duplicate/,
  );
  negatives++;
}
for (const extra of [
  { jsonrpc: "2.0", id: "orphan", result: null },
  { jsonrpc: "2.0", id: "server", method: "workspace/configuration", params: {} },
]) {
  const row = capture();
  const bytes = Buffer.concat([server, frame(extra)]);
  fs.writeFileSync(path.join(fixture, "server.bin"), bytes);
  record(row.streams);
  record(row.streams.server);
  Object.assign(row.streams.server, {
    capturedBytes: bytes.length,
    observedBytes: bytes.length,
    sha256: sha(bytes),
    framing: { state: "complete", messageCount: decode(bytes).length },
  });
  assert.throws(
    () => accept(row),
    /orphan|missing/,
    "full-file hashes valid; whole bidirectional ID inventory must reject",
  );
  negatives++;
}

const partial = Buffer.from('Content-Length: 100\r\n\r\n{"jsonrpc":"2.0"');
const timeoutOwner = new Lifetime(
  Budget.control(1500),
  path.join(EVIDENCE, "host-lifetimes/partial-wire"),
);
try {
  await assert.rejects(
    captured(
      process.execPath,
      [
        "-e",
        `process.stdout.write(Buffer.from(${JSON.stringify([...partial])}));setInterval(()=>{},1000)`,
      ],
      fixture,
      "host-partial-wire-timeout",
      process.env,
      { owner: timeoutOwner },
    ),
  );
  await timeoutOwner.settled();
  const directory = path.join(EVIDENCE, "commands/host-partial-wire-timeout");
  assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), partial);
  assert.throws(() => decode(partial), /whole frame body/);
  const outcome = readJson(path.join(directory, "outcome.json"));
  record(outcome);
  assert.ok(typeof outcome.termination === "string");
  assert.equal(outcome.status, null);
  assert.ok(outcome.signal === "SIGTERM" || outcome.signal === "SIGKILL");
  const started = readJson(path.join(directory, "started.json"));
  record(started);
  assert.equal(started.phase, "spawned");
  assert.ok(typeof started.pid === "number" && started.pid > 0);
  assert.ok(typeof started.capMs === "number" && started.capMs <= 1500);
  negatives++;
} finally {
  timeoutOwner.dispose();
}

const mirroredOwner = new Lifetime(
  Budget.control(1500),
  path.join(EVIDENCE, "host-lifetimes/native-mirror"),
);
const actor = spawn(
  process.execPath,
  [
    "-e",
    `process.stdout.write(Buffer.from(${JSON.stringify([...partial])}));process.stderr.write(Buffer.from([0xff]));setInterval(()=>{},1000)`,
  ],
  { stdio: ["pipe", "pipe", "pipe"] },
);
const actorClose = new Promise<void>((resolve) => actor.once("close", () => resolve()));
const buffered: Buffer[] = [];
actor.stdout.on("data", (chunk: Buffer) => buffered.push(Buffer.from(chunk)));
actor.once("close", () =>
  fs.writeFileSync(
    path.join(EVIDENCE, "host-original-style-buffer-flushed.bin"),
    Buffer.concat(buffered),
  ),
);
const mirror = sessionMirror(
  { process: actor },
  path.join(EVIDENCE, "host-native-partial-mirror"),
  mirroredOwner,
);
let forcedMirror = false;
const unregisterMirror = mirroredOwner.register(
  "controlled-partial-wire-actor",
  { pid: actor.pid, product: false },
  async () => {
    forcedMirror = true;
    actor.kill("SIGKILL");
    await actorClose;
    await mirror.finish();
  },
);
try {
  await new Promise<void>((resolve) => actor.stdout.once("data", () => resolve()));
  assert.equal(actor.exitCode, null);
  assert.deepEqual(
    fs.readFileSync(path.join(EVIDENCE, "host-native-partial-mirror/stdout.bin")),
    partial,
    "real partial wire is durable while the original-style buffer remains in memory",
  );
  await actorClose;
  await mirroredOwner.settled();
  const bytes = await mirror.finish();
  assert.equal(forcedMirror, true);
  assert.equal(actor.signalCode, "SIGKILL");
  assert.deepEqual(bytes.stdout, partial);
  assert.deepEqual(bytes.stderr, Buffer.from([0xff]));
  assert.deepEqual(
    fs.readFileSync(path.join(EVIDENCE, "host-original-style-buffer-flushed.bin")),
    partial,
  );
  assert.throws(() => decode(bytes.stdout));
  negatives++;
} finally {
  unregisterMirror();
  mirroredOwner.dispose();
}

for (const dishonest of [false, true]) {
  const name = dishonest ? "dishonest-write-count" : "actual-short-write";
  const directory = path.join(EVIDENCE, `host-mirror-${name}`);
  const owner = new Lifetime(Budget.control(), path.join(EVIDENCE, "host-lifetimes", name));
  const payload = Buffer.from([0xff, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0xfe]);
  const child = spawn(
    process.execPath,
    ["-e", `process.stdout.write(Buffer.from(${JSON.stringify([...payload])}))`],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  let writes = 0;
  const mirror = sessionMirror({ process: child }, directory, owner, (fd, bytes) => {
    writes++;
    const actual = fs.writeSync(fd, bytes.subarray(0, 3));
    return dishonest ? bytes.length : actual;
  });
  try {
    if (dishonest) {
      await assert.rejects(mirror.finish(), /deep-equal/);
      const terminal = readJson(path.join(directory, "terminal.json"));
      record(terminal);
      assert.deepEqual(terminal.observed, terminal.retained);
      assert.deepEqual(terminal.fileLengthsAgree, { stdout: false, stderr: true });
      assert.equal(fs.readFileSync(path.join(directory, "stdout.bin")).length, 3);
      negatives++;
    } else {
      const bytes = await mirror.finish();
      assert.deepEqual(bytes.stdout, payload);
      assert.ok(writes >= 4, "actual short writes must be retried to completion");
      const terminal = readJson(path.join(directory, "terminal.json"));
      record(terminal);
      assert.deepEqual(terminal.fileLengthsAgree, { stdout: true, stderr: true });
    }
  } finally {
    owner.dispose();
  }
}

const descendantOwner = new Lifetime(
  Budget.control(20_000),
  path.join(EVIDENCE, "host-lifetimes/residual-group"),
);
const heartbeat = path.join(fixture, "descendant-heartbeat.txt");
const descendantCode = `require('node:fs').appendFileSync(${JSON.stringify(heartbeat)},'start');setInterval(()=>require('node:fs').appendFileSync(${JSON.stringify(heartbeat)},'x'),20)`;
try {
  await assert.rejects(
    captured(
      process.execPath,
      [
        "-e",
        `const c=require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(descendantCode)}],{stdio:'ignore'});c.unref();`,
      ],
      fixture,
      "host-exit0-with-live-descendant",
      process.env,
      { owner: descendantOwner },
    ),
  );
  const directory = path.join(EVIDENCE, "commands/host-exit0-with-live-descendant");
  const outcome = readJson(path.join(directory, "outcome.json"));
  record(outcome);
  assert.equal(outcome.status, 0);
  assert.equal(outcome.residualGroupAfterClose, true);
  assert.equal(outcome.groupQuiescent, true);
  assert.ok(
    typeof outcome.termination === "string" &&
      outcome.termination.includes("residual process group"),
  );
  const before = fs.readFileSync(heartbeat);
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(
    fs.readFileSync(heartbeat),
    before,
    "no descendant mutation after completion hashes",
  );
  negatives++;
} finally {
  descendantOwner.dispose();
}

const preloadOwner = new Lifetime(
  Budget.control(1500),
  path.join(EVIDENCE, "host-lifetimes/preload-native"),
);
const preloadRoot = path.join(EVIDENCE, `host-preload-native-${process.pid}`);
const stopObserver = installNativeObserver(preloadOwner, process.execPath, preloadRoot);
fs.writeFileSync(
  path.join(fixture, "lsp"),
  `process.stdout.write(Buffer.from(${JSON.stringify([...partial])}));setInterval(()=>{},1000)`,
);
try {
  const native = spawn(process.execPath, ["lsp"], {
    cwd: fixture,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const closed = new Promise<void>((resolve) => native.once("close", () => resolve()));
  await new Promise<void>((resolve) => native.stdout.once("data", () => resolve()));
  const entries = fs.readdirSync(preloadRoot);
  assert.equal(entries.length, 1);
  const directory = path.join(preloadRoot, entries[0] ?? "");
  assert.equal(native.exitCode, null);
  assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), partial);
  await closed;
  await preloadOwner.settled();
  const terminal = readJson(path.join(directory, "terminal.json"));
  record(terminal);
  assert.equal(terminal.closed, true);
  assert.equal(terminal.signal, "SIGKILL");
  assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), partial);
  assert.throws(() => decode(partial));
  negatives++;
} finally {
  stopObserver();
  preloadOwner.dispose();
}

const budgetControl = Budget.control();
for (const changed of [
  { bootId: "different-boot" },
  { workDeadlineMs: Infinity },
  { hardDeadlineMs: 0 },
]) {
  assert.throws(() => new Budget({ ...budgetControl.anchor, ...changed }));
  negatives++;
}
const clockReset = new Budget({
  ...budgetControl.anchor,
  initialUptimeMs: Number(budgetControl.anchor.initialUptimeMs) + 60_000,
});
assert.throws(() => clockReset.remainingWorkMs(), /monotonic job anchor/);
negatives++;
const lateOwner = new Lifetime(
  Budget.control(-10),
  path.join(EVIDENCE, "host-lifetimes/late-registration"),
);
let lateCleaned = false;
const removeLate = lateOwner.register(
  "already-created-host-child",
  { product: false },
  async () => {
    lateCleaned = true;
  },
);
await lateOwner.settled();
assert.equal(lateCleaned, true);
assert.ok(lateOwner.reason);
removeLate();
lateOwner.dispose();
negatives++;
const joinedOwner = new Lifetime(
  Budget.control(),
  path.join(EVIDENCE, "host-lifetimes/cleanup-registers-owner"),
);
let nestedCleaned = false;
let removeNested = () => {};
const removeInitial = joinedOwner.register("initial-owner", { product: false }, async () => {
  await Promise.resolve();
  removeNested = joinedOwner.register("newly-observed-owner", { product: false }, async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    nestedCleaned = true;
  });
});
try {
  void joinedOwner.terminate("controlled termination before nested registration");
  await joinedOwner.settled();
  assert.equal(nestedCleaned, true, "settled must join cleanup registered during its first wait");
  negatives++;
} finally {
  removeNested();
  removeInitial();
  joinedOwner.dispose();
}
const expiredOwner = new Lifetime(
  Budget.control(-10),
  path.join(EVIDENCE, "host-lifetimes/refused-before-launch"),
);
try {
  await assert.rejects(
    captured(
      process.execPath,
      ["-e", "process.exit(0)"],
      fixture,
      "host-expired-before-launch",
      process.env,
      { owner: expiredOwner },
    ),
  );
  const outcome = readJson(path.join(EVIDENCE, "commands/host-expired-before-launch/outcome.json"));
  record(outcome);
  assert.equal(outcome.pid, null);
  assert.ok(typeof outcome.error === "string");
  negatives++;
} finally {
  expiredOwner.dispose();
}

const signalOwner = new Lifetime(
  Budget.control(10_000),
  path.join(EVIDENCE, "host-lifetimes/controller-signal-supervisor"),
);
const commonUrl = pathToFileURL(path.resolve(".qualification/root-correctness/common.ts")).href;
const deadlineUrl = pathToFileURL(path.resolve(".qualification/root-correctness/deadline.ts")).href;
const controllerActor = `import {captured,EVIDENCE} from ${JSON.stringify(commonUrl)};import {Budget,Lifetime} from ${JSON.stringify(deadlineUrl)};import path from 'node:path';const owner=new Lifetime(Budget.control(60000),path.join(EVIDENCE,'host-inner-signal-lifetime'),true);setTimeout(()=>process.kill(process.pid,'SIGTERM'),1000);await captured(process.execPath,['-e',${JSON.stringify(`process.stdout.write(Buffer.from(${JSON.stringify([...partial])}));setInterval(()=>{},1000)`)}],${JSON.stringify(fixture)},'host-inner-controller-signal',process.env,{owner});`;
try {
  await assert.rejects(
    captured(
      process.execPath,
      ["--input-type=module", "-e", controllerActor],
      process.cwd(),
      "host-controller-signal",
      process.env,
      { owner: signalOwner },
    ),
  );
  const directory = path.join(EVIDENCE, "commands/host-inner-controller-signal");
  assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), partial);
  const outcome = readJson(path.join(directory, "outcome.json"));
  record(outcome);
  assert.equal(outcome.termination, "controller SIGTERM");
  assert.equal(outcome.groupQuiescent, true);
  assert.equal(outcome.status, null);
  negatives++;
} finally {
  signalOwner.dispose();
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
for (const kind of [
  "corrupt-copy",
  "copy-failure",
  "unreadable",
  "after-receipt-failure",
] as const) {
  const lane = `host-cache-${kind}-${process.pid}`;
  const original = new Error(`original-run-${kind}`);
  let firstFile = "";
  let thrown: unknown;
  try {
    await ownedCache(
      fixture,
      lane,
      async () => {
        const canon = process.env.VIZE_CANON_CACHE_ROOT;
        assert.ok(canon);
        firstFile = path.join(canon, "first.bin");
        fs.writeFileSync(firstFile, "first actual bytes");
        fs.writeFileSync(path.join(canon, "later.bin"), "later actual bytes");
        if (kind === "copy-failure")
          fs.mkdirSync(path.join(EVIDENCE, "cache-owners", lane, "actual-files/canon/first.bin"), {
            recursive: true,
          });
        if (kind === "unreadable") fs.chmodSync(firstFile, 0);
        if (kind === "after-receipt-failure")
          fs.mkdirSync(path.join(EVIDENCE, "cache-owners", lane, "after.json"));
        throw original;
      },
      {
        afterCopy(source, destination) {
          if (kind === "corrupt-copy" && source.endsWith("first.bin"))
            fs.writeFileSync(destination, "corrupted destination");
        },
      },
    );
  } catch (error) {
    thrown = error;
  } finally {
    if (kind === "unreadable" && firstFile) fs.chmodSync(firstFile, 0o600);
  }
  assert.ok(thrown instanceof AggregateError);
  assert.equal(thrown.cause, original);
  assert.ok(thrown.errors.includes(original));
  const receipt = readJson(path.join(EVIDENCE, "cache-owners", lane, "cleanup.json"));
  record(receipt);
  assert.equal(receipt.removed, false);
  assert.equal(receipt.preserved, true);
  assert.ok(typeof receipt.root === "string" && fs.existsSync(receipt.root));
  assert.ok(Array.isArray(receipt.captureErrors) && receipt.captureErrors.length > 0);
  assert.ok(Array.isArray(receipt.files));
  assert.deepEqual(
    fs.readFileSync(path.join(EVIDENCE, "cache-owners", lane, "actual-files/canon/later.bin")),
    Buffer.from("later actual bytes"),
  );
  assert.ok(
    receipt.files.some((row: unknown) => {
      record(row);
      return row.path === "canon/later.bin" && row.state === "copied-verified";
    }),
  );
  negatives++;
}
await assert.rejects(ownedCache(os.tmpdir(), "host-control-outside", async () => undefined));
negatives++;
assert.equal(negatives, 55);
assert.equal(layoutStates, 35);
save(path.join(EVIDENCE, "host-controls.json"), {
  negatives,
  staleSameVersionBacklogRejected: true,
  rawExit7SignalAndInvalidUtf8Retained: true,
  forcedCloseRawRetainedAndRejected: true,
  layoutStates,
  fixtureDecisionAuthority: "host-only old-loop transcription",
  node: process.version,
  bidirectionalStringIdInventory: true,
  actualPartialWireTimeoutAndControllerSignalRetained: true,
  passiveOriginalChildDiagnosticsChannelVerified: true,
  exit0ResidualGroupRefusedAndQuiescent: true,
  incompleteCachesPreserveOwnerAndOriginalError: true,
  cleanupRegisteredDuringSettlementJoined: true,
  actualShortWritesRetriedAndFinalFileLengthsReconciled: true,
  productExecutionsRun: 0,
  rustBuildsRun: 0,
});
fs.rmSync(fixture, { recursive: true, force: true });
console.log(JSON.stringify({ negatives, layoutStates, productExecutionsRun: 0, rustBuildsRun: 0 }));
