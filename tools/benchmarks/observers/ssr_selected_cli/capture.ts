import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Member = { path: string; bytes: number; mode: number; sha256: string };
type Pins = { productHead: string; producerRun: number; producerAttempt: number;
  artifactId: number; zipBytes: number; zipSha256: string; tarBytes: number; tarSha256: string;
  transport: { identity: { sourceRevision: string; sourceTree: string; runId: string;
    runAttempt: string }; recipe: string; oracleRecipe: string; members: Member[] };
  transportSha256: string; inputSha256: string; productPaths: { path: string; sha256: string }[] };
const directory = path.dirname(fileURLToPath(import.meta.url));
const driver = fs.realpathSync(path.resolve(directory, "../../../.."));
const pins = JSON.parse(fs.readFileSync(path.join(directory, "source-cli-pins.json"), "utf8")) as Pins;
const product = fs.realpathSync(process.argv[2]);
const out = path.resolve(process.argv[3]);
fs.mkdirSync(out);
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const write = (name: string, value: unknown) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + "\n");
const errors: Record<string, unknown>[] = [];
let sequence = 0;
let nativeExecutions = 0;
let baseline: unknown;
let driverBaseline: unknown;
let payload: string | undefined;
let phase = "startup";
let cleanup = false;
const started = Date.now();

function errorValue(error: unknown): Record<string, unknown> {
  const record = error instanceof Error ? error as unknown as Record<string, unknown> : { value: error };
  return Object.fromEntries(Object.getOwnPropertyNames(record).map(key => [key, record[key]]));
}

function command(label: string, executable: string, argv: string[], cwd: string, timeout = 30_000, native = false): Buffer {
  const prefix = `${String(++sequence).padStart(2, "0")}-${label}`;
  const stdoutPath = path.join(out, `${prefix}.stdout`);
  const stderrPath = path.join(out, `${prefix}.stderr`);
  const stdout = fs.openSync(stdoutPath, "wx"), stderr = fs.openSync(stderrPath, "wx");
  const remaining = (cleanup ? 14 : 12) * 60_000 - (Date.now() - started);
  assert(remaining > 0, "capture deadline exceeded");
  write(`${prefix}.start.json`, { executable, argv, cwd, timeoutMs: Math.min(timeout, remaining), startedAt: new Date().toISOString() });
  const result = spawnSync(executable, argv, { cwd, timeout: Math.min(timeout, remaining),
    stdio: ["ignore", stdout, stderr], env: process.env });
  if (native && result.pid > 0) nativeExecutions++;
  fs.closeSync(stdout); fs.closeSync(stderr);
  const output = fs.readFileSync(stdoutPath), diagnostic = fs.readFileSync(stderrPath);
  write(`${prefix}.end.json`, { pid: result.pid, status: result.status, signal: result.signal,
    error: result.error ? errorValue(result.error) : null, endedAt: new Date().toISOString(),
    stdoutBytes: output.length, stderrBytes: diagnostic.length,
    stdoutSha256: hash(output), stderrSha256: hash(diagnostic) });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, diagnostic.toString("utf8"));
  return output;
}

function inventory(label: string): unknown {
  const head = command(`${label}-head`, "git", ["--no-replace-objects", "show", "--no-patch", "--format=%H%n%T%n%P", "HEAD"], product).toString("utf8").trim().split("\n");
  assert.equal(head[0], pins.transport.identity.sourceRevision);
  assert.equal(head[1], pins.transport.identity.sourceTree);
  assert.equal(head[2], `ae7d2462076f49fdfed946c9ecc96b727e0111ae ${pins.productHead}`);
  assert.equal(command(`${label}-status`, "git", ["--no-replace-objects", "status", "--porcelain", "--untracked-files=no"], product).length, 0);
  const tracked = command(`${label}-tree`, "git", ["--no-replace-objects", "ls-tree", "-rz", "HEAD"], product).toString("utf8").split("\0").filter(Boolean);
  const rows = tracked.map(line => {
    const match = /^(\d+) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(line);
    assert(match);
    const [, mode, type, oid, relative] = match;
    const physical = path.join(product, relative);
    if (mode === "160000") return { path: relative, mode, type, oid, gitlink: true };
    const stat = fs.lstatSync(physical);
    const bytes = mode === "120000" ? Buffer.from(fs.readlinkSync(physical)) : fs.readFileSync(physical);
    if (mode === "120000") assert(stat.isSymbolicLink());
    else assert(stat.isFile() && !stat.isSymbolicLink());
    const actualOid = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    assert.equal(actualOid, oid, relative);
    return { path: relative, mode, type, oid, bytes: bytes.length, sha256: hash(bytes) };
  });
  for (const pin of pins.productPaths) assert.equal(hash(fs.readFileSync(path.join(product, pin.path))), pin.sha256, pin.path);
  const receipt = { head, rows };
  write(`source-${label}.json`, receipt);
  return receipt;
}

function driverInventory(label: string): unknown {
  const expected = process.env.DRIVER_SHA;
  assert.match(expected ?? "", /^[a-f0-9]{40}$/);
  const head = command(`${label}-driver-head`, "git", ["--no-replace-objects", "rev-parse", "HEAD"], driver).toString("utf8").trim();
  assert.equal(head, expected);
  assert.equal(head, process.env.GITHUB_SHA);
  assert.equal(command(`${label}-driver-status`, "git", ["--no-replace-objects", "status", "--porcelain", "--untracked-files=no"], driver).length, 0);
  const files = [".github/workflows/shipped-profile-measure.yml",
    "tools/benchmarks/observers/ssr_selected_cli/capture.ts",
    "tools/benchmarks/observers/ssr_selected_cli/source-cli-pins.json",
    "tools/benchmarks/observers/ssr_selected_cli/Layout.vue.txt"];
  assert.equal(fs.realpathSync(fileURLToPath(import.meta.url)), path.join(driver, files[1]));
  const rows = files.map((relative, index) => {
    const physical = path.join(driver, relative), stat = fs.lstatSync(physical);
    assert(stat.isFile() && !stat.isSymbolicLink());
    assert.equal(fs.realpathSync(physical), physical);
    const bytes = fs.readFileSync(physical);
    const committed = command(`${label}-driver-file-${index}`, "git", ["--no-replace-objects", "show", `${head}:${relative}`], driver);
    assert.deepEqual(bytes, committed, relative);
    return { path: relative, bytes: bytes.length, sha256: hash(bytes) };
  });
  const receipt = { head, rows }; write(`driver-${label}.json`, receipt); return receipt;
}

function authenticate(): void {
  assert(payload);
  const transportPath = path.join(payload, "source-cli.json");
  assert(fs.lstatSync(transportPath).isFile() && !fs.lstatSync(transportPath).isSymbolicLink());
  assert.equal(fs.realpathSync(transportPath), transportPath);
  assert.equal(hash(fs.readFileSync(transportPath)), pins.transportSha256);
  assert.deepEqual(JSON.parse(fs.readFileSync(transportPath, "utf8")), pins.transport);
  for (const member of pins.transport.members) {
    const physical = path.join(payload, member.path);
    const stat = fs.lstatSync(physical);
    assert.equal(fs.realpathSync(physical), physical);
    assert(stat.isFile() && !stat.isSymbolicLink());
    assert.equal(stat.size, member.bytes);
    assert.equal(stat.mode & 0o777, member.mode);
    assert.equal(hash(fs.readFileSync(physical)), member.sha256);
  }
  const receipt = JSON.parse(fs.readFileSync(path.join(payload, "target/ci/vize.differential-build.json"), "utf8"));
  assert.deepEqual(receipt, { schema: "vize.differential.build", version: 1,
    recipe: "cargo build --profile ci -p vize", sourceRevision: pins.transport.identity.sourceRevision,
    binaryPath: "target/ci/vize", binarySha256: pins.transport.members[0].sha256,
    cliVersion: "vize 0.474.0-dev" });
  for (const relative of ["target/ci/vize", "target/ci/examples/cli_build_result_oracle"]) {
    const elf: Buffer = fs.readFileSync(path.join(payload, relative));
    assert.equal(elf.subarray(0, 6).toString("hex"), "7f454c460201");
    assert.equal(elf.readUInt16LE(18), 62);
  }
}

try {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64");
  write("consumer.json", { driverSha: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT, execPath: process.execPath,
    node: process.version, executableSha256: hash(fs.readFileSync(process.execPath)), pins });
  driverBaseline = driverInventory("before");
  baseline = inventory("before");
  phase = "download";
  const metadata = JSON.parse(command("artifact-metadata", "gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.artifactId}`], directory).toString("utf8"));
  assert.equal(metadata.id, pins.artifactId); assert.equal(metadata.expired, false);
  assert.equal(metadata.size_in_bytes, pins.zipBytes);
  assert.equal(metadata.digest, `sha256:${pins.zipSha256}`);
  assert.equal(metadata.workflow_run.id, pins.producerRun);
  assert.equal(metadata.workflow_run.head_sha, pins.productHead);
  const zip = command("artifact-download", "gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.artifactId}/zip`], directory, 8 * 60_000);
  assert.equal(zip.length, pins.zipBytes); assert.equal(hash(zip), pins.zipSha256);
  const archive = path.join(out, "source-cli.zip"); fs.writeFileSync(archive, zip);
  assert.equal(command("zip-members", "unzip", ["-Z1", archive], directory).toString("utf8"), "source-cli.tar.gz\n");
  command("zip-crc", "unzip", ["-t", archive], directory);
  const tar = command("zip-extract", "unzip", ["-p", archive, "source-cli.tar.gz"], directory);
  assert.equal(tar.length, pins.tarBytes); assert.equal(hash(tar), pins.tarSha256);
  const tarPath = path.join(out, "source-cli.tar.gz"); fs.writeFileSync(tarPath, tar);
  const names = command("tar-members", "tar", ["-tzf", tarPath], directory).toString("utf8").trimEnd().split("\n");
  assert.deepEqual(names, [...pins.transport.members.map(member => member.path), "source-cli.json"]);
  const types = command("tar-types", "tar", ["-tvzf", tarPath], directory).toString("utf8").trimEnd().split("\n").map(line => line[0]);
  assert.deepEqual(types, ["-", "-", "-", "-"]);
  const extract = path.join(out, "payload"); fs.mkdirSync(extract);
  payload = fs.realpathSync(extract);
  command("tar-extract", "tar", ["-xzf", tarPath, "-C", payload], directory);
  authenticate();
  phase = "compile";
  const source = fs.readFileSync(path.join(directory, "Layout.vue.txt"));
  assert.equal(hash(source), pins.inputSha256);
  fs.writeFileSync(path.join(out, "Layout.vue.txt"), source);
  let first: Buffer | undefined;
  for (const label of ["first", "repeat"]) {
    authenticate();
    const workspace = path.join(out, label); fs.mkdirSync(workspace);
    fs.writeFileSync(path.join(workspace, "Layout.vue"), source);
    write(`${label}-execution-start.json`, { kind: "transported owning source CLI", artifact: pins.artifactId,
      sourceRevision: pins.transport.identity.sourceRevision, binarySha256: pins.transport.members[0].sha256 });
    command(`${label}-cli`, path.join(payload, "target/ci/vize"), ["build", "Layout.vue", "--format", "json", "--output", "out", "--ssr", "--no-config"], workspace, 30_000, true);
    const bytes = fs.readFileSync(path.join(workspace, "out/Layout.json"));
    fs.writeFileSync(path.join(out, `${label}-complete-result.json`), bytes);
    const result = JSON.parse(bytes.toString("utf8"));
    assert.deepEqual(Object.keys(result), ["filename", "code", "css", "errors", "warnings", "script_lang", "macro_artifacts"]);
    assert.equal(result.filename, "Layout.vue"); assert.equal(result.script_lang, "js");
    assert.deepEqual(result.errors, []); assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.macro_artifacts, []); assert.equal(result.css, null);
    assert.equal(typeof result.code, "string");
    fs.writeFileSync(path.join(out, `${label}-module.txt`), result.code);
    if (first) assert.deepEqual(bytes, first, "entire CLI Result repeat"); else first = bytes;
    authenticate();
  }
  phase = "complete";
} catch (error) { errors.push(errorValue(error)); }
finally {
  cleanup = true;
  try { if (payload) authenticate(); } catch (error) { errors.push(errorValue(error)); }
  try { const final = inventory("finally"); if (baseline) assert.deepEqual(final, baseline); }
  catch (error) { errors.push(errorValue(error)); }
  try { const final = driverInventory("finally"); if (driverBaseline) assert.deepEqual(final, driverBaseline); }
  catch (error) { errors.push(errorValue(error)); }
  write("receipt.json", { phase, errors, commands: sequence, nativeExecutions,
    performanceMeasurements: 0, nativeAcceptanceCredit: 0, elapsedMs: Date.now() - started });
  if (errors.length) process.exitCode = 1;
}
