import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { withObservationCache } from "../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
import {
  corpusInventory,
  sha256,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { packet } from "./cache-campaign-packet.ts";
import { sha, readJson } from "./types.ts";
const plan = readJson<{
  kernel: Record<string, string[][]>;
  discoveryCli: Record<string, string[][]>;
  fullCli: Record<string, string[][]>;
}>(".qualification/frozen-schedule.json");
assert.equal(Object.keys(plan.kernel).length, 16);
assert.equal(Object.keys(plan.discoveryCli).length, 4);
assert.equal(Object.keys(plan.fullCli).length, 7);
for (const [name, rows] of Object.entries({
  ...plan.kernel,
  ...plan.discoveryCli,
  ...plan.fullCli,
})) {
  assert.equal(rows.length, 18, name);
  for (let block = 0; block < 3; block++)
    assert.deepEqual(
      rows
        .slice(block * 6, block * 6 + 6)
        .map((order) => order.join(","))
        .sort(),
      ["A1,A2,B", "A1,B,A2", "A2,A1,B", "A2,B,A1", "B,A1,A2", "B,A2,A1"].sort(),
    );
  for (const role of ["A1", "A2", "B"])
    for (let index = 0; index < 3; index++)
      assert.equal(rows.filter((row) => row[index] === role).length, 6, name);
}
const original = readFileSync(".qualification/original-stdout.json");
const expected = packet(original);
assert.equal(expected.fileCount, 1001);
assert.equal(expected.errorCount, 700);
const mutations = [
  (p: Record<string, unknown>) => {
    p["extra"] = true;
  },
  (p: Record<string, unknown>) => {
    p["files"] = (p["files"] as unknown[]).slice(1);
  },
  (p: Record<string, unknown>) => {
    p["errorCount"] = 699;
  },
  (p: Record<string, unknown>) => {
    p["programs"] = [];
  },
];
for (const mutate of mutations) {
  const value = JSON.parse(original.toString("utf8")) as Record<string, unknown>;
  mutate(value);
  assert.throws(() => packet(JSON.stringify(value)));
}
const owner = mkdtempSync(join(tmpdir(), "vize-discovery-host-control-"));
try {
  const cwd = join(owner, "project");
  mkdirSync(cwd);
  const home = process.env.HOME;
  const roots: string[] = [];
  for (let i = 0; i < 2; i++) {
    let root = "";
    withObservationCache(cwd, (cache) => {
      root = cache.root;
      assert.equal(process.env.HOME, home);
      for (const dir of new Set(Object.values(cache.env))) assert.deepEqual(readdirSync(dir), []);
      writeFileSync(join(cache.env.VIZE_CANON_CACHE_ROOT, "marker"), "previous");
    });
    assert.equal(existsSync(root), false);
    assert.equal(roots.includes(root), false);
    roots.push(root);
  }
  assert.throws(() => withObservationCache(tmpdir(), () => {}), /physically outside/);
  const generatorPath = resolve("tools/benchmarks/scripts/generate.mjs");
  assert.equal(
    sha256(generatorPath),
    "05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8",
  );
  const generator: unknown = await import(pathToFileURL(generatorPath).href);
  assert(
    generator &&
      typeof generator === "object" &&
      "generateCorpus" in generator &&
      typeof generator.generateCorpus === "function",
  );
  const input = join(owner, "input");
  generator.generateCorpus({ fileCount: 1000, benchDir: input, log: null });
  const corpus = corpusInventory(input);
  assert.equal(corpus.files.length, 1005);
  assert.equal(corpus.sfcFiles.length, 1000);
  const reference = readJson<{ files: typeof corpus.files; links: typeof corpus.links }>(
    ".qualification/original-corpus.json",
  );
  assert.deepEqual(
    corpus.files.filter((file) => file.path !== "tsconfig.json"),
    reference.files.filter((file) => file.path !== "tsconfig.json"),
  );
  assert.deepEqual(corpus.links, reference.links);
  mkdirSync("evidence", { recursive: true });
  writeFileSync(
    "evidence/host-controls.json",
    JSON.stringify(
      {
        passed: true,
        negativePacketMutants: mutations.length,
        actualFreshCacheOwners: 2,
        cacheBoundaryNegative: 1,
        corpusFiles: 1005,
        sfcFiles: 1000,
        sourceScheduleSha256: sha(readFileSync(".qualification/frozen-schedule.json")),
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  rmSync(owner, { recursive: true, force: true });
}
