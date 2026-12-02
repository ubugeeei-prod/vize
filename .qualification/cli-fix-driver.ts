import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { inferenceProtocol, planFor, summarizeEndpoint, type Phase } from "./balanced.ts";

type Shape = 0 | 1 | 2 | 3 | 4 | 16 | 128;
type Scenario = Shape | "mixed";
interface Observation {
  scenario: Scenario;
  triplet: number;
  phase: Phase;
  elapsedNs: number;
  maximumRssKiB: number;
  stdoutSha256: string;
  stderrSha256: string;
  exitCode: number;
}
const hash = (body: string | Buffer): string => createHash("sha256").update(body).digest("hex");
const [baseArg, headArg, outArg] = process.argv.slice(2);
assert.ok(baseArg && headArg && outArg, "base-binary head-binary output-directory");
const base = realpathSync(baseArg),
  head = realpathSync(headArg),
  out = resolve(outArg);
assert.ok(!existsSync(out));
mkdirSync(out, { recursive: true });
const working = join(out, "working");
const configuration = {
  vue: { linter: { preset: "incremental", rules: { "vue/no-boolean-attr-value": "warn" } } },
};
const config = `export default ${JSON.stringify(configuration)};\n`;
const env = { ...process.env, NO_COLOR: "1", RAYON_NUM_THREADS: "1", LC_ALL: "C", LANG: "C" };
const time = "/usr/bin/time";
const timeVersion = spawnSync(time, ["--version"], { env, encoding: "utf8", timeout: 10_000 });
assert.equal(timeVersion.status, 0, timeVersion.stderr);
assert.match(timeVersion.stdout, /GNU/);
const plan = planFor(3);
writeFileSync(
  join(out, "protocol.json"),
  JSON.stringify(
    {
      plan,
      inferenceProtocol,
      runtimeEnvironment: Object.fromEntries(
        [
          "NO_COLOR",
          "RAYON_NUM_THREADS",
          "LC_ALL",
          "LANG",
          "GOMAXPROCS",
          "TOKIO_WORKER_THREADS",
        ].map((key) => [key, env[key as keyof typeof env] ?? null]),
      ),
      time: { path: time, sha256: hash(readFileSync(time)), version: timeVersion.stdout },
      elapsed:
        "Outer spawnSync wall time includes the same GNU time wrapper for every role; setup and output validation are outside the clock.",
      rss: "GNU time %M: waited command maximum resident set size in KiB on this Linux runner. This is not aggregate simultaneous process-tree RSS.",
      references: [
        "https://www.gnu.org/software/time/manual/time.pdf",
        "https://www.man7.org/linux/man-pages/man2/getrusage.2.html",
      ],
      ratios:
        "B / sqrt(A1*A2); same-binary A2/A1 retained separately, no subtraction or automatic tolerance.",
    },
    null,
    2,
  ) + "\n",
);
const identities = new Map<string, string>();
for (const [side, binary] of [
  ["base", base],
  ["head", head],
]) {
  const version = spawnSync(binary, ["--version"], { env, encoding: "utf8", timeout: 10_000 });
  assert.equal(version.status, 0, version.stderr);
  const sha256 = hash(readFileSync(binary));
  identities.set(binary, sha256);
  writeFileSync(
    join(out, `${side}-binary.json`),
    JSON.stringify(
      { binary, sha256, bytes: statSync(binary).size, version: version.stdout },
      null,
      2,
    ) + "\n",
  );
}
function bodies(count: Shape): [string, string] {
  const attrs =
    count === 0
      ? "disabled"
      : count === 2
        ? 'disabled="disabled" checked="checked"'
        : 'disabled="disabled"';
  const fixedAttrs = count === 2 ? "disabled checked" : "disabled";
  const rows = count <= 2 ? 1 : count;
  return [
    "<template>\n" + `  <input ${attrs} />\n`.repeat(rows) + "</template>\n",
    "<template>\n" + `  <input ${fixedAttrs} />\n`.repeat(rows) + "</template>\n",
  ];
}
const raw: Observation[] = [];
const manifest: object[] = [];
const endpointResults: Array<{
  scenario: Scenario;
  elapsedEligible: boolean;
  rssEligible: boolean;
}> = [];
for (const scenario of [0, 1, 2, 3, 4, 16, 128, "mixed"] as const) {
  const counts: Shape[] =
    scenario === "mixed"
      ? [
          ...Array<Shape>(128).fill(0),
          ...Array<Shape>(192).fill(1),
          ...Array<Shape>(128).fill(2),
          ...Array<Shape>(48).fill(16),
          ...Array<Shape>(16).fill(128),
        ]
      : Array<Shape>(512).fill(scenario);
  if (scenario === "mixed") {
    let state = 0x6876n;
    for (let index = counts.length - 1; index > 0; index--) {
      state = BigInt.asUintN(64, state * 6_364_136_223_846_793_005n + 1n);
      const swap = Number(state % BigInt(index + 1));
      [counts[index], counts[swap]] = [counts[swap], counts[index]];
    }
  }
  const files = counts.map((count, index) => {
    const [source, fixed] = bodies(count);
    return { name: `Fixture${index.toString().padStart(4, "0")}.vue`, count, source, fixed };
  });
  const fingerprint = (fixed: boolean): string =>
    hash(files.map((file) => `${file.name}\0${fixed ? file.fixed : file.source}\0`).join(""));
  manifest.push({
    scenario,
    files: 512,
    fileOrder: counts,
    shuffleSeed: scenario === "mixed" ? "0x6876" : null,
    sourceSha256: fingerprint(false),
    fixedSha256: fingerprint(true),
    configuration,
  });
  const run = (binary: string, phase: Phase, triplet: number): Observation => {
    rmSync(working, { recursive: true, force: true });
    mkdirSync(working);
    writeFileSync(join(working, "vite.config.mjs"), config);
    for (const file of files) writeFileSync(join(working, file.name), file.source);
    const args = [
      "lint",
      ".",
      "--config",
      "vite.config.mjs",
      "--fix",
      "--format",
      "plain",
      "--quiet",
    ];
    const prefix = join(out, `${scenario}-${triplet.toString().padStart(2, "0")}-${phase}`);
    const rssPath = `${prefix}.rusage`;
    const started = process.hrtime.bigint();
    const result = spawnSync(
      time,
      ["--format", "VIZE_RSS_KIB=%M", "--output", rssPath, "--", binary, ...args],
      { cwd: working, env, timeout: 120_000 },
    );
    const elapsedNs = Number(process.hrtime.bigint() - started);
    writeFileSync(`${prefix}.stdout`, result.stdout ?? Buffer.alloc(0));
    writeFileSync(`${prefix}.stderr`, result.stderr ?? Buffer.alloc(0));
    assert.equal(
      result.status,
      0,
      JSON.stringify({
        binary,
        args,
        error: result.error?.message,
        stdout: result.stdout?.toString(),
        stderr: result.stderr?.toString(),
      }),
    );
    assert.equal(readdirSync(working).filter((name) => name.endsWith(".vue")).length, 512);
    for (const file of files)
      assert.equal(readFileSync(join(working, file.name), "utf8"), file.fixed, file.name);
    const rss = /^VIZE_RSS_KIB=(\d+)\n$/u.exec(readFileSync(rssPath, "utf8"));
    assert.ok(rss, rssPath);
    const maximumRssKiB = Number(rss[1]);
    assert.ok(Number.isFinite(elapsedNs) && elapsedNs > 0);
    assert.ok(Number.isSafeInteger(maximumRssKiB) && maximumRssKiB > 0);
    return {
      scenario,
      triplet,
      phase,
      elapsedNs,
      maximumRssKiB,
      stdoutSha256: hash(result.stdout),
      stderrSha256: hash(result.stderr),
      exitCode: result.status,
    };
  };
  run(base, "a1", 99);
  run(head, "b", 99);
  for (const [triplet, order] of plan.entries()) {
    const samples = order.map((phase) => run(phase === "b" ? head : base, phase, triplet));
    assert.equal(
      new Set(samples.map((row) => `${row.stdoutSha256}/${row.stderrSha256}`)).size,
      1,
      JSON.stringify(samples),
    );
    raw.push(...samples);
    writeFileSync(join(out, "raw.json"), JSON.stringify(raw, null, 2) + "\n");
  }
  const triplets = Array.from({ length: plan.length }, (_, triplet) => {
    const values = new Map(
      raw.filter((r) => r.scenario === scenario && r.triplet === triplet).map((r) => [r.phase, r]),
    );
    const value = (phase: Phase): Observation => {
      const found = values.get(phase);
      assert.ok(found !== undefined);
      return found;
    };
    return {
      triplet,
      order: plan[triplet],
      a1: value("a1"),
      a2: value("a2"),
      b: value("b"),
      headOverBase: value("b").elapsedNs / Math.sqrt(value("a1").elapsedNs * value("a2").elapsedNs),
      controlOverControl: value("a2").elapsedNs / value("a1").elapsedNs,
      rssHeadOverBase:
        value("b").maximumRssKiB / Math.sqrt(value("a1").maximumRssKiB * value("a2").maximumRssKiB),
      rssControlOverControl: value("a2").maximumRssKiB / value("a1").maximumRssKiB,
    };
  });
  const median = (values: number[]): number =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = {
    scenario,
    baseMedianMs: median(triplets.map((p) => Math.sqrt(p.a1.elapsedNs * p.a2.elapsedNs))) / 1e6,
    headMedianMs: median(triplets.map((p) => p.b.elapsedNs)) / 1e6,
    medianRatio: median(triplets.map((p) => p.headOverBase)),
    controlMedianRatio: median(triplets.map((p) => p.controlOverControl)),
    rssMedianRatio: median(triplets.map((p) => p.rssHeadOverBase)),
    rssControlMedianRatio: median(triplets.map((p) => p.rssControlOverControl)),
    elapsedInference: summarizeEndpoint(
      triplets.map((p) => ({ a1: p.a1.elapsedNs, a2: p.a2.elapsedNs, b: p.b.elapsedNs })),
      3,
    ),
    rssInference: summarizeEndpoint(
      triplets.map((p) => ({
        a1: p.a1.maximumRssKiB,
        a2: p.a2.maximumRssKiB,
        b: p.b.maximumRssKiB,
      })),
      3,
    ),
    triplets,
  };
  writeFileSync(join(out, `summary-${scenario}.json`), JSON.stringify(summary, null, 2) + "\n");
  endpointResults.push({
    scenario,
    elapsedEligible: summary.elapsedInference.eligibleForParentReview,
    rssEligible: summary.rssInference.eligibleForParentReview,
  });
  console.log(JSON.stringify({ ...summary, triplets: undefined }));
}
writeFileSync(join(out, "corpus.json"), JSON.stringify(manifest, null, 2) + "\n");
rmSync(working, { recursive: true });
for (const [binary, sha256] of identities) assert.equal(hash(readFileSync(binary)), sha256);
const eligible = endpointResults.every((row) => row.elapsedEligible && row.rssEligible);
writeFileSync(
  join(out, "qualification.json"),
  JSON.stringify(
    { eligibleForParentReview: eligible, inferenceProtocol, endpointResults },
    null,
    2,
  ) + "\n",
);
assert.ok(
  eligible,
  "CLI qualification held: at least one scenario/endpoint upper95 exceeds1; all raw trials retained",
);
