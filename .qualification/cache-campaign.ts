/** Frozen observations of normal CLI cache modes; every invocation is retained. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { corpusInventory } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import {
  encoded,
  parseCampaignPlan,
  sha,
  type CampaignPlan,
  type CaseName,
  type Lane,
  type Mode,
  type Phase,
  type Role,
  type Side,
} from "./cache-campaign-schema.ts";
import { packet, type Packet } from "./cache-campaign-packet.ts";
import {
  binaryIdentity,
  cacheWitness,
  completeInputInventory,
  inputInventory,
  type BinaryIdentity,
  type CacheWitness,
} from "./cache-campaign-cache.ts";
export {
  encoded,
  parseCampaignPlan,
  sha,
  type CampaignPlan,
  type CaseName,
  type Lane,
  type Mode,
  type Role,
} from "./cache-campaign-schema.ts";
import { summarize, type Result } from "./cache-campaign-summary.ts";
import {
  admitCampaignOutput,
  invokeCampaign,
  type Observation,
} from "./cache-campaign-invocation.ts";
import { advisoryAnchors } from "./cache-campaign-advisory.ts";
import {
  RetentionStore,
  retainBinary,
  verifyNormalBinaries,
  type RetainedBinary,
} from "./cache-campaign-retention.ts";
export {
  campaignArguments,
  campaignEnvironment,
  type Observation,
} from "./cache-campaign-invocation.ts";
export { packet, type Packet } from "./cache-campaign-packet.ts";
export {
  cacheWitness,
  completeInputInventory,
  inputInventory,
  stableReceipts,
  type CacheWitness,
} from "./cache-campaign-cache.ts";

function save(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export class Campaign {
  readonly plan: CampaignPlan;
  readonly corpus: string;
  readonly output: string;
  readonly executables: Record<Role, string>;
  readonly identities: Record<Role, BinaryIdentity>;
  readonly backend: string;
  readonly backendIdentity: BinaryIdentity;
  readonly inputHash: string;
  readonly retention: RetentionStore;
  readonly retainedBinaries: RetainedBinary[];
  readonly raw: Observation[] = [];
  baseline: Packet | undefined;

  constructor(
    plan: CampaignPlan,
    base: string,
    head: string,
    backend: string,
    corpus: string,
    output: string,
  ) {
    this.plan = parseCampaignPlan(plan);
    this.corpus = realpathSync(corpus);
    this.output = resolve(output);
    admitCampaignOutput(this.corpus, this.output);
    assert(!existsSync(this.output), "refuse to overwrite campaign evidence");
    mkdirSync(this.output, { recursive: true });
    save(join(this.output, "plan.json"), plan);
    const preregistration = readFileSync(
      new URL("./advisory-matching-preregistration.json", import.meta.url),
    );
    assert.equal(
      sha(preregistration),
      plan.advisoryMatching.preregistrationSha256,
      "advisory preregistration changed",
    );
    writeFileSync(join(this.output, "advisory-matching-preregistration.json"), preregistration);
    const anchors = advisoryAnchors(plan);
    writeFileSync(join(this.output, "original-advisory-invocation.json"), anchors.invocation);
    writeFileSync(join(this.output, "original-advisory-stdout.txt"), anchors.stdout);
    this.retention = new RetentionStore(this.output);
    const retainedBase = retainBinary(this.retention, base, "base");
    const retainedHead = retainBinary(this.retention, head, "head");
    const retainedCorsa = retainBinary(this.retention, backend, "corsa");
    this.retainedBinaries = [retainedBase, retainedHead, retainedCorsa];
    save(join(this.output, "normal-binaries.json"), this.retainedBinaries);
    const identity = (image: RetainedBinary): BinaryIdentity => ({
      path: image.path,
      bytes: image.bytes,
      mtimeNs: image.mtimeNs,
      sha256: image.sha256,
    });
    this.executables = { base: retainedBase.path, head: retainedHead.path };
    this.identities = { base: identity(retainedBase), head: identity(retainedHead) };
    this.backend = realpathSync(backend);
    this.backendIdentity = identity(retainedCorsa);
    assert.equal(this.backendIdentity.sha256, plan.runtime.corsaSha256, "pinned runtime changed");
    const sfcs = inputInventory(this.corpus);
    assert.equal(sfcs.length, plan.corpus.sfcCount, "SFC count changed");
    assert.equal(sha(encoded(sfcs)), plan.corpus.sfcInventorySha256, "SFC inventory changed");
    this.inputHash = sha(encoded(completeInputInventory(this.corpus)));
    assert.equal(
      corpusInventory(this.corpus).sha256,
      plan.corpus.completeOriginalInventorySha256,
      "complete original corpus changed",
    );
    save(join(this.output, "input-inventory.json"), {
      sha256: this.inputHash,
      files: completeInputInventory(this.corpus),
    });
    save(join(this.output, "binary-identities.json"), this.identities);
    save(join(this.output, "runtime-identity.json"), this.backendIdentity);
  }

  invoke(
    lane: Lane,
    mode: Mode | "probe",
    caseName: CaseName,
    side: Side,
    phase: Phase,
    index: number,
    root: string,
    memory = false,
  ): Observation {
    return invokeCampaign(this, lane, mode, caseName, side, phase, index, root, memory);
  }

  receiptSwitchProbe(): void {
    const copy = join(this.output, "same-bytes-copy", "vize");
    mkdirSync(dirname(copy));
    const copied = spawnSync("/bin/cp", ["-p", this.executables.base, copy]);
    assert.equal(copied.error, undefined);
    assert.equal(copied.status, 0, "same-byte copy failed");
    const copyIdentity = binaryIdentity(copy);
    assert.equal(copyIdentity.sha256, this.identities.base.sha256);
    assert.equal(copyIdentity.bytes, this.identities.base.bytes);
    assert.equal(
      copyIdentity.mtimeNs,
      this.identities.base.mtimeNs,
      "relocation probe must preserve exact mtime",
    );
    const root = join(this.output, "cache", "receipt-switch-probe");
    const recorded: string[][] = [],
      original = this.executables.base;
    try {
      for (const [index, role] of this.plan.sameBytesRelocatedProbe.entries()) {
        this.executables.base = role === "base-copy" ? copy : original;
        const row = this.invoke("check-1", "probe", "base-control", 0, "probe", index, root);
        assert(row.after);
        recorded.push(row.after.receipts.map((item) => item.key));
      }
    } finally {
      this.executables.base = original;
    }
    save(join(this.output, "receipt-switch-probe.json"), {
      original: this.identities.base,
      copy: copyIdentity,
      observedKeys: recorded,
    });
    assert.notDeepEqual(
      recorded[0],
      recorded[1],
      "relocated executable must switch the receipt key",
    );
    assert.deepEqual(
      recorded[1],
      recorded[2],
      "same relocated executable must retain its receipt key",
    );
    assert.deepEqual(
      recorded[0],
      recorded[3],
      "return to original executable must restore its receipt key",
    );
  }

  root(
    lane: Lane,
    mode: Mode,
    caseName: CaseName,
    side: Side,
    phase: Phase,
    index: number,
  ): string {
    const path = join(this.output, "cache", lane, mode, caseName, String(side));
    return mode === "fresh" ? join(path, `${phase}-${String(index).padStart(2, "0")}`) : path;
  }

  run(): Result[] {
    this.receiptSwitchProbe();
    const cases: CaseName[] = ["candidate", "base-control", "head-control"];
    for (const lane of this.plan.lanes) {
      for (const mode of this.plan.modes) {
        for (const caseName of cases)
          for (const side of [0, 1] as const) {
            for (let index = 0; index < this.plan.primeRunsPerSide; index++)
              this.invoke(
                lane,
                mode,
                caseName,
                side,
                "prime",
                index,
                this.root(lane, mode, caseName, side, "prime", index),
              );
          }
        for (let index = 0; index < this.plan.pairs; index++) {
          for (const caseName of index % 2 === 0 ? cases : [...cases].reverse()) {
            for (const side of index % 2 === 0 ? ([0, 1] as const) : ([1, 0] as const))
              this.invoke(
                lane,
                mode,
                caseName,
                side,
                "timing",
                index,
                this.root(lane, mode, caseName, side, "timing", index),
              );
          }
        }
        for (let index = 0; index < this.plan.rssPairs; index++)
          for (const caseName of index % 2 === 0 ? cases : [...cases].reverse())
            for (const side of index % 2 === 0 ? ([0, 1] as const) : ([1, 0] as const))
              this.invoke(
                lane,
                mode,
                caseName,
                side,
                "rss",
                index,
                this.root(lane, mode, caseName, side, "rss", index),
                true,
              );
      }
    }
    assert.equal(
      this.inputHash,
      sha(encoded(completeInputInventory(this.corpus))),
      "input corpus changed",
    );
    assert.deepEqual(
      this.identities,
      { base: binaryIdentity(this.executables.base), head: binaryIdentity(this.executables.head) },
      "normal CLI binaries changed",
    );
    assert.deepEqual(
      this.backendIdentity,
      binaryIdentity(this.backend),
      "pinned runtime changed during observations",
    );
    const expected =
      this.plan.lanes.length *
        this.plan.modes.length *
        (cases.length * 2 * (this.plan.primeRunsPerSide + this.plan.pairs) +
          cases.length * 2 * this.plan.rssPairs) +
      this.plan.sameBytesRelocatedProbe.length;
    assert.equal(
      this.raw.filter((row) => row.kind === "primary").length,
      expected,
      "missing campaign observations",
    );
    const authenticationCount = this.plan.lanes.includes("check-1-advisory")
      ? this.plan.modes.length *
        (cases.length * 2 * (this.plan.primeRunsPerSide + this.plan.pairs) +
          cases.length * 2 * this.plan.rssPairs)
      : 0;
    assert.equal(
      this.raw.filter((row) => row.kind === "format-authentication").length,
      authenticationCount,
      "missing format authentication observations",
    );
    save(join(this.output, "raw.json"), this.raw);
    const results = summarize(this.plan, this.raw);
    save(join(this.output, "summary.json"), {
      campaign: this.plan.id,
      originalCandidateRetained: true,
      normalSources: { base: this.plan.baseSource, head: this.plan.headSource },
      cold500msQualified: false,
      automaticPerformanceVerdict: false,
      results,
    });
    return results;
  }
}

function main(): void {
  const [base, head, backend, corpus, output, ...extra] = process.argv.slice(2);
  assert(
    base && head && backend && corpus && output && extra.length === 0,
    "usage: cache-campaign.ts BASE HEAD BACKEND CORPUS OUTPUT",
  );
  const value: unknown = JSON.parse(
    readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8"),
  );
  const campaign = new Campaign(parseCampaignPlan(value), base, head, backend, corpus, output);
  verifyNormalBinaries(
    campaign.output,
    campaign.retainedBinaries,
    campaign.plan.runtime.corsaSha256,
  );
  const results = campaign.run();
  console.log(JSON.stringify(results, null, 2));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
