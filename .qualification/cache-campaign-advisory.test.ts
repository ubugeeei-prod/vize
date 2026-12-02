import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  Campaign,
  campaignArguments,
  campaignEnvironment,
  type CampaignPlan,
  type Observation,
} from "./cache-campaign.ts";
import { summarize } from "./cache-campaign-summary.ts";
import { expected, withFixture } from "./cache-campaign-fixtures.ts";
import { advisorySummaryTemplate, authenticateAdvisorySummary } from "./cache-campaign-advisory.ts";

test("advisory recipe matches original argument order and one-thread/Go-eight environment", () => {
  assert.deepEqual(campaignArguments("check-1-advisory", "/canonical/corpus", "/pinned/corsa"), [
    "check",
    ".",
    "--quiet",
    "--servers",
    "1",
    "--tsconfig",
    "/canonical/corpus/tsconfig.json",
    "--no-config",
    "--corsa-path",
    "/pinned/corsa",
  ]);
  const env = campaignEnvironment("check-1-advisory");
  assert.equal(env.RAYON_NUM_THREADS, "1");
  assert.equal(env.GOMAXPROCS, "8");
  assert.equal(env.VIZE_BENCH, "1");
  assert.equal(env.HOME, process.env.HOME);
  assert.equal(campaignEnvironment("check-1").VIZE_BENCH, undefined);
  assert.equal(campaignEnvironment("check-1").GOMAXPROCS, "1");
});

test("the pinned source grammar ignores only named finite nonnegative Duration fields", () => {
  const original = readFileSync(new URL("./original-advisory-stdout.txt", import.meta.url), "utf8");
  const counts = { fileCount: 1001, errorCount: 700, warningCount: 0 };
  const normalized = advisorySummaryTemplate(counts);
  assert.equal(authenticateAdvisorySummary(original, counts), normalized);
  for (const duration of ["0.00ns", "0.01µs", "999.99ms", "123.45s"])
    assert.equal(
      authenticateAdvisorySummary(original.replace("1.92s", duration), counts),
      normalized,
    );
  for (const duration of [
    "-1.00s",
    "+1.00s",
    "NaNs",
    "Infinitys",
    "1e3s",
    "1.00us",
    "01.00s",
    "1.0s",
    `${"9".repeat(400)}.00s`,
  ])
    assert.throws(() => authenticateAdvisorySummary(original.replace("1.92s", duration), counts));
  for (const malformed of [
    "",
    original.replace("1001 files", "1000 files"),
    original.replace("700 error(s)", "699 error(s)"),
    original.replace("✗", "✓"),
    original.replace("gen:", "generate:"),
    original.replace("collect: ", "collect:  "),
    `${original}\n`,
    `${original}extra\n`,
  ])
    assert.throws(() => authenticateAdvisorySummary(malformed, counts));
});

test("malformed default reporting cannot qualify through a valid JSON packet", () => {
  withFixture(({ campaign }) => {
    const root = campaign.root("check-1-advisory", "fresh", "candidate", 0, "timing", 0);
    assert.throws(
      () => campaign.invoke("check-1-advisory", "fresh", "candidate", 0, "timing", 0, root),
      /default summary differs from source-owned grammar/u,
    );
    assert.equal(campaign.raw.length, 1);
    assert.equal(readFileSync(campaign.raw[0]!.stdoutFile, "utf8"), "malformed reporting\n");
    assert.equal(campaign.raw[0]!.authenticatedPacketSha256, undefined);
  }, "malformed-default");
});

test("all 16 advisory pairs authenticate complete packets outside timing in the same stable caches", () => {
  withFixture(({ root, plan, base, head, backend, corpus }) => {
    const advisoryPlan: CampaignPlan = { ...plan, lanes: ["check-1-advisory"], pairs: 16 };
    const campaign = new Campaign(
      advisoryPlan,
      base,
      head,
      backend,
      corpus,
      join(root, "advisory-output"),
    );
    const results = campaign.run();
    assert.equal(campaign.raw.length, 436);
    const primary = campaign.raw.filter(
      (row) => row.kind === "primary" && row.lane === "check-1-advisory",
    );
    const authentication = campaign.raw.filter((row) => row.kind === "format-authentication");
    assert.equal(primary.length, 216);
    assert.equal(authentication.length, primary.length);
    assert.equal(results.length, 6);
    assert(
      results.every(
        (row) =>
          row.pairs.length === 16 &&
          row.formatAuthenticationCount === 36 &&
          row.reporting === "default+untimed-json-authentication",
      ),
    );
    const fresh = primary.filter((row) => row.mode === "fresh"),
      warm = primary.filter((row) => row.mode === "primed");
    assert.equal(new Set(fresh.map((row) => row.cacheRoot)).size, 108);
    assert.equal(new Set(warm.map((row) => row.cacheRoot)).size, 6);
    assert(
      fresh.every(
        (row) =>
          row.before.receipts.length === 0 &&
          row.before.buildInfo.length === 0 &&
          !existsSync(row.cacheRoot),
      ),
    );
    for (const row of primary) {
      const probe = authentication.find((item) => item.authenticationFor === row.rawDir);
      assert(probe && row.after && probe.after);
      assert.deepEqual(probe.before, row.after);
      assert.deepEqual(probe.before, probe.after);
      assert.deepEqual(probe.command, [...row.command, "--format", "json"]);
      assert.deepEqual(probe.environment, row.environment);
      assert.equal(probe.cacheRoot, row.cacheRoot);
      assert.equal(probe.packetSha256, plan.corpus.packetSha256);
      assert.equal(row.authenticatedPacketSha256, plan.corpus.packetSha256);
      assert.equal(probe.maxRssBytes, undefined);
      assert.equal(row.environment.GOMAXPROCS, "8");
      assert.equal(row.environment.RAYON_NUM_THREADS, "1");
      assert.equal(row.environment.VIZE_BENCH, "1");
      assert.equal(
        authenticateAdvisorySummary(readFileSync(row.stdoutFile), plan.corpus),
        advisorySummaryTemplate(plan.corpus),
      );
      assert.deepEqual(JSON.parse(readFileSync(probe.stdoutFile, "utf8")) as unknown, expected);
      assert.equal(readFileSync(join(row.rawDir, "stderr.txt"), "utf8"), "");
      if (row.mode === "primed" && (row.phase === "timing" || row.index > 0))
        assert.deepEqual(row.before, row.after);
      const position = campaign.raw.indexOf(row);
      assert.equal(
        campaign.raw[position + 1],
        probe,
        "no other invocation may intervene before authentication",
      );
    }
    for (const mode of advisoryPlan.modes)
      for (let index = 0; index < 16; index++) {
        const rows = primary.filter(
          (row) => row.mode === mode && row.phase === "timing" && row.index === index,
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
        for (const caseName of ["base-control", "head-control"]) {
          const control = rows.filter((row) => row.case === caseName);
          assert.equal(
            control[0]!.command[0],
            control[1]!.command[0],
            "same-binary controls must retain the same physical executable",
          );
        }
      }
    const noisyAuthentication = campaign.raw.map((row) =>
      row.kind === "format-authentication" ? { ...row, elapsedNs: 1e15 } : row,
    );
    assert.deepEqual(
      summarize(advisoryPlan, noisyAuthentication).map((row) => row.pairs),
      results.map((row) => row.pairs),
    );
    assert.throws(
      () =>
        summarize(
          advisoryPlan,
          campaign.raw.filter((row) => row !== authentication[0]),
        ),
      /missing or duplicate format authentication/u,
    );
    const changedWitness = structuredClone(campaign.raw);
    const changedProbe = changedWitness.find((row) => row.kind === "format-authentication");
    assert(changedProbe?.after);
    changedProbe.after.buildInfo[0]!.sha256 = "changed";
    assert.throws(() => summarize(advisoryPlan, changedWitness), /primed build info changed/u);
    const withRss: Observation[] = [...campaign.raw];
    for (const mode of advisoryPlan.modes)
      for (const caseName of ["candidate", "base-control", "head-control"] as const)
        for (const side of [0, 1] as const) {
          const template = primary.find(
            (row) =>
              row.mode === mode &&
              row.case === caseName &&
              row.phase === "timing" &&
              row.side === side,
          );
          assert(template);
          const probe = authentication.find((row) => row.authenticationFor === template.rawDir);
          assert(probe);
          for (let index = 0; index < 3; index++) {
            const rawDir = `${template.rawDir}-synthetic-rss-${index}`,
              authenticationRawDir = `${rawDir}-format-authentication`;
            withRss.push({
              ...template,
              rawDir,
              authenticationRawDir,
              phase: "rss",
              index,
              maxRssBytes: 1024 + index,
              elapsedNs: 1e15,
            });
            withRss.push({
              ...probe,
              rawDir: authenticationRawDir,
              authenticationFor: rawDir,
              phase: "rss",
              index,
              elapsedNs: 1e15,
            });
          }
        }
    const rssResults = summarize({ ...advisoryPlan, rssPairs: 3 }, withRss);
    assert.deepEqual(
      rssResults.map((row) => row.pairs),
      results.map((row) => row.pairs),
    );
    assert(
      rssResults
        .filter((row) => row.case === "candidate")
        .every(
          (row) =>
            row.rssBytes[0].length === 3 &&
            row.rssBytes[1].length === 3 &&
            row.formatAuthenticationCount === 42,
        ),
    );
    assert.throws(
      () => summarize({ ...advisoryPlan, rssPairs: 3 }, withRss.slice(0, -2)),
      /missing or duplicate RSS observation/u,
    );
  });
});

test("a format-only probe that rewrites either build-info or receipt bytes fails with both raw receipts", () => {
  for (const behavior of ["auth-rewrites-buildinfo", "auth-rewrites-receipt"] as const)
    withFixture(({ campaign }) => {
      const root = campaign.root("check-1-advisory", "fresh", "candidate", 0, "timing", 0);
      assert.throws(
        () => campaign.invoke("check-1-advisory", "fresh", "candidate", 0, "timing", 0, root),
        /primed (?:build info|receipt) changed/u,
      );
      assert.equal(
        campaign.raw.length,
        2,
        "failure must retain the primary and authentication receipts",
      );
      const [primary, probe] = campaign.raw;
      assert(primary && probe);
      assert.equal(primary.kind, "primary");
      assert.equal(probe.kind, "format-authentication");
      assert.equal(
        primary.authenticationRawDir,
        undefined,
        "failed authentication must not qualify its primary",
      );
      assert(existsSync(primary.stdoutFile) && existsSync(probe.stdoutFile));
      assert(existsSync(join(probe.rawDir, "invocation.json")));
      assert(
        existsSync(primary.cacheRoot),
        "refused format authentication preserves its original private cache root",
      );
    }, behavior);
});

test("physical cache admission rejects direct and symlinked roots inside the corpus", () => {
  withFixture(({ root, plan, base, head, backend, corpus, campaign }) => {
    assert.throws(
      () => new Campaign(plan, base, head, backend, corpus, join(corpus, "inside-output")),
      /physically outside the corpus/u,
    );
    assert(!existsSync(join(corpus, "inside-output")), "admission must precede directory creation");
    mkdirSync(join(campaign.output, "cache"));
    symlinkSync(corpus, join(campaign.output, "cache", "alias"));
    assert.throws(
      () =>
        campaign.invoke(
          "check-1-advisory",
          "primed",
          "candidate",
          0,
          "prime",
          0,
          join(campaign.output, "cache", "alias", "state"),
        ),
      /campaign-owned|physically outside the corpus/u,
    );
    assert(!existsSync(join(corpus, "state")));
    assert(existsSync(root));
  });
});
