/** Exact original stage windows under the existing Callgrind client protocol. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  array, object,
  copyExecutable,
  readText, sha256, writeJson,
} from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";
import { assertFreshTarget, captureProcessOutputs, retainedCommand } from "./patina-command.ts";
import type { CapturedOutput, CommandEvidence } from "./patina-command.ts";
import { directiveArtifacts } from "./patina-directive-artifacts.ts";
import type { DirectiveArtifactEvidence } from "./patina-directive-artifacts.ts";

import { authenticateDumpOwnership } from "./patina-callgrind-process.ts";
import type { ProcessDump, ProcessTrace, DumpOwnership } from "./patina-callgrind-process.ts";
import { callbackCases, callbackControls, callbackLibraries, callbackLinkArgv } from "./patina-directive-callback.ts";
import type { CallbackLibraries } from "./patina-directive-callback.ts";
import { verifyInstructionGnuplot, verifyValgrindTools } from "./patina-directive-valgrind.ts";

type Role = "base" | "head";
type UnknownFunction = (...args: unknown[]) => unknown;
interface InstructionBuild { revision: string; binary: string; sha256: string; argv: string[]; profile: JsonObject; features: string[]; harnessFeatures: string[]; normalArtifacts: DirectiveArtifactEvidence; callback: { binary: string; sha256: string; libraries: CallbackLibraries; argv: string[] } }
interface InstructionProcess { family: "original" | "callback"; role: Role; round: number; argv: string[]; counts: Record<string, number>; ownership: DumpOwnership; outputs: CapturedOutput[] }

function record(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  assert(typeof value === "string");
  return value;
}

function number(value: unknown): number {
  assert(typeof value === "number" && Number.isFinite(value));
  return value;
}

export async function directiveInstructions(
  root: string, source: string, out: string, temporary: string, deadlineAtMs: number,
): Promise<void> {
  const directory = join(out, "instructions");
  mkdirSync(directory);
  const protocolPath = join(root, "head/tools/benchmarks/scripts/instruction-counts-lib.mjs");
  const protocol: unknown = await import(pathToFileURL(protocolPath).href);
  const library = record(protocol);
  const call = (name: string, args: unknown[]): unknown => {
    const fn = library[name]; assert(typeof fn === "function", `missing instruction protocol ${name}`);
    return Reflect.apply(fn as UnknownFunction, library, args);
  };
  const guest = Object.fromEntries(Object.entries(record(library.GUEST_ENVIRONMENT)).map(([key, value]) => [key, string(value)]));
  const sourceDateEpoch = string(library.BUILD_SOURCE_DATE_EPOCH);
  assert(!("CARGO_ENCODED_RUSTFLAGS" in process.env), "encoded flags, including an empty value, would override the fixed instruction target CPU");
  const buildEnv = { ...process.env, RUSTFLAGS: "-C target-cpu=x86-64", CARGO_INCREMENTAL: "0", SOURCE_DATE_EPOCH: sourceDateEpoch };
  const ids = ["patina_jsx_markup_one_root", "patina_s2_markup_one_root"];
  const fixture = new Map([
    [ids[0], "synthetic:jsx-one-root-gallery"], [ids[1], "synthetic:l2-one-root-gallery"],
  ]);
  const receipt = {
    protocolSha256: sha256(readFileSync(protocolPath)), sourceDateEpoch,
    profile: "release (fat LTO / one codegen unit); diagnostic feature only on davinci_harness",
    ceilingMethodologyIsUnchanged: true, comparesCiOptCeilings: false,
    valgrind: "",
    guestEnvironment: guest,
    buildRustflags: buildEnv.RUSTFLAGS,
    commands: [] as CommandEvidence[],
    builds: {} as Partial<Record<Role, InstructionBuild>>,
    processes: [] as InstructionProcess[],
  };
  const save = (): void => writeJson(join(directory, "receipt.json"), receipt, true);
  const recordCommand = (record: CommandEvidence): void => { receipt.commands.push(record); save(); };
  let metadataCommand = 0;
  function checked(argv: readonly string[], options: { cwd?: string } = {}): string {
    const child = retainedCommand(directory, `metadata-${metadataCommand++}`, argv, { cwd: options.cwd ?? process.cwd(), env: process.env, deadlineAtMs }, recordCommand);
    assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
    return child.stdout;
  }
  function checkoutClean(source: string, revision: string): void {
    checked(["git", "checkout", "--detach", "--force", revision], { cwd: source });
    checked(["git", "clean", "-ffd"], { cwd: source });
    assert.equal(checked(["git", "status", "--porcelain"], { cwd: source }), "");
  }
  verifyValgrindTools(root);
  verifyInstructionGnuplot(root);
  receipt.valgrind = checked(["valgrind", "--version"]).trim();
  save();
  const target = join(temporary, "patina-directive-instruction-target");
  assertFreshTarget(target);
  const frozenBench = "crates/vize_patina/benches/davinci_markup.rs";
  const headBench = readFileSync(join(root, "head", frozenBench));
  assert(readFileSync(join(root, "base", frozenBench)).equals(headBench), "original benchmark source changed");
  for (const role of ["base", "head"] as const) {
    verifyValgrindTools(root);
    const revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, role) }).trim();
    checkoutClean(source, revision);
    assertFreshTarget(target);
    const argv = ["cargo", "bench", "--locked", "-p", "vize_patina", "--bench", "davinci_markup", "--features", "davinci_harness/instruction-counts", "--no-run", "--message-format=json-render-diagnostics"];
    const child = retainedCommand(directory, `${role}-build`, argv, { cwd: source, env: { ...buildEnv, CARGO_TARGET_DIR: target }, deadlineAtMs }, recordCommand);
    writeFileSync(join(directory, `${role}-build.stdout.jsonl`), child.stdout);
    writeFileSync(join(directory, `${role}-build.stderr.txt`), child.stderr);
    assert.equal(child.status, 0, child.stderr.slice(-8000));
    const { artifact, evidence, harnessFeatures } = directiveArtifacts(child.stdout, source, readText(join(source, "crates/vize_patina/Cargo.toml")), true);
    const rows = child.stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(JSON.parse(line)));
    const requests = rows.filter((row) => row.reason === "compiler-artifact" && object(row.target).name === "valgrind_requests"); assert.equal(requests.length, 1); const requestsArtifact = requests[0]; assert(requestsArtifact);
    assert(string(requestsArtifact.package_id).endsWith("#valgrind-requests@1.2.0")); assert.deepEqual(requestsArtifact.features, ["act", "stubs"]); assert.equal(requestsArtifact.fresh, false); assert.equal(object(requestsArtifact.profile).test, false);
    const scripts = rows.filter((row) => row.reason === "build-script-executed" && row.package_id === requestsArtifact.package_id); assert.equal(scripts.length, 1); const script = scripts[0]; assert(script);
    assert(array(script.cfgs).includes('client_requests_support="x86_64"'));
    const bindingsPath = join(string(script.out_dir), "bindings.rs"), bindings = readFileSync(bindingsPath);
    writeFileSync(join(directory, role + "-valgrind-request-bindings.rs"), bindings); writeJson(join(directory, role + "-valgrind-request-artifacts.json"), { artifact: requestsArtifact, script, bindingsPath, bindingsSha256: sha256(bindings) }, true);
    const tools = object(JSON.parse(readText(join(out, "tools/receipt.json")))), version = /^valgrind-(\d+)\.(\d+)\./u.exec(string(tools.valgrind)); assert(version);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bindings);
    assert.match(text, /pub const VR_IS_PLATFORM_SUPPORTED_BY_VALGRIND: bool = true;/u);
    for (const [name, value] of [["MAJOR", version[1]], ["MINOR", version[2]]]) assert.match(text, new RegExp("pub const VR_VALGRIND_" + name + ": u32 = " + value + ";", "u"));
    const binary = join(directory, `${role}-instruction-bench`);
    copyExecutable(artifact.executable, binary);
    const libraries = callbackLibraries(child.stdout, source, true);
    const callbackBinary = join(directory, role + "-callback-instruction-bench"), callbackArgv = callbackLinkArgv(root, callbackBinary, libraries, true);
    const linked = retainedCommand(directory, role + "-callback-link", callbackArgv, { cwd: source, env: buildEnv, deadlineAtMs }, recordCommand); assert.equal(linked.status, 0);
    receipt.builds[role] = { revision, binary, sha256: sha256(readFileSync(binary)), argv, profile: artifact.profile, features: artifact.features, harnessFeatures, normalArtifacts: evidence, callback: { binary: callbackBinary, sha256: sha256(readFileSync(callbackBinary)), libraries, argv: callbackArgv } };
    save();
    for (const dependency of [...libraries.dependencies, ...libraries.nativeDependencies]) assert.equal(sha256(readFileSync(dependency.path)), dependency.sha256);
    rmSync(target, { recursive: true });
  }
  const criterionLive = join(source, "criterion-instruction-live");
  for (let round = 0; round < 3; round++) for (const role of round % 2 === 0 ? ["base", "head"] as const : ["head", "base"] as const) {
    const build = receipt.builds[role]; assert(build);
    for (const family of ["original", "callback"] as const) {
      verifyValgrindTools(root); verifyInstructionGnuplot(root);
      const expectedIds = family === "original" ? ids : callbackCases().map((row) => row.id);
      const executable = join(source, family === "original" ? "fixed-directive-instruction-bench" : "fixed-directive-callback-instruction-bench");
      copyExecutable(family === "original" ? build.binary : build.callback.binary, executable);
      const label = `${family}-${role}-${round}`, prefix = label + ".callgrind", tracePrefix = label + ".strace";
      assert(!existsSync(criterionLive)); assert(!readdirSync(directory).some((name) => name.startsWith(prefix + ".") || name.startsWith(tracePrefix + ".")));
      const valgrindArgv = ["/usr/bin/valgrind", "--tool=callgrind", "--error-exitcode=97", "--instr-atstart=no", "--cache-sim=no", "--branch-sim=no", `--callgrind-out-file=${join(directory, prefix)}.%p`, executable];
      const argv = ["/usr/bin/strace", "-ff", "-ttt", "-s", "65536", "-e", "trace=process", "-o", join(directory, tracePrefix), ...valgrindArgv];
      let outputs: CapturedOutput[] = [];
      const child = retainedCommand(directory, label, argv, { cwd: source, env: { ...guest, CRITERION_HOME: criterionLive }, deadlineAtMs }, recordCommand, () => {
        const files = readdirSync(directory).filter((name) => name.startsWith(prefix + ".") || name.startsWith(tracePrefix + ".")).sort();
        outputs = captureProcessOutputs(directory, label, [...files.map((name) => ({ source: join(directory, name), name })), { source: criterionLive, name: "criterion" }]);
        save();
      });
      assert.equal(child.status, 0, "all nonzero statuses including strict97 remain HOLD: " + child.stderr.slice(-8000));
      call("validateAllocatorSetup", [child.stderr]);
      const rawIdentities = call("parseIdentities", [child.stderr]); assert(rawIdentities instanceof Map);
      const identities = rawIdentities as Map<unknown, unknown>; assert.deepEqual([...identities.keys()].sort(), [...expectedIds].sort());
      for (const id of expectedIds) { const identity = record(identities.get(id)); assert.equal(identity.fixture, family === "original" ? fixture.get(id) : "synthetic:directive-dispatch"); assert.equal(identity.window, "stage-return"); }
      if (family === "callback") assert(callbackControls(child.stdout).every((row) => row.executions === "1"), "instruction mode must execute each callback once");
      const startup = [...child.stderr.matchAll(/^==([1-9][0-9]*)== Callgrind, a call-graph generating cache profiler\s*$/gmu)];
      assert.equal(startup.length, 1, "one actual primary Callgrind startup is required");
      const primaryPid = Number(startup[0]?.[1]); assert(Number.isSafeInteger(primaryPid) && primaryPid > 0);
      const dumps: ProcessDump[] = [], traces: ProcessTrace[] = [], counts: Record<string, number> = {}, parts = new Set<string>();
      for (const output of outputs) {
        if (output.source === criterionLive) continue;
        assert(output.available && output.kind === "file");
        const file = basename(output.source);
        const text = readText(output.retained);
        if (file.startsWith(tracePrefix + ".")) {
          const suffix = file.slice(tracePrefix.length + 1); assert(/^[1-9][0-9]*$/u.test(suffix)); const pid = Number(suffix); assert(Number.isSafeInteger(pid)); traces.push({ pid, text }); continue;
        }
        assert(file.startsWith(prefix + "."));
        const header = (key: string): string => { const found = [...text.matchAll(new RegExp("^" + key + ":\\s*(.*)$", "gm"))]; assert.equal(found.length, 1, key); const value = found[0]?.[1]; assert(value !== undefined); return value.trim(); };
        assert.equal(header("version"), "1"); assert.equal(header("events"), "Ir"); assert.equal(header("cmd"), executable);
        const pidText = header("pid"), partText = header("part"); assert(/^[1-9][0-9]*$/u.test(pidText) && /^[1-9][0-9]*$/u.test(partText));
        const pid = Number(pidText), part = Number(partText); assert(Number.isSafeInteger(pid) && Number.isSafeInteger(part));
        const suffix = file.slice(prefix.length + 1).split("."); assert(suffix.length === 1 || suffix.length === 2); assert.equal(suffix[0], pidText); if (suffix.length === 2) assert.equal(suffix[1], partText);
        const key = pidText + ":" + partText; assert(!parts.has(key), "duplicate PID/part dump"); parts.add(key);
        const parsed = call("parseCallgrind", [text]);
        if (parsed === null) { dumps.push({ file, pid, namedId: null }); continue; }
        const row = record(parsed), id = string(row.bench_id), instructions = number(row.instructions);
        assert(expectedIds.includes(id)); assert(!(id in counts), "duplicate named dump"); assert(Number.isSafeInteger(instructions) && instructions > (family === "original" ? 1000 : 0));
        counts[id] = instructions; dumps.push({ file, pid, namedId: id });
      }
      const ownership = authenticateDumpOwnership(traces, dumps, valgrindArgv, primaryPid);
      assert.equal(ownership.auxiliary.length, 1, "pinned Criterion::default must make exactly one successful authenticated GNUplot version query");
      assert.deepEqual(Object.keys(counts).sort(), [...expectedIds].sort());
      receipt.processes.push({ family, role, round, argv, counts, ownership, outputs }); save();
      if (existsSync(criterionLive)) rmSync(criterionLive, { recursive: true });
    }
  }
  assert.equal(receipt.processes.length, 12);
  for (const family of ["original", "callback"] as const) for (const id of family === "original" ? ids : callbackCases().map((row) => row.id)) {
    const a = receipt.processes.filter((row) => row.family === family && row.role === "base").map((row) => row.counts[id]);
    const b = receipt.processes.filter((row) => row.family === family && row.role === "head").map((row) => row.counts[id]);
    assert.equal(a.length, 3); assert.equal(b.length, 3); assert.equal(new Set(a).size, 1, "unstable base " + id); assert.equal(new Set(b).size, 1, "unstable head " + id);
    const baseline = a[0], candidate = b[0]; assert(baseline !== undefined && candidate !== undefined);
    assert(candidate <= baseline, `instruction regression ${id}: ${baseline} -> ${candidate}`);
  }

}
