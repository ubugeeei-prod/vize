/** Exercise the complete prospective schedule with typed process doubles, never product CLIs. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import {
  Campaign,
  campaignArguments,
  campaignEnvironment,
  sha,
  type CampaignPlan,
  type CaseName,
  type Lane,
  type Mode,
  type Observation,
} from "./cache-campaign.ts";
import type { CacheWitness } from "./cache-campaign-cache.ts";
import type { Phase, Side } from "./cache-campaign-schema.ts";
import { advisorySummaryTemplate } from "./cache-campaign-advisory.ts";
import { frozen, withFixture } from "./cache-campaign-fixtures.ts";
import { validateCampaignContext } from "./cache-campaign-custody.ts";
import { auditRetainedCampaign } from "./cache-campaign-archive.ts";
import { retainWitnessManifest } from "./cache-campaign-retention.ts";
import { expected } from "./cache-campaign-fixtures.ts";
import {
  syntheticGuardianExpected,
  writeSyntheticGuardian,
} from "./cache-campaign-guardian-fixture.ts";
import { object } from "./cache-campaign-schema.ts";
import { verifyGuardianCustody } from "./verify-guardian-custody.ts";

class ScheduleDouble extends Campaign {
  private readonly states = new Map<string, CacheWitness>();
  readonly memoryRequests: boolean[] = [];
  override invoke(
    lane: Lane,
    mode: Mode | "probe",
    caseName: CaseName,
    side: Side,
    phase: Phase,
    index: number,
    root: string,
    memory = false,
  ): Observation {
    const executable = this.executables[this.plan.cases[caseName][side]];
    const key = sha(executable),
      receipt = Buffer.from(JSON.stringify({ key })),
      info = Buffer.from(key);
    const after: CacheWitness = {
      receipts: [
        { path: "canon/program.receipt.tsbuildinfo", ...this.retention.put(receipt), key },
      ],
      buildInfo: [{ path: "canon/program.tsbuildinfo", ...this.retention.put(info) }],
    };
    const before =
      mode === "fresh"
        ? { receipts: [], buildInfo: [] }
        : (this.states.get(root) ?? { receipts: [], buildInfo: [] });
    this.states.set(root, after);
    const rawDir = join(
      this.output,
      "raw",
      `${lane}-${mode}-${caseName}-${phase}-${String(index).padStart(2, "0")}-${side}`,
    );
    const manifest = {
      path: "typed-schedule-double-not-an-actual-witness.json",
      bytes: 0,
      sha256: sha(""),
    };
    const row: Observation = {
      kind: "primary",
      lane,
      mode,
      case: caseName,
      side,
      role: this.plan.cases[caseName][side],
      phase,
      index,
      command: [executable, ...campaignArguments(lane, this.corpus, this.backend)],
      supervisor: [],
      environment: {
        ...campaignEnvironment(lane),
        VIZE_CANON_CACHE_ROOT: join(root, "canon"),
        XDG_CACHE_HOME: join(root, "xdg"),
        TMPDIR: join(root, "tmp"),
        TMP: join(root, "tmp"),
        TEMP: join(root, "tmp"),
      },
      rawDir,
      stdoutFile: join(rawDir, lane === "check-1-advisory" ? "stdout.txt" : "stdout.json"),
      cwdPhysical: this.corpus,
      cacheRoot: root,
      before,
      after,
      cacheWitnessError: null,
      elapsedNs: 1000 + side,
      exitCode: 1,
      signal: null,
      error: null,
      stdoutSha256: sha(""),
      stderrSha256: sha(""),
      beforeManifest: manifest,
      afterManifest: manifest,
    };
    const supervisor = (command: string[], rss: boolean): string[] => {
      const base = [
        "/usr/bin/timeout",
        "--foreground",
        "--signal=TERM",
        "--kill-after=2s",
        `${this.plan.timeoutSeconds}s`,
        ...command,
      ];
      return rss ? ["/usr/bin/time", "-v", "-o", join(rawDir, "gnu-time.txt"), ...base] : base;
    };
    row.supervisor = supervisor(row.command, memory);
    if (memory) row.maxRssBytes = 1024 * (side + 1);
    this.memoryRequests.push(memory);
    if (lane === "check-1-advisory") {
      row.defaultSummary = advisorySummaryTemplate(this.plan.corpus);
      const authenticationRawDir = `${rawDir}-format-authentication`;
      row.authenticationRawDir = authenticationRawDir;
      row.authenticatedPacketSha256 = this.plan.corpus.packetSha256;
      const authentication: Observation = {
        ...row,
        kind: "format-authentication",
        rawDir: authenticationRawDir,
        stdoutFile: join(authenticationRawDir, "stdout.json"),
        authenticationFor: rawDir,
        before: after,
        command: [...row.command, "--format", "json"],
        packetSha256: this.plan.corpus.packetSha256,
      };
      delete authentication.maxRssBytes;
      authentication.supervisor = supervisor(authentication.command, false);
      this.raw.push(row, authentication);
    } else this.raw.push(row);
    return row;
  }
}

test("prospective schedule retains 1372 primary and 456 authentication calls with balanced RSS for all cases", () => {
  withFixture(({ plan, base, head, backend, corpus, root }) => {
    const prospective: CampaignPlan = {
      ...plan,
      lanes: [...frozen.lanes],
      pairs: 24,
      rssPairs: 12,
      timeoutSeconds: 120,
    };
    const campaign = new ScheduleDouble(
      prospective,
      base,
      head,
      backend,
      corpus,
      join(root, "prospective-schedule"),
    );
    const summaries = campaign.run();
    assert.equal(campaign.raw.length, 1828);
    const primary = campaign.raw.filter((row) => row.kind === "primary"),
      authentication = campaign.raw.filter((row) => row.kind === "format-authentication");
    assert.equal(primary.length, 1372);
    assert.equal(authentication.length, 456);
    assert.equal(primary.filter((row) => row.phase === "probe").length, 4);
    assert.equal(primary.filter((row) => row.phase === "prime").length, 72);
    assert.equal(primary.filter((row) => row.phase === "timing").length, 864);
    assert.equal(primary.filter((row) => row.phase === "rss").length, 432);
    assert.equal(summaries.length, 18);
    const relocation: unknown = JSON.parse(
      readFileSync(join(campaign.output, "receipt-switch-probe.json"), "utf8"),
    );
    validateCampaignContext(prospective, campaign.raw, campaign.retainedBinaries, relocation);
    assert(
      summaries.every(
        (row) =>
          row.pairs.length === 24 &&
          row.rssPairs.length === 12 &&
          row.rssBytes[0].length === 12 &&
          row.rssBytes[1].length === 12,
      ),
    );
    assert.equal(campaign.memoryRequests.filter(Boolean).length, 432);
    for (const lane of prospective.lanes)
      for (const mode of prospective.modes)
        for (const phase of ["timing", "rss"] as const) {
          const count = phase === "timing" ? 24 : 12;
          for (let index = 0; index < count; index++) {
            const rows = primary.filter(
              (row) =>
                row.lane === lane &&
                row.mode === mode &&
                row.phase === phase &&
                row.index === index,
            );
            assert.deepEqual(
              rows.map((row) => `${row.case}/${row.side}`),
              index % 2 === 0
                ? [
                    "candidate/0",
                    "candidate/1",
                    "base-control/0",
                    "base-control/1",
                    "head-control/0",
                    "head-control/1",
                  ]
                : [
                    "head-control/1",
                    "head-control/0",
                    "base-control/1",
                    "base-control/0",
                    "candidate/1",
                    "candidate/0",
                  ],
            );
            for (const caseName of ["base-control", "head-control"] as const) {
              const same = rows.filter((row) => row.case === caseName);
              assert.equal(same[0]!.command[0], same[1]!.command[0]);
            }
          }
        }
    assert.equal(
      new Set(primary.filter((row) => row.mode === "primed").map((row) => row.cacheRoot)).size,
      18,
    );
    for (const row of primary.filter(
      (row) => row.mode === "primed" && (row.phase !== "prime" || row.index > 0),
    ))
      assert.deepEqual(row.before, row.after);
  });
});

test("independent archive audit replays a complete typed packet then refuses missing manifests and altered roles", () => {
  withFixture(({ plan, corpus, root }) => {
    // These are synthetic ELF-shaped data fixtures. The process double never executes them.
    const images = (["base", "head", "corsa"] as const).map((label, index) => {
      const bytes = Buffer.alloc(80);
      bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
      bytes.writeUInt16LE(2, 16);
      bytes.writeUInt16LE(62, 18);
      bytes.writeUInt32LE(1, 20);
      bytes.writeUInt16LE(64, 52);
      bytes[79] = index;
      const path = join(root, `synthetic-${label}`);
      writeFileSync(path, bytes);
      return { path, sha256: sha(bytes) };
    });
    const prospective: CampaignPlan = {
      ...plan,
      lanes: [...frozen.lanes],
      pairs: 24,
      rssPairs: 12,
      timeoutSeconds: 120,
      runtime: { ...plan.runtime, corsaSha256: images[2]!.sha256 },
    };
    const campaign = new ScheduleDouble(
      prospective,
      images[0]!.path,
      images[1]!.path,
      images[2]!.path,
      corpus,
      join(root, "retained-typed-packet"),
    );
    campaign.run();
    for (const [index, row] of campaign.raw.entries()) {
      mkdirSync(row.rawDir, { recursive: true });
      assert(row.after);
      row.beforeManifest = retainWitnessManifest(
        campaign.retention,
        row.rawDir,
        "before",
        row.cacheRoot,
        row.before,
      );
      row.afterManifest = retainWitnessManifest(
        campaign.retention,
        row.rawDir,
        "after",
        row.cacheRoot,
        row.after,
      );
      const json = row.kind === "format-authentication" || row.lane !== "check-1-advisory";
      let summary = advisorySummaryTemplate(prospective.corpus);
      for (const name of ["total", "collect", "imports", "gen", "corsa"])
        summary = summary.replace(`<${name}>`, "1.00ms");
      const stdout = Buffer.from(json ? `${JSON.stringify(expected)}\n` : summary);
      writeFileSync(row.stdoutFile, stdout);
      writeFileSync(join(row.rawDir, "stderr.txt"), "");
      row.stdoutSha256 = sha(stdout);
      if (row.kind === "primary" && row.phase === "rss")
        writeFileSync(
          join(row.rawDir, "gnu-time.txt"),
          `Maximum resident set size (kbytes): ${row.maxRssBytes! / 1024}\n`,
        );
      writeSyntheticGuardian(row, index);
    }
    const raw = join(campaign.output, "raw.json");
    writeFileSync(raw, JSON.stringify(campaign.raw));
    const positive = auditRetainedCampaign(campaign.output, prospective);
    assert.equal(positive.status, "PASS", positive.errors.join("\n"));
    assert.equal(positive.rawCalls, 1828);
    assert.equal(positive.manifests, 3656);
    assert.equal("gate" in positive, false);
    const guardian = campaign.raw[4]!.guardianLauncherPath!,
      guardianBytes = readFileSync(guardian);
    const alteredLauncher: unknown = JSON.parse(guardianBytes.toString("utf8"));
    object(alteredLauncher, "typed launcher");
    alteredLauncher.status = 1;
    writeFileSync(guardian, JSON.stringify(alteredLauncher));
    const guardianRefusal = auditRetainedCampaign(campaign.output, prospective);
    assert.equal(guardianRefusal.status, "HOLD");
    assert(
      guardianRefusal.errors.some((message) =>
        message.includes("guardian launcher outcome differs"),
      ),
    );
    writeFileSync(guardian, guardianBytes);
    const changed = structuredClone(campaign.raw);
    changed[4]!.role = "head";
    writeFileSync(raw, JSON.stringify(changed));
    const wrongRole = auditRetainedCampaign(campaign.output, prospective);
    assert.equal(wrongRole.status, "HOLD");
    assert(wrongRole.errors.some((message) => message.includes("role differs")));
    writeFileSync(raw, JSON.stringify(campaign.raw));
    rmSync(join(campaign.output, campaign.raw[4]!.afterManifest!.path));
    const missing = auditRetainedCampaign(campaign.output, prospective);
    assert.equal(missing.status, "HOLD");
    assert(missing.errors.some((message) => message.includes("ENOENT")));
  });
});

test("independent guardian custody refuses clock launcher residual environment elapsed and missing-proof mutants", () => {
  withFixture(({ plan, base, head, backend, corpus, root }) => {
    const campaign = new ScheduleDouble(
      { ...plan, timeoutSeconds: 120 },
      base,
      head,
      backend,
      corpus,
      join(root, "guardian-mutants"),
    );
    const row = campaign.invoke(
      "check-1",
      "fresh",
      "candidate",
      0,
      "prime",
      0,
      join(root, "mock-cache"),
    );
    mkdirSync(row.rawDir, { recursive: true });
    const stdout = Buffer.from(`${JSON.stringify(expected)}\n`);
    writeFileSync(row.stdoutFile, stdout);
    writeFileSync(join(row.rawDir, "stderr.txt"), "");
    row.stdoutSha256 = sha(stdout);
    writeSyntheticGuardian(row, 0);
    const wanted = syntheticGuardianExpected(row),
      check = () => verifyGuardianCustody(campaign.output, wanted);
    check();
    const mutate = (
      file: string,
      edit: (value: Record<string, unknown>) => void,
      message: RegExp,
    ): void => {
      const path = join(row.rawDir, file),
        original = readFileSync(path);
      const value: unknown = JSON.parse(original.toString("utf8"));
      object(value, "typed proof mutant");
      edit(value);
      writeFileSync(path, JSON.stringify(value));
      try {
        assert.throws(check, message, file);
      } finally {
        writeFileSync(path, original);
      }
    };
    mutate(
      "guardian-group-result.json",
      (value) => {
        object(value.clock, "clock");
        value.clock.onSpawnHookInsideInterval = false;
      },
      /group\/clock\/outcome differs/u,
    );
    mutate(
      "guardian-launcher.json",
      (value) => {
        value.status = 1;
      },
      /guardian launcher outcome differs/u,
    );
    mutate(
      "guardian-group-result.json",
      (value) => {
        object(value.finalization, "finalization");
        value.finalization.residualAtClose = true;
      },
      /group\/clock\/outcome differs/u,
    );
    mutate(
      "native-outcome.json",
      (value) => {
        object(value.environment, "environment");
        value.environment.GOMAXPROCS = "8";
      },
      /native direct outcome differs/u,
    );
    assert.throws(
      () =>
        verifyGuardianCustody(campaign.output, { ...wanted, elapsedNs: row.elapsedNs + 100000 }),
      /group\/clock\/outcome differs/u,
    );
    rmSync(join(row.rawDir, "payload-spawn.json"));
    assert.throws(check, /ENOENT/u);
  });
});

test("independent custody refuses wrong roles order commands thread settings and reused fresh or primed scopes", () => {
  withFixture(({ plan, base, head, backend, corpus, root }) => {
    const prospective: CampaignPlan = {
      ...plan,
      lanes: [...frozen.lanes],
      pairs: 24,
      rssPairs: 12,
      timeoutSeconds: 120,
    };
    const campaign = new ScheduleDouble(
      prospective,
      base,
      head,
      backend,
      corpus,
      join(root, "custody-controls"),
    );
    campaign.run();
    const relocation: unknown = JSON.parse(
      readFileSync(join(campaign.output, "receipt-switch-probe.json"), "utf8"),
    );
    const check = (rows: Observation[]): void =>
      validateCampaignContext(prospective, rows, campaign.retainedBinaries, relocation);
    const role = structuredClone(campaign.raw);
    role[4]!.role = "head";
    assert.throws(() => check(role), /role differs/u);
    const order = structuredClone(campaign.raw);
    [order[4], order[5]] = [order[5]!, order[4]!];
    assert.throws(() => check(order), /schedule\/order differs/u);
    const command = structuredClone(campaign.raw);
    command[4]!.command[0] = head;
    assert.throws(() => check(command), /binary binding differs/u);
    const thread = structuredClone(campaign.raw);
    thread[4]!.environment.GOMAXPROCS = "8";
    assert.throws(() => check(thread), /environment differs/u);
    const fresh = structuredClone(campaign.raw);
    fresh[5]!.cacheRoot = fresh[4]!.cacheRoot;
    fresh[5]!.environment = { ...fresh[4]!.environment };
    assert.throws(() => check(fresh), /fresh cache scope reused/u);
    const primed = structuredClone(campaign.raw),
      sideZero = primed.find(
        (row) =>
          row.kind === "primary" &&
          row.mode === "primed" &&
          row.case === "candidate" &&
          row.side === 0,
      )!,
      sideOne = primed.find(
        (row) =>
          row.kind === "primary" &&
          row.mode === "primed" &&
          row.case === "candidate" &&
          row.side === 1,
      )!;
    sideOne.cacheRoot = sideZero.cacheRoot;
    sideOne.environment = { ...sideZero.environment };
    assert.throws(() => check(primed), /primed ownership differs/u);
    const rewritten = structuredClone(campaign.raw);
    const warm = rewritten.find(
      (row) => row.kind === "primary" && row.mode === "primed" && row.phase === "timing",
    )!;
    warm.before = structuredClone(warm.before);
    warm.after = structuredClone(warm.after!);
    warm.before.receipts[0]!.key = "changed-between-priming-and-timing";
    warm.after.receipts[0]!.key = "changed-between-priming-and-timing";
    assert.throws(() => check(rewritten), /primed receipt changed/u);
    const rss = structuredClone(campaign.raw);
    const memory = rss.find((row) => row.kind === "primary" && row.phase === "rss")!;
    memory.supervisor = memory.command;
    assert.throws(() => check(rss), /RSS process scope differs/u);
  });
});
