import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fixtureBytes = fs.readFileSync(new URL("./fixtures.json", import.meta.url));
assert.equal(sha(fixtureBytes), "06d137475ca29f95b7d52dee010a3ec8d9ae39556cf55924207b78c82601a4fe");
const fixture = JSON.parse(fixtureBytes);
const sources = Object.fromEntries(fixture.files.map((file) => {
  assert.equal(sha(Buffer.from(file.wholeUtf8)), file.sha256, file.name);
  assert.equal(Buffer.byteLength(file.wholeUtf8), file.bytes);
  return [file.name, file.wholeUtf8];
}));
const decoder = new TextDecoder("utf-8", { fatal: true });
class Frames {
  buffer = Buffer.alloc(0);
  messages = [];
  push(chunk, onMessage = () => {}) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const at = this.buffer.indexOf("\r\n\r\n");
      if (at < 0) {
        assert.ok(this.buffer.length < 16_384, "oversize/incomplete frame header");
        return;
      }
      const headerBytes = this.buffer.subarray(0, at);
      assert.ok(headerBytes.every((byte) => byte <= 0x7f), "non-ASCII frame header");
      const header = headerBytes.toString("utf8");
      const lines = header.split("\r\n");
      const lengths = lines.filter((line) => /^Content-Length: /i.test(line));
      assert.equal(lengths.length, 1, "one Content-Length required");
      assert.match(lengths[0], /^Content-Length: [0-9]+$/i);
      for (const line of lines) assert.match(line, /^(Content-Length: [0-9]+|Content-Type: [\x20-\x7e]+)$/i);
      const length = Number(lengths[0].split(": ")[1]);
      assert.ok(Number.isSafeInteger(length) && length > 0 && length < 32 * 1024 * 1024);
      const end = at + 4 + length;
      if (this.buffer.length < end) return;
      const message = JSON.parse(decoder.decode(this.buffer.subarray(at + 4, end)));
      assert.equal(message.jsonrpc, "2.0");
      this.buffer = this.buffer.subarray(end);
      this.messages.push(message);
      onMessage(message);
    }
  }
  finish() { assert.equal(this.buffer.length, 0, "truncated JSON-RPC frame"); }
}
const frame = (message) => {
  const body = Buffer.from(JSON.stringify(message));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
};
function position(source, offset) {
  assert.ok(offset >= 0 && offset <= source.length);
  const before = source.slice(0, offset).split("\n");
  return { line: before.length - 1, character: before.at(-1).length };
}
function span(source, marker, text, within = 0) {
  const offset = source.indexOf(marker);
  assert.ok(offset >= 0 && source.indexOf(marker, offset + 1) < 0, `unique marker ${marker}`);
  return { start: position(source, offset + within), end: position(source, offset + within + text.length) };
}
const callerSelection = span(sources["App.vue"], "function caller()", "caller", 9);
const closedCallerSelection = span(sources["Closed.vue"], "function closedCaller()", "closedCaller", 9);
const leafRange = span(sources["Leaf.vue"], "export function 葉(value: string): string { return value }", "export function 葉(value: string): string { return value }");
assert.deepEqual(leafRange, { start: { line: 2, character: 0 }, end: { line: 2, character: 57 } });
assert.deepEqual(span(sources["Leaf.vue"], "葉(value", "葉"), { start: { line: 2, character: 16 }, end: { line: 2, character: 17 } });
if (process.argv.includes("--self-check")) {
  const message = { jsonrpc: "2.0", id: 1, result: "葉 🌱" };
  const bytes = frame(message), parser = new Frames();
  for (const byte of bytes) parser.push(Buffer.from([byte]));
  parser.finish();
  assert.deepEqual(parser.messages, [message]);
  const partial = new Frames(); partial.push(bytes.subarray(0, bytes.length - 1));
  assert.throws(() => partial.finish(), /truncated/);
  assert.throws(() => new Frames().push(Buffer.from("Content-Length: 1\r\nContent-Length: 1\r\n\r\nx")));
  const nonAsciiHeader = Buffer.from(bytes); nonAsciiHeader[0] |= 0x80;
  assert.throws(() => new Frames().push(nonAsciiHeader), /non-ASCII/);
  const bareLineFeed = Buffer.from(`Content-Length: ${Buffer.byteLength(JSON.stringify(message))}\n\r\n\r\n${JSON.stringify(message)}`);
  assert.throws(() => new Frames().push(bareLineFeed));
  console.log(JSON.stringify({ status: "PREPARED_NOT_EXECUTED", fixtures: 5, sfc: 4, parserControls: 5, leafRange }));
  process.exit(0);
}

assert.equal(process.platform, "linux", "live provider /proc identity requires Linux");
assert.equal(process.arch, "x64", "this standard SDK profile is Linux x64");
const consumer = fs.realpathSync(process.env.CONSUMER_ROOT ?? process.cwd());
const output = path.resolve(process.env.OUTPUT_DIR ?? path.join(consumer, "call69-observation"));
assert.ok(!fs.existsSync(output), "use a new output directory for each observation");
fs.mkdirSync(output, { recursive: true });
const reportPath = path.join(output, "report.json");
const report = {
  schema: "vize-public-call-hierarchy-observation-v1", status: "RUNNING", publicAcceptance: null,
  fixtureSource: fixture.sourceCandidate, fixtureMainMerge: fixture.mainMerge,
  fixtureManifestSHA256: sha(fixtureBytes), fixtureFiles: fixture.files,
  node: { version: process.version, executable: process.execPath, sha256: sha(fs.readFileSync(process.execPath)) },
  consumer, output, sessions: [], startedAt: new Date().toISOString(),
  boundary: "Public npm CLI + standard native7.0.2. Separate from content-mapper77dd qualification and source focused run. Registry/tag custody must be attached independently by release owner.",
};
const save = () => fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
function metadata(file) {
  const realpath = fs.realpathSync(file), bytes = fs.readFileSync(realpath);
  return { path: file, realpath, bytes: bytes.length, sha256: sha(bytes) };
}
function packageMetadata(name) {
  const manifest = path.join(consumer, "node_modules", name, "package.json");
  assert.ok(fs.statSync(manifest).isFile());
  const info = metadata(manifest), json = JSON.parse(fs.readFileSync(manifest));
  assert.equal(json.name, name);
  assert.ok(info.realpath.startsWith(consumer + path.sep), "fresh package must belong to consumer ancestry");
  return { ...info, name, version: json.version, json };
}
function version(binary) {
  const p = spawnSync(binary, ["--version"], { cwd: consumer, encoding: "utf8", timeout: 15_000 });
  assert.equal(p.error, undefined); assert.equal(p.status, 0); assert.equal(p.signal, null);
  return { stdout: p.stdout, stderr: p.stderr, status: p.status };
}
let cli, runtime, environment;
class Session {
  constructor(directory, sessionOutput) {
    this.directory = directory;
    this.output = sessionOutput;
    fs.mkdirSync(sessionOutput);
    this.parser = new Frames(); this.clientParser = new Frames();
    this.pending = new Map(); this.notifications = []; this.waiters = [];
    this.id = 0; this.failures = []; this.errors = []; this.closedStatus = null;
    this.streams = Object.fromEntries(["client", "server", "stderr"].map((name) => [name, { bytes: 0, file: path.join(sessionOutput, name + ".bin") }]));
    for (const s of Object.values(this.streams)) fs.writeFileSync(s.file, Buffer.alloc(0));
    this.child = spawn(cli, ["lsp"], { cwd: directory, env: environment, stdio: "pipe" });
    this.closed = new Promise((resolve) => this.child.once("close", (code, signal) => {
      this.closedStatus = { code, signal };
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error("server closed")); }
      this.pending.clear();
      for (const w of this.waiters) { clearTimeout(w.timer); w.reject(new Error("server closed")); }
      this.waiters.length = 0;
      resolve(this.closedStatus);
    }));
    this.child.on("error", (error) => this.abort(error));
    this.child.stdin.on("error", (error) => this.abort(error));
    this.child.stdout.on("data", (bytes) => {
      try { this.capture("server", bytes); this.parser.push(bytes, (m) => this.dispatch(m)); }
      catch (error) { this.abort(error); }
    });
    this.child.stderr.on("data", (bytes) => { try { this.capture("stderr", bytes); } catch (error) { this.abort(error); } });
  }
  capture(name, bytes) {
    const stream = this.streams[name];
    assert.ok(stream.bytes + bytes.length <= 128 * 1024 * 1024, "capture limit exceeded; observation invalid");
    fs.appendFileSync(stream.file, bytes); stream.bytes += bytes.length;
  }
  abort(error) {
    this.errors.push(String(error?.stack ?? error));
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(error); }
    this.pending.clear();
    this.child.kill("SIGKILL");
  }
  send(message) {
    const bytes = frame(message); this.capture("client", bytes); this.clientParser.push(bytes);
    this.child.stdin.write(bytes);
  }
  notify(method, params) { this.send({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) }); }
  request(method, params, timeout = 30_000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`timeout ${method}`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    });
  }
  dispatch(message) {
    if (message.id != null && message.method == null) {
      const p = this.pending.get(message.id); assert.ok(p, "unexpected response ID");
      this.pending.delete(message.id); clearTimeout(p.timer);
      if (message.error) p.reject(new Error(JSON.stringify(message.error))); else p.resolve(message.result);
    } else if (message.id != null) {
      // Match the original minimal source client; preserve unsupported server requests.
      this.send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `client does not implement ${message.method}` } });
    } else {
      assert.equal(typeof message.method, "string");
      const at = this.waiters.findIndex((w) => w.predicate(message));
      if (at < 0) this.notifications.push(message);
      else { const [w] = this.waiters.splice(at, 1); clearTimeout(w.timer); w.resolve(message.params); }
    }
  }
  wait(predicate) {
    const at = this.notifications.findIndex(predicate);
    if (at >= 0) return Promise.resolve(this.notifications.splice(at, 1)[0].params);
    return new Promise((resolve, reject) => {
      const w = { predicate, resolve, reject };
      w.timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); reject(new Error("diagnostic notification timeout")); }, 60_000);
      this.waiters.push(w);
    });
  }
  async open(uri, text) {
    this.notify("textDocument/didOpen", { textDocument: { uri, text, languageId: "vue", version: 1 } });
    return this.wait((m) => m.method === "textDocument/publishDiagnostics" && m.params?.uri === uri);
  }
  async stop() {
    if (this.closedStatus) return this.closedStatus;
    await this.request("shutdown", undefined, 10_000);
    this.notify("exit"); this.child.stdin.end();
    let timer;
    try { return await Promise.race([this.closed, new Promise((_, reject) => { timer = setTimeout(() => { this.child.kill("SIGKILL"); reject(new Error("stdio EOF timeout")); }, 10_000); })]); }
    finally { clearTimeout(timer); }
  }
  finalize() {
    this.parser.finish(); this.clientParser.finish();
    assert.deepEqual(this.closedStatus, { code: 0, signal: null });
    assert.deepEqual(this.errors, []); assert.equal(this.pending.size, 0);
    return Object.fromEntries(Object.entries(this.streams).map(([name, s]) => [name, { ...s, sha256: sha(fs.readFileSync(s.file)), truncated: false, ...(name === "stderr" ? {} : { framing: "complete", messageCount: (name === "client" ? this.clientParser : this.parser).messages.length }) }]));
  }
}
function descendants(pid) {
  const processRows = [];
  for (const id of fs.readdirSync("/proc").filter((s) => /^\d+$/.test(s))) {
    try {
      const stat = fs.readFileSync(`/proc/${id}/stat`, "utf8"), fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      processRows.push({ pid: Number(id), parent: Number(fields[1]) });
    } catch { /* Process ended while reading; not evidence. */ }
  }
  const ids = new Set([pid]);
  for (let changed = true; changed;) { changed = false; for (const row of processRows) if (ids.has(row.parent) && !ids.has(row.pid)) { ids.add(row.pid); changed = true; } }
  return [...ids].map((id) => {
    try {
      const mappedPaths = [...new Set(fs.readFileSync(`/proc/${id}/maps`, "utf8").split("\n").map((line) => line.match(/\s(\/.*\.node)$/)?.[1]).filter(Boolean))];
      return { pid: id, ...metadata(`/proc/${id}/exe`), argv: fs.readFileSync(`/proc/${id}/cmdline`).toString().split("\0").filter(Boolean), mappedAddons: mappedPaths.map(metadata) };
    }
    catch (error) { return { pid: id, unavailable: String(error) }; }
  });
}
function check(row, label, actual, expected) {
  try { assert.deepEqual(actual, expected); row.assertions.push({ label, pass: true, actual, expected }); }
  catch (error) { row.assertions.push({ label, pass: false, actual, expected, error: String(error) }); }
}
try {
  assert.equal(fs.lstatSync(path.join(consumer, "node_modules")).isDirectory(), true, "no reused node_modules symlink");
  const vize = packageMetadata("vize"), vue = packageMetadata("vue");
  assert.ok(process.env.EXPECTED_VIZE_VERSION, "pin the release version explicitly");
  assert.equal(vize.version, process.env.EXPECTED_VIZE_VERSION); assert.equal(vue.version, "3.5.45");
  const sdk = packageMetadata("@typescript/typescript-linux-x64"); assert.equal(sdk.version, "7.0.2");
  cli = fs.realpathSync(path.join(consumer, "node_modules/vize/bin/vize"));
  runtime = fs.realpathSync(path.join(consumer, "node_modules/@typescript/typescript-linux-x64/lib/tsc"));
  const cliIdentity = metadata(cli), runtimeIdentity = metadata(runtime);
  assert.equal(runtimeIdentity.sha256, "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4");
  const cliVersion = version(cli), runtimeVersion = version(runtime);
  assert.equal(cliVersion.stdout.trim(), `vize ${vize.version}`); assert.equal(runtimeVersion.stdout.trim(), "Version 7.0.2");
  const require = createRequire(path.join(consumer, "package.json"));
  const vueEntry = require.resolve("vue"); assert.ok(fs.realpathSync(vueEntry).startsWith(consumer + path.sep));
  const nativePackage = packageMetadata("@vizejs/native"), platformPackage = packageMetadata("@vizejs/native-linux-x64-gnu");
  assert.equal(nativePackage.version, vize.version); assert.equal(platformPackage.version, vize.version);
  const bindingIdentity = metadata(require.resolve("@vizejs/native-linux-x64-gnu"));
  assert.ok(bindingIdentity.realpath.endsWith(".node") && bindingIdentity.realpath.startsWith(consumer + path.sep));
  const packageLock = path.join(consumer, "package-lock.json");
  assert.ok(fs.statSync(packageLock).isFile(), "retain the genuine fresh npm installation lockfile");
  report.installation = { lock: { ...metadata(packageLock), json: JSON.parse(fs.readFileSync(packageLock)) }, package: { ...metadata(path.join(consumer, "package.json")), json: JSON.parse(fs.readFileSync(path.join(consumer, "package.json"))) } };
  environment = { ...process.env };
  for (const key of Object.keys(environment)) if (/^(CORSA_|TSGO_|TSRS_|VIZE_(SOURCE|TEST|ORIGINAL|LSP_CAPTURE))/.test(key)) delete environment[key];
  Object.assign(environment, { CORSA_PATH: runtime, TSGO_PATH: runtime });
  report.packages = { vize, vue, sdk, native: nativePackage, platformNative: platformPackage }; report.vueEntry = metadata(vueEntry);
  report.nativeBinding = bindingIdentity;
  report.cli = { ...cliIdentity, versionProbe: cliVersion }; report.native = { ...runtimeIdentity, versionProbe: runtimeVersion };
  for (const opened of [false, true]) {
    const directory = fs.mkdtempSync(path.join(consumer, `call69-${opened ? "open" : "unopened"}-`));
    const row = { opened, directory, assertions: [], requests: [], providerProcessSnapshots: [], diagnostics: [] };
    report.sessions.push(row); save();
    for (const [name, text] of Object.entries(sources)) if (name.endsWith(".vue")) fs.writeFileSync(path.join(directory, name), text);
    fs.writeFileSync(path.join(directory, "tsconfig.json"), JSON.stringify(fixture.runtimeTsconfig));
    const carrier = structuredClone(fixture.runtimeCarrier); carrier.vue.typeChecker.corsaPath = runtime;
    fs.writeFileSync(path.join(directory, "vite.config.mjs"), `export default ${JSON.stringify(carrier)};\n`);
    assert.equal(fs.existsSync(path.join(directory, "node_modules")), false);
    assert.equal(createRequire(path.join(directory, "package.json")).resolve("vue"), vueEntry, "project resolves fresh Vue through its ordinary consumer parent");
    row.projectFiles = Object.fromEntries(fs.readdirSync(directory).map((name) => [name, metadata(path.join(directory, name))]));
    const s = new Session(directory, path.join(output, opened ? "open" : "unopened"));
    const uri = (name) => pathToFileURL(path.join(directory, name)).href;
    const request = async (method, params) => { const result = await s.request(method, params); row.requests.push({ method, params, result }); return result; };
    const prepare = async (name, marker) => {
      const source = sources[name], at = source.indexOf(marker); assert.ok(at >= 0);
      const items = await request("textDocument/prepareCallHierarchy", { textDocument: { uri: uri(name) }, position: position(source, at + 1) });
      assert.ok(Array.isArray(items)); assert.equal(items.length, 1); return items[0];
    };
    try {
      row.initialize = await s.request("initialize", { processId: process.pid, rootUri: pathToFileURL(directory).href, capabilities: { textDocument: { completion: { completionItem: { documentationFormat: ["markdown", "plaintext"] } } } }, initializationOptions: { editor: true, lint: false, typecheck: true }, workspaceFolders: [{ uri: pathToFileURL(directory).href, name: path.basename(directory) }] });
      s.notify("initialized", {});
      if (opened) for (const name of ["Leaf.vue", "Library.vue"]) row.diagnostics.push(await s.open(uri(name), sources[name]));
      row.diagnostics.push(await s.open(uri("App.vue"), sources["App.vue"]));
      row.providerProcessSnapshots.push(descendants(s.child.pid));
      const caller = await prepare("App.vue", "caller()");
      const calls = await request("callHierarchy/outgoingCalls", { item: caller });
      const projection = (rows) => rows.map(({ to, fromRanges }) => ({ name: to.name, uri: to.uri, range: to.range, selection: to.selectionRange, fromRanges }));
      check(row, "caller→library", projection(calls), [{ name: "library", uri: uri("Library.vue"), range: span(sources["Library.vue"], "export function library(): string { return local(suffix) }", "export function library(): string { return local(suffix) }"), selection: span(sources["Library.vue"], "library()", "library"), fromRanges: [span(sources["App.vue"], "return library()", "library", 7)] }]);
      assert.equal(calls.length, 1);
      const nested = await request("callHierarchy/outgoingCalls", { item: calls[0].to });
      check(row, "library→local", projection(nested), [{ name: "local", uri: uri("Library.vue"), range: span(sources["Library.vue"], "function local(value: string): string { return 葉(value) }", "function local(value: string): string { return 葉(value) }"), selection: span(sources["Library.vue"], "local(value", "local"), fromRanges: [span(sources["Library.vue"], "local(suffix)", "local")] }]);
      assert.equal(nested.length, 1);
      const leaves = await request("callHierarchy/outgoingCalls", { item: nested[0].to });
      check(row, "local→葉 exact full range", projection(leaves), [{ name: "葉", uri: uri("Leaf.vue"), range: leafRange, selection: span(sources["Leaf.vue"], "葉(value", "葉"), fromRanges: [span(sources["Library.vue"], "return 葉(value)", "葉", 7)] }]);
      assert.equal(leaves.length, 1);
      check(row, "leaf outgoing empty", await request("callHierarchy/outgoingCalls", { item: leaves[0].to }), []);
      const incoming = await request("callHierarchy/incomingCalls", { item: calls[0].to });
      check(row, "library incoming import expansion", incoming.map(({ from, fromRanges }) => ({ name: from.name, uri: from.uri, selection: from.selectionRange, fromRanges })).sort((a, b) => a.name.localeCompare(b.name)), [
        { name: "caller", uri: uri("App.vue"), selection: callerSelection, fromRanges: [span(sources["App.vue"], "return library()", "library", 7)] },
        { name: "closedCaller", uri: uri("Closed.vue"), selection: closedCallerSelection, fromRanges: [span(sources["Closed.vue"], "return library()", "library", 7)] },
      ]);
      if (opened) {
        const direct = await prepare("Library.vue", "library()");
        check(row, "direct library selection", direct.selectionRange, calls[0].to.selectionRange);
        check(row, "direct library full range", direct.range, calls[0].to.range);
      }
      row.providerProcessSnapshots.push(descendants(s.child.pid));
      const nativeProcesses = row.providerProcessSnapshots.flat().filter((p) => p.sha256 === runtimeIdentity.sha256 && p.realpath === runtime);
      assert.ok(nativeProcesses.length > 0, "actual native provider process must be observed with exact executable SHA");
      const cliProcesses = row.providerProcessSnapshots.flat().filter((p) => p.pid === s.child.pid && p.sha256 === report.node.sha256 && p.argv?.includes(cli) && p.argv?.includes("lsp") && p.mappedAddons?.some((addon) => addon.realpath === bindingIdentity.realpath && addon.sha256 === bindingIdentity.sha256));
      assert.ok(cliProcesses.length > 0, "actual public Node CLI process must map the exact installed native addon");
      row.actualNativeProvider = nativeProcesses; row.actualPackagedCli = cliProcesses;
    } catch (error) { row.error = String(error?.stack ?? error); }
    finally {
      try { row.exit = await s.stop(); row.streams = s.finalize(); }
      catch (error) { row.transportError = String(error?.stack ?? error); s.child.kill("SIGKILL"); await s.closed; }
      row.frames = { client: s.clientParser.messages, server: s.parser.messages };
      row.transportErrors = s.errors; row.completedAt = new Date().toISOString();
      row.status = !row.error && !row.transportError && row.assertions.length === (opened ? 7 : 5) && row.assertions.every((a) => a.pass) ? "PASS" : "FAIL";
      save();
    }
  }
  assert.deepEqual(metadata(runtime), runtimeIdentity, "provider bytes unchanged");
  assert.deepEqual(metadata(cli), cliIdentity, "CLI wrapper bytes unchanged");
  assert.deepEqual(metadata(bindingIdentity.path), bindingIdentity, "native addon bytes unchanged");
  report.status = report.sessions.length === 2 && report.sessions.every((s) => s.status === "PASS") ? "PASS" : "FAIL";
  report.publicAcceptance = report.status === "PASS" ? "PUBLIC_CONSUMER_PASS; release owner must attach registry/tag custody" : null;
} catch (error) { report.status = "FAIL"; report.error = String(error?.stack ?? error); }
report.completedAt = new Date().toISOString(); save();
console.log(JSON.stringify({ status: report.status, report: reportPath, reportSHA256: sha(fs.readFileSync(reportPath)), sessions: report.sessions.map((s) => ({ opened: s.opened, status: s.status })) }));
process.exitCode = report.status === "PASS" ? 0 : 1;
