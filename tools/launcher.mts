/** Source-preparation launcher. Default is read-only verification. Runtime authority is unset. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { canonical, equal, fields, get, hash, integer, parse, record, requireThat, sha256, string } from "./guards.mts";
import { BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE, GUEST_CWD, INVOCATIONS, MAX_SINGLE_DUMP_BYTES, PROBE, SCHEDULE, guestArgv, guestEnvironment, side } from "./plan.mts";
import { PARSER_PATH, PARSER_SHA256, parseManifest } from "./manifest.mts";
import type { Build, Manifest } from "./manifest.mts";
import { BUILD_ROOT, PACKAGE_ALIAS, SOURCE_ALIAS, buildArgs, buildEnvironment, cargoArtifacts, completion, metadataGraph, validateToolchain } from "./cargo.mts";
import { validateReceiptStream } from "./evidence.mts";
import type { BinaryIdentity, DumpReference, ExistingParsers } from "./evidence.mts";

/** Root must review/freeze a source-specific receipt and change this null in a later source revision. */
export const ROOT_APPROVED_RUNTIME_RECEIPT_SHA256: string | null = null;
export const TOOL_FILES = Object.freeze(["guards.mts", "plan.mts", "statistics.mts", "manifest.mts", "metadata.mts", "prepare-manifest.mts", "cargo.mts", "identity.mts", "evidence.mts", "launcher.mts", "controls.test.mts"]);
interface Config { manifest: string; B: string; C: string; driver: string; output: string; execute: boolean; approval: string | null }
export function argumentsFor(argv: readonly string[]): Config {
  const options = new Map<string, string>(); let execute = false, explicitVerify = false;
  for (let index = 0; index < argv.length; index++) {
    const key = get(argv, index, "argument");
    if (key === "--execute") { requireThat(!execute, "duplicate --execute"); execute = true; continue; }
    if (key === "--verify-only") { requireThat(!explicitVerify, "duplicate --verify-only"); explicitVerify = true; continue; }
    requireThat(["--manifest", "--B", "--C", "--driver", "--output", "--approval"].includes(key) && !options.has(key), "unknown/duplicate launcher argument");
    index++; const value = get(argv, index, "argument value"); requireThat(isAbsolute(value), "all launcher paths must be absolute"); options.set(key, value);
  }
  requireThat(!(execute && explicitVerify), "verify-only and execute conflict");
  const option = (name: string): string => { const value = options.get(name); requireThat(value !== undefined, `required ${name}`); return resolve(value); };
  const approval = options.get("--approval") ?? null;
  requireThat(execute ? approval !== null : approval === null, "approval is required only with explicit --execute");
  return { manifest: option("--manifest"), B: option("--B"), C: option("--C"), driver: option("--driver"), output: option("--output"), execute, approval };
}
interface HostApproval { cpu: number; rustc: string; cargo: string; cargo_home: string; valgrind_sha256: string; taskset_sha256: string; kernel: string; libc: string; valgrind_version: string }
export function approvalReceipt(raw: string, config: Config, manifestSha: string, toolsSha: string): HostApproval {
  // This denial precedes JSON parsing, writes, symlinks, builds, subprocesses and measurements.
  requireThat(ROOT_APPROVED_RUNTIME_RECEIPT_SHA256 !== null, "runtime disabled: root-approved runtime receipt digest is null; source prep is not execution authorization");
  equal(sha256(raw), ROOT_APPROVED_RUNTIME_RECEIPT_SHA256, "source-pinned root approval receipt");
  const row = record(parse(raw, "runtime receipt"));
  fields(row, ["schema", "root_approved", "scope", "baseline", "candidate", "manifest_sha256", "tools_sha256", "paths", "host"], "runtime approval");
  equal([row.schema, row.root_approved, row.scope, row.baseline, row.candidate, row.manifest_sha256, row.tools_sha256],
    ["vize.l3-owner-perf-runtime-approval.v1", true, "build-and-measure-D-S-Q-only", BASELINE, CANDIDATE, manifestSha, toolsSha], "root runtime scope/source");
  equal(row.paths, { B: config.B, C: config.C, driver: config.driver, output: config.output }, "approved physical paths");
  const host = record(row.host); fields(host, ["platform", "arch", "cpu", "rustc", "cargo", "cargo_home", "valgrind_sha256", "taskset_sha256", "kernel", "libc", "valgrind_version"], "approved host");
  equal([host.platform, host.arch], ["linux", "x64"], "approved Linux x86_64 host");
  const rustc = string(host.rustc), cargo = string(host.cargo), cargoHome = string(host.cargo_home);
  requireThat(isAbsolute(rustc) && isAbsolute(cargo) && isAbsolute(cargoHome), "physical toolchain paths required");
  return { cpu: integer(host.cpu, "pinned CPU"), rustc, cargo, cargo_home: cargoHome, valgrind_sha256: hash(host.valgrind_sha256), taskset_sha256: hash(host.taskset_sha256), kernel: string(host.kernel), libc: string(host.libc), valgrind_version: string(host.valgrind_version) };
}
function inside(root: string, relative: string): string {
  const path = resolve(root, relative); requireThat(path.startsWith(`${root}${sep}`), "file pin escaped root");
  requireThat(lstatSync(path).isFile(), "pinned source/tool must be a physical regular file");
  requireThat(realpathSync(path).startsWith(`${root}${sep}`), "pinned file escaped through a directory symlink"); return path;
}
export function verifyFiles(config: Config, manifest: Manifest): { files: { scope: string; path: string; sha256: string }[]; tools_sha256: string } {
  const files = manifest.files.map((pin) => {
    const root = pin.scope === "driver" ? config.driver : pin.scope === "B" ? config.B : config.C;
    const physical = inside(root, pin.path); equal(sha256(readFileSync(physical)), pin.sha256, `${pin.scope}/${pin.path} physical source hash`);
    return { scope: pin.scope, path: pin.path, sha256: pin.sha256 };
  });
  const actualTools = readdirSync(join(config.driver, "tools")).filter((name) => name.endsWith(".mts")).sort();
  equal(actualTools, [...TOOL_FILES].sort(), "complete strict TS tool closure");
  const tools = TOOL_FILES.map((name) => {
    const path = `tools/${name}`, sha = sha256(readFileSync(inside(config.driver, path)));
    requireThat(manifest.files.some((pin) => pin.scope === "driver" && pin.path === path && pin.sha256 === sha && pin.role === "tool"), "all launcher/validator/control sources must be frozen in manifest");
    return { path, sha256: sha };
  });
  return { files, tools_sha256: sha256(canonical(tools)) };
}
function save(path: string, value: string | Uint8Array): void { writeFileSync(path, value, { flag: "wx" }); }
function fileHash(path: string): string {
  const fd = openSync(path, "r"), digest = createHash("sha256"), chunk = Buffer.alloc(1024 * 1024);
  try { for (;;) { const size = readSync(fd, chunk, 0, chunk.length, null); if (size === 0) break; digest.update(chunk.subarray(0, size)); } }
  finally { closeSync(fd); }
  return digest.digest("hex");
}
function physicalDump(outputRoot: string, reference: DumpReference): string {
  const path = inside(outputRoot, reference.path); equal(lstatSync(path).size, reference.bytes, "physical indexed dump bytes");
  requireThat(reference.bytes <= MAX_SINGLE_DUMP_BYTES, "single dump exceeds frozen decode cap; raw file retained"); equal(fileHash(path), reference.sha256, "physical indexed dump hash");
  const bytes = readFileSync(path), text = bytes.toString("utf8"); requireThat(Buffer.from(text).equals(bytes), "raw dump is not lossless UTF8; raw file retained"); return text;
}
export const MAX_DECODED_STREAM_BYTES = 16 * 1024 * 1024;
export const MAX_CHILD_BUFFER_BYTES = 64 * 1024 * 1024;
/** Pure conversion control. Caller must durably retain raw buffers/completion first. */
export function decodeRawOutput(stdout: Buffer, stderr: Buffer, maximum = MAX_DECODED_STREAM_BYTES): { stdout: string; stderr: string; refusal: string | null } {
  integer(maximum, "decoded stream bound", 1);
  if (stdout.length > maximum || stderr.length > maximum) return { stdout: "", stderr: "", refusal: `raw stream exceeds frozen UTF8 conversion cap ${maximum} bytes` };
  const out = stdout.toString("utf8"), err = stderr.toString("utf8");
  if (!Buffer.from(out).equals(stdout) || !Buffer.from(err).equals(stderr)) return { stdout: "", stderr: "", refusal: "raw stdout/stderr is not lossless UTF8" };
  return { stdout: out, stderr: err, refusal: null };
}
interface RawCommand { argv: string[]; env: Record<string, string>; cwd: string; status: { code: number | null; signal: string | null; error: string | null }; stdout: string; stderr: string; capture_refusal: string | null; pid: number; started_ns: string; finished_ns: string }
function command(argv: string[], env: Record<string, string>, cwd: string, receiptPrefix: string, requireSuccess = true): RawCommand {
  // Save intended command before launch; a crash cannot silently disappear or be retried in-place.
  save(`${receiptPrefix}.intent.json`, JSON.stringify({ argv, env, cwd }));
  const started = process.hrtime.bigint();
  const result = spawnSync(get(argv, 0, "executable"), argv.slice(1), { cwd, env, shell: false, maxBuffer: MAX_CHILD_BUFFER_BYTES, timeout: 900_000 });
  const finished = process.hrtime.bigint();
  const stdoutBytes = result.stdout ?? Buffer.alloc(0), stderrBytes = result.stderr ?? Buffer.alloc(0);
  // Raw bytes are durable before text conversion, JSON serialization or validation can fail.
  save(`${receiptPrefix}.stdout`, stdoutBytes); save(`${receiptPrefix}.stderr`, stderrBytes);
  const status = { code: result.status, signal: result.signal, error: result.error === undefined ? null : String(result.error) };
  const rawCompletion = { argv, env, cwd, status, pid: result.pid, started_ns: String(started), finished_ns: String(finished),
    stdout: { bytes: stdoutBytes.length, sha256: sha256(stdoutBytes) }, stderr: { bytes: stderrBytes.length, sha256: sha256(stderrBytes) } };
  save(`${receiptPrefix}.completion.json`, JSON.stringify(rawCompletion));
  const decoded = decodeRawOutput(stdoutBytes, stderrBytes);
  const row = { argv, env, cwd, status, stdout: decoded.stdout, stderr: decoded.stderr, capture_refusal: decoded.refusal, pid: result.pid, started_ns: String(started), finished_ns: String(finished) };
  save(`${receiptPrefix}.receipt.json`, JSON.stringify(row));
  if (requireSuccess) completion(row.status, receiptPrefix);
  if (requireSuccess) requireThat(row.capture_refusal === null, `capture refusal: ${row.capture_refusal ?? ""}; raw buffers/completion retained`);
  return row;
}
const INSPECTION_ENV = Object.freeze({ PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" });
function sourceInventory(root: string, expected: string, tree: string, prefix: string) {
  const git = (args: string[], suffix: string) => command(["/usr/bin/git", "-C", root, ...args], INSPECTION_ENV, root, `${prefix}.${suffix}`).stdout;
  equal(git(["rev-parse", "HEAD"], "head"), `${expected}\n`, "physical checkout source"); equal(git(["rev-parse", "HEAD^{tree}"], "tree"), `${tree}\n`, "physical checkout tree");
  equal(git(["status", "--porcelain=v1", "--untracked-files=all"], "status"), "", "immutable source worktree");
  const raw = git(["ls-files", "-z"], "files"); requireThat(raw.endsWith("\0"), "tracked inventory NUL termination");
  const files = raw.slice(0, -1).split("\0").sort().map((path) => {
    const absolute = resolve(root, path); requireThat(absolute.startsWith(`${root}/`), "tracked file escaped source"); const stat = lstatSync(absolute);
    requireThat(stat.isFile() || stat.isSymbolicLink(), "tracked source must be a file or authored symlink");
    return { path, kind: stat.isSymbolicLink() ? "symlink" : "file", sha256: sha256(stat.isSymbolicLink() ? readlinkSync(absolute) : readFileSync(absolute)) };
  });
  return { source: expected, tree, files, sha256: sha256(canonical(files)) };
}
async function existingParsers(root: string): Promise<ExistingParsers> {
  const path = inside(root, PARSER_PATH); equal(sha256(readFileSync(path)), PARSER_SHA256, "physical actual parser source");
  const imported: unknown = await import(pathToFileURL(path).href);
  const parser = (name: string): ((input: string) => unknown) => {
    const fn = record(imported)[name]; requireThat(typeof fn === "function", `actual parser export ${name} missing`);
    return (input) => { const value: unknown = Reflect.apply(fn, undefined, [input]); return value; };
  };
  return { parseCallgrind: parser("parseCallgrind"), parseIdentities: parser("parseIdentities") };
}
function binary(path: string): { sha256: string; bytes: number } {
  const bytes = readFileSync(path); requireThat(bytes.length > 64 && bytes.subarray(0, 5).equals(Buffer.from([127, 69, 76, 70, 2])), "actual ELF64 executable required");
  requireThat(bytes[5] === 1 && bytes[18] === 62 && bytes[19] === 0, "little-endian x86_64 executable required");
  return { sha256: sha256(bytes), bytes: bytes.length };
}
function alias(path: string, destination: string): void {
  if (existsSync(path)) { requireThat(lstatSync(path).isSymbolicLink(), "refuse replacing a non-alias build path"); unlinkSync(path); }
  symlinkSync(destination, path, "dir"); equal(realpathSync(path), destination, "build-only alias physical custody");
}
function stagePackage(config: Config, manifest: Manifest, build: Build): { manifest_sha256: string; lock_sha256: string; sources: { path: string; sha256: string }[] } {
  if (!existsSync(PACKAGE_ALIAS)) mkdirSync(PACKAGE_ALIAS);
  requireThat(lstatSync(PACKAGE_ALIAS).isDirectory() && !lstatSync(PACKAGE_ALIAS).isSymbolicLink(), "fixed physical package directory required");
  const sources = manifest.files.filter((pin) => pin.scope === "driver" && pin.role === "source" && pin.path.startsWith("src/")).map((pin) => {
    const destination = join(PACKAGE_ALIAS, pin.path); mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(inside(config.driver, pin.path), destination); equal(sha256(readFileSync(destination)), pin.sha256, "staged identical Rust/source asset");
    return { path: pin.path, sha256: pin.sha256 };
  });
  requireThat(sources.some((pin) => pin.path === "src/main.rs"), "frozen real main source required");
  const variant = readFileSync(inside(config.driver, build.manifest_path)), lock = readFileSync(inside(config.driver, build.lock_path));
  copyFileSync(inside(config.driver, build.manifest_path), join(PACKAGE_ALIAS, "Cargo.toml")); copyFileSync(inside(config.driver, build.lock_path), join(PACKAGE_ALIAS, "Cargo.lock"));
  equal(readFileSync(join(PACKAGE_ALIAS, "Cargo.toml")).equals(variant), true, "actual staged manifest variant"); equal(readFileSync(join(PACKAGE_ALIAS, "Cargo.lock")).equals(lock), true, "actual staged lock variant");
  return { manifest_sha256: sha256(variant), lock_sha256: sha256(lock), sources };
}
function verifyStaged(stage: ReturnType<typeof stagePackage>): void {
  equal(sha256(readFileSync(join(PACKAGE_ALIAS, "Cargo.toml"))), stage.manifest_sha256, "staged manifest unchanged"); equal(sha256(readFileSync(join(PACKAGE_ALIAS, "Cargo.lock"))), stage.lock_sha256, "staged lock unchanged");
  for (const source of stage.sources) equal(sha256(readFileSync(join(PACKAGE_ALIAS, source.path))), source.sha256, "staged source unchanged");
}
export async function main(argv: readonly string[]): Promise<void> {
  const parsed = argumentsFor(argv), config = { ...parsed, B: realpathSync(parsed.B), C: realpathSync(parsed.C), driver: realpathSync(parsed.driver) };
  const rawManifest = readFileSync(config.manifest, "utf8"), manifestSha = sha256(rawManifest), manifest = parseManifest(parse(rawManifest)), verified = verifyFiles(config, manifest);
  if (!config.execute) {
    process.stdout.write(`${JSON.stringify({ schema: "vize.l3-owner-perf-verification.v1", mode: "verify-only", runtime_authorized: false, manifest_sha256: manifestSha, tools_sha256: verified.tools_sha256, cases: 82, planned_processes: 408, source_identity: "Git execution and native provenance deferred until approved runtime" })}\n`);
    return;
  }
  requireThat(config.approval !== null, "explicit runtime approval required");
  const approval = approvalReceipt(readFileSync(config.approval, "utf8"), config, manifestSha, verified.tools_sha256);
  equal([process.platform, process.arch], ["linux", "x64"], "actual Linux x86_64 host");
  requireThat(!existsSync(config.output) && !existsSync(BUILD_ROOT) && !existsSync(GUEST_CWD), "refuse stale output/build/guest directory; no automatic cleanup/retry");
  mkdirSync(config.output, { recursive: false }); mkdirSync(BUILD_ROOT); mkdirSync(GUEST_CWD); mkdirSync(join(config.output, "raw")); mkdirSync(join(config.output, "binaries"));
  save(join(config.output, "manifest.json"), rawManifest); save(join(config.output, "approval.json"), readFileSync(config.approval));
  // Fresh staging roots have no Cargo config. Reject ambient ancestor/home config as well;
  // env alone cannot override compiler wrappers or every profile setting in Cargo config.
  for (const directory of ["/", "/tmp", BUILD_ROOT, PACKAGE_ALIAS, approval.cargo_home]) {
    for (const name of ["config", "config.toml"]) {
      const path = directory === approval.cargo_home ? join(directory, name) : join(directory, ".cargo", name);
      requireThat(!existsSync(path), `unlisted Cargo configuration: ${path}`);
    }
  }
  const raw = (name: string) => join(config.output, "raw", name);
  equal(sha256(readFileSync(approval.rustc)), manifest.rustc_sha256, "physical pinned rustc"); equal(sha256(readFileSync(approval.cargo)), manifest.cargo_sha256, "physical pinned cargo");
  equal(sha256(readFileSync("/usr/bin/valgrind")), approval.valgrind_sha256, "physical Valgrind"); equal(sha256(readFileSync("/usr/bin/taskset")), approval.taskset_sha256, "physical taskset");
  const rustc = command([approval.rustc, "-vV"], INSPECTION_ENV, GUEST_CWD, raw("rustc")), cargo = command([approval.cargo, "-V"], INSPECTION_ENV, GUEST_CWD, raw("cargo")); validateToolchain(manifest, rustc.stdout, cargo.stdout);
  equal(command(["/usr/bin/uname", "-srvmo"], INSPECTION_ENV, GUEST_CWD, raw("kernel")).stdout, approval.kernel, "actual kernel");
  equal(command(["/usr/bin/getconf", "GNU_LIBC_VERSION"], INSPECTION_ENV, GUEST_CWD, raw("libc")).stdout, approval.libc, "actual libc");
  equal(command(["/usr/bin/valgrind", "--version"], INSPECTION_ENV, GUEST_CWD, raw("valgrind")).stdout, approval.valgrind_version, "actual Valgrind version");
  save(join(config.output, "host.json"), JSON.stringify({ cpu: approval.cpu, cpuinfo: readFileSync("/proc/cpuinfo", "utf8"), status: readFileSync("/proc/self/status", "utf8"), os_release: readFileSync("/etc/os-release", "utf8"), kernel: approval.kernel, libc: approval.libc, rustc: rustc.stdout, cargo: cargo.stdout, valgrind: approval.valgrind_version }));
  const bBefore = sourceInventory(config.B, BASELINE, BASELINE_TREE, raw("B-before")), cBefore = sourceInventory(config.C, CANDIDATE, CANDIDATE_TREE, raw("C-before"));
  save(join(config.output, "source-before.json"), JSON.stringify({ B: bBefore, C: cBefore, pins: verified.files }));
  const images: BinaryIdentity[] = [];
  for (const build of manifest.builds) {
    alias(SOURCE_ALIAS, build.side === "B" ? config.B : config.C);
    const staged = stagePackage(config, manifest, build);
    const env = buildEnvironment(approval.cargo_home, approval.rustc), metadata = command([approval.cargo, ...buildArgs(build, true)], env, PACKAGE_ALIAS, raw(`${build.id}-metadata`));
    metadataGraph(metadata.stdout, metadata.status, build, { source: realpathSync(SOURCE_ALIAS), package: PACKAGE_ALIAS, cargo_home: approval.cargo_home, metadata_target: `${PACKAGE_ALIAS}/target` });
    const output = command([approval.cargo, ...buildArgs(build)], env, PACKAGE_ALIAS, raw(`${build.id}-build`));
    const artifact = cargoArtifacts(output.stdout, output.status, build), identity = binary(artifact.executable); verifyStaged(staged);
    const copied = join(config.output, "binaries", build.id); copyFileSync(artifact.executable, copied); chmodSync(copied, 0o555); equal(binary(copied), identity, "retained binary custody");
    const actualSource = realpathSync(artifact.src_path), actualManifest = realpathSync(artifact.manifest_path);
    equal(actualSource, join(PACKAGE_ALIAS, "src/main.rs"), "actual staged Rust source"); equal(actualManifest, join(PACKAGE_ALIAS, "Cargo.toml"), "actual staged Cargo manifest");
    save(join(config.output, `${build.id}.json`), JSON.stringify({ recipe: build, artifact, binary: identity, staged, original_manifest: inside(config.driver, build.manifest_path), original_lock: inside(config.driver, build.lock_path), real_source: actualSource, real_manifest: actualManifest, dependency_source: realpathSync(SOURCE_ALIAS), source_inventory_sha256: build.side === "B" ? bBefore.sha256 : cBefore.sha256 }));
    images.push({ id: build.id, ...identity });
  }
  // All builds are complete before the first measurement. Guest paths/env/argv never encode side.
  const parsers: ExistingParsers = { ...await existingParsers(config.B), readDump: (reference) => physicalDump(config.output, reference) }, receiptFiles: { path: string; sha256: string; bytes: number }[] = [];
  for (const [index, invocation] of INVOCATIONS.entries()) {
    const build = manifest.builds.find((item) => item.packet === invocation.packet && item.side === side(invocation.label) && item.instrumented === (invocation.mode === "instruction")); requireThat(build !== undefined, "frozen build missing");
    const image = images.find((item) => item.id === build.id); requireThat(image !== undefined, "built image missing");
    const stored = join(config.output, "binaries", build.id); equal(binary(stored), { sha256: image.sha256, bytes: image.bytes }, "image unchanged before launch");
    // Only the owned previous probe may be replaced; active dumps are consumed and removed after retention.
    if (existsSync(PROBE)) { requireThat(lstatSync(PROBE).isFile(), "unexpected guest probe owner"); unlinkSync(PROBE); }
    copyFileSync(stored, PROBE); chmodSync(PROBE, 0o555); equal(binary(PROBE), { sha256: image.sha256, bytes: image.bytes }, "fixed guest binary identity");
    equal(readdirSync(GUEST_CWD).sort(), ["probe"], "guest directory must contain no stale dumps/workload");
    const guest = [...guestArgv(invocation.packet, invocation.mode)], env = guestEnvironment(invocation.mode);
    const result = command(["/usr/bin/taskset", "--cpu-list", String(approval.cpu), ...guest], env, GUEST_CWD, raw(`measure-${String(index).padStart(3, "0")}`), false);
    const dumpNames = readdirSync(GUEST_CWD).filter((name) => name !== "probe").sort(); let dumpRefusal: string | null = null;
    const dumpDirectory = `raw/dumps/${String(index).padStart(3, "0")}`;
    if (dumpNames.length > 0) mkdirSync(join(config.output, dumpDirectory), { recursive: true });
    const dumps = dumpNames.map((name) => {
      const source = join(GUEST_CWD, name), path = `${dumpDirectory}/${name}`; requireThat(lstatSync(source).isFile(), "raw dump must be a regular file");
      // Kernel copy and streaming hash precede every single-dump text conversion.
      const retained = join(config.output, path); copyFileSync(source, retained);
      const bytes = lstatSync(retained).size, sha = fileHash(retained);
      if (!/^active\.callgrind(?:\.[1-9]\d*)?$/u.test(name)) dumpRefusal = `unlisted guest output ${name}; raw file retained`;
      if (bytes > MAX_SINGLE_DUMP_BYTES) dumpRefusal = `single dump exceeds frozen ${MAX_SINGLE_DUMP_BYTES}-byte decode cap; raw file retained`;
      return { storage: "indexed", name, path, bytes, sha256: sha };
    });
    const receipt = { ...invocation, launch_index: index, build_id: build.id, source_sha: build.expected_source, binary_sha256: image.sha256,
      argv: guest, env, cwd: GUEST_CWD, cpu: approval.cpu, pid: result.pid, started_ns: result.started_ns, finished_ns: result.finished_ns,
      status: result.status, capture_refusal: result.capture_refusal ?? dumpRefusal, stdout: result.stdout, stderr: result.stderr, dumps };
    const receiptPath = `measurement-${String(index).padStart(3, "0")}.json`, encodedReceipt = JSON.stringify(receipt);
    save(join(config.output, receiptPath), encodedReceipt); receiptFiles.push({ path: receiptPath, sha256: sha256(encodedReceipt), bytes: Buffer.byteLength(encodedReceipt) });
    completion(receipt.status, "measurement (full raw prefix and dumps retained)");
    requireThat(receipt.capture_refusal === null, `measurement capture refusal: ${receipt.capture_refusal ?? ""}; raw buffers/completion/dumps retained`);
    // Receipt containing complete raw dumps is durable before owned guest dumps are removed.
    for (const name of dumpNames) unlinkSync(join(GUEST_CWD, name));
  }
  const evidence = { schema: "vize.l3-owner-perf-evidence.v2", manifest_sha256: manifestSha, schedule: SCHEDULE };
  save(join(config.output, "receipt-index.json"), JSON.stringify({ ...evidence, receipts: receiptFiles }));
  equal(sourceInventory(config.B, BASELINE, BASELINE_TREE, raw("B-after")), bBefore, "B immutable after all builds/measures"); equal(sourceInventory(config.C, CANDIDATE, CANDIDATE_TREE, raw("C-after")), cBefore, "C immutable after all builds/measures");
  equal(verifyFiles(config, manifest), verified, "all source/lock/driver/tool files unchanged after run");
  function* rawReceipts(): Generator<unknown> {
    for (const file of receiptFiles) { const bytes = readFileSync(join(config.output, file.path)); equal([bytes.length, sha256(bytes)], [file.bytes, file.sha256], "raw receipt file custody"); yield parse(bytes.toString("utf8"), "physical raw receipt"); }
  }
  const result = validateReceiptStream(evidence, rawReceipts(), manifest, manifestSha, images, approval.cpu, parsers); save(join(config.output, "validation.json"), JSON.stringify(result));
  process.stdout.write(`${JSON.stringify({ output: config.output, timing_status: result.timing_status, closure_evidence: false })}\n`);
  requireThat(result.timing_status === "supports-no-increase-under-stated-assumptions", "timing inconclusive/regressed; retain all raw evidence");
}
const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main(process.argv.slice(2)).catch((error: unknown) => { process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`); process.exitCode = 1; });
}
