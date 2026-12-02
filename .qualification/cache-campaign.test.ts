import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { corpusInventory } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { summarize } from "./cache-campaign-summary.ts";
import {
  Campaign,
  cacheWitness,
  encoded,
  inputInventory,
  packet,
  parseCampaignPlan,
  sha,
  stableReceipts,
  type CacheWitness,
  type CampaignPlan,
  type CaseName,
  type Packet,
} from "./cache-campaign.ts";

const frozen = parseCampaignPlan(
  JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
);
const expected: Packet = {
  files: [
    {
      file: "A.vue",
      diagnostics: ["error:1:1 [TS2322] duplicate", "error:1:1 [TS2322] duplicate"],
    },
    { file: "main.ts", diagnostics: ["warning:2:1 control"] },
  ],
  programs: [
    {
      root: ".",
      tsconfig: "tsconfig.json",
      compilerOptions: { strict: true, paths: { vue: ["/frozen/runtime"] } },
      files: ["A.vue", "main.ts"],
    },
  ],
  fileCount: 2,
  errorCount: 2,
  warningCount: 1,
};

interface Fixture {
  root: string;
  corpus: string;
  base: string;
  head: string;
  backend: string;
  plan: CampaignPlan;
  campaign: Campaign;
}

function withFixture(
  run: (fixture: Fixture) => void,
  behavior: "normal" | "stderr" | "wrong-packet" | "invalid-receipt" = "normal",
): void {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cache-driver-control-")));
  try {
    const corpus = join(root, "input");
    mkdirSync(corpus);
    writeFileSync(join(corpus, "A.vue"), "<template><p /></template>\n");
    writeFileSync(join(corpus, "main.ts"), "export {};\n");
    writeFileSync(join(corpus, "tsconfig.json"), "{}\n");
    const backend = join(root, "pinned-runtime-control");
    writeFileSync(backend, "runtime binding control");
    const emitted = structuredClone(expected);
    if (behavior === "wrong-packet")
      emitted.files[0]!.diagnostics[0] = "error:1:1 [TS2322] changed without changing counts";
    // A tiny executable is test data. The driver and every assertion are strict TypeScript.
    const executable = `#!${process.execPath}
const {createHash}=require('node:crypto');
const {readFileSync,realpathSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');
const key=createHash('sha256').update(realpathSync(process.argv[1])).digest('hex');
const root=process.env.VIZE_CANON_CACHE_ROOT;
writeFileSync(join(root,'program.tsbuildinfo'),key);
writeFileSync(join(root,'program.receipt.tsbuildinfo'),${behavior === "invalid-receipt" ? "'invalid receipt JSON'" : "JSON.stringify({key})"});
${behavior === "stderr" ? "process.stderr.write('unexpected stderr\\n');" : ""}
console.log(JSON.stringify(${JSON.stringify(emitted)}));
process.exitCode=1;
`;
    const base = join(root, "normal-cli-base"),
      head = join(root, "normal-cli-head");
    writeFileSync(base, executable);
    writeFileSync(head, executable);
    chmodSync(base, 0o755);
    chmodSync(head, 0o755);
    const plan: CampaignPlan = {
      ...structuredClone(frozen),
      id: "unit-only-control",
      runtime: { ...frozen.runtime, corsaSha256: sha(readFileSync(backend)) },
      corpus: {
        ...frozen.corpus,
        sfcCount: 1,
        sfcInventorySha256: sha(encoded(inputInventory(corpus))),
        packetSha256: sha(encoded(expected)),
        completeOriginalInventorySha256: corpusInventory(corpus).sha256,
        fileCount: 2,
        errorCount: 2,
        warningCount: 1,
      },
      pairs: 2,
      rssRunsPerSide: 0,
      timeoutSeconds: 5,
    };
    run({
      root,
      corpus,
      base,
      head,
      backend,
      plan,
      campaign: new Campaign(plan, base, head, backend, corpus, join(root, "output")),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("sorted-key encoding matches the frozen full original packet", () => {
  const original = readFileSync(new URL("./original-full-packet.json", import.meta.url));
  const parsed = packet(original);
  assert.equal(sha(encoded(parsed)), frozen.corpus.packetSha256);
  assert.equal(parsed.fileCount, frozen.corpus.fileCount);
  assert.equal(parsed.errorCount, frozen.corpus.errorCount);
  assert.equal(parsed.warningCount, frozen.corpus.warningCount);
  assert.equal(parsed.programs[0]!.files.length, parsed.fileCount);
  assert.deepEqual(
    JSON.parse(encoded({ z: "日本語", a: [2, { y: true, b: null }] }).toString("utf8")) as unknown,
    { a: [2, { b: null, y: true }], z: "日本語" },
  );
  assert.throws(() => encoded({ invalid: Number.POSITIVE_INFINITY }), /finite JSON/u);
});

test("the full packet preserves duplicate diagnostics and all program options", () => {
  assert.deepEqual(packet(JSON.stringify(expected)), expected);
  const reordered = structuredClone(expected);
  reordered.files.reverse();
  reordered.programs[0]!.files.reverse();
  assert.deepEqual(packet(JSON.stringify(reordered)), expected);
  const changed = structuredClone(expected);
  changed.programs[0]!.compilerOptions.strict = false;
  assert.notEqual(sha(encoded(packet(JSON.stringify(changed)))), sha(encoded(expected)));
  const dropped = structuredClone(expected);
  dropped.files[0]!.diagnostics.pop();
  dropped.errorCount--;
  assert.notEqual(sha(encoded(packet(JSON.stringify(dropped)))), sha(encoded(expected)));
});

test("packet validation rejects missing coverage, duplicate files, wrong counts, and unknown metadata", () => {
  const invalid: unknown[] = [
    { ...expected, extra: true },
    { ...expected, errorCount: 1 },
    { ...expected, warningCount: 0 },
    { ...expected, fileCount: 1 },
    { ...expected, files: [{ ...expected.files[0], extra: true }, expected.files[1]] },
    { ...expected, files: [expected.files[0], expected.files[0]], errorCount: 4, warningCount: 0 },
    {
      ...expected,
      files: [{ file: "A.vue", diagnostics: ["note:unsupported"] }, expected.files[1]],
      errorCount: 0,
    },
    { ...expected, programs: [] },
    { ...expected, programs: [{ ...expected.programs[0], files: ["A.vue"] }] },
    { ...expected, programs: [{ ...expected.programs[0], files: ["A.vue", "A.vue"] }] },
    { ...expected, programs: [{ ...expected.programs[0], root: "elsewhere" }] },
    { ...expected, programs: [{ ...expected.programs[0], compilerOptions: [] }] },
    { ...expected, programs: [{ ...expected.programs[0], extra: true }] },
  ];
  for (const value of invalid) assert.throws(() => packet(JSON.stringify(value)));
});

test("the plan parser rejects missing controls and unbalanced or unpinned settings", () => {
  assert.deepEqual(parseCampaignPlan(frozen), frozen);
  for (const value of [
    { ...frozen, extra: true },
    { ...frozen, pairs: 15 },
    { ...frozen, primeRunsPerSide: 1 },
    { ...frozen, headSource: "main" },
    { ...frozen, runtime: { ...frozen.runtime, corsaSha256: "unpinned" } },
    { ...frozen, originalObservation: { ...frozen.originalObservation, retainCandidate: false } },
    { ...frozen, cases: { ...frozen.cases, "base-control": ["base", "head"] } },
    {
      ...frozen,
      threadEnvironment: {
        ...frozen.threadEnvironment,
        "check-max": { RAYON_NUM_THREADS: "8", GOMAXPROCS: "8", servers: "default" },
      },
    },
  ])
    assert.throws(() => parseCampaignPlan(value));
});

test("warm witnesses refuse missing receipts and rewritten or dropped build info", () => {
  const stable: CacheWitness = {
    receipts: [
      { path: "canon/program.receipt.tsbuildinfo", bytes: 8, sha256: "same", key: "original" },
    ],
    buildInfo: [{ path: "canon/program.tsbuildinfo", bytes: 8, sha256: "same" }],
  };
  stableReceipts(stable, stable);
  assert.throws(() => stableReceipts({ receipts: [], buildInfo: [] }, stable), /warm receipt/u);
  assert.throws(() => stableReceipts(stable, { ...stable, buildInfo: [] }), /warm build info/u);
  const changedBuild = structuredClone(stable);
  changedBuild.buildInfo[0]!.sha256 = "changed";
  assert.throws(() => stableReceipts(stable, changedBuild), /primed build info changed/u);
  const changedKey = structuredClone(stable);
  changedKey.receipts[0]!.key = "changed";
  assert.throws(() => stableReceipts(stable, changedKey), /primed receipt changed/u);
});

test("full 16-pair campaign balances lanes/cases/sides and keeps separate fresh/primed roots", () => {
  withFixture(({ campaign, plan, root, base, head, backend, corpus }) => {
    const fullPlan: CampaignPlan = { ...plan, pairs: 16 };
    const full = new Campaign(fullPlan, base, head, backend, corpus, join(root, "full-output"));
    const priorRayon = process.env.RAYON_NUM_THREADS,
      priorFeature = process.env.VIZE_BENCH;
    process.env.RAYON_NUM_THREADS = "99";
    process.env.VIZE_BENCH = "poison";
    try {
      const results = full.run();
      assert.equal(results.length, 12);
      assert(results.every((row) => row.pairs.length === 16));
      assert(results.every((row) => row.rssBytes[0].length === 0 && row.rssBytes[1].length === 0));
    } finally {
      if (priorRayon === undefined) delete process.env.RAYON_NUM_THREADS;
      else process.env.RAYON_NUM_THREADS = priorRayon;
      if (priorFeature === undefined) delete process.env.VIZE_BENCH;
      else process.env.VIZE_BENCH = priorFeature;
    }
    assert.equal(full.raw.length, 436);
    const fresh = full.raw.filter((row) => row.mode === "fresh"),
      warm = full.raw.filter((row) => row.mode === "primed");
    assert.equal(new Set(fresh.map((row) => row.cacheRoot)).size, 216);
    assert(fresh.every((row) => !existsSync(row.cacheRoot)));
    assert(
      fresh.every((row) => row.before.receipts.length === 0 && row.before.buildInfo.length === 0),
    );
    assert.equal(new Set(warm.map((row) => row.cacheRoot)).size, 12);
    for (const row of warm.filter((row) => row.phase === "timing" || row.index === 1))
      assert.deepEqual(row.before, row.after);
    for (const row of full.raw) {
      assert.equal(row.environment.HOME, process.env.HOME);
      assert.equal(row.environment.VIZE_BENCH, undefined);
      assert.equal(row.environment.GOMAXPROCS, row.lane === "check-1" ? "1" : "8");
      assert.equal(row.environment.RAYON_NUM_THREADS, row.lane === "check-1" ? "1" : undefined);
      assert.equal(row.environment.VIZE_CANON_CACHE_ROOT, join(row.cacheRoot, "canon"));
      assert.equal(row.environment.XDG_CACHE_HOME, join(row.cacheRoot, "xdg"));
      assert.equal(row.environment.TMPDIR, join(row.cacheRoot, "tmp"));
      assert.deepEqual(row.command.slice(1, 7), [
        "check",
        ".",
        "--quiet",
        "--format",
        "json",
        "--no-config",
      ]);
      assert.equal(row.command.includes("--servers"), row.lane === "check-1");
      assert.equal(row.maxRssBytes, undefined, "latency samples must exclude RSS instrumentation");
      assert(row.after && row.after.receipts.length === 1 && row.after.buildInfo.length === 1);
      if (row.case === "base-control") assert.equal(row.role, "base");
      if (row.case === "head-control") assert.equal(row.role, "head");
    }
    for (const lane of fullPlan.lanes)
      for (const mode of fullPlan.modes)
        for (let index = 0; index < 16; index++) {
          const group = full.raw.filter(
            (row) =>
              row.lane === lane &&
              row.mode === mode &&
              row.phase === "timing" &&
              row.index === index,
          );
          assert.deepEqual(
            group.map((row) => `${row.case}/${row.side}`),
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
        }
    const cases: CaseName[] = ["candidate", "base-control", "head-control"];
    for (const lane of fullPlan.lanes)
      for (const caseName of cases)
        assert.notEqual(
          full.root(lane, "primed", caseName, 0, "timing", 0),
          full.root(lane, "primed", caseName, 1, "timing", 0),
        );
    const probe = full.raw.filter((row) => row.mode === "probe");
    assert.equal(probe.length, 4);
    assert.notEqual(probe[0]!.command[0], probe[1]!.command[0]);
    assert.deepEqual(probe[1]!.command, probe[2]!.command);
    assert.deepEqual(probe[0]!.after, probe[3]!.after);
    assert.deepEqual(
      JSON.parse(readFileSync(join(full.output, "full-packet.json"), "utf8")) as unknown,
      expected,
    );
    assert.equal(
      (JSON.parse(readFileSync(join(full.output, "raw.json"), "utf8")) as unknown[]).length,
      436,
    );
    const syntheticRss = [...full.raw];
    for (const lane of fullPlan.lanes)
      for (const mode of fullPlan.modes)
        for (const side of [0, 1] as const) {
          const template = full.raw.find(
            (row) =>
              row.lane === lane &&
              row.mode === mode &&
              row.case === "candidate" &&
              row.phase === "timing" &&
              row.side === side,
          );
          assert(template);
          for (let index = 0; index < 3; index++)
            syntheticRss.push({
              ...template,
              phase: "rss",
              index,
              maxRssBytes: 1024 + index,
              elapsedNs: 1e15,
            });
        }
    const rssPlan = { ...fullPlan, rssRunsPerSide: 3 };
    const withRss = summarize(rssPlan, syntheticRss),
      timingOnly = summarize(fullPlan, full.raw);
    assert.deepEqual(
      withRss.map((row) => row.pairs),
      timingOnly.map((row) => row.pairs),
      "separate RSS walls must not enter latency pairs",
    );
    assert(
      withRss
        .filter((row) => row.case === "candidate")
        .every((row) => row.rssBytes[0].length === 3 && row.rssBytes[1].length === 3),
    );
    assert.throws(
      () => summarize(rssPlan, syntheticRss.slice(0, -1)),
      /missing or duplicate RSS observation/u,
    );
    const missingPair = full.raw.filter(
      (row) =>
        !(
          row.lane === "check-1" &&
          row.mode === "fresh" &&
          row.case === "candidate" &&
          row.phase === "timing" &&
          row.index === 0 &&
          row.side === 1
        ),
    );
    assert.throws(() => summarize(fullPlan, missingPair), /missing or duplicate timed pair/u);
    assert.deepEqual(cacheWitness(campaign.root("check-1", "fresh", "candidate", 0, "timing", 0)), {
      receipts: [],
      buildInfo: [],
    });
  });
});

test("complete packet drift retains failed raw receipts and the fresh cache", () => {
  withFixture(({ campaign }) => {
    const root = campaign.root("check-1", "fresh", "candidate", 0, "timing", 0);
    assert.throws(
      () => campaign.invoke("check-1", "fresh", "candidate", 0, "timing", 0, root),
      /full packet differs from frozen original/u,
    );
    assert.equal(campaign.raw.length, 1);
    assert(existsSync(root));
    assert.equal(campaign.raw[0]!.exitCode, 1);
    assert.equal(campaign.raw[0]!.stderrSha256, sha(""));
    const raw = join(campaign.output, "raw", "check-1-fresh-candidate-timing-00-0");
    assert(existsSync(join(raw, "stdout.json")));
    assert(existsSync(join(raw, "invocation.json")));
    assert(existsSync(join(campaign.output, "raw.json")));
  }, "wrong-packet");
});

test("stderr and malformed cache receipts fail with invocation evidence retained", () => {
  for (const behavior of ["stderr", "invalid-receipt"] as const)
    withFixture(({ campaign }) => {
      const root = campaign.root("check-max", "fresh", "head-control", 1, "timing", 0);
      assert.throws(() =>
        campaign.invoke("check-max", "fresh", "head-control", 1, "timing", 0, root),
      );
      assert.equal(campaign.raw.length, 1);
      assert(existsSync(root));
      const row = campaign.raw[0]!;
      if (behavior === "invalid-receipt") {
        assert.equal(row.after, null);
        assert(row.cacheWitnessError);
      } else assert.notEqual(row.stderrSha256, sha(""));
      assert(existsSync(join(campaign.output, "raw.json")));
    }, behavior);
});

test("unowned/existing fresh roots and a changed complete corpus are rejected", () => {
  withFixture(({ campaign, root, plan, base, head, backend, corpus }) => {
    assert.throws(
      () => campaign.invoke("check-1", "fresh", "candidate", 0, "timing", 0, join(root, "unowned")),
      /campaign-owned/u,
    );
    const owned = campaign.root("check-1", "fresh", "candidate", 0, "timing", 0);
    mkdirSync(owned, { recursive: true });
    writeFileSync(join(owned, "preexisting"), "retain");
    assert.throws(
      () => campaign.invoke("check-1", "fresh", "candidate", 0, "timing", 0, owned),
      /already present/u,
    );
    assert.equal(readFileSync(join(owned, "preexisting"), "utf8"), "retain");
    writeFileSync(join(corpus, "main.ts"), "changed bytes beyond the SFC inventory\n");
    assert.throws(
      () => new Campaign(plan, base, head, backend, corpus, join(root, "changed-input-output")),
      /complete original corpus changed/u,
    );
    const link = join(corpus, "alias.vue");
    symlinkSync(join(corpus, "A.vue"), link);
    assert.throws(() => inputInventory(corpus), /unexpected SFC input/u);
  });
});
