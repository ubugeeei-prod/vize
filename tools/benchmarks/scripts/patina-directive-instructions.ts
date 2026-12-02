/** Exact original stage windows under the existing Callgrind client protocol. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  cargoArtifacts, copyExecutable, executableArtifact,
  readText, sha256, writeJson,
} from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";

type Role = "base" | "head";
type UnknownFunction = (...args: unknown[]) => unknown;
interface InstructionBuild { revision: string; binary: string; sha256: string; argv: string[]; profile: JsonObject; features: string[]; harnessFeatures: string[] }
interface InstructionProcess { role: Role; round: number; argv: string[]; counts: Record<string, number> }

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
  assert(!process.env.CARGO_ENCODED_RUSTFLAGS, "encoded flags would override the fixed instruction target CPU");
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
  receipt.valgrind = checked(["valgrind", "--version"]).trim();
  save();
  const target = join(temporary, "patina-directive-instruction-target");
  assertFreshTarget(target);
  const frozenBench = "crates/vize_patina/benches/davinci_markup.rs";
  const headBench = readFileSync(join(root, "head", frozenBench));
  assert(readFileSync(join(root, "base", frozenBench)).equals(headBench), "original benchmark source changed");
  for (const role of ["base", "head"] as const) {
    const revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, role) }).trim();
    checkoutClean(source, revision);
    const argv = ["cargo", "bench", "--locked", "-p", "vize_patina", "--bench", "davinci_markup", "--features", "davinci_harness/instruction-counts", "--no-run", "--message-format=json-render-diagnostics"];
    const child = retainedCommand(directory, `${role}-build`, argv, { cwd: source, env: { ...buildEnv, CARGO_TARGET_DIR: target }, deadlineAtMs }, recordCommand);
    writeFileSync(join(directory, `${role}-build.stdout.jsonl`), child.stdout);
    writeFileSync(join(directory, `${role}-build.stderr.txt`), child.stderr);
    assert.equal(child.status, 0, child.stderr.slice(-8000));
    const artifacts = cargoArtifacts(child.stdout);
    const artifact = executableArtifact(artifacts, "davinci_markup");
    const harness = artifacts.filter((item) => item.target.name === "davinci_harness");
    assert.equal(harness.length, 1);
    const harnessArtifact = harness[0]; assert(harnessArtifact);
    assert(harnessArtifact.features.includes("instruction-counts"), "client requests must be compiled in");
    assert.equal(artifact.profile.test, false); assert.equal(artifact.profile.opt_level, "3");
    const binary = join(directory, `${role}-instruction-bench`);
    copyExecutable(artifact.executable, binary);
    receipt.builds[role] = { revision, binary, sha256: sha256(readFileSync(binary)), argv, profile: artifact.profile, features: artifact.features, harnessFeatures: harnessArtifact.features };
    save();
    rmSync(target, { recursive: true });
  }
  for (let round = 0; round < 3; round++) {
    for (const role of round % 2 === 0 ? ["base", "head"] as const : ["head", "base"] as const) {
      const build = receipt.builds[role]; assert(build);
      const executable = join(source, "fixed-directive-instruction-bench");
      copyExecutable(build.binary, executable);
      const prefix = `${role}-${round}.callgrind`;
      const argv = ["valgrind", "--tool=callgrind", "--error-exitcode=97", "--instr-atstart=no", "--cache-sim=no", "--branch-sim=no", `--callgrind-out-file=${join(directory, prefix)}.%p`, executable];
      const child = retainedCommand(directory, `${role}-${round}`, argv, { cwd: source, env: guest, deadlineAtMs }, recordCommand);
      writeFileSync(join(directory, `${role}-${round}.stdout.txt`), child.stdout);
      writeFileSync(join(directory, `${role}-${round}.stderr.txt`), child.stderr);
      assert.equal(child.status, 0, child.stderr.slice(-8000));
      call("validateAllocatorSetup", [child.stderr]);
      const rawIdentities = call("parseIdentities", [child.stderr]);
      assert(rawIdentities instanceof Map);
      const identities = rawIdentities as Map<unknown, unknown>;
      assert.deepEqual([...identities.keys()].sort(), [...ids].sort());
      for (const id of ids) {
        const identity = record(identities.get(id));
        assert.equal(identity.fixture, fixture.get(id)); assert.equal(identity.window, "stage-return");
      }
      const counts: Record<string, number> = {};
      let terminationDumps = 0;
      for (const file of readdirSync(directory).filter((name) => name.startsWith(prefix + "."))) {
        const parsed: unknown = call("parseCallgrind", [readText(join(directory, file))]);
        if (parsed === null) { terminationDumps++; continue; }
        const row = record(parsed), id = string(row.bench_id), instructions = number(row.instructions);
        assert(ids.includes(id), `unregistered window ${id}`);
        assert(!(id in counts), `duplicate named dump ${id}`);
        assert(Number.isSafeInteger(instructions) && instructions > 1000, "implausible markup instruction count");
        counts[id] = instructions;
      }
      assert.equal(terminationDumps, 1, "exactly one zero-instruction termination dump is required");
      assert.deepEqual(Object.keys(counts).sort(), [...ids].sort());
      receipt.processes.push({ role, round, argv, counts }); save();
    }
  }
  for (const id of ids) {
    const a = receipt.processes.filter((item) => item.role === "base").map((item) => item.counts[id]);
    const b = receipt.processes.filter((item) => item.role === "head").map((item) => item.counts[id]);
    assert.equal(a.length, 3); assert.equal(b.length, 3);
    assert.equal(new Set(a).size, 1, `base instruction counts are unstable for ${id}`);
    assert.equal(new Set(b).size, 1, `head instruction counts are unstable for ${id}`);
    const baseline = a[0], candidate = b[0]; assert(baseline !== undefined && candidate !== undefined);
    assert(candidate <= baseline, `instruction regression for ${id}: ${baseline} -> ${candidate}`);
  }
}
