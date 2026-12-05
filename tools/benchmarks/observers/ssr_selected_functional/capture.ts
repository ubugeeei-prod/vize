import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type CargoArtifact = { reason: string; package_id: string; manifest_path: string; target: { name: string; kind: string[]; src_path: string }; profile: Record<string, unknown>; features: string[]; executable: string; fresh: boolean };
type Pins = { productHead: string; productParent: string; productTree: string;
  baseline: { run: number; artifact: number; source: string; productBase: string;
    zipBytes: number; zipSha256: string; manifestSha256: string;
    probe: { cargo: CargoArtifact; file: string; bytes: number; sha256: string }; originalPacketSha256: string };
  originalOracles: { file: string; bytes: number; sha256: string }[] };
type Packet = { code: string; preamble: string; map: unknown; diagnostics: unknown[] };
type Row = { id: string; source: string; lane: string[]; selected: Packet; legacy: Packet };
const directory = path.dirname(fileURLToPath(import.meta.url));
const driver = fs.realpathSync(path.resolve(directory, "../../../.."));
const pins = JSON.parse(fs.readFileSync(path.join(directory, "pins.json"), "utf8")) as Pins;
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
let baselineImage: string | undefined;
let candidateImage: { original: string; copy: string; bytes: number; sha256: string } | undefined;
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
  const remaining = (cleanup ? 29 : 27) * 60_000 - (Date.now() - started);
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
  assert.equal(head[0], pins.productHead);
  assert.equal(head[1], pins.productTree);
  assert.equal(head[2], pins.productParent);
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
  for (const pin of pins.originalOracles) assert.equal(hash(fs.readFileSync(path.join(product, pin.file))), pin.sha256, pin.file);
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
    "tools/benchmarks/observers/ssr_selected_functional/capture.ts",
    "tools/benchmarks/observers/ssr_selected_functional/pins.json"];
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

function elf(file: string, expected: { bytes: number; sha256: string }): void {
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && !stat.isSymbolicLink());
  assert.equal(fs.realpathSync(file), file);
  assert.equal(stat.size, expected.bytes);
  assert.equal(stat.mode & 0o111, 0o111);
  const bytes: Buffer = fs.readFileSync(file);
  assert.equal(hash(bytes), expected.sha256);
  assert.equal(bytes.subarray(0, 6).toString("hex"), "7f454c460201");
  assert.equal(bytes.readUInt16LE(18), 62);
}

function authenticateImages(): void {
  if (baselineImage) elf(baselineImage, pins.baseline.probe);
  if (candidateImage) {
    elf(candidateImage.original, candidateImage);
    elf(candidateImage.copy, candidateImage);
    assert.deepEqual(fs.readFileSync(candidateImage.original), fs.readFileSync(candidateImage.copy));
  }
}

function packet(value: Packet): void {
  assert.deepEqual(Object.keys(value).sort(), ["code", "diagnostics", "map", "preamble"]);
  assert.equal(typeof value.code, "string"); assert.equal(typeof value.preamble, "string");
  assert.deepEqual(value.diagnostics, []); assert.equal(value.map, null);
}

try {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64");
  const fixture = path.join(product, "tests/_fixtures/differential/compiler/ssr-static-selected");
  const original = JSON.parse(fs.readFileSync(path.join(fixture, "original-cases.json"), "utf8")) as { id: string; source: string }[];
  const additional = JSON.parse(fs.readFileSync(path.join(fixture, "additional-cases.json"), "utf8")) as { id: string; source: string }[];
  assert.equal(original.length, 14); assert.equal(additional.length, 8);
  const cases = [...original, ...additional]; assert.equal(new Set(cases.map(row => row.id)).size, 22);
  const oldPacket = fs.readFileSync(path.join(fixture, "original-public-packets.jsonl"));
  assert.equal(hash(oldPacket), pins.baseline.originalPacketSha256);
  write("consumer.json", { driverSha: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT, execPath: process.execPath,
    node: process.version, executableSha256: hash(fs.readFileSync(process.execPath)), pins });
  driverBaseline = driverInventory("before");
  baseline = inventory("before");
  phase = "retained-baseline";
  const metadata = JSON.parse(command("baseline-artifact-metadata", "gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.baseline.artifact}`], directory).toString("utf8"));
  assert.equal(metadata.id, pins.baseline.artifact); assert.equal(metadata.expired, false);
  assert.equal(metadata.size_in_bytes, pins.baseline.zipBytes);
  assert.equal(metadata.digest, `sha256:${pins.baseline.zipSha256}`);
  assert.equal(metadata.workflow_run.id, pins.baseline.run);
  assert.equal(metadata.workflow_run.head_sha, pins.baseline.source);
  const zip = command("baseline-download", "gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.baseline.artifact}/zip`], directory, 8 * 60_000);
  assert.equal(zip.length, pins.baseline.zipBytes); assert.equal(hash(zip), pins.baseline.zipSha256);
  const archive = path.join(out, "baseline.zip"); fs.writeFileSync(archive, zip);
  command("baseline-crc", "unzip", ["-t", archive], directory);
  const manifestBytes = command("baseline-manifest", "unzip", ["-p", archive, "ssr-authored-selected/manifest.json"], directory);
  assert.equal(hash(manifestBytes), pins.baseline.manifestSha256);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  assert.equal(manifest.source, pins.baseline.source); assert.equal(manifest.base, pins.baseline.productBase);
  assert.equal(manifest.phase, "complete-functional-reproduction"); assert.deepEqual(manifest.errors, []);
  assert.deepEqual(manifest.executables.probe, pins.baseline.probe);
  const probe = command("baseline-image", "unzip", ["-p", archive, "ssr-authored-selected/probe.elf"], directory);
  assert.equal(probe.length, pins.baseline.probe.bytes); assert.equal(hash(probe), pins.baseline.probe.sha256);
  const transported = path.join(out, "baseline-probe.elf"); fs.writeFileSync(transported, probe, { mode: 0o755 });
  baselineImage = fs.realpathSync(transported); authenticateImages();
  const input = path.join(out, "combined-22-inputs.json"); fs.writeFileSync(input, JSON.stringify(cases) + "\n");
  let baselineResult: Buffer | undefined;
  let baselineRows: Row[] = [];
  for (const label of ["first", "repeat"]) {
    authenticateImages();
    const output = command(`baseline-${label}`, baselineImage, [input], product, 120_000, true);
    const lines = output.toString("utf8").trimEnd().split("\n");
    assert.equal(lines.length, 22);
    assert.deepEqual(Buffer.from(lines.slice(0, 14).join("\n") + "\n"), oldPacket, "all original fourteen complete rows");
    const rows = lines.map(line => JSON.parse(line) as Row);
    assert.deepEqual(rows.map(({ id, source }) => ({ id, source })), cases);
    write(`baseline-${label}-lane-verdicts.json`, rows.map(({ id, lane }) => ({ id, lane })));
    for (const row of rows) {
      packet(row.selected); packet(row.legacy); assert.deepEqual(row.selected, row.legacy);
      // A new-case fallback is retained in full and fails this obligation; the
      // controller never changes product admission or hides the legacy lane.
      assert.deepEqual(row.lane, ["s4"], `${row.id}: actual retained baseline verdict`);
    }
    if (baselineResult) assert.deepEqual(output, baselineResult, "whole twenty-two-case baseline repeat");
    else { baselineResult = output; baselineRows = rows; }
    authenticateImages();
  }
  phase = "candidate-build";
  assert.match(command("rustc-version", "rustc", ["--version", "--verbose"], product).toString("utf8"), /^rustc 1\.100\.0 /);
  command("cargo-version", "cargo", ["--version"], product);
  for (const name of ["RUSTC", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET", ...Object.keys(process.env).filter(name => name.startsWith("CARGO_PROFILE_"))]) {
    assert(!process.env[name], `unexpected compiler override: ${name}`);
  }
  const target = process.env.CARGO_TARGET_DIR; assert(target && path.isAbsolute(target));
  assert(!fs.existsSync(target), "candidate Cargo target must start absent");
  fs.mkdirSync(target); const physicalTarget = fs.realpathSync(target); assert.equal(physicalTarget, target);
  const built = command("candidate-build", "cargo", ["test", "--locked", "--profile", "ci", "-p", "vize_atelier_ssr", "--features", "legacy-differential", "--test", "davinci_ssr_production_cases", "--no-run", "--message-format=json"], product, 18 * 60_000);
  const artifacts = built.toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line) as CargoArtifact).filter(row => row.reason === "compiler-artifact" && row.target.name === "davinci_ssr_production_cases" && row.executable);
  assert.equal(artifacts.length, 1); const artifact = artifacts[0];
  // Retain an owned candidate image before checking the remaining metadata so
  // a profile/features refusal does not discard the actual produced bytes.
  assert(path.isAbsolute(artifact.executable)); assert(artifact.executable.startsWith(physicalTarget + path.sep));
  const originalImage = artifact.executable;
  assert.equal(fs.realpathSync(originalImage), originalImage);
  assert(fs.lstatSync(originalImage).isFile() && !fs.lstatSync(originalImage).isSymbolicLink());
  const image = fs.readFileSync(originalImage); const copy = path.join(out, "candidate-test.elf");
  fs.writeFileSync(copy, image, { mode: 0o755 });
  candidateImage = { original: originalImage, copy: fs.realpathSync(copy), bytes: image.length, sha256: hash(image) };
  write("candidate-cargo-executable.json", { artifact, retained: candidateImage, targetStartedEmpty: true });
  authenticateImages();
  assert.equal(artifact.manifest_path, path.join(product, "crates/vize_atelier_ssr/Cargo.toml"));
  assert.equal(artifact.package_id, `path+file://${product}/crates/vize_atelier_ssr#0.474.0`);
  assert.equal(artifact.target.src_path, path.join(product, "crates/vize_atelier_ssr/tests/davinci_ssr_production_cases.rs"));
  assert.deepEqual(artifact.target.kind, ["test"]);
  assert.deepEqual(artifact.features, ["default", "legacy-differential"]);
  assert.deepEqual(artifact.profile, { opt_level: "0", debuginfo: 0, debug_assertions: true, overflow_checks: true, test: true });
  assert.equal(artifact.fresh, false);
  authenticateImages(); phase = "candidate-test";
  const output = command("candidate-test", originalImage, ["static_selected_boundaries::authored_selected_keeps_complete_two_lane_packets_and_pinned_vue_html", "--exact", "--nocapture", "--test-threads=1"], product, 180_000, true);
  authenticateImages();
  const lines = output.toString("utf8").split("\n");
  const event = (prefix: string): unknown[] => lines.flatMap(line => {
    const index = line.indexOf(prefix); if (index < 0) return [];
    const leading = line.slice(0, index);
    assert(leading === "" || leading === "test static_selected_boundaries::authored_selected_keeps_complete_two_lane_packets_and_pinned_vue_html ... ", "unexpected libtest prefix");
    return [JSON.parse(line.slice(index + prefix.length)) as unknown];
  });
  const rows = event("SSR_STATIC_SELECTED_PACKET=") as (Row & { repeated: Packet; repeatedLegacy: Packet; repeatedLane: string[] })[];
  assert.equal(rows.length, 22); assert.deepEqual(rows.map(({ id, source }) => ({ id, source })), cases);
  const controls = new Set(["dynamic-selected", "long-dynamic-selected", "outside-select", "model-without-selected", "without-value", "spread-without-selected", "spread-dynamic-selected"]);
  for (const [index, row] of rows.entries()) {
    assert.deepEqual(row.lane, ["s4"]); assert.deepEqual(row.repeatedLane, row.lane);
    for (const value of [row.selected, row.legacy, row.repeated, row.repeatedLegacy]) packet(value);
    assert.deepEqual(row.selected, row.legacy); assert.deepEqual(row.selected, row.repeated); assert.deepEqual(row.legacy, row.repeatedLegacy);
    if (controls.has(row.id)) {
      assert.deepEqual(row.selected, baselineRows[index].selected, `${row.id}: unchanged whole selected packet`);
      assert.deepEqual(row.legacy, baselineRows[index].legacy, `${row.id}: unchanged whole legacy packet`);
    }
  }
  write("candidate-complete-packets.json", rows);
  const runtimeLines = event("SSR_STATIC_SELECTED_RUNTIME="); assert.equal(runtimeLines.length, 2);
  for (const [index, mode] of ["development", "production"].entries()) {
    const child = runtimeLines[index] as { mode: string; code: number; timedOut: boolean; stderr: string; stdout: string };
    write(`runtime-child-${mode}.json`, child);
    assert.equal(child.mode, mode);
    assert.equal(child.code, 0); assert.equal(child.timedOut, false); assert.equal(child.stderr, "");
    const runtime = JSON.parse(child.stdout); assert.equal(runtime.mode, mode);
    assert.equal(runtime.fullPacketOracle, mode === "development" ? "frozen-nonproduction" : "observed-production-without-ast-oracle");
    assert.equal(runtime.stage, "complete"); assert.deepEqual(runtime.errors, []);
    assert.equal(runtime.comparisons, 300); assert.equal(runtime.rows.length, 300); assert.equal(runtime.stock.length, 44);
    for (const row of runtime.rows as { expected: string; actual: { selected: string; legacy: string } }[]) {
      assert.equal(row.actual.selected, row.expected); assert.equal(row.actual.legacy, row.expected);
    }
  }
  phase = "complete";
} catch (error) { errors.push(errorValue(error)); }
finally {
  cleanup = true;
  try { authenticateImages(); } catch (error) { errors.push(errorValue(error)); }
  try { const final = inventory("finally"); if (baseline) assert.deepEqual(final, baseline); }
  catch (error) { errors.push(errorValue(error)); }
  try { const final = driverInventory("finally"); if (driverBaseline) assert.deepEqual(final, driverBaseline); }
  catch (error) { errors.push(errorValue(error)); }
  write("receipt.json", { schema: "vize.ssr-selected-functional", source: pins.productHead,
    phase, errors, commands: sequence, nativeExecutions,
    performanceMeasurements: 0, nativeAcceptanceCredit: 0, elapsedMs: Date.now() - started });
  if (errors.length) process.exitCode = 1;
}
