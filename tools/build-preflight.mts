/** Default verify-only. A separately reviewed external entry invokes executeBuildPreflight after root go. */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, chmodSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { array, canonical, equal, fields, hash, integer, parse, record, relativePath, requireThat, sha256, string, unique } from "./guards.mts";
import { BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE } from "./plan.mts";
import { parseManifest } from "./manifest.mts";
import { BUILD_ROOT, PACKAGE_ALIAS, SOURCE_ALIAS, buildArgs, cargoArtifacts, completion, metadataGraph, validateToolchain } from "./cargo.mts";
import { buildPreflightEnvironment, captureInheritedHome, observeGitAcquisition, validateGitAcquisition, validateGitBinaryAfter, verifyGitAcquisitionUnchanged } from "./git-acquisition.mts";
import { AGGREGATE_BUDGET_MS, BUFFER_CAP, COMMAND_BUDGET_MS, TEXT_CAP, Budget, INSPECTION_ENV, alias, elf, inside, noAmbientCargo, removeCompletedTarget, retainBinary, run, save, sourceInventory, stage, verifyFiles, verifyStage } from "./build-preflight-runtime.mts";
import { VALIDATION_CWD, VALIDATION_ENV, VALIDATION_PROBE, validateCombinedReceipts, validateLane, validateOutput, validationArgv } from "./build-preflight-evidence.mts";
import type { BuildIdentity } from "./build-preflight-evidence.mts";

export interface VerifyConfig { manifest: string; B: string; C: string; driver: string }
export interface BuildPreflightConfig extends VerifyConfig { output: string; rustc: string; cargo: string; cargo_home: string; packet: "D" | "S" | "Q"; side: "B" | "C" }
function physical(value: unknown): string { const path = string(value); requireThat(isAbsolute(path), "absolute physical path required"); return realpathSync(path); }
function verified(config: VerifyConfig) {
  const paths = { B: physical(config.B), C: physical(config.C), driver: physical(config.driver) }, raw = readFileSync(physical(config.manifest), "utf8"), manifest = parseManifest(parse(raw));
  return { paths, raw, manifest, manifest_sha256: sha256(raw), verification: verifyFiles(paths, manifest) };
}
export function verifyBuildPreflight(config: VerifyConfig) {
  const value = verified(config); return { schema: "vize.l3-owner-build-preflight-verification.v1", mode: "verify-only", manifest_sha256: value.manifest_sha256,
    tools_sha256: value.verification.tools_sha256, recipes: value.manifest.builds.length, cells: value.manifest.cells.length,
    product_builds_executed: 0, product_requests_executed: 0, performance_evidence: false };
}
/** No authority booleans/receipts here. The reviewed external entry owns the scoped invocation. */
export function executeBuildPreflight(config: BuildPreflightConfig) {
  const row = record(config); fields(row, ["manifest", "B", "C", "driver", "output", "rustc", "cargo", "cargo_home", "packet", "side"], "build preflight config");
  requireThat(config.packet === "D" || config.packet === "S" || config.packet === "Q", "closed packet required"); requireThat(config.side === "B" || config.side === "C", "closed side required");
  equal([process.platform, process.arch], ["linux", "x64"], "actual Linux x86_64 build host");
  requireThat(process.version === "v24.14.0", "owning Node24.14.0 required for actual preflight");
  const budget = new Budget(), inheritedHome = captureInheritedHome(process.env), checked = verified(config), { manifest, paths } = checked;
  const rustc = physical(config.rustc), cargo = physical(config.cargo), cargoHome = physical(config.cargo_home), output = resolve(string(config.output));
  requireThat(isAbsolute(config.output) && !existsSync(output) && !existsSync(BUILD_ROOT) && !existsSync(VALIDATION_CWD), "fresh output,build and correctness guest paths required; no cleanup or reroute");
  requireThat(![paths.B, paths.C, paths.driver].some((root) => output === root || output.startsWith(`${root}/`)), "output must not mutate a frozen source owner");
  mkdirSync(output); mkdirSync(BUILD_ROOT); mkdirSync(VALIDATION_CWD); mkdirSync(join(output, "raw")); mkdirSync(join(output, "binaries"));
  save(join(output, "manifest.json"), checked.raw); save(join(output, "method.json"), JSON.stringify({ scope: "build-correctness-lane-only", packet: config.packet, side: config.side, partial_only: true, aggregate_budget_ms: AGGREGATE_BUDGET_MS, command_max_ms: COMMAND_BUDGET_MS, jobs: 2, kill_signal: "SIGKILL", decoded_stream_cap: TEXT_CAP, buffer_cap: BUFFER_CAP, node: process.version, measurement_windows: 0 }));
  const raw = (name: string) => join(output, "raw", name); noAmbientCargo(cargoHome);
  equal(sha256(readFileSync(rustc)), manifest.rustc_sha256, "actual authenticated Linux rustc bytes"); equal(sha256(readFileSync(cargo)), manifest.cargo_sha256, "actual authenticated Linux Cargo bytes");
  const compiler = run([rustc, "-vV"], INSPECTION_ENV, VALIDATION_CWD, raw("rustc"), budget), cargoVersion = run([cargo, "-V"], INSPECTION_ENV, VALIDATION_CWD, raw("cargo"), budget); validateToolchain(manifest, compiler.stdout, cargoVersion.stdout);
  const kernel = run(["/usr/bin/uname", "-srvmo"], INSPECTION_ENV, VALIDATION_CWD, raw("kernel"), budget), libc = run(["/usr/bin/getconf", "GNU_LIBC_VERSION"], INSPECTION_ENV, VALIDATION_CWD, raw("libc"), budget);
  save(join(output, "host.json"), JSON.stringify({ node: process.version, node_sha256: sha256(readFileSync(process.execPath)), rustc: compiler.stdout, cargo: cargoVersion.stdout, kernel: kernel.stdout, libc: libc.stdout, cpuinfo: readFileSync("/proc/cpuinfo", "utf8"), os_release: readFileSync("/etc/os-release", "utf8") }));
  const acquisition = observeGitAcquisition(inheritedHome, VALIDATION_CWD, raw("git-version"), budget);
  save(join(output, "git-acquisition.json"), JSON.stringify(acquisition));
  const before = { B: sourceInventory(paths.B, BASELINE, BASELINE_TREE, raw("B-before"), budget), C: sourceInventory(paths.C, CANDIDATE, CANDIDATE_TREE, raw("C-before"), budget) };
  save(join(output, "source-before.json"), JSON.stringify(before));
  const binaries: BuildIdentity[] = [], processes: unknown[] = [], receiptPins: { build_id: string; path: string; sha256: string; bytes: number }[] = [];
  const selected = manifest.builds.filter((build) => build.packet === config.packet && build.side === config.side); requireThat(selected.length === 2, "exactly2 frozen lane recipes required");
  for (const build of selected) {
    const ordinal = manifest.builds.findIndex((entry) => entry.id === build.id);
    alias(SOURCE_ALIAS, build.side === "B" ? paths.B : paths.C); const staged = stage(paths, manifest, build);
    const env = buildPreflightEnvironment(cargoHome, rustc, inheritedHome);
    equal(env.PATH, acquisition.path_env, "build fetch uses the observed first Git PATH");
    const metadata = run([cargo, ...buildArgs(build, true)], env, PACKAGE_ALIAS, raw(`${build.id}-metadata`), budget);
    metadataGraph(metadata.stdout, metadata.status, build, { source: realpathSync(SOURCE_ALIAS), package: PACKAGE_ALIAS, cargo_home: cargoHome, metadata_target: `${PACKAGE_ALIAS}/target` });
    const compile = run([cargo, ...buildArgs(build)], env, PACKAGE_ALIAS, raw(`${build.id}-build`), budget), artifact = cargoArtifacts(compile.stdout, compile.status, build); verifyStage(staged);
    equal(realpathSync(artifact.src_path), join(PACKAGE_ALIAS, "src/main.rs"), "actual compiled staged main"); equal(realpathSync(artifact.manifest_path), join(PACKAGE_ALIAS, "Cargo.toml"), "actual compiled staged manifest");
    const retained = join(output, "binaries", build.id), identity = retainBinary(artifact.executable, retained); binaries.push({ id: build.id, source: build.expected_source, ...identity });
    save(join(output, `${build.id}.build.json`), JSON.stringify({ recipe: build, artifact, staged, identity, actual_dependency_source: realpathSync(SOURCE_ALIAS), source_inventory_sha256: build.side === "B" ? before.B.sha256 : before.C.sha256 }));
    if (existsSync(VALIDATION_PROBE)) { requireThat(lstatSync(VALIDATION_PROBE).isFile(), "unexpected correctness probe owner"); unlinkSync(VALIDATION_PROBE); }
    copyFileSync(retained, VALIDATION_PROBE); chmodSync(VALIDATION_PROBE, 0o555); equal(elf(readFileSync(VALIDATION_PROBE)), identity, "actual fixed-path validation binary");
    equal(readdirSync(VALIDATION_CWD), ["probe"], "no stale correctness guest payload");
    const result = run(validationArgv(build), VALIDATION_ENV, VALIDATION_CWD, raw(`${build.id}-validate`), budget);
    const receipt = { ordinal, build_id: build.id, source_sha: build.expected_source, binary_sha256: identity.sha256, argv: validationArgv(build), env: VALIDATION_ENV, cwd: VALIDATION_CWD,
      status: result.status, capture_refusal: result.capture_refusal, stdout: result.stdout, stderr: result.stderr };
    const encoded = JSON.stringify(receipt), path = `${build.id}.validation.json`; save(join(output, path), encoded); validateOutput(result.stdout, result.stderr, build, manifest); processes.push(receipt); receiptPins.push({ build_id: build.id, path, sha256: sha256(encoded), bytes: Buffer.byteLength(encoded) });
    equal(readdirSync(VALIDATION_CWD), ["probe"], "validation must not produce counter/dump artifacts"); verifyStage(staged);
    if (processes.length === 2) validateLane(config.packet, config.side, processes, manifest, binaries);
    const recipeSources = { B: sourceInventory(paths.B, BASELINE, BASELINE_TREE, raw(`${build.id}-B-after`), budget), C: sourceInventory(paths.C, CANDIDATE, CANDIDATE_TREE, raw(`${build.id}-C-after`), budget) };
    const recipePins = verifyFiles(paths, manifest); save(join(output, `${build.id}.source-after.json`), JSON.stringify(recipeSources)); save(join(output, `${build.id}.pins-after.json`), JSON.stringify(recipePins));
    equal(recipeSources, before, "source/index/Gitlink bytes unchanged before completed-target deletion"); equal(recipePins, checked.verification, "all pinned bytes unchanged before completed-target deletion");
    removeCompletedTarget(build, { binary_sha256: identity.sha256, validation_sha256: sha256(encoded), source_after_sha256: sha256(readFileSync(join(output, `${build.id}.source-after.json`))), pins_after_sha256: sha256(readFileSync(join(output, `${build.id}.pins-after.json`))) }, raw(`${build.id}-completed-target-removal`));
  }
  const after = { B: sourceInventory(paths.B, BASELINE, BASELINE_TREE, raw("B-after"), budget), C: sourceInventory(paths.C, CANDIDATE, CANDIDATE_TREE, raw("C-after"), budget) };
  save(join(output, "source-after.json"), JSON.stringify(after)); equal(after, before, "source/index/Gitlink trees immutable before/after lane's2 builds"); equal(verifyFiles(paths, manifest), checked.verification, "all pinned files/locks/tools immutable");
  save(join(output, "git-acquisition-after.json"), JSON.stringify(verifyGitAcquisitionUnchanged(acquisition)));
  for (const binary of binaries) equal(elf(readFileSync(join(output, "binaries", binary.id))), { bytes: binary.bytes, sha256: binary.sha256 }, "lane's2 retained binaries immutable");
  const result = validateLane(config.packet, config.side, processes, manifest, binaries); save(join(output, "validation.json"), JSON.stringify(result));
  const pin = (path: string) => { const bytes = readFileSync(join(output, path)); return { path, bytes: bytes.length, sha256: sha256(bytes) }; };
  save(join(output, "lane-evidence.json"), JSON.stringify({ schema: "vize.l3-owner-build-preflight-lane.v2", packet: config.packet, side: config.side, partial_only: true, manifest_sha256: checked.manifest_sha256, tools_sha256: checked.verification.tools_sha256, binaries, validation_receipts: receiptPins, source_before: pin("source-before.json"), source_after: pin("source-after.json"), git_acquisition: pin("git-acquisition.json"), git_acquisition_after: pin("git-acquisition-after.json") }));
  requireThat(budget.remaining() >= 0, "aggregate budget exceeded; raw outcome retained"); return { output, manifest_sha256: checked.manifest_sha256, ...result };
}
function referenced(root: string, value: unknown): unknown {
  const row = record(value); fields(row, ["path", "bytes", "sha256"], "raw indexed evidence");
  const bytes = readFileSync(inside(root, relativePath(row.path, "evidence path"))); equal([bytes.length, sha256(bytes)], [integer(row.bytes), hash(row.sha256)], "actual indexed file bytes/hash"); return parse(bytes.toString("utf8"));
}
function commandReceipt(root: string, prefix: string) {
  const receipt = record(parse(readFileSync(inside(root, `${prefix}.receipt.json`), "utf8"))); completion(receipt.status, "raw actual command"); equal(receipt.capture_refusal, null, "raw command capture");
  fields(receipt, ["argv", "env", "cwd", "status", "pid", "timeout_ms", "kill_signal", "remaining_budget_ms", "stdout", "stderr", "capture_refusal"], "raw command receipt");
  equal(receipt.kill_signal, "SIGKILL", "hard command timeout"); requireThat(integer(receipt.timeout_ms, "actual timeout", 1) <= COMMAND_BUDGET_MS && integer(receipt.remaining_budget_ms) <= AGGREGATE_BUDGET_MS, "frozen lane command budget"); integer(receipt.pid, "actual command PID", 1);
  const complete = record(parse(readFileSync(inside(root, `${prefix}.completion.json`), "utf8"))), intent = record(parse(readFileSync(inside(root, `${prefix}.intent.json`), "utf8")));
  fields(complete, ["argv", "env", "cwd", "status", "pid", "timeout_ms", "kill_signal", "remaining_budget_ms", "stdout", "stderr"], "raw OS completion");
  fields(intent, ["argv", "env", "cwd", "timeout_ms", "remaining_budget_ms", "kill_signal", "buffer_cap", "decoded_stream_cap"], "raw command intent");
  equal([intent.buffer_cap, intent.decoded_stream_cap], [BUFFER_CAP, TEXT_CAP], "raw frozen capture caps");
  requireThat(integer(intent.remaining_budget_ms, "remaining lane budget", 1) <= AGGREGATE_BUDGET_MS && integer(receipt.remaining_budget_ms) <= integer(intent.remaining_budget_ms), "actual lane aggregate budget order");
  equal(receipt.timeout_ms, Math.min(COMMAND_BUDGET_MS, integer(intent.remaining_budget_ms)), "actual min command/remaining budget");
  equal([intent.argv, intent.env, intent.cwd, intent.timeout_ms, intent.kill_signal], [receipt.argv, receipt.env, receipt.cwd, receipt.timeout_ms, receipt.kill_signal], "raw command intent");
  equal([complete.argv, complete.env, complete.cwd, complete.status, complete.pid], [receipt.argv, receipt.env, receipt.cwd, receipt.status, receipt.pid], "raw OS command identity");
  equal([complete.timeout_ms, complete.kill_signal, complete.remaining_budget_ms], [receipt.timeout_ms, receipt.kill_signal, receipt.remaining_budget_ms], "OS completion budget fields");
  for (const stream of ["stdout", "stderr"]) { const bytes = readFileSync(inside(root, `${prefix}.${stream}`)), info = record(complete[stream]); fields(info, ["bytes", "sha256"], "raw stream identity"); equal([bytes.length, sha256(bytes)], [integer(info.bytes), hash(info.sha256)], "raw command buffer custody"); requireThat(bytes.length <= TEXT_CAP && bytes.toString("utf8") === receipt[stream] && Buffer.from(string(receipt[stream], stream, true)).equals(bytes), "raw decoded text custody"); }
  return receipt;
}
/** Read-only six-artifact join. No builds, processes, source changes or metric collection. */
export function combineBuildPreflight(config: { manifest: string; lanes: readonly string[] }) {
  const rawManifest = readFileSync(physical(config.manifest), "utf8"), manifest = parseManifest(parse(rawManifest)), manifestHash = sha256(rawManifest);
  const expectedTools = sha256(canonical(manifest.files.filter((pin) => pin.scope === "driver" && pin.role === "tool" && pin.path.startsWith("tools/") && pin.path.endsWith(".mts")).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0).map((pin) => ({ path: pin.path, sha256: pin.sha256 }))));
  requireThat(config.lanes.length === 6, "exact6 packet-side lane artifacts required"); const lanes = new Map<string, { root: string; header: Record<string, unknown> }>(), binaries: BuildIdentity[] = []; let toolsHash: string | null = null;
  for (const path of config.lanes) {
    const root = physical(path), header = record(parse(readFileSync(inside(root, "lane-evidence.json"), "utf8")));
    fields(header, ["schema", "packet", "side", "partial_only", "manifest_sha256", "tools_sha256", "binaries", "validation_receipts", "source_before", "source_after", "git_acquisition", "git_acquisition_after"], "lane evidence");
    equal([header.schema, header.partial_only, header.manifest_sha256], ["vize.l3-owner-build-preflight-lane.v2", true, manifestHash], "exact lane manifest binding"); equal(sha256(readFileSync(inside(root, "manifest.json"))), manifestHash, "lane's actual manifest");
    const packet = string(header.packet), side = string(header.side); requireThat(["D", "S", "Q"].includes(packet) && ["B", "C"].includes(side), "closed packet-side lane"); const key = `${packet}/${side}`; requireThat(!lanes.has(key), "duplicate packet-side artifact"); lanes.set(key, { root, header });
    const laneTools = hash(header.tools_sha256); equal(laneTools, expectedTools, "actual manifest-pinned full tool closure"); requireThat(toolsHash === null || toolsHash === laneTools, "cross-lane frozen tool identity mismatch"); toolsHash = laneTools;
    equal(record(header.git_acquisition).path, "git-acquisition.json", "exact acquisition receipt owner"); equal(record(header.git_acquisition_after).path, "git-acquisition-after.json", "exact acquisition after owner");
    const acquisition = validateGitAcquisition(referenced(root, header.git_acquisition), commandReceipt(root, "raw/git-version"), VALIDATION_CWD);
    validateGitBinaryAfter(referenced(root, header.git_acquisition_after), acquisition);
    const before = referenced(root, header.source_before), after = referenced(root, header.source_after); equal(after, before, "source/Gitlink/lock immutability across actual lane");
    const owners = record(before); for (const [name, commit, tree] of [["B", BASELINE, BASELINE_TREE], ["C", CANDIDATE, CANDIDATE_TREE]]) {
      requireThat(name !== undefined, "owner absent"); const source = record(owners[name]); equal([source.source, source.tree], [commit, tree], "lane actual source/root identity"); equal(source.sha256, sha256(canonical(source.files)), "whole tracked source/Gitlink inventory");
      const files = array(source.files).map((value) => record(value)); unique(files.map((file) => string(file.path)), "tracked source inventory paths");
      for (const pin of manifest.files.filter((pin) => pin.scope === name)) { const actual = files.find((file) => file.path === pin.path); requireThat(actual !== undefined, "pinned source missing from full tracked inventory"); equal(actual.sha256, pin.sha256, `actual ${name}/${pin.path} bytes`); }
    }
    const images = array(header.binaries); requireThat(images.length === 2, "exact2 retained ELF images per lane");
    for (const imageValue of images) {
      const image = record(imageValue); fields(image, ["id", "source", "bytes", "sha256"], "retained actual ELF"); const build = manifest.builds.find((item) => item.id === image.id); requireThat(build !== undefined && build.packet === packet && build.side === side, "foreign retained binary recipe");
      const identity = elf(readFileSync(inside(root, `binaries/${build.id}`))); equal([identity.bytes, identity.sha256, image.source], [image.bytes, image.sha256, build.expected_source], "actual copied ELF bytes/source"); binaries.push({ id: build.id, source: build.expected_source, ...identity });
      const meta = commandReceipt(root, `raw/${build.id}-metadata`), compile = commandReceipt(root, `raw/${build.id}-build`), env = record(meta.env), cargo = string(array(meta.argv)[0]);
      equal(env.PATH, acquisition.path_env, "actual fetch PATH uses the observed Git owner");
      equal([meta.argv, compile.argv, meta.env, compile.env, meta.cwd, compile.cwd], [[cargo, ...buildArgs(build, true)], [cargo, ...buildArgs(build)], buildPreflightEnvironment(string(env.CARGO_HOME), string(env.RUSTC), acquisition.inherited_home), meta.env, PACKAGE_ALIAS, PACKAGE_ALIAS], "actual frozen recipe/flags/jobs/static transport/inherited HOME");
      const proof = record(parse(readFileSync(inside(root, `${build.id}.build.json`), "utf8"))); equal(proof.recipe, build, "actual build recipe receipt"); equal(proof.identity, identity, "actual build binary identity");
      const manifestPin = manifest.files.find((pin) => pin.scope === "driver" && pin.path === build.manifest_path), lockPin = manifest.files.find((pin) => pin.scope === "driver" && pin.path === build.lock_path); requireThat(manifestPin !== undefined && lockPin !== undefined, "frozen variant/lock pin missing");
      equal(proof.staged, [...manifest.files.filter((pin) => pin.scope === "driver" && pin.role === "source" && pin.path.startsWith("src/")).map((pin) => ({ path: pin.path, sha256: pin.sha256 })), { path: "Cargo.toml", sha256: manifestPin.sha256 }, { path: "Cargo.lock", sha256: lockPin.sha256 }], "actual compiled full Rust/variant/lock source closure");
      const sourceRoot = string(proof.actual_dependency_source); metadataGraph(string(meta.stdout), meta.status, build, { source: sourceRoot, package: PACKAGE_ALIAS, cargo_home: string(env.CARGO_HOME), metadata_target: `${PACKAGE_ALIAS}/target` });
      equal(cargoArtifacts(string(compile.stdout), compile.status, build), proof.artifact, "actual Cargo artifact receipt");
      const sourceAfterBytes = readFileSync(inside(root, `${build.id}.source-after.json`)), pinsAfterBytes = readFileSync(inside(root, `${build.id}.pins-after.json`));
      equal(parse(sourceAfterBytes.toString("utf8")), before, "actual perrecipe source proof before cleanup"); equal(parse(pinsAfterBytes.toString("utf8")), { files: manifest.files.map((pin) => ({ scope: pin.scope, path: pin.path, sha256: pin.sha256 })), tools_sha256: expectedTools }, "actual perrecipe pinned bytes before cleanup");
      const cleanup = record(parse(readFileSync(inside(root, `raw/${build.id}-completed-target-removal.complete.json`), "utf8"))); fields(cleanup, ["target_dir", "removed", "proof"], "completed target cleanup receipt");
      equal([cleanup.target_dir, cleanup.removed], [build.target_dir, true], "exact completed disposable target cleanup");
      const validationPin = array(header.validation_receipts).map((value) => record(value)).find((entry) => entry.build_id === build.id); requireThat(validationPin !== undefined, "validation durability pin missing");
      equal(cleanup.proof, { binary_sha256: identity.sha256, validation_sha256: validationPin.sha256, source_after_sha256: sha256(sourceAfterBytes), pins_after_sha256: sha256(pinsAfterBytes) }, "source/pins/validation/ELF durability before cleanup");
    }
  }
  equal([...lanes.keys()].sort(), ["D/B", "D/C", "Q/B", "Q/C", "S/B", "S/C"], "all6 distinct declared lanes"); unique(binaries.map((image) => image.id), "all12 unique retained binaries");
  function* receipts(): Generator<unknown> {
    for (const build of manifest.builds) {
      const lane = lanes.get(`${build.packet}/${build.side}`); requireThat(lane !== undefined, "lane missing"); const pins = array(lane.header.validation_receipts).map((value) => record(value)); requireThat(pins.length === 2, "exact2 indexed validation receipts");
      const pin = pins.find((item) => item.build_id === build.id); requireThat(pin !== undefined, "actual validation receipt missing"); fields(pin, ["build_id", "path", "bytes", "sha256"], "validation receipt index"); equal(pin.path, `${build.id}.validation.json`, "validation source file");
      const receipt = referenced(lane.root, { path: pin.path, bytes: pin.bytes, sha256: pin.sha256 }), raw = commandReceipt(lane.root, `raw/${build.id}-validate`), parsed = record(receipt);
      equal([parsed.stdout, parsed.stderr, parsed.status, parsed.capture_refusal, parsed.argv, parsed.env, parsed.cwd], [raw.stdout, raw.stderr, raw.status, raw.capture_refusal, raw.argv, raw.env, raw.cwd], "actual public validation command output"); yield receipt;
    }
  }
  return { manifest_sha256: manifestHash, tools_sha256: toolsHash, lane_count: 6, ...validateCombinedReceipts(receipts(), manifest, binaries) };
}
export function cli(argv: readonly string[]) {
  const args = new Map<string, string>(); let verify = false;
  for (let index = 0; index < argv.length; index++) {
    const key = argv[index]; requireThat(key !== undefined, "argument absent");
    if (key === "--verify-only") { requireThat(!verify, "duplicate verify-only"); verify = true; continue; }
    requireThat(["--manifest", "--B", "--C", "--driver"].includes(key) && !args.has(key), "verify-only CLI rejects unknown/execute/measurement arguments");
    const value = argv[++index]; requireThat(value !== undefined && isAbsolute(value), "absolute verify-only path required"); args.set(key, value);
  }
  const option = (key: string) => { const value = args.get(key); requireThat(value !== undefined, `required ${key}`); return value; };
  return verifyBuildPreflight({ manifest: option("--manifest"), B: option("--B"), C: option("--C"), driver: option("--driver") });
}
const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  try { process.stdout.write(`${JSON.stringify(cli(process.argv.slice(2)))}\n`); } catch (error: unknown) { process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`); process.exitCode = 1; }
}
