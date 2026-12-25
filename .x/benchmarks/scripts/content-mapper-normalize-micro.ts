/** Fresh-process, exact-source normalizer microbenchmark; not whole typecheck timing. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { recordedPath } from "../../support/role-move-source.ts";

const scripts = dirname(fileURLToPath(import.meta.url));
const repo = resolve(scripts, "../../..");
const { values } = parseArgs({
  options: {
    base: { type: "string" },
    head: { type: "string" },
    out: { type: "string" },
    runs: { type: "string", default: "6" },
    sizes: { type: "string", default: "32,256,1024,4096,16384" },
  },
});
assert.ok(values.base && values.head && values.out, "--base, --head and --out required");
const runs = Number(values.runs);
const sizes = values.sizes!.split(",").map(Number);
assert.ok(Number.isSafeInteger(runs) && runs > 0);
assert.ok(
  sizes.length > 0 &&
    sizes.every((size) => Number.isSafeInteger(size) && size > 0 && size <= 65_536),
);
const out = resolve(values.out);
assert.ok(!existsSync(out), "refuse to overwrite benchmark evidence");
mkdirSync(out, { recursive: true });
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
const rustc = process.env.RUSTC ?? "rustc";
const compiler = execFileSync(rustc, ["--version", "--verbose"], { encoding: "utf8" });
const harness = readFileSync(join(scripts, "content-mapper-normalize-micro.rs.txt"));
const allocationProbe = readFileSync(join(scripts, "content-mapper-normalize-alloc.rs.txt"));
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const module = "content_mapper/typechecker/src/transform/span_normalize";
const sources: Record<
  string,
  {
    sha: string;
    files: Record<string, string>;
    binarySha256: string;
    allocationBinarySha256: string;
  }
> = {};
for (const [side, ref] of [
  ["base", values.base],
  ["head", values.head],
] as const) {
  const sha = git("rev-parse", "--verify", `${ref}^{commit}`).toString().trim();
  assert.match(sha, /^[a-f0-9]{40}$/u);
  const dir = join(out, side);
  mkdirSync(dir);
  writeFileSync(join(dir, "main.rs"), harness);
  writeFileSync(join(dir, "allocations.rs"), allocationProbe);
  const list = (at: string) =>
    git("ls-tree", "-r", "--name-only", sha, "--", `${at}.rs`, at)
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean);
  // A commit from before the role-folder move keeps the module at its recorded path.
  let at = module;
  let paths = list(at);
  if (paths.length === 0) paths = list((at = recordedPath(module)));
  assert.ok(paths.includes(`${at}.rs`), `${side}: ${module} not found in ${sha}`);
  const files: Record<string, string> = {};
  for (const path of paths) {
    // The harness declares `mod span_normalize;` beside its own main.rs.
    const relative = path.slice(dirname(at).length + 1);
    const bytes = git("show", `${sha}:${path}`);
    const target = join(dir, relative);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
    files[path] = hash(bytes);
  }
  const binary = join(dir, "normalize");
  const recipe = [
    "--edition",
    "2024",
    "-C",
    "opt-level=3",
    "-C",
    "codegen-units=1",
    join(dir, "main.rs"),
  ];
  execFileSync(rustc, [...recipe, "-o", binary]);
  const allocationBinary = join(dir, "normalize-allocations");
  execFileSync(rustc, [...recipe, "--cfg", "allocation_probe", "-o", allocationBinary]);
  sources[side] = {
    sha,
    files,
    binarySha256: hash(readFileSync(binary)),
    allocationBinarySha256: hash(readFileSync(allocationBinary)),
  };
}
const raw: Array<{
  side: string;
  size: number;
  round: number;
  nanos: number;
  pieces: number;
  processMs: number;
}> = [];
for (const size of sizes) {
  for (let round = 0; round < runs; round++) {
    const order = round % 2 === 0 ? ["base", "head"] : ["head", "base"];
    for (const side of order) {
      const start = performance.now();
      const result = spawnSync(join(out, side, "normalize"), [String(size)], {
        encoding: "utf8",
        timeout: 120_000,
      });
      const processMs = performance.now() - start;
      assert.equal(result.error, undefined);
      assert.equal(result.status, 0, result.stderr);
      const row = JSON.parse(result.stdout) as { names: number; pieces: number; nanos: number };
      assert.equal(row.names, size);
      assert.equal(row.pieces, size * 3 + 1);
      assert.ok(Number.isSafeInteger(row.nanos) && row.nanos > 0);
      raw.push({ side, size, round, nanos: row.nanos, pieces: row.pieces, processMs });
    }
  }
}
const median = (numbers: number[]) => {
  const sorted = numbers.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const summary = sizes.map((size) => {
  const ms = (side: string) =>
    median(
      raw.filter((row) => row.side === side && row.size === size).map((row) => row.nanos / 1e6),
    );
  const baseMs = ms("base"),
    headMs = ms("head");
  return { size, baseMs, headMs, speedup: baseMs / headMs };
});
const allocations = sizes.flatMap((size) =>
  ["base", "head"].map((side) => {
    const result = spawnSync(join(out, side, "normalize-allocations"), [String(size)], {
      encoding: "utf8",
      timeout: 120_000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    const row = JSON.parse(result.stdout) as Record<string, number>;
    assert.equal(row.names, size);
    assert.equal(row.pieces, size * 3 + 1);
    return { side, size, ...row };
  }),
);
const report = {
  scope:
    "actual source mapping normalization only; fresh process per sample; full analytical output oracle; OS page cache not evicted",
  compiler,
  harnessSha256: hash(harness),
  allocationProbeSha256: hash(allocationProbe),
  allocationScope:
    "separate instrumented process; System requested heap bytes during normalization, input allocated before counters reset; excludes fixture generation and oracle; not RSS/PSS",
  sources,
  raw,
  summary,
  allocations,
};
writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
