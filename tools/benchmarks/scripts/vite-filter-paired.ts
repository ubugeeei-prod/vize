/** Source-bound request-filter microbenchmark; this is not a whole-build result.
 * node vite-filter-paired.ts --base /absolute/base/filter.ts \
 *   --head /absolute/head/filter.ts --out /new/evidence/directory [--rounds 9]
 * Fresh processes alternate AB/BA. CPU profiles are separate diagnostic runs.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Session } from "node:inspector/promises";
import { cpus, platform, release } from "node:os";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    head: { type: "string" },
    out: { type: "string" },
    rounds: { type: "string", default: "9" },
    worker: { type: "string" },
    scenario: { type: "string" },
    profile: { type: "string" },
    actions: { type: "boolean" },
  },
});
if (values.actions) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  values.base = `${process.env.RUNNER_TEMP}/filter-sources/base-filter.ts`;
  values.head = `${process.env.RUNNER_TEMP}/filter-sources/head-filter.ts`;
  values.out = `${process.env.RUNNER_TEMP}/filter-results`;
  values.rounds = "15";
}
type Side = "base" | "head";
type Pattern = string | RegExp | (string | RegExp)[];
type FilterArguments = [Pattern?, Pattern?];
interface WorkerResult {
  ms: number;
  cpu: NodeJS.CpuUsage;
  usage: NodeJS.ResourceUsage;
  checksum: number;
  inputHash: string;
  packet: string;
  requests: number;
}
interface Sample extends WorkerResult {
  side: Side;
  scenario: string;
  round: number;
}
const sides = ["base", "head"] as const;
const scenarios: Record<string, () => FilterArguments> = {
  default: () => [],
  nuxt: () => ["**/*.vue", ["../node_modules/**", "../.nuxt/**", "../.output/**"]],
  windows: () => ["**\\*.vue", ["..\\node_modules\\**", "..\\.nuxt\\**", "..\\.output\\**"]],
  substring: () => [
    [".vue", ".ts"],
    ["node_modules", ".nuxt", ".output"],
  ],
  regexp: () => [/\.vue$/g, /node_modules/g],
};
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const median = (values: number[]) => {
  const value = [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  assert.ok(value !== undefined);
  return value;
};

if (values.worker) {
  const { createFilter } = (await import(pathToFileURL(resolve(values.worker)).href)) as {
    createFilter: (...args: FilterArguments) => (id: string) => boolean;
  };
  assert.ok(values.scenario && Object.hasOwn(scenarios, values.scenario));
  const scenario = scenarios[values.scenario];
  assert.ok(scenario);
  const filter = createFilter(...scenario());
  const paths = Array.from({ length: 30000 }, (_, i) => {
    const dir = ["app/pages", "node_modules/pkg", "app/.nuxt", "app/.output", "design/components"][
      i % 5
    ];
    const id = `/repo/${dir}/component-${i}.${i % 7 ? "vue" : "ts"}`;
    return values.scenario === "windows" ? `C:${id.replaceAll("/", "\\")}` : id;
  });
  // Preserve every boolean outside the timed window, not merely a hit count.
  const packet = Buffer.from(paths.map((id) => Number(filter(id))));
  const inputHash = hash(JSON.stringify(paths));
  let checksum = 0;
  for (let warm = 0; warm < 2; warm++) for (const id of paths) checksum += +filter(id);
  let session: Session | undefined;
  if (values.profile) {
    session = new Session();
    session.connect();
    await session.post("Profiler.enable");
    await session.post("Profiler.start");
  }
  const cpuStart = process.cpuUsage();
  const start = performance.now();
  for (let repeat = 0; repeat < 40; repeat++) for (const id of paths) checksum += +filter(id);
  const ms = performance.now() - start;
  const cpu = process.cpuUsage(cpuStart);
  if (session) {
    const { profile } = await session.post("Profiler.stop");
    assert.ok(values.profile);
    writeFileSync(values.profile, JSON.stringify(profile));
    session.disconnect();
  }
  console.log(
    JSON.stringify({
      ms,
      cpu,
      usage: process.resourceUsage(),
      checksum,
      inputHash,
      packet: packet.toString("base64"),
      requests: paths.length * 40,
    }),
  );
} else {
  assert.ok(values.base && values.head && values.out, "--base, --head and --out required");
  const rounds = Number(values.rounds);
  assert.ok(Number.isInteger(rounds) && rounds >= 5 && rounds <= 99);
  const out = resolve(values.out);
  mkdirSync(out, { recursive: false });
  const sources = Object.fromEntries(
    sides.map((side) => {
      const sourcePath = values[side];
      assert.ok(sourcePath);
      const path = resolve(sourcePath);
      const bytes = readFileSync(path);
      writeFileSync(`${out}/${side}-filter.ts`, bytes);
      return [side, { path, sha256: hash(bytes) }];
    }),
  );
  const samples: Sample[] = [];
  const profiles: (WorkerResult & { side: Side })[] = [];
  const driver = fileURLToPath(import.meta.url);
  const invoke = (side: Side, scenario: string, profile?: string): WorkerResult => {
    const args = [driver, "--worker", `${out}/${side}-filter.ts`, "--scenario", scenario];
    if (profile) args.push("--profile", profile);
    const result = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as WorkerResult;
  };
  for (const scenario of Object.keys(scenarios)) {
    let expected: { packet: string; input: string; checksum: number } | undefined;
    for (let round = 0; round < rounds; round++) {
      for (const side of round % 2 ? [...sides].reverse() : sides) {
        const sample = { side, scenario, round, ...invoke(side, scenario) };
        const identity = {
          packet: sample.packet,
          input: sample.inputHash,
          checksum: sample.checksum,
        };
        expected ??= identity;
        assert.deepEqual(identity, expected);
        samples.push(sample);
        writeFileSync(`${out}/samples.json`, JSON.stringify(samples, null, 2));
      }
    }
    const ratios = [];
    for (let round = 0; round < rounds; round++) {
      const pair = samples.filter((s) => s.scenario === scenario && s.round === round);
      const base = pair.find((s) => s.side === "base");
      const head = pair.find((s) => s.side === "head");
      assert.ok(head && base);
      ratios.push(head.ms / base.ms);
    }
    console.log(JSON.stringify({ scenario, pairedWallChangePercent: 100 * (median(ratios) - 1) }));
  }
  for (const side of sides) {
    profiles.push({ side, ...invoke(side, "nuxt", `${out}/${side}.cpuprofile`) });
  }
  writeFileSync(`${out}/profiles.json`, JSON.stringify(profiles, null, 2));
  writeFileSync(
    `${out}/environment.json`,
    JSON.stringify(
      {
        sources,
        driverSha256: hash(readFileSync(driver)),
        node: process.version,
        executable: process.execPath,
        executableSha256: hash(readFileSync(process.execPath)),
        platform: platform(),
        kernel: release(),
        cpus: cpus(),
        rounds,
        scope:
          "30,000 module ids; 1,200,000 hot filter requests per sample; creation, input generation and warmup excluded; resourceUsage is whole-process high-water; CPU profiles separate",
      },
      null,
      2,
    ),
  );
}
