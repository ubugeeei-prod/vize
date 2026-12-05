// Preparation only: no product process runs until this exact driver is reviewed.
import assert from "node:assert/strict";
import { spawnSync, type SpawnOptions } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

type Commit = { head: string; tree: string; parent: string };
type Packet = { code: string; preamble: string; map: null; diagnostics: unknown[] };
type Case = { id: string; source: string };
type PacketRow = Case & { lane: string[]; selected: Packet; legacy: Packet };
type Image = { original: string; copy: string; bytes: number; sha256: string; target: "davinci" | "ssr_selected_cost" };
type Counter = { instructions: number; fixture: string; window: string };
type Heap = { calls: number; peak: number; requested: number | null };
type Window = { id: string; lane: "selected" | "legacy"; bench_id: string; packet: Packet; elapsed_ns: number | null; alloc_calls: number | null; peak_bytes: number | null; requested_bytes: null };
type Cargo = { reason: string; executable?: string; manifest_path: string; package_id: string; target: { name: string; src_path: string; kind: string[] }; features: string[]; profile: { opt_level: string; debuginfo: number; debug_assertions: boolean; overflow_checks: boolean; test: boolean }; fresh: boolean };
type CargoMessages = { records: { line: number; value: Record<string, unknown> }[]; verbose: { line: number; prefix: string }[]; refusals: { line: number; message: string }[] };
type Pins = { driverParent: string; base: Commit; head: Commit; epoch: string; runtimeDifferences: string[]; gate: { run: number; driver: string; artifact: number; bytes: number; sha256: string }; files: { path: string; sha256: string }[]; originalOracles: { file: string; sha256: string }[] };
const directory = path.dirname(fileURLToPath(import.meta.url));
const driver = fs.realpathSync(path.resolve(directory, "../../../.."));
const sources = [fs.realpathSync(process.argv[2]), fs.realpathSync(process.argv[3])];
const out = path.resolve(process.argv[4]);
assert(!fs.existsSync(out)); fs.mkdirSync(out, { recursive: true });
const hash = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const pins = JSON.parse(fs.readFileSync(path.join(directory, "pins.json"), "utf8")) as Pins;
const catalog = JSON.parse(fs.readFileSync(path.join(directory, "rows.json"), "utf8")) as { source: { base: string; head: string }; rows: ({ id: string; group: string; source?: string; case?: string; lane?: string })[] };
const cases = JSON.parse(fs.readFileSync(path.join(directory, "inputs.json"), "utf8")) as Case[];
const write = (name: string, value: unknown) => fs.writeFileSync(path.join(out, name), `${JSON.stringify(value, null, 2)}\n`);
const started = Date.now(); const errors: unknown[] = []; let sequence = 0; let cleanup = false;
const inventories: unknown[] = []; const images: Image[][] = []; const instructionRuns: Record<string, Counter>[][] = []; const heaps: Record<string, Heap>[] = [];
const retainedBeforeValidation: Image[] = [];
const wall: { pair: number; side: number; target: string; rows: Record<string, number>; raw: string }[] = [];
let nativeProcesses = 0;

function closeOwnedProcessGroup(pid: number, capMs = 5_000): {
  processGroup: number;
  presentAfterLeaderReaped: boolean;
  sentKill: boolean;
  absent: boolean;
  elapsedMs: number;
} {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid)
    throw new Error("invalid owned process group");
  const started = performance.now();
  const present = (): boolean => {
    try { process.kill(-pid, 0); return true; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
      throw error;
    }
  };
  const before = present();
  let sentKill = false;
  if (before) {
    try { process.kill(-pid, "SIGKILL"); sentKill = true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
  }
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  let remaining = present();
  while (remaining && performance.now() - started < capMs) {
    Atomics.wait(sleeper, 0, 0, 10);
    remaining = present();
  }
  return { processGroup: pid, presentAfterLeaderReaped: before, sentKill,
    absent: !remaining, elapsedMs: performance.now() - started };
}


function command(label: string, executable: string, argv: string[], cwd: string, env: NodeJS.ProcessEnv = process.env, cap = 180_000, native = false, deferOutcome = false): Buffer {
  const remaining = (cleanup ? 117 : 112) * 60_000 - (Date.now() - started);
  assert(remaining > 0, "campaign deadline");
  const stem = `${String(++sequence).padStart(3, "0")}-${label}`;
  const recordedEnvironment = Object.fromEntries(Object.entries(env).filter(([key]) =>
    ["PATH", "LANG", "LC_ALL", "VIZE_INSTRUCTION_COUNTS", "MIMALLOC_RESERVE_OS_MEMORY", "MIMALLOC_PURGE_DELAY", "MIMALLOC_VERBOSE", "GLIBC_TUNABLES", "CARGO_HOME", "CARGO_BUILD_JOBS", "CARGO_TARGET_DIR", "CARGO_INCREMENTAL", "SOURCE_DATE_EPOCH", "CARGO_PROFILE_CI_OPT_LTO", "CARGO_PROFILE_CI_OPT_CODEGEN_UNITS", "RUSTFLAGS", "RUSTUP_TOOLCHAIN"].includes(key)));
  write(`${stem}.start.json`, { executable, argv, cwd, environmentKeys: Object.keys(env).sort(), recordedEnvironment, cap, startedAt: new Date().toISOString() });
  const stdout = fs.openSync(path.join(out, `${stem}.stdout`), "wx"), stderr = fs.openSync(path.join(out, `${stem}.stderr`), "wx");
  // The runtime shares detached spawn normalization; sync @types omit this
  // field. The Linux preflight below verifies the real group behavior.
  const options = { cwd, env, detached: true, stdio: ["ignore", stdout, stderr], timeout: Math.min(cap, remaining), killSignal: "SIGKILL" } satisfies SpawnOptions;
  const result = spawnSync(executable, argv, options);
  let group: ReturnType<typeof closeOwnedProcessGroup> | { absent: false; error: string } | undefined;
  try { if (result.pid) group = closeOwnedProcessGroup(result.pid); }
  catch (error) { group = { absent: false, error: String(error) }; }
  fs.closeSync(stdout); fs.closeSync(stderr); if (native && result.pid) nativeProcesses++;
  const output = fs.readFileSync(path.join(out, `${stem}.stdout`)), diagnostic = fs.readFileSync(path.join(out, `${stem}.stderr`));
  write(`${stem}.end.json`, { pid: result.pid, status: result.status, signal: result.signal, error: result.error?.message, group, deferOutcome, directLeaderReapedBySpawnSync: Boolean(result.pid), processGroupScope: "detached command group; numeric PGID, no pidfd identity; descendants that change session are outside this group check", stdoutBytes: output.length, stderrBytes: diagnostic.length, stdoutSha256: hash(output), stderrSha256: hash(diagnostic), endedAt: new Date().toISOString() });
  if (result.pid) assert.equal(group?.absent, true, "owned group remains or writer state is unknown");
  if (deferOutcome) return output;
  assert.equal(result.status, 0, `${label}: ${diagnostic.toString("utf8")}`);
  assert(!group || !("presentAfterLeaderReaped" in group) || !group.presentAfterLeaderReaped, "successful command left group descendants"); return output;
}

function verifyLinuxProcessGroups(): void {
  assert.equal(process.platform, "linux");
  const receipts: unknown[] = [];
  for (const mode of ["timeout", "orphan-success"]) {
    const script = `const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});console.log(JSON.stringify({leader:process.pid,descendant:child.pid}));${mode === "timeout" ? "setInterval(()=>{},1000)" : "process.exit(0)"}`;
    let refused = false;
    try { command(`group-control-${mode}`, process.execPath, ["-e", script], driver, { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" }, 2_000); }
    catch { refused = true; }
    const stem = `${String(sequence).padStart(3, "0")}-group-control-${mode}`;
    const end = JSON.parse(fs.readFileSync(path.join(out, `${stem}.end.json`), "utf8"));
    const ids = JSON.parse(fs.readFileSync(path.join(out, `${stem}.stdout`), "utf8").trim()) as { leader: number; descendant: number };
    receipts.push({ mode, refused, ids, end }); write("process-group-controls.json", { productExecutions: 0, protocolNodeLeaders: receipts.length, protocolNodeDescendants: receipts.length, receipts });
    assert(refused); assert.equal(ids.leader, end.pid);
    assert(end.group.presentAfterLeaderReaped && end.group.sentKill && end.group.absent);
    assert.throws(() => process.kill(ids.descendant, 0), (error: unknown) => (error as NodeJS.ErrnoException).code === "ESRCH");
    assert.equal(end.status, mode === "timeout" ? null : 0);
    assert.equal(end.signal, mode === "timeout" ? "SIGKILL" : null);
  }
}

function inventory(root: string, pin: Commit, label: string): unknown {
  const head = command(`${label}-head`, "git", ["--no-replace-objects", "show", "--no-patch", "--format=%H%n%T%n%P", "HEAD"], root).toString().trim().split("\n");
  assert.deepEqual(head, [pin.head, pin.tree, pin.parent]);
  assert.equal(command(`${label}-status`, "git", ["--no-replace-objects", "status", "--porcelain", "--untracked-files=no"], root).length, 0);
  const leaves = command(`${label}-tree`, "git", ["--no-replace-objects", "ls-tree", "-rz", "HEAD"], root).toString().split("\0").filter(Boolean);
  const rows = leaves.map(line => {
    const match = /^(\d+) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(line); assert(match);
    const [, mode, type, oid, relative] = match;
    if (mode === "160000") return { path: relative, mode, type, oid, gitlinkReference: true };
    const physical = path.join(root, relative), stat = fs.lstatSync(physical);
    const bytes = mode === "120000" ? Buffer.from(fs.readlinkSync(physical)) : fs.readFileSync(physical);
    assert(mode === "120000" ? stat.isSymbolicLink() : stat.isFile() && !stat.isSymbolicLink());
    assert.equal(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"), oid, relative);
    return { path: relative, mode, type, oid, bytes: bytes.length, sha256: hash(bytes) };
  });
  const value = { head, rows }; write(`${label}-inventory.json`, value); return value;
}

const overlays = ["crates/vize_atelier_ssr/examples/ssr_selected_cost.rs", "crates/vize_atelier_ssr/examples/ssr_selected_cost_inputs.json"];
function authenticateOverlay(root: string): void {
  for (const [index, file] of overlays.entries()) {
    const physical = path.join(root, file), stat = fs.lstatSync(physical);
    assert(stat.isFile() && !stat.isSymbolicLink());
    assert.deepEqual(fs.readFileSync(physical), fs.readFileSync(path.join(directory, index ? "inputs.json" : "observer.rs")));
  }
}
function authenticateRetainedBytes(image: Image): void {
  for (const file of [image.original, image.copy]) {
    const stat = fs.lstatSync(file); assert(stat.isFile() && !stat.isSymbolicLink());
    assert.equal(fs.realpathSync(file), file);
    const data = fs.readFileSync(file); assert.equal(data.length, image.bytes); assert.equal(hash(data), image.sha256);
  }
}
function authenticateImage(image: Image): void {
  authenticateRetainedBytes(image);
  for (const file of [image.original, image.copy]) {
    assert(fs.statSync(file).mode & 0o111); const data = fs.readFileSync(file);
    assert.equal(data.subarray(0, 6).toString("hex"), "7f454c460201"); assert.equal(data.readUInt16LE(18), 62);
  }
}
function authenticateAll(): void {
  for (const image of retainedBeforeValidation) authenticateRetainedBytes(image);
  for (const side of images) for (const image of side) authenticateImage(image);
}

function readCargoMessages(raw: Buffer, prefixes: Set<string>): CargoMessages {
  const records: CargoMessages["records"] = [], verbose: CargoMessages["verbose"] = [], refusals: CargoMessages["refusals"] = [];
  const reasons = new Set(["compiler-artifact", "compiler-message", "build-script-executed", "build-finished"]);
  for (const [index, line] of raw.toString("utf8").split("\n").entries()) {
    if (line === "") continue;
    const prefix = /^\[([A-Za-z0-9_.+\-]+ [^\]\r\n]+)\](?: |$)/.exec(line);
    if (prefix && prefixes.has(prefix[1])) { verbose.push({ line: index + 1, prefix: prefix[1] }); continue; }
    try {
      const value = JSON.parse(line) as unknown;
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Cargo message must be an object");
      const record = value as Record<string, unknown>;
      records.push({ line: index + 1, value: record });
      if (typeof record.reason !== "string" || !reasons.has(record.reason)) refusals.push({ line: index + 1, message: "unknown Cargo JSON reason" });
      if (record.reason === "compiler-artifact" && record.executable !== null && typeof record.executable !== "string") refusals.push({ line: index + 1, message: "invalid reported executable field" });
    } catch (error) { refusals.push({ line: index + 1, message: String(error) }); }
  }
  return { records, verbose, refusals };
}

function retainCargoExecutables(parsed: CargoMessages, targetRoot: string, label: string, targetName: Image["target"]): { entries: { line: number; artifact: Cargo; image: Image }[]; refusals: { line: number; message: string }[] } {
  const entries: { line: number; artifact: Cargo; image: Image }[] = [], refusals: { line: number; message: string }[] = [];
  for (const { line, value } of parsed.records) {
    if (value.reason !== "compiler-artifact" || typeof value.executable !== "string") continue;
    try {
      const original = value.executable; assert(path.isAbsolute(original) && original.startsWith(targetRoot + path.sep));
      const stat = fs.lstatSync(original); assert(stat.isFile() && !stat.isSymbolicLink()); assert.equal(fs.realpathSync(original), original);
      const bytes = fs.readFileSync(original), copy = path.join(out, `${label}-${targetName}-reported-${line}.elf`);
      fs.writeFileSync(copy, bytes, { flag: "wx", mode: 0o755 });
      const image = { original, copy: fs.realpathSync(copy), bytes: bytes.length, sha256: hash(bytes), target: targetName };
      retainedBeforeValidation.push(image); authenticateRetainedBytes(image);
      entries.push({ line, artifact: value as unknown as Cargo, image });
    } catch (error) { refusals.push({ line, message: String(error) }); }
  }
  write(`${label}-${targetName}-acquisition.json`, { qualification: "unvalidated retained bytes only", entries, refusals });
  return { entries, refusals };
}
function packet(actual: Packet, expected: Packet): void {
  assert.deepEqual(Object.keys(actual).sort(), ["code", "diagnostics", "map", "preamble"]);
  assert.deepEqual(actual.diagnostics, []); assert.equal(actual.map, null); assert.deepEqual(actual, expected);
}
const events = <T>(raw: Buffer, prefix: string): T[] => raw.toString().split("\n").filter(line => line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)) as T);

try {
  write("consumer.json", { runId: process.env.GITHUB_RUN_ID, runAttempt: process.env.GITHUB_RUN_ATTEMPT, driverSha: process.env.DRIVER_SHA, node: process.version, executable: process.execPath, executableSha256: hash(fs.readFileSync(process.execPath)), source: pins, metricScope: "existing harness CountingAllocator/mimalloc instrumented Ir, wall and heap; total requested traffic not measured", featureScope: "original12 use default SSR features; new44 use explicit legacy-differential lane control" });
  assert.deepEqual(catalog.source, { base: pins.base.head, head: pins.head.head });
  assert.equal(catalog.rows.length, 56); assert.equal(cases.length, 22);
  assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64"); assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(fs.realpathSync(fileURLToPath(import.meta.url)), path.join(driver, "tools/benchmarks/observers/ssr_selected_cost/capture.ts"));
  assert.match(process.env.DRIVER_SHA ?? "", /^[a-f0-9]{40}$/); assert.equal(process.env.DRIVER_SHA, process.env.GITHUB_SHA);
  const driverHead = command("driver-head", "git", ["show", "--no-patch", "--format=%H%n%T%n%P", "HEAD"], driver).toString().trim().split("\n");
  assert.equal(driverHead.length, 3, "driver checkout must retain its parent");
  assert.equal(driverHead[0], process.env.DRIVER_SHA);
  assert.match(driverHead[1], /^[a-f0-9]{40}$/);
  assert.match(pins.driverParent, /^[a-f0-9]{40}$/);
  assert.equal(driverHead[2], pins.driverParent, "exact reviewed driver parent");
  const driverPin = { head: driverHead[0], tree: driverHead[1], parent: driverHead[2] };
  const driverBefore = inventory(driver, driverPin, "driver-before"); inventories.push({ root: driver, pin: driverPin, before: driverBefore });
  for (const pin of pins.files) assert.equal(hash(fs.readFileSync(path.join(directory, pin.path))), pin.sha256, pin.path);
  for (const [index, source] of sources.entries()) {
    const pin = index ? pins.head : pins.base, before = inventory(source, pin, `${index}-before`); inventories.push({ root: source, pin, before });
    for (const oracle of pins.originalOracles) assert.equal(hash(fs.readFileSync(path.join(source, oracle.file))), oracle.sha256, oracle.file);
    for (const file of ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_atelier_ssr/benches/davinci.rs"])
      assert.deepEqual(fs.readFileSync(path.join(source, file)), fs.readFileSync(path.join(sources[0], file)), file);
    for (const [i, file] of overlays.entries()) {
      assert(!fs.existsSync(path.join(source, file)));
      fs.copyFileSync(path.join(directory, i ? "inputs.json" : "observer.rs"), path.join(source, file), fs.constants.COPYFILE_EXCL);
    }
    authenticateOverlay(source);
  }
  const runtimeRows = inventories.slice(1).map(value => new Map((value as { before: { rows: { path: string; sha256?: string }[] } }).before.rows
    .filter(row => row.path.includes("/src/"))
    .map(row => [row.path, row.sha256])));
  const runtimeDifference = [...new Set([...runtimeRows[0].keys(), ...runtimeRows[1].keys()])].filter(file => runtimeRows[0].get(file) !== runtimeRows[1].get(file)).sort();
  assert.deepEqual(runtimeDifference, [...pins.runtimeDifferences].sort()); write("actual-runtime-scope.json", { changedFiles: runtimeDifference });
  for (const key of Object.keys(process.env)) assert(!/^(RUSTC|RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_|CARGO_TARGET_.*RUSTFLAGS)/.test(key), `compiler override ${key}`);
  assert.equal(command("rustc", "rustc", ["--version"], driver).toString().split(" ")[1], "1.100.0");
  assert.equal(command("valgrind", "valgrind", ["--version"], driver).toString().trim(), "valgrind-3.22.0");
  assert.equal(command("libc", "getconf", ["GNU_LIBC_VERSION"], driver).toString().trim(), "glibc 2.39");
  const rustcVerbose = command("rustc-verbose", "rustc", ["-vV"], driver).toString();
  assert(rustcVerbose.includes("host: x86_64-unknown-linux-gnu\n"));
  write("host.json", { rustcVerbose, cpu: command("cpu", "lscpu", [], driver).toString(), kernel: command("kernel", "uname", ["-a"], driver).toString(), packages: command("packages", "dpkg-query", ["-W", "valgrind", "libc6"], driver).toString(), procCpuInfo: fs.readFileSync("/proc/cpuinfo", "utf8") });
  verifyLinuxProcessGroups();
  assert.equal(command("epoch", "git", ["show", "-s", "--format=%ct", "HEAD"], sources[0]).toString().trim(), pins.epoch);
  const protocol = await import(pathToFileURL(path.join(driver, "tools/benchmarks/scripts/instruction-counts-lib.mjs")).href) as {
    GUEST_ENVIRONMENT: NodeJS.ProcessEnv; parseCallgrind: (text: string) => { bench_id: string; instructions: number } | null;
    parseIdentities: (text: string) => Map<string, { bench_id: string; fixture: string; window: string }>;
    validateAllocatorSetup: (text: string) => void;
  };
  const { parseTomlLite } = await import(pathToFileURL(path.join(driver, "tools/support/compat/davinci/toml-lite.ts")).href) as { parseTomlLite: (text: string) => unknown };
  const lock = parseTomlLite(fs.readFileSync(path.join(sources[0], "Cargo.lock"), "utf8")) as { package: { name: string; version: string }[] };
  const cargoPrefixes = new Set(lock.package.map(value => `${value.name} ${value.version}`));
  const metadata = JSON.parse(command("gate-metadata", "gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.gate.artifact}`], driver).toString());
  assert.equal(metadata.workflow_run.id, pins.gate.run); assert.equal(metadata.workflow_run.head_sha, pins.gate.driver);
  assert.equal(metadata.size_in_bytes, pins.gate.bytes); assert.equal(metadata.digest, `sha256:${pins.gate.sha256}`);
  const gate = command("gate-zip", "gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.gate.artifact}/zip`], driver, process.env, 180_000);
  assert.equal(gate.length, pins.gate.bytes); assert.equal(hash(gate), pins.gate.sha256);
  const gatePath = path.join(out, "functional-gate.zip"); fs.writeFileSync(gatePath, gate, { flag: "wx" });
  command("gate-crc", "unzip", ["-t", gatePath], driver);
  const member = (file: string) => command(`gate-${file.replace(/\W/g, "-")}`, "unzip", ["-p", gatePath, `_temp/ssr-selected-functional/${file}`], driver);
  const receipt = JSON.parse(member("receipt.json").toString()); assert.equal(receipt.phase, "complete"); assert.deepEqual(receipt.errors, []); assert.equal(receipt.source, pins.head.head);
  const baseline = member("14-baseline-first.stdout").toString().trim().split("\n").map(line => JSON.parse(line) as PacketRow);
  const candidate = JSON.parse(member("candidate-complete-packets.json").toString()) as PacketRow[];
  const expected = [baseline, candidate];
  for (const rows of expected) {
    assert.deepEqual(rows.map(({ id, source }) => ({ id, source })), cases);
    for (const row of rows) { assert.deepEqual(row.lane, ["s4"]); packet(row.selected, row.legacy); }
  }
  write("functional-whole-packets.json", { baseline, candidate });
  const checkedWindows = (raw: Buffer, sourceIndex: number): Window[] => {
    const windows = events<Window>(raw, "SSR_COST_WINDOW=");
    assert.deepEqual(windows.map(row => row.bench_id), catalog.rows.filter(row => row.source).map(row => row.id));
    for (const row of windows) {
      assert(row.lane === "selected" || row.lane === "legacy");
      assert.equal(row.bench_id, `ssr_public_${row.lane}_${row.id}`);
      assert.equal(row.requested_bytes, null, "total requested traffic is not measured");
      const reference = expected[sourceIndex].find(value => value.id === row.id); assert(reference);
      packet(row.packet, reference[row.lane]);
    }
    return windows;
  };
  const probe = path.join(out, "fixed-probe");
  const execute = (image: Image, source: string, label: string, args: string[], instruction = false): Buffer => {
    authenticateImage(image); authenticateOverlay(source);
    if (fs.existsSync(probe)) { assert(fs.lstatSync(probe).isSymbolicLink()); fs.unlinkSync(probe); }
    fs.symlinkSync(image.original, probe); assert.equal(fs.realpathSync(probe), image.original);
    try {
      return command(label, instruction ? "valgrind" : probe, instruction ? ["--tool=callgrind", "--instr-atstart=no", "--cache-sim=no", "--branch-sim=no", `--callgrind-out-file=${path.join(out, label + ".callgrind")}`, "--error-exitcode=97", probe, ...args] : args, source,
        instruction ? protocol.GUEST_ENVIRONMENT : Object.fromEntries(Object.entries(protocol.GUEST_ENVIRONMENT).filter(([key]) => key !== "VIZE_INSTRUCTION_COUNTS")), 180_000, true);
    } finally { authenticateImage(image); assert.equal(fs.realpathSync(probe), image.original); }
  };
  const originalIds = catalog.rows.filter(row => !row.source).map(row => row.id).sort();
  assert.equal(originalIds.length, 12);
  const nativeBench = (build: number, label: string): { heap: Record<string, Heap>; time: Record<string, number> } => {
    const source = sources[build % 2], before = Date.now();
    try {
      execute(images[build][0], source, label, ["--bench", "--warm-up-time", "0.1", "--measurement-time", "0.2", "--noplot"]);
    } finally {
      // Criterion and allocation evidence survives a nonzero/timeout outcome.
      for (const [relative, suffix] of [["target/criterion", "criterion"], ["tools/benchmarks/results/davinci", "harness"]]) {
        const from = path.join(source, relative);
        if (fs.existsSync(from)) fs.cpSync(from, path.join(out, `${label}-${suffix}`), { recursive: true, errorOnExist: true, force: false });
      }
    }
    const heap: Record<string, Heap> = {}, time: Record<string, number> = {};
    for (const id of originalIds) {
      const report = path.join(source, `tools/benchmarks/results/davinci/${id}.json`);
      assert(fs.statSync(report).mtimeMs >= before, `${id}: stale report`);
      const value = JSON.parse(fs.readFileSync(report, "utf8"));
      assert.equal(value.bench_id, id); assert(Number.isSafeInteger(value.allocs) && value.allocs >= 0 && Number.isSafeInteger(value.alloc_bytes_peak) && value.alloc_bytes_peak >= 0);
      heap[id] = { calls: value.allocs, peak: value.alloc_bytes_peak, requested: null };
      assert(Number.isSafeInteger(value.wall_ns.p50) && value.wall_ns.p50 > 0); time[id] = value.wall_ns.p50;
      const samples = path.join(source, `target/criterion/${id}/run/new/sample.json`);
      assert(fs.statSync(samples).mtimeMs >= before, `${id}: stale raw samples`);
      const raw = JSON.parse(fs.readFileSync(samples, "utf8"));
      assert.equal(raw.iters.length, raw.times.length); assert(raw.iters.length >= 60);
      assert(raw.iters.every((n: unknown) => typeof n === "number" && n > 0));
      assert(raw.times.every((n: unknown) => typeof n === "number" && n > 0));
    }
    write(`${label}-native.json`, { heap, time, originalWindowsUnchanged: true }); return { heap, time };
  };
  for (const [build, label] of ["A0", "B0", "A1", "B1"].entries()) {
    const sourceIndex = build % 2, source = sources[sourceIndex], target = path.join(path.dirname(out), label);
    const sourcePin = sourceIndex ? pins.head : pins.base;
    assert.deepEqual(inventory(driver, driverPin, `${label}-driver-before-build`), driverBefore);
    assert.deepEqual(inventory(source, sourcePin, `${label}-before-build`), (inventories[sourceIndex + 1] as { before: unknown }).before);
    command(`${label}-disk`, "df", ["-B1", path.dirname(out)], driver);
    assert(!fs.existsSync(target)); fs.mkdirSync(target); assert.equal(fs.readdirSync(target).length, 0);
    const buildEnv = { ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0", SOURCE_DATE_EPOCH: pins.epoch, CARGO_PROFILE_CI_OPT_LTO: "fat", CARGO_PROFILE_CI_OPT_CODEGEN_UNITS: "1", RUSTFLAGS: "-C target-cpu=x86-64" };
    const side: Image[] = []; images.push(side);
    for (const targetName of ["davinci", "ssr_selected_cost"] as const) {
      const kind = targetName === "davinci" ? "bench" : "example";
      const features = kind === "bench" ? "davinci_harness/instruction-counts" : "legacy-differential,davinci_harness/instruction-counts";
      const args = [targetName === "davinci" ? "bench" : "build", "--locked", "-vv", "--profile", "ci-opt", "-p", "vize_atelier_ssr", `--${kind}`, targetName, "--features", features, "--message-format=json"];
      if (kind === "bench") args.push("--no-run");
      const raw = command(`${label}-${targetName}-build`, "cargo", args, source, buildEnv, 18 * 60_000, false, true);
      const commandStem = `${String(sequence).padStart(3, "0")}-${label}-${targetName}-build`;
      const outcome = JSON.parse(fs.readFileSync(path.join(out, `${commandStem}.end.json`), "utf8"));
      const parsed = readCargoMessages(raw, cargoPrefixes);
      const acquired = retainCargoExecutables(parsed, target, label, targetName);
      write(`${label}-${targetName}-cargo-messages.json`, { records: parsed.records.map(({ line, value }) => ({ line, reason: value.reason })), verbose: parsed.verbose, refusals: parsed.refusals, outcome });
      // Acquire every safely reported executable before rejecting producer
      // framing, outcome or strict target/profile metadata. Writers must already
      // be absent for command() to return a deferred Cargo outcome.
      assert.deepEqual(parsed.refusals, []); assert.deepEqual(acquired.refusals, []);
      assert.equal(outcome.status, 0); assert.equal(outcome.signal, null);
      assert(!outcome.error); assert.equal(outcome.group?.absent, true); assert.equal(outcome.group.presentAfterLeaderReaped, false);
      const finishes = parsed.records.filter(({ value }) => value.reason === "build-finished");
      assert.equal(finishes.length, 1); assert.equal(finishes[0].value.success, true);
      assert.equal(acquired.entries.length, 1);
      const { artifact, image } = acquired.entries[0];
      authenticateImage(image); assert.equal(artifact.target.name, targetName);
      assert.equal(artifact.manifest_path, path.join(source, "crates/vize_atelier_ssr/Cargo.toml"));
      assert.equal(artifact.package_id, `path+file://${source}/crates/vize_atelier_ssr#0.474.0`);
      assert.equal(artifact.target.src_path, path.join(source, `crates/vize_atelier_ssr/${kind === "bench" ? "benches/davinci.rs" : "examples/ssr_selected_cost.rs"}`));
      assert.deepEqual(artifact.target.kind, [kind]); assert.deepEqual(artifact.features, kind === "bench" ? ["default"] : ["default", "legacy-differential"]); assert.equal(artifact.fresh, false);
      assert.equal(artifact.profile.opt_level, "3"); assert.equal(artifact.profile.debuginfo, 0); assert.equal(artifact.profile.debug_assertions, false); assert.equal(artifact.profile.overflow_checks, false); assert.equal(typeof artifact.profile.test, "boolean");
      const diagnostic = fs.readFileSync(path.join(out, `${String(sequence).padStart(3, "0")}-${label}-${targetName}-build.stderr`), "utf8");
      const rustc = diagnostic.split("\n").filter(line => line.includes(`--crate-name ${targetName} `) && line.includes("--emit="));
      write(`${label}-${targetName}-rustc-command.json`, rustc); assert.equal(rustc.length, 1);
      for (const flag of ["-C opt-level=3", "-C lto=fat", "-C codegen-units=1", "-C target-cpu=x86-64"]) assert(rustc[0].includes(flag), `${targetName}: actual rustc omitted ${flag}`);
      side.push(image); write(`${label}-${targetName}-cargo.json`, { qualification: "strict metadata and quiescent outcome accepted", artifact, retained: image, sideTargetInitiallyEmpty: true });
    }
    const actual = events<PacketRow>(execute(side[1], source, `${label}-packets`, ["packets"]), "SSR_COST_PACKET=");
    assert.deepEqual(actual.map(({ id, source }) => ({ id, source })), cases);
    for (const [index, row] of actual.entries()) { assert.deepEqual(row.lane, ["s4"]); packet(row.selected, expected[sourceIndex][index].selected); packet(row.legacy, expected[sourceIndex][index].legacy); }
    const runs: Record<string, Counter>[] = []; instructionRuns.push(runs);
    for (let run = 0; run < 3; run++) {
      const counts: Record<string, Counter> = {};
      for (const image of side) {
        const name = `${label}-${image.target}-ir-${run}`, output = execute(image, source, name, image.target === "davinci" ? [] : ["instructions"], true);
        const stderr = fs.readFileSync(path.join(out, `${String(sequence).padStart(3, "0")}-${name}.stderr`), "utf8");
        protocol.validateAllocatorSetup(stderr); const identities = protocol.parseIdentities(stderr), found = new Map<string, number>();
        for (const file of fs.readdirSync(out).filter(file => file === name + ".callgrind" || new RegExp(`^${name}\\.callgrind\\.\\d+$`).test(file))) {
          const dump = protocol.parseCallgrind(fs.readFileSync(path.join(out, file), "utf8")); if (!dump) continue; assert(!found.has(dump.bench_id)); found.set(dump.bench_id, dump.instructions);
        }
        assert.deepEqual([...found.keys()].sort(), [...identities.keys()].sort());
        for (const [id, identity] of identities) { assert(!counts[id]); counts[id] = { instructions: found.get(id)!, fixture: identity.fixture, window: identity.window }; }
        if (image.target === "ssr_selected_cost") {
          checkedWindows(output, sourceIndex);
        }
      }
      assert.deepEqual(Object.keys(counts).sort(), catalog.rows.map(row => row.id).sort()); runs.push(counts); write(`${label}-ir-${run}.json`, counts);
    }
    assert.deepEqual(runs[1], runs[0]); assert.deepEqual(runs[2], runs[0]);
    const heap: Record<string, Heap> = {}; const windows = checkedWindows(execute(side[1], source, `${label}-heap`, ["heap"]), sourceIndex);
    for (const row of windows) { packet(row.packet, expected[sourceIndex].find(x => x.id === row.id)![row.lane]); assert(Number.isSafeInteger(row.alloc_calls) && row.alloc_calls! >= 0 && Number.isSafeInteger(row.peak_bytes) && row.peak_bytes! >= 0); assert.equal(row.requested_bytes, null, "total requested traffic is not measured"); heap[row.bench_id] = { calls: row.alloc_calls!, peak: row.peak_bytes!, requested: null }; }
    const originalNative = nativeBench(build, `${label}-original-native`);
    Object.assign(heap, originalNative.heap);
    assert.deepEqual(Object.keys(heap).sort(), catalog.rows.map(row => row.id).sort());
    heaps.push(heap); write(`${label}-heap.json`, heap);
    if (build >= 2) {
      assert.deepEqual(side.map(({ bytes, sha256 }) => ({ bytes, sha256 })), images[sourceIndex].map(({ bytes, sha256 }) => ({ bytes, sha256 })), `${label}: ELF twins`);
      assert.deepEqual(runs, instructionRuns[sourceIndex], `${label}: all 3 Ir twins`); assert.deepEqual(heap, heaps[sourceIndex], `${label}: inclusive heap twins`);
    }
    assert.deepEqual(inventory(source, sourcePin, `${label}-after-observation`), (inventories[sourceIndex + 1] as { before: unknown }).before);
  }
  for (let pair = 0; pair < 31; pair++) for (const sourceIndex of pair % 2 ? [1, 0] : [0, 1]) {
    const source = sources[sourceIndex], label = `${sourceIndex}-wall-${pair}`;
    const windows = checkedWindows(execute(images[sourceIndex][1], source, label, ["wall"]), sourceIndex);
    const measured: Record<string, number> = {};
    for (const row of windows) { packet(row.packet, expected[sourceIndex].find(x => x.id === row.id)![row.lane]); assert(Number.isSafeInteger(row.elapsed_ns) && row.elapsed_ns! > 0); measured[row.bench_id] = row.elapsed_ns!; }
    wall.push({ pair, side: sourceIndex, target: "ssr_selected_cost", rows: measured, raw: label }); write("wall-all-raw.json", wall);
  }
  for (let pair = 0; pair < 7; pair++) for (const sourceIndex of pair % 2 ? [1, 0] : [0, 1]) {
    const label = `${sourceIndex}-original-wall-${pair}`, measured = nativeBench(sourceIndex, label);
    assert.deepEqual(measured.heap, Object.fromEntries(originalIds.map(id => [id, heaps[sourceIndex][id]])));
    wall.push({ pair, side: sourceIndex, target: "davinci", rows: measured.time, raw: label }); write("wall-all-raw.json", wall);
  }
  const held = catalog.rows.filter(row => instructionRuns[1][0][row.id].instructions > instructionRuns[0][0][row.id].instructions).map(row => ({ id: row.id, group: row.group, base: instructionRuns[0][0][row.id].instructions, head: instructionRuns[1][0][row.id].instructions }));
  write("instruction-comparison.json", { rows: catalog.rows.map(row => ({ ...row, base: instructionRuns[0][0][row.id], head: instructionRuns[1][0][row.id] })), held });
  const heapHeld = catalog.rows.flatMap(row => ["calls", "peak", "requested"].flatMap(key => {
    const a = heaps[0][row.id][key as keyof Heap], b = heaps[1][row.id][key as keyof Heap];
    return a !== null && b !== null && b > a ? [{ id: row.id, group: row.group, key, base: a, head: b }] : [];
  }));
  write("heap-comparison.json", { rows: catalog.rows.map(row => ({ ...row, base: heaps[0][row.id], head: heaps[1][row.id] })), held: heapHeld });
  const percentile = (values: number[], fraction: number): number => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * fraction) - 1)];
  const wallRows = catalog.rows.map(row => {
    const a = wall.filter(sample => sample.side === 0 && row.id in sample.rows).map(sample => sample.rows[row.id]);
    const b = wall.filter(sample => sample.side === 1 && row.id in sample.rows).map(sample => sample.rows[row.id]);
    assert.equal(a.length, row.source ? 31 : 7); assert.equal(a.length, b.length);
    return { id: row.id, group: row.group, base: a, head: b, baseMedian: percentile(a, 0.5), headMedian: percentile(b, 0.5), baseP95: percentile(a, 0.95), headP95: percentile(b, 0.95), pairedRatios: b.map((n, i) => n / a[i]), pairedMedianRatio: percentile(b.map((n, i) => n / a[i]), 0.5) };
  });
  write("wall-comparison.json", { rows: wallRows, held: wallRows.filter(row => row.pairedMedianRatio > 1) });
  // Preserve the existing source ceilings as well as all unfiltered pair deltas.
  const instructionBudget = parseTomlLite(fs.readFileSync(path.join(sources[0], "docs/davinci/plan/instruction-budgets.toml"), "utf8")) as { instruction: Record<string, { instructions: number }> };
  const allocationBudget = parseTomlLite(fs.readFileSync(path.join(sources[0], "docs/davinci/plan/budgets.toml"), "utf8")) as { bench: Record<string, { allocs: number }> };
  const ceilingFailures = originalIds.flatMap(id => [0, 1].flatMap(side => [
    ...(instructionRuns[side][0][id].instructions > instructionBudget.instruction[id].instructions ? [{ id, side, metric: "instructions", actual: instructionRuns[side][0][id].instructions, ceiling: instructionBudget.instruction[id].instructions }] : []),
    ...(heaps[side][id].calls !== allocationBudget.bench[id].allocs ? [{ id, side, metric: "alloc_calls", actual: heaps[side][id].calls, ceiling: allocationBudget.bench[id].allocs }] : []),
  ]));
  write("unchanged-ceilings.json", { instructionBudget, allocationBudget, instructionLaw: "upper bound", allocationLaw: "exact equality", failures: ceilingFailures });
  assert.deepEqual(ceilingFailures, [], "existing instruction ceilings and exact allocation law remain unchanged");
  assert.deepEqual(heapHeld, [], "unfiltered inclusive heap increases hold qualification");
  assert.deepEqual(wallRows.filter(row => row.pairedMedianRatio > 1), [], "positive native paired medians hold review; all raw pairs retained");
  assert.deepEqual(held, [], "unfiltered instruction increases hold qualification");
} catch (error) { errors.push(error instanceof Error ? Object.fromEntries(Object.getOwnPropertyNames(error).map(key => [key, (error as unknown as Record<string, unknown>)[key]])) : { error }); }
finally {
  cleanup = true;
  try { authenticateAll(); } catch (error) { errors.push(String(error)); }
  for (const { root, pin, before } of inventories as { root: string; pin: Commit; before: unknown }[]) try {
    assert.deepEqual(inventory(root, pin, root === driver ? "driver-finally" : `${sources.indexOf(root)}-finally`), before);
    if (root !== driver) authenticateOverlay(root);
  } catch (error) { errors.push(String(error)); }
  write("receipt.json", { schema: "vize.ssr-selected-cost-preparation", source: pins, errors, commands: sequence, nativeProcesses, elapsedMs: Date.now() - started, metricScope: "existing harness instrumented, requested traffic not measured", processGroupScope: "direct leader reaped by spawnSync; owned numeric process group must be absent; changed-session descendants outside this check", performanceAcceptance: false, nativeAcceptanceCredit: 0 });
  if (errors.length) process.exitCode = 1;
}
