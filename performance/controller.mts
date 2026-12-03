/** Default verify-only. Only a separately reviewed outer activation may call execution. */
import { chmodSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, closeSync, readFileSync, readSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { equal, fields, integer, parse, record, relativePath, requireThat, sha256, string } from "../tools/guards.mts";
import { PARSER_PATH, PARSER_SHA256, parseManifest } from "../tools/manifest.mts";
import { GUEST_CWD, INVOCATIONS, MAX_SINGLE_DUMP_BYTES, PROBE, SCHEDULE, guestArgv, guestEnvironment, side } from "../tools/plan.mts";
import type { Invocation } from "../tools/plan.mts";
import { validateReceiptStream } from "../tools/evidence.mts";
import type { DumpReference, ExistingParsers } from "../tools/evidence.mts";
import { parsePerformanceProtocol } from "./protocol.mts";
import type { ImageIdentity } from "./protocol.mts";
import { AGGREGATE_MS, CLEANUP_MS, COMMAND_MS, DECODE_STREAM_CAP, INSPECTION_ENV, RAW_STREAM_CAP, PerformanceBudget, fileIdentity, parseCpuList, realExecutable, requireSuccessfulOutcome, runBounded, saveDurable } from "./runtime.mts";
import type { CommandOutcome } from "./runtime.mts";

export interface PerformanceConfig { protocol: string; manifest: string; images_root: string; parser: string; output: string; cpu: number }
interface IndexedFile { path: string; bytes: number; sha256: string }
function physicalFile(path: string): string {
  requireThat(isAbsolute(path), "absolute physical file path required"); const actual = realpathSync(path);
  requireThat(lstatSync(actual).isFile() && !lstatSync(actual).isSymbolicLink(), "physical regular file required"); return actual;
}
function inside(root: string, path: string): string {
  const full = resolve(root, relativePath(path, "owned relative file")); requireThat(full.startsWith(`${root}/`), "file escaped owning root");
  requireThat(lstatSync(full).isFile() && !lstatSync(full).isSymbolicLink() && realpathSync(full).startsWith(`${root}/`), "file escaped physical owner"); return full;
}
function imageAt(root: string, image: ImageIdentity) {
  const path = inside(root, image.relative_path), identity = fileIdentity(path), fd = openSync(path, "r"), header = Buffer.alloc(64);
  try { requireThat(readSync(fd, header, 0, 64, 0) === 64, "complete actual ELF header required"); } finally { closeSync(fd); }
  equal([identity.bytes, identity.sha256, header.toString("hex")], [image.bytes, image.sha256, image.header64_hex], "authenticated a8 physical image");
  requireThat(header.subarray(0, 7).equals(Buffer.from([127, 69, 76, 70, 2, 1, 1])) && header.readUInt16LE(18) === 62, "actual a8 Linux x64 ELF64 LE image required");
  return { path, ...identity };
}
export function invocationBuildId(invocation: Invocation): string {
  return `${invocation.packet}-${side(invocation.label)}-${invocation.mode === "instruction" ? "instruction" : "native"}`;
}
export function pinnedArgv(invocation: Invocation, cpu: number): string[] {
  integer(cpu, "same actual host CPU"); return ["/usr/bin/taskset", "--cpu-list", String(cpu), ...guestArgv(invocation.packet, invocation.mode)];
}
/** The caller supplies an actual realpath observation of the existing output parent. */
export function validateOutputPath(authoredOutput: string, canonicalParent: string, immutableOwners: readonly string[]): string {
  requireThat(isAbsolute(authoredOutput) && isAbsolute(canonicalParent) && resolve(canonicalParent) === canonicalParent, "absolute canonical output parent required");
  const output = resolve(authoredOutput);
  requireThat(output !== canonicalParent && dirname(output) === canonicalParent, "output parent traverses an alias or differs from actual canonical parent");
  requireThat(!immutableOwners.some(owner => output === owner || output.startsWith(`${owner}/`)) && !output.startsWith(`${GUEST_CWD}/`) && output !== GUEST_CWD, "output must preserve all immutable input/parser/guest owners");
  return output;
}
function checked(config: PerformanceConfig) {
  fields(record(config), ["protocol", "manifest", "images_root", "parser", "output", "cpu"], "prospective performance config"); integer(config.cpu, "same actual host CPU");
  const root = realpathSync(config.images_root); requireThat(isAbsolute(config.images_root) && lstatSync(root).isDirectory(), "actual staged image directory required");
  const manifestPath = physicalFile(config.manifest), protocolPath = physicalFile(config.protocol), parser = physicalFile(config.parser);
  const manifestRaw = readFileSync(manifestPath), protocolRaw = readFileSync(protocolPath), manifest = parseManifest(parse(manifestRaw.toString("utf8"))), protocol = parsePerformanceProtocol(parse(protocolRaw.toString("utf8")), manifest);
  equal(sha256(manifestRaw), protocol.manifest_sha256, "exact a8 manifest bytes");
  equal(protocol.deadlines, { controller_ms: AGGREGATE_MS, command_ms: COMMAND_MS, cleanup_grace_ms: CLEANUP_MS, workflow_ms: 10_800_000 }, "prospective frozen deadlines");
  requireThat(parser.endsWith(`/${PARSER_PATH}`), "exact owning B629 Callgrind parser file required"); equal(fileIdentity(parser).sha256, PARSER_SHA256, "unchanged owning Callgrind parser");
  const parserRoot = parser.slice(0, -(PARSER_PATH.length + 1));
  for (const pin of protocol.parser_closure) equal(fileIdentity(inside(parserRoot, pin.path)), { bytes: pin.bytes, sha256: pin.sha256 }, "complete owning parser import closure");
  equal(protocol.images.map(image => image.id), manifest.builds.map(build => build.id), "all12 actual images in full manifest order");
  const images = protocol.images.map(image => ({ id: image.id, ...imageAt(root, image) }));
  requireThat(isAbsolute(config.output), "absolute prospective output required");
  const outputParent = realpathSync(dirname(resolve(config.output))), immutableOwners = [root, parserRoot, dirname(manifestPath), dirname(protocolPath)];
  requireThat(lstatSync(outputParent).isDirectory() && !lstatSync(outputParent).isSymbolicLink(), "existing real output parent directory required");
  if (protocolPath.endsWith("/performance/protocol.json")) immutableOwners.push(dirname(dirname(protocolPath)));
  if (manifestPath.endsWith("/source-preparation/executable-manifest.json")) immutableOwners.push(dirname(dirname(manifestPath)));
  const output = validateOutputPath(config.output, outputParent, immutableOwners);
  return { root, manifest, protocol, parser, parserRoot, manifestPath, protocolPath, manifestRaw, protocolRaw, images, output, outputParent };
}
export function verifyProspectivePerformance(config: PerformanceConfig) {
  const value = checked(config);
  return { schema: "vize.l3-owner-prospective-performance-verification.v1", mode: "verify-only", manifest_sha256: value.protocol.manifest_sha256,
    protocol_sha256: sha256(value.protocolRaw), staged_images: value.images.map(({ id, bytes, sha256 }) => ({ id, bytes, sha256 })),
    planned_processes: INVOCATIONS.length, actual_product_processes: 0, performance_evidence: false };
}
function indexFile(root: string, path: string): IndexedFile { return { path, ...fileIdentity(inside(root, path)) }; }
function readIndexed(root: string, pin: IndexedFile): Buffer {
  const path = inside(root, pin.path); equal(fileIdentity(path), { bytes: pin.bytes, sha256: pin.sha256 }, "physical indexed raw file"); return readFileSync(path);
}
async function parsersFrom(path: string, output: string): Promise<ExistingParsers> {
  equal(fileIdentity(path).sha256, PARSER_SHA256, "owning parser unchanged before import");
  const imported: unknown = await import(pathToFileURL(path).href), exports = record(imported);
  const fn = (name: string) => {
    const callable = exports[name]; requireThat(typeof callable === "function", `owning parser export ${name} absent`);
    return (input: string): unknown => { const value: unknown = Reflect.apply(callable, undefined, [input]); return value; };
  };
  return { parseCallgrind: fn("parseCallgrind"), parseIdentities: fn("parseIdentities"), readDump: (reference: DumpReference): unknown => {
    requireThat(reference.bytes <= MAX_SINGLE_DUMP_BYTES, "single raw dump exceeds frozen decode cap; retained");
    const raw = readIndexed(output, reference), text = raw.toString("utf8"); requireThat(Buffer.from(text).equals(raw), "raw Callgrind UTF8 refusal; retained"); return text;
  } };
}
export function validateCpuAffinity(cpu: number, status: string) {
  const matches = [...status.matchAll(/^Cpus_allowed_list:\s*([^\n]+)$/gm)];
  requireThat(matches.length === 1, "one real Linux affinity record required"); const match = matches[0]; requireThat(match !== undefined, "actual affinity missing");
  const allowed = parseCpuList(string(match[1]).trim()), lowest = allowed.reduce((a, b) => a < b ? a : b);
  requireThat(cpu === lowest, "explicit CPU must equal lowest actual allowed CPU; no reselection"); return { cpu, allowed, proc_self_status: status };
}
function cpuAffinity(cpu: number) { return validateCpuAffinity(cpu, readFileSync("/proc/self/status", "utf8")); }
export function cpuIdentity(cpu: number, cpuinfo: string): Record<string, string> {
  const blocks = cpuinfo.trim().split(/\n\s*\n/u).map(block => {
    const fields: Record<string, string> = {};
    for (const line of block.split("\n")) { const colon = line.indexOf(":"); requireThat(colon > 0, "actual CPU field delimiter required"); const key = line.slice(0, colon).trim(); requireThat(!Object.hasOwn(fields, key), "duplicate actual CPU field"); fields[key] = line.slice(colon + 1).trim(); }
    return fields;
  });
  const matches = blocks.filter(block => block.processor === String(cpu)); requireThat(matches.length === 1, "one actual selected CPU identity required"); const block = matches[0]; requireThat(block !== undefined, "actual selected CPU block absent");
  const result: Record<string, string> = {};
  for (const key of ["processor", "vendor_id", "cpu family", "model", "model name", "stepping", "microcode", "flags"]) result[key] = string(block[key], `actual CPU identity ${key}`);
  return result;
}
async function observeHost(output: string, cpu: number, budget: PerformanceBudget, phase: "before" | "after") {
  equal([process.platform, process.arch, process.version], ["linux", "x64", "v24.14.0"], "actual owning Linux x64 Node24.14.0 required");
  const binaries = { node: realExecutable(realpathSync(process.execPath)), taskset: realExecutable("/usr/bin/taskset"), valgrind: realExecutable("/usr/bin/valgrind") };
  const affinity = cpuAffinity(cpu), cpuinfo = readFileSync("/proc/cpuinfo", "utf8"), os_release = readFileSync("/etc/os-release", "utf8");
  requireThat(cpuinfo.length > 0 && os_release.length > 0, "actual CPU and operating-system receipts required");
  saveDurable(join(output, `host-${phase}-intent.json`), JSON.stringify({ binaries, affinity, cpuinfo, os_release, node: process.version, scope: "prospective actual host observations; no earlier host values substituted" }));
  const inspect = async (name: string, argv: string[]) => {
    const result = await runBounded({ argv, env: INSPECTION_ENV, cwd: GUEST_CWD, prefix: join(output, "raw", `host-${phase}-${name}`) }, budget); requireSuccessfulOutcome(result);
    requireThat(result.stdout.length > 0 && result.stderr === "", `actual host ${name} stdout/stderr refusal`); return result.stdout;
  };
  const kernel = await inspect("kernel", ["/usr/bin/uname", "-srvmo"]), libc = await inspect("libc", ["/usr/bin/getconf", "GNU_LIBC_VERSION"]);
  const taskset_version = await inspect("taskset-version", ["/usr/bin/taskset", "--version"]), valgrind_version = await inspect("valgrind-version", ["/usr/bin/valgrind", "--version"]);
  requireThat(kernel.startsWith("Linux ") && /^glibc [0-9]+\.[0-9]+\n$/u.test(libc) && /^taskset from util-linux [^\n]+\n$/u.test(taskset_version)
    && /^valgrind-[^\n]+\n$/u.test(valgrind_version), "actual Linux/libc/taskset/Valgrind versions required");
  const host = { binaries, affinity, cpuinfo, cpu_identity: cpuIdentity(cpu, cpuinfo), os_release, kernel, libc, taskset_version, valgrind_version, node: process.version,
    cleanup_scope: "detached process group and descendants observable at cleanup; authenticated non-daemonizing a8 workloads only; no subreaper guarantee" };
  saveDurable(join(output, `host-${phase}.json`), JSON.stringify(host)); return host;
}
function retainedDumps(output: string, launch: number) {
  const names = readdirSync(GUEST_CWD).filter(name => name !== "probe").sort(), directory = `raw/dumps/${String(launch).padStart(3, "0")}`;
  if (names.length > 0) mkdirSync(join(output, directory), { recursive: true });
  const dumps: { storage: string; name: string; path: string; bytes: number; sha256: string }[] = []; let refusal: string | null = null;
  for (const name of names) {
    const original = join(GUEST_CWD, name), stat = lstatSync(original);
    if (!stat.isFile() || stat.isSymbolicLink()) { refusal = `unreviewed guest output kind ${name}; retained in owned guest directory`; continue; }
    const path = `${directory}/${name}`, destination = join(output, path); copyFileSync(original, destination);
    const fd = openSync(destination, "r"); try { fsyncSync(fd); } finally { closeSync(fd); }
    const identity = fileIdentity(destination); equal(identity, fileIdentity(original), "complete raw guest output copy");
    dumps.push({ storage: "indexed", name, path, ...identity });
    if (!/^active\.callgrind(?:\.[1-9]\d*)?$/u.test(name)) refusal = `unlisted guest output ${name}; raw retained`;
    if (identity.bytes > MAX_SINGLE_DUMP_BYTES) refusal = "single Callgrind dump exceeds frozen16MiB cap; full raw retained";
  }
  saveDurable(join(output, `dump-inventory-${String(launch).padStart(3, "0")}.json`), JSON.stringify({ names, dumps, refusal })); return { names, dumps, refusal };
}
/** This exported entry is the sole runtime seam; the CLI has no execution/approval option. */
export async function executeProspectivePerformance(config: PerformanceConfig) {
  const budget = new PerformanceBudget(), value = checked(config), { output, protocol, manifest } = value;
  equal([process.platform, process.arch, process.version], ["linux", "x64", "v24.14.0"], "actual owning prospective host required");
  requireThat(!existsSync(output) && !existsSync(GUEST_CWD), "fresh output/guest paths required; no retry, cleanup or reroute");
  equal(realpathSync(dirname(output)), value.outputParent, "same canonical output parent immediately before first write");
  mkdirSync(output); mkdirSync(GUEST_CWD); mkdirSync(join(output, "raw"));
  saveDurable(join(output, "manifest.json"), value.manifestRaw); saveDurable(join(output, "protocol.json"), value.protocolRaw);
  saveDurable(join(output, "method.json"), JSON.stringify({ controller_ms: AGGREGATE_MS, command_ms: COMMAND_MS, cleanup_grace_ms: CLEANUP_MS, raw_stream_cap: RAW_STREAM_CAP, decoded_stream_cap: DECODE_STREAM_CAP,
    planned_processes: 408, builds: 0, network_commands: 0, replacement: "same fixed guest path; A1/A2 use exact B native image", measurement_scope: "unchanged frozen guest argv/env/System/features/windows" }));
  const host = await observeHost(output, config.cpu, budget, "before"), parsers = await parsersFrom(value.parser, output), receipts: IndexedFile[] = [];
  for (const [index, invocation] of INVOCATIONS.entries()) {
    budget.timeout(); const id = invocationBuildId(invocation), image = protocol.images.find(item => item.id === id); requireThat(image !== undefined, "frozen invocation image missing");
    const storedBefore = imageAt(value.root, image);
    if (existsSync(PROBE)) { requireThat(lstatSync(PROBE).isFile() && !lstatSync(PROBE).isSymbolicLink(), "unexpected owned guest probe kind"); unlinkSync(PROBE); }
    copyFileSync(storedBefore.path, PROBE); chmodSync(PROBE, 0o555); equal(fileIdentity(PROBE), { bytes: image.bytes, sha256: image.sha256 }, "fixed actual guest image before launch");
    equal(readdirSync(GUEST_CWD), ["probe"], "no stale guest dumps or other workload");
    equal(realExecutable("/usr/bin/taskset"), host.binaries.taskset, "same physical taskset before launch"); equal(realExecutable("/usr/bin/valgrind"), host.binaries.valgrind, "same physical Valgrind before launch"); equal(cpuAffinity(config.cpu).allowed, host.affinity.allowed, "same actual allowed CPU set before every launch");
    const prefix = join(output, "raw", `measure-${String(index).padStart(3, "0")}`), argv = guestArgv(invocation.packet, invocation.mode), env = guestEnvironment(invocation.mode);
    let actual: CommandOutcome | null = null, exception: string | null = null;
    try { actual = await runBounded({ argv: pinnedArgv(invocation, config.cpu), env, cwd: GUEST_CWD, prefix }, budget); }
    catch (error: unknown) { exception = String(error); }
    const retained = retainedDumps(output, index);
    let imageRefusal: string | null = null;
    try { imageAt(value.root, image); equal(fileIdentity(PROBE), { bytes: image.bytes, sha256: image.sha256 }, "fixed actual guest image after launch"); }
    catch (error: unknown) { imageRefusal = String(error); }
    saveDurable(`${prefix}.images.json`, JSON.stringify({ build_id: id, before: storedBefore, expected: image, after_refusal: imageRefusal, exception }));
    requireThat(actual !== null, `process launch exception: ${exception ?? "unknown"}; raw prefix and dumps retained`);
    const receipt = { ...invocation, launch_index: index, build_id: id, source_sha: image.source, binary_sha256: image.sha256,
      argv, env, cwd: GUEST_CWD, cpu: config.cpu, pid: actual.pid, started_ns: actual.started_ns, finished_ns: actual.finished_ns, status: actual.status,
      capture_refusal: actual.capture_refusal ?? retained.refusal ?? imageRefusal, stdout: actual.stdout, stderr: actual.stderr, dumps: retained.dumps };
    const path = `measurement-${String(index).padStart(3, "0")}.json`; saveDurable(join(output, path), JSON.stringify(receipt)); receipts.push(indexFile(output, path));
    requireSuccessfulOutcome(actual); requireThat(receipt.capture_refusal === null, "actual raw/dump/image capture refusal; failed prefix and dumps retained");
    for (const dump of retained.dumps) { equal(fileIdentity(join(GUEST_CWD, dump.name)), { bytes: dump.bytes, sha256: dump.sha256 }, "owned dump immutable before completed-copy removal"); unlinkSync(join(GUEST_CWD, dump.name)); }
    requireThat(budget.remaining() >= 0, "prospective aggregate budget exceeded; raw retained");
  }
  const evidence = { schema: "vize.l3-owner-perf-evidence.v2", manifest_sha256: protocol.manifest_sha256, schedule: SCHEDULE };
  saveDurable(join(output, "receipt-index.json"), JSON.stringify({ ...evidence, receipts }));
  for (const image of protocol.images) imageAt(value.root, image);
  equal(realExecutable("/usr/bin/taskset"), host.binaries.taskset, "same physical taskset after408 launches"); equal(realExecutable("/usr/bin/valgrind"), host.binaries.valgrind, "same physical Valgrind after408 launches");
  equal(fileIdentity(value.parser).sha256, PARSER_SHA256, "same actual parser after408 launches");
  for (const pin of protocol.parser_closure) equal(fileIdentity(inside(value.parserRoot, pin.path)), { bytes: pin.bytes, sha256: pin.sha256 }, "owning parser import closure unchanged after408 launches");
  equal(fileIdentity(value.manifestPath), { bytes: value.manifestRaw.length, sha256: sha256(value.manifestRaw) }, "same immutable a8 manifest after408 launches");
  equal(fileIdentity(value.protocolPath), { bytes: value.protocolRaw.length, sha256: sha256(value.protocolRaw) }, "same prospective protocol after408 launches");
  const hostAfter = await observeHost(output, config.cpu, budget, "after");
  equal([hostAfter.binaries, hostAfter.affinity.allowed, hostAfter.cpu_identity, hostAfter.kernel, hostAfter.libc, hostAfter.taskset_version, hostAfter.valgrind_version, hostAfter.node, hostAfter.os_release],
    [host.binaries, host.affinity.allowed, host.cpu_identity, host.kernel, host.libc, host.taskset_version, host.valgrind_version, host.node, host.os_release], "same physical host/tool/kernel/libc/affinity identity before and after");
  function* rawReceipts(): Generator<unknown> { for (const pin of receipts) yield parse(readIndexed(output, pin).toString("utf8"), "physical measurement receipt"); }
  const result = validateReceiptStream(evidence, rawReceipts(), manifest, protocol.manifest_sha256, value.images, config.cpu, parsers);
  saveDurable(join(output, "validation.json"), JSON.stringify(result)); requireThat(budget.remaining() >= 0, "prospective aggregate budget exceeded; raw retained");
  requireThat(result.timing_status === "supports-no-increase-under-stated-assumptions", "timing inconclusive/regressed; all raw retained, no retry or adjustment");
  return { output, performance_evidence: true, closure_evidence: false, timing_status: result.timing_status, host_scope_holds: protocol.host_scope_holds };
}
export function parseVerifyArguments(argv: readonly string[]): PerformanceConfig {
  const values = new Map<string, string>(); let explicitVerify = false;
  for (let index = 0; index < argv.length; index++) {
    const key = string(argv[index]);
    if (key === "--verify-only") { requireThat(!explicitVerify, "duplicate verify-only"); explicitVerify = true; continue; }
    requireThat(["--protocol", "--manifest", "--images-root", "--parser", "--output", "--cpu"].includes(key) && !values.has(key), "verify-only CLI rejects unknown/execute/approval options");
    const value = string(argv[++index]); values.set(key, value);
  }
  const path = (key: string) => { const value = string(values.get(key), `required ${key}`); requireThat(isAbsolute(value), "absolute verify-only path required"); return value; };
  const cpuText = string(values.get("--cpu"), "explicit CPU required"); requireThat(/^(?:0|[1-9][0-9]*)$/u.test(cpuText), "closed explicit CPU integer required");
  return { protocol: path("--protocol"), manifest: path("--manifest"), images_root: path("--images-root"), parser: path("--parser"), output: path("--output"), cpu: integer(Number(cpuText)) };
}
export function main(argv: readonly string[]): void { process.stdout.write(`${JSON.stringify(verifyProspectivePerformance(parseVerifyArguments(argv)))}\n`); }
const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) try { main(process.argv.slice(2)); } catch (error: unknown) { process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`); process.exitCode = 1; }
