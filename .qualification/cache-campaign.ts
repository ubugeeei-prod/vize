/** Frozen observations of normal CLI cache modes; every invocation is retained. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  corpusInventory,
  parseGnuTime,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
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
  stableReceipts,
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

export interface Observation {
  lane: Lane;
  mode: Mode | "probe";
  case: CaseName;
  side: Side;
  role: Role;
  phase: Phase;
  index: number;
  command: string[];
  supervisor: string[];
  environment: NodeJS.ProcessEnv;
  cacheRoot: string;
  before: CacheWitness;
  after: CacheWitness | null;
  cacheWitnessError: string | null;
  elapsedNs: number;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  stdoutSha256: string;
  stderrSha256: string;
  maxRssBytes?: number;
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
    assert(!existsSync(this.output), "refuse to overwrite campaign evidence");
    mkdirSync(this.output, { recursive: true });
    save(join(this.output, "plan.json"), plan);
    this.executables = { base: realpathSync(base), head: realpathSync(head) };
    this.identities = { base: binaryIdentity(base), head: binaryIdentity(head) };
    this.backend = realpathSync(backend);
    this.backendIdentity = binaryIdentity(this.backend);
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
    root = resolve(root);
    const owned = relative(join(this.output, "cache"), root);
    assert(
      owned.length > 0 && owned !== ".." && !owned.startsWith(`..${sep}`) && !isAbsolute(owned),
      "cache must be campaign-owned",
    );
    const fresh = mode === "fresh";
    if (fresh) assert(!existsSync(root), "fresh root was already present");
    mkdirSync(root, { recursive: true });
    if (fresh) assert.deepEqual(readdirSync(root), [], "fresh cache is not empty");
    const before = cacheWitness(root);
    const env: NodeJS.ProcessEnv = {
      NO_COLOR: "1",
      LC_ALL: "C",
      LANG: "C",
      GOMAXPROCS: lane === "check-max" ? "8" : "1",
    };
    for (const key of ["PATH", "HOME"])
      if (process.env[key] !== undefined) env[key] = process.env[key];
    assert.equal(env.HOME, process.env.HOME, "HOME must be preserved");
    if (lane === "check-1") env.RAYON_NUM_THREADS = "1";
    for (const [name, child] of [
      ["VIZE_CANON_CACHE_ROOT", "canon"],
      ["XDG_CACHE_HOME", "xdg"],
      ["TMPDIR", "tmp"],
    ]) {
      const target = join(root, child!);
      mkdirSync(target, { recursive: true });
      env[name!] = target;
    }
    const role = this.plan.cases[caseName][side],
      executable = this.executables[role];
    const args = [
      executable,
      "check",
      ".",
      "--quiet",
      "--format",
      "json",
      "--no-config",
      "--tsconfig",
      join(this.corpus, "tsconfig.json"),
      "--corsa-path",
      this.backend,
    ];
    if (lane === "check-1") args.push("--servers", "1");
    const label = `${lane}-${mode}-${caseName}-${phase}-${String(index).padStart(2, "0")}-${side}`;
    const raw = join(this.output, "raw", label);
    mkdirSync(dirname(raw), { recursive: true });
    mkdirSync(raw);
    const supervisor =
      process.platform === "linux" && existsSync("/usr/bin/timeout")
        ? [
            "/usr/bin/timeout",
            "--signal=TERM",
            "--kill-after=2s",
            `${this.plan.timeoutSeconds}s`,
            ...args,
          ]
        : [...args];
    if (memory) {
      assert(
        process.platform === "linux" && existsSync("/usr/bin/time"),
        "GNU time required for separate RSS observations",
      );
      supervisor.unshift("/usr/bin/time", "-v", "-o", join(raw, "gnu-time.txt"));
    }
    const started = process.hrtime.bigint();
    const completed = spawnSync(supervisor[0]!, supervisor.slice(1), {
      cwd: this.corpus,
      env,
      maxBuffer: 32 * 1024 * 1024,
      timeout: (this.plan.timeoutSeconds + 10) * 1000,
      killSignal: "SIGKILL",
    });
    const elapsedNs = Number(process.hrtime.bigint() - started);
    const stdout = completed.stdout ?? Buffer.alloc(0),
      stderr = completed.stderr ?? Buffer.alloc(0);
    writeFileSync(join(raw, "stdout.json"), stdout);
    writeFileSync(join(raw, "stderr.txt"), stderr);
    let after: CacheWitness | null = null,
      cacheWitnessError: string | null = null;
    try {
      after = cacheWitness(root);
    } catch (error: unknown) {
      cacheWitnessError = error instanceof Error ? error.message : String(error);
    }
    const row: Observation = {
      lane,
      mode,
      case: caseName,
      side,
      role,
      phase,
      index,
      command: args,
      supervisor,
      environment: env,
      cacheRoot: root,
      before,
      after,
      cacheWitnessError,
      elapsedNs,
      exitCode: completed.status,
      signal: completed.signal,
      error: completed.error?.message ?? null,
      stdoutSha256: sha(stdout),
      stderrSha256: sha(stderr),
    };
    this.raw.push(row);
    save(join(raw, "invocation.json"), row);
    save(join(this.output, "raw.json"), this.raw);
    assert.equal(row.error, null, "CLI process failure; raw evidence retained");
    assert.equal(row.signal, null, "CLI process signaled; raw evidence retained");
    assert.equal(stderr.length, 0, "unexpected stderr; raw evidence retained");
    assert(after, cacheWitnessError ?? "cache witness missing; raw evidence retained");
    const actual = packet(stdout);
    assert.equal(
      completed.status,
      actual.errorCount ? 1 : 0,
      "CLI exit status differs from packet",
    );
    assert.equal(actual.fileCount, this.plan.corpus.fileCount, "frozen file count changed");
    assert.equal(actual.errorCount, this.plan.corpus.errorCount, "frozen error count changed");
    assert.equal(
      actual.warningCount,
      this.plan.corpus.warningCount,
      "frozen warning count changed",
    );
    assert.equal(
      sha(encoded(actual)),
      this.plan.corpus.packetSha256,
      "full packet differs from frozen original",
    );
    if (this.baseline === undefined) {
      this.baseline = actual;
      save(join(this.output, "full-packet.json"), actual);
    } else assert.deepEqual(actual, this.baseline, "complete diagnostic packet changed");
    assert(
      after.receipts.length > 0 && after.buildInfo.length > 0,
      "actual CLI build info evidence missing",
    );
    if (
      mode === "primed" &&
      (phase === "timing" || phase === "rss" || (phase === "prime" && index > 0))
    )
      stableReceipts(before, after);
    if (memory) {
      const text = readFileSync(join(raw, "gnu-time.txt"), "utf8");
      assert.equal(
        text.split("Maximum resident set size (kbytes):").length,
        2,
        "ambiguous RSS evidence",
      );
      const rss = parseGnuTime(text);
      assert(rss !== null && rss > 0, "RSS observation missing");
      row.maxRssBytes = rss;
      save(join(raw, "invocation.json"), row);
      save(join(this.output, "raw.json"), this.raw);
    }
    if (fresh) rmSync(root, { recursive: true });
    return row;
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
        for (const side of [0, 1] as const)
          for (let index = 0; index < this.plan.rssRunsPerSide; index++)
            this.invoke(
              lane,
              mode,
              "candidate",
              side,
              "rss",
              index,
              this.root(lane, mode, "candidate", side, "rss", index),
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
          2 * this.plan.rssRunsPerSide) +
      this.plan.sameBytesRelocatedProbe.length;
    assert.equal(this.raw.length, expected, "missing campaign observations");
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
  const results = new Campaign(parseCampaignPlan(value), base, head, backend, corpus, output).run();
  console.log(JSON.stringify(results, null, 2));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
