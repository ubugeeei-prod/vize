/** Independent normal CLI protocol. Draft until hosted preflight and packet review. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { measureInvocation } from "./invocation.ts";
import { verifyHostedProvider } from "./provider.ts";
import { validateProfileReceipt } from "./build-receipt.ts";
import { verifyBuildObserver } from "./build-observer-evidence.ts";
import { readSourceBindings } from "./source-bindings.ts";
import { readSdkSnapshot } from "./sdk-provider.ts";
import { loadTs6 } from "./sdk-resolution.ts";
import { assertIsolatedEvidenceRoot } from "./sdk-isolation.ts";
import type { SdkSnapshot } from "./sdk-provider.ts";
import type { TypeScript } from "./sdk-resolution.ts";
import type { NativeCheckContext } from "./native-source-evidence.ts";
import { runtimeProbes } from "./runtime-probes.ts";
import type { RuntimeProbes } from "./runtime-probes.ts";
import { markCreated } from "../../.github/actions/qualify-normal-observer/budget.ts";
import { OBSERVER_ACTION_SOURCE, observerBudget } from "./observer.ts";
import {
  ROOT,
  binaryIdentity,
  encoded,
  env,
  object,
  packet,
  parseJson,
  parsePlan,
  readJson,
  roles,
  save,
  sha,
  string,
  strings,
} from "./protocol.ts";
import type { Comparison, Lane, Mode, Packet, Plan, Profile, Role } from "./protocol.ts";
export interface Options {
  mode: "preflight" | "run";
  profile: Profile;
  builds: string;
  corsa: string;
  vue: string;
  output: string;
  oracleLock?: string;
}
export type Phase = "prime" | "timing" | "rss";
export interface Row {
  lane: Lane;
  cacheMode: Mode;
  comparison: Comparison;
  case: string;
  label: 0 | 1;
  role: Role;
  phase: Phase;
  index: number;
  elapsedNs: number;
  maxProcessRssBytes?: number;
}
const comparisons: Comparison[] = ["ab", "aa", "hh"];
const labels: (0 | 1)[] = [0, 1];
export const median = (values: number[]): number => {
  assert.ok(values.length);
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
export type Observer = (
  lane: Lane,
  mode: Mode,
  comparison: Comparison,
  id: string,
  label: 0 | 1,
  phase: Phase,
  index: number,
  memory?: boolean,
) => unknown;
export function schedulePreflight(plan: Plan, observe: Observer): void {
  for (const lane of plan.lanes)
    for (const mode of plan.modes)
      for (const id of Object.keys(plan.workloads))
        for (const label of labels)
          for (let index = 0; index < 2; index++)
            observe(lane, mode, "ab", id, label, "prime", index);
}
export function schedule(plan: Plan, observe: Observer): void {
  const workloads = Object.keys(plan.workloads);
  for (const lane of plan.lanes)
    for (const mode of plan.modes) {
      for (const comparison of comparisons)
        for (const id of workloads)
          for (const label of labels)
            for (let index = 0; index < 2; index++)
              observe(lane, mode, comparison, id, label, "prime", index);
      for (let index = 0; index < 16; index++)
        for (const comparison of index % 2 ? [...comparisons].reverse() : comparisons)
          for (const id of index % 2 ? [...workloads].reverse() : workloads)
            for (const label of index % 2 ? [...labels].reverse() : labels)
              observe(lane, mode, comparison, id, label, "timing", index);
      for (const id of workloads)
        for (const label of labels)
          for (let index = 0; index < 3; index++)
            observe(lane, mode, "ab", id, label, "rss", index, true);
    }
}
export class Campaign {
  readonly options: Options;
  readonly plan: Plan;
  readonly planText: string;
  readonly out: string;
  readonly source: Record<Role, string>;
  readonly sdkSnapshots: Record<Role, SdkSnapshot>;
  readonly sdkTs: TypeScript;
  readonly home: string;
  readonly affinity: number[];
  readonly backend: string;
  readonly vue: string;
  readonly binaries: Record<Role, string>;
  readonly identities: Record<Role, ReturnType<typeof binaryIdentity>>;
  readonly lock: Record<string, unknown> | null;
  readonly rows: Row[] = [];
  readonly preflightPackets = new Map<string, Packet>();
  readonly nativeContexts = new Map<string, NativeCheckContext>();
  constructor(options: Options, probes: RuntimeProbes) {
    assert.equal(process.platform, "linux", "hosted Linux protocol required");
    this.options = options;
    this.planText = fs.readFileSync(path.join(ROOT, "plan.json"), "utf8");
    this.plan = parsePlan(this.planText);
    const bindings = readSourceBindings();
    this.source = bindings.sources;
    assert.equal(env("BASE_SHA"), this.source.base);
    assert.equal(env("HEAD_SHA"), this.source.head);
    this.sdkTs = loadTs6(env("TS6_PACKAGE_JSON"), this.plan.typescriptOracle.packageJsonSha256);
    this.home = env("HOME");
    assertIsolatedEvidenceRoot(options.output, env("RUNNER_TEMP"), [
      ROOT,
      ...(process.env.GITHUB_WORKSPACE ? [process.env.GITHUB_WORKSPACE] : []),
    ]);
    this.out = path.resolve(options.output);
    assert.equal(
      this.out,
      observerBudget().roots.preflight,
      "fixed authenticated preflight evidence root",
    );
    assert.ok(!fs.existsSync(this.out), "refuse to overwrite evidence");
    fs.mkdirSync(this.out, { recursive: true });
    markCreated(OBSERVER_ACTION_SOURCE, "preflight");
    const affinityText = probes.affinityText;
    const match = /:\s*([0-9,-]+)$/u.exec(affinityText);
    assert.ok(match);
    this.affinity = match[1]!.split(",").flatMap((part) => {
      const [loText, hiText] = part.split("-");
      const lo = Number(loText),
        hi = Number(hiText ?? loText);
      assert.ok(Number.isSafeInteger(lo) && hi >= lo);
      return Array.from({ length: hi - lo + 1 }, (_, index) => lo + index);
    });
    assert.ok(this.affinity.length);
    this.backend = fs.realpathSync(options.corsa);
    this.vue = fs.realpathSync(options.vue);
    assert.equal(sha(fs.readFileSync(this.backend)), this.plan.runtime.corsaSha256);
    assert.equal(
      sha(fs.readFileSync(path.join(this.vue, "package.json"))),
      this.plan.runtime.vuePackageJsonSha256,
    );
    assert.equal(
      object(readJson(path.join(this.vue, "package.json"))).version,
      this.plan.runtime.vueVersion,
    );
    const build = object(readJson(options.builds));
    verifyBuildObserver(build, options.profile);
    assert.equal(build.profile, options.profile);
    assert.equal(build.draftProtocol, this.plan.id);
    assert.equal(build.buildDriverSha256, sha(fs.readFileSync(path.join(ROOT, "build.ts"))));
    const provider = verifyHostedProvider(
      this.backend,
      this.plan.provider,
      this.plan.runtime.corsaSha256,
      this.plan.runtime.corsaVersion,
      probes.providerVersion,
    );
    assert.equal(
      build.buildEnvironmentDriverSha256,
      sha(fs.readFileSync(path.join(ROOT, "build-environment.ts"))),
    );
    assert.equal(build.sourceBindingsSha256, bindings.sha256);
    assert.equal(
      build.sdkProviderDriverSha256,
      sha(fs.readFileSync(path.join(ROOT, "sdk-provider.ts"))),
    );
    assert.equal(
      build.sourceBindingsDriverSha256,
      sha(fs.readFileSync(path.join(ROOT, "source-bindings.ts"))),
    );
    this.binaries = { base: "", head: "" };
    const snapshots: Partial<Record<Role, SdkSnapshot>> = {};
    for (const role of roles) {
      const receipt = object(object(build.roles)[role]),
        artifact = object(receipt.cargoArtifact),
        profile = object(artifact.profile);
      validateProfileReceipt(receipt, options.profile);
      assert.equal(receipt.sourceSha, this.source[role]);
      assert.equal(receipt.targetStartedEmpty, true);
      assert.equal(artifact.fresh, false);
      assert.equal(receipt.preservedHome, this.home);
      assert.deepEqual(strings(artifact.features).sort(), ["default", "glyph", "maestro"]);
      assert.equal(profile.opt_level, "3");
      assert.equal(profile.debug_assertions, false);
      assert.equal(profile.test, false);
      const sourceRoot = string(receipt.sourceRoot);
      assertIsolatedEvidenceRoot(this.out, env("RUNNER_TEMP"), [sourceRoot]);
      const snapshot = readSdkSnapshot(sourceRoot, this.source[role]);
      assert.deepEqual(snapshot.identity, bindings.sdkProviders[role]);
      assert.deepEqual(snapshot.identity, receipt.sdkProvider);
      snapshots[role] = snapshot;
      if (options.profile === "release")
        assert.equal(
          object(receipt.glibcVerification).verifierSha256,
          sha(
            fs.readFileSync(
              path.join(sourceRoot, "tools/ci/commands/github/verify-glibc-symbols.ts"),
            ),
          ),
        );
      assert.equal(
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: sourceRoot, encoding: "utf8" }).trim(),
        this.source[role],
      );
      assert.equal(
        execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
          cwd: sourceRoot,
          encoding: "utf8",
        }).trim(),
        "",
      );
      for (const pin of this.plan.protocolSourcePins)
        assert.equal(sha(fs.readFileSync(path.join(sourceRoot, pin.path))), pin.sha256);
      const binary = fs.realpathSync(string(receipt.binary));
      assert.equal(sha(fs.readFileSync(binary)), receipt.binarySha256);
      this.binaries[role] = binary;
    }
    assert.ok(snapshots.base && snapshots.head);
    this.sdkSnapshots = { base: snapshots.base, head: snapshots.head };
    save(path.join(this.out, "source-bindings.json"), bindings.raw);
    this.identities = {
      base: binaryIdentity(this.binaries.base),
      head: binaryIdentity(this.binaries.head),
    };
    this.lock = null;
    if (options.mode === "run") {
      assert.ok(
        options.oracleLock,
        "independently reviewed packet lock required before any timing",
      );
      const bytes = fs.readFileSync(options.oracleLock);
      assert.equal(sha(bytes), env("ORACLE_LOCK_SHA256"));
      this.lock = object(parseJson(bytes.toString("utf8")));
      assert.equal(this.lock.schema, 1);
      assert.equal(this.lock.reviewed, true);
      assert.deepEqual(this.lock.sources, this.source);
      assert.equal(this.lock.sourceBindingsSha256, bindings.sha256);
      assert.equal(this.lock.planSha256, sha(this.planText));
      for (const [key, file] of [
        ["buildEnvironmentDriverSha256", "build-environment.ts"],
        ["providerSha256", "provider.ts"],
        ["buildReceiptSha256", "build-receipt.ts"],
        ["sourceBindingsDriverSha256", "source-bindings.ts"],
        ["sdkProviderSha256", "sdk-provider.ts"],
        ["sdkResolutionSha256", "sdk-resolution.ts"],
        ["sdkDependenciesSha256", "sdk-dependencies.ts"],
        ["sdkOracleSha256", "sdk-oracle.ts"],
        ["sdkIsolationSha256", "sdk-isolation.ts"],
        ["cacheEvidenceSha256", "cache-evidence.ts"],
        ["nativeSemanticStateSha256", "native-semantic-state.ts"],
        ["nativeSourceEvidenceSha256", "native-source-evidence.ts"],
      ])
        assert.equal(this.lock[key!], sha(fs.readFileSync(path.join(ROOT, file!))));
      assert.equal(this.lock.runnerSha256, sha(fs.readFileSync(path.join(ROOT, "campaign.ts"))));
      assert.equal(
        this.lock.invocationSha256,
        sha(fs.readFileSync(path.join(ROOT, "invocation.ts"))),
      );
      assert.equal(this.lock.protocolSha256, sha(fs.readFileSync(path.join(ROOT, "protocol.ts"))));
      assert.equal(this.lock.buildDriverSha256, sha(fs.readFileSync(path.join(ROOT, "build.ts"))));
      assert.deepEqual(this.lock.runtime, this.plan.runtime);
      const cases = object(object(this.lock.packets)[options.profile]);
      assert.deepEqual(Object.keys(cases).sort(), Object.keys(this.plan.workloads).sort());
      for (const [id, workload] of Object.entries(this.plan.workloads))
        for (const role of roles) {
          const item = object(object(cases[id])[role]);
          const actual = packet(
            JSON.stringify(item.packet),
            workload.expectedCheckedFiles,
            workload.expectedPrograms,
          );
          assert.equal(sha(encoded(actual)), item.packetSha256);
          assert.equal(item.exitCode, Number(actual.errorCount > 0));
          assert.ok(string(item.authority) && string(item.preflightEvidenceSha256));
          if (id === "reported-strict") assert.equal(actual.errorCount, role === "base" ? 5 : 6);
        }
      save(path.join(this.out, "reviewed-oracle-lock.json"), this.lock);
    }
    save(path.join(this.out, "plan.json"), parseJson(this.planText));
    save(path.join(this.out, "runtime.json"), {
      campaignMode: options.mode,
      backend: binaryIdentity(this.backend),
      provider,
      vue: this.vue,
      affinity: this.affinity,
      preservedHome: this.home,
      sources: this.source,
      builds: build,
      sourceBindingsSha256: bindings.sha256,
      sdkProviders: {
        base: this.sdkSnapshots.base.identity,
        head: this.sdkSnapshots.head.identity,
      },
      normalBinaryIdentities: this.identities,
      nativeEvidenceDrivers: Object.fromEntries(
        ["cache-evidence.ts", "native-semantic-state.ts", "native-source-evidence.ts"].map(
          (file) => [file, sha(fs.readFileSync(path.join(ROOT, file)))],
        ),
      ),
      prepOnlyOrigin: true,
    });
  }
  invoke(
    lane: Lane,
    mode: Mode,
    comparison: Comparison,
    id: string,
    label: 0 | 1,
    phase: Phase,
    index: number,
    memory = false,
  ): Promise<Row> {
    return measureInvocation(this, lane, mode, comparison, id, label, phase, index, memory);
  }
  finishIdentities(): void {
    assert.deepEqual(
      { base: binaryIdentity(this.binaries.base), head: binaryIdentity(this.binaries.head) },
      this.identities,
    );
    assert.equal(env("HOME"), this.home);
  }
  async preflight(): Promise<void> {
    const queued: Parameters<Observer>[] = [];
    schedulePreflight(this.plan, (...args) => queued.push(args));
    assert.equal(queued.length, 144, "complete frozen preflight schedule");
    save(path.join(this.out, "scheduled-invocations.json"), queued);
    for (const args of queued) await this.invoke(...args);
    assert.equal(this.rows.length, queued.length);
    this.finishIdentities();
    save(path.join(this.out, "preflight-status.json"), {
      qualification: false,
      observations: this.rows.length,
      timedSamples: 0,
      reason:
        "source-bound full packets and cache witnesses only; independent review required; no lock created",
    });
  }
  async run(): Promise<void> {
    assert.ok(this.lock);
    const workloads = Object.keys(this.plan.workloads);
    const queued: Parameters<Observer>[] = [];
    schedule(this.plan, (...args) => queued.push(args));
    for (const args of queued) await this.invoke(...args);
    const results: unknown[] = [];
    for (const lane of this.plan.lanes)
      for (const mode of this.plan.modes)
        for (const comparison of comparisons)
          for (const id of workloads) {
            const pairs = Array.from({ length: 16 }, (_, index) => {
              const selected = this.rows.filter(
                (row) =>
                  row.lane === lane &&
                  row.cacheMode === mode &&
                  row.comparison === comparison &&
                  row.case === id &&
                  row.phase === "timing" &&
                  row.index === index,
              );
              assert.equal(selected.length, 2);
              const a = selected.find((row) => row.label === 0)!,
                b = selected.find((row) => row.label === 1)!;
              assert.ok(a && b);
              return {
                index,
                order: selected.map((row) => row.label),
                aNs: a.elapsedNs,
                bNs: b.elapsedNs,
                bOverA: b.elapsedNs / a.elapsedNs,
              };
            });
            results.push({
              lane,
              cacheMode: mode,
              comparison,
              case: id,
              pairedMedianRatio: median(pairs.map((pair) => pair.bOverA)),
              aMedianMs: median(pairs.map((pair) => pair.aNs)) / 1e6,
              bMedianMs: median(pairs.map((pair) => pair.bNs)) / 1e6,
              pairs,
            });
          }
    assert.equal(
      this.rows.length,
      this.plan.lanes.length *
        this.plan.modes.length *
        workloads.length *
        (comparisons.length * 2 * 18 + 6),
    );
    this.finishIdentities();
    save(path.join(this.out, "observations.json"), this.rows);
    save(path.join(this.out, "summary.json"), {
      sources: this.source,
      profile: this.options.profile,
      results,
      observations: this.rows.length,
      automaticPerformanceVerdict: false,
      cold500msQualified: false,
      scope:
        "normal CLI/Corsa; exact complete packets/counts/exits; cold logical and twice-primed logical caches; preserved HOME; no retries; warm/unspecified OS page cache",
    });
  }
}
export async function executeCampaign(options: Options): Promise<void> {
  const campaign = new Campaign(options, await runtimeProbes(options));
  if (options.mode === "preflight") await campaign.preflight();
  else await campaign.run();
}
export async function main(): Promise<void> {
  const parsed = parseArgs({
    allowPositionals: true,
    options: {
      profile: { type: "string" },
      builds: { type: "string" },
      corsa: { type: "string" },
      vue: { type: "string" },
      output: { type: "string" },
      "oracle-lock": { type: "string" },
    },
  });
  const mode = parsed.positionals[0];
  assert.ok(mode === "run" || mode === "preflight");
  const profile = parsed.values.profile;
  assert.ok(profile === "ci-opt" || profile === "release");
  const options: Options = {
    mode,
    profile,
    builds: string(parsed.values.builds),
    corsa: string(parsed.values.corsa),
    vue: string(parsed.values.vue),
    output: string(parsed.values.output),
  };
  if (parsed.values["oracle-lock"]) options.oracleLock = parsed.values["oracle-lock"];
  await executeCampaign(options);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
