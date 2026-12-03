import {
  readJson,
  isTsconfig,
  isCorpusReference,
  isSchedule,
  isCacheReceipt,
  object,
  strings,
} from "./schema.ts";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { pathToFileURL } from "node:url";
import {
  observationEnvironment,
  corpusInventory,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { makeTasks } from "../tools/benchmarks/scripts/compare-pr-lanes.ts";

import { packet as fullPacket } from "./cache-campaign-packet.ts";
import { encoded, sha as digest } from "./cache-campaign-schema.ts";
import { invoke, type Packet, type NativeSample } from "./transactional-invoke.ts";
import { summary, type Label, type Triplet } from "./metrics.ts";
import { median, sides, sha, type Side } from "./types.ts";
import { readReusedRecords } from "./reuse-producer.ts";
import { runObservation, invocationSucceeded } from "./observer-host.ts";
import { releaseVerifiedTransactionalOwners } from "./transactional-cache.ts";

export async function runFullCli() {
  const checkModule: unknown = await import(
    pathToFileURL(resolve(".qualification/semantic-check.ts")).href
  );
  assert(
    checkModule &&
      typeof checkModule === "object" &&
      "qualifyCheck" in checkModule &&
      typeof checkModule.qualifyCheck === "function",
  );
  const qualifyCheck = checkModule.qualifyCheck;
  const records = readReusedRecords();
  const out = resolve("evidence/full-cli");
  mkdirSync(out, { recursive: true });
  const input = join(out, "input");
  const generator = resolve("tools/benchmarks/scripts/generate.mjs");
  assert.equal(
    sha256(generator),
    "05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8",
  );
  const generate: unknown = await import(pathToFileURL(generator).href);
  assert(
    generate &&
      typeof generate === "object" &&
      "generateCorpus" in generate &&
      typeof generate.generateCorpus === "function",
  );
  generate.generateCorpus({ fileCount: 1000, benchDir: input });
  const require = createRequire(resolve("tests/package.json"));
  const vue = dirname(realpathSync(require.resolve("vue/package.json")));
  const backend = realpathSync("node_modules/@typescript/typescript-linux-x64/lib/tsc");
  assert.equal(sha256(backend), "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4");
  assert.equal(
    sha256(join(vue, "package.json")),
    "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9",
  );
  const configPath = join(input, "tsconfig.json");
  const config = readJson(configPath, isTsconfig);
  config.compilerOptions.paths.vue = [vue];
  writeJson(configPath, config);
  const corpus = corpusInventory(input);
  assert.equal(corpus.files.length, 1005);
  assert.equal(corpus.sfcFiles.length, 1000);
  assert.equal(
    digest(encoded(corpus.files.filter((file) => file.path.endsWith(".vue")))),
    "cab8a5930bc8e2fe036985bb7626636649f095681e6549496301119c4e1143f3",
  );
  const originalCorpusPath = resolve(".qualification/original-corpus.json");
  assert.equal(
    sha256(originalCorpusPath),
    "496d30e74eebdf7156f0e243cb8138b84b0dcc098c2f66722d42adf94da9409d",
  );
  const originalCorpus = readJson(originalCorpusPath, isCorpusReference);
  const referencePath = resolve(".qualification/original-stdout.json");
  assert.equal(
    sha256(referencePath),
    "4374f6b91ea3030a1f89d655dbce2ace3fb2168d2964d997296cc3df69c5f807",
  );
  const expected = fullPacket(readFileSync(referencePath));
  assert.equal(expected.fileCount, 1001);
  assert.equal(expected.errorCount, 700);
  assert.equal(expected.warningCount, 0);
  const program = expected.programs[0];
  assert(program);
  const originalProvider = program.compilerOptions.paths;
  assert(
    originalProvider && typeof originalProvider === "object" && !Array.isArray(originalProvider),
  );
  const oldVue = originalProvider.vue;
  assert(strings(oldVue) && oldVue.length === 1);
  config.compilerOptions.paths.vue = oldVue;
  const originalConfig = Buffer.from(JSON.stringify(config, null, 2) + "\n");
  assert.deepEqual(
    corpus.files.map((file) =>
      file.path === "tsconfig.json"
        ? { ...file, bytes: originalConfig.length, sha256: sha(originalConfig) }
        : file,
    ),
    originalCorpus.files,
    "full1005 inventory binding",
  );
  assert.deepEqual(corpus.links, originalCorpus.links);
  Object.assign(originalProvider, { vue: [vue] });
  writeJson(join(out, "expected-full-check-packet.json"), expected);
  writeJson(join(out, "corpus.json"), corpus);
  const raw: unknown[] = [];
  const summaries: {
    name: string;
    kind: string;
    summary: ReturnType<typeof summary> & {
      baseMedianPeakRssKiB?: number;
      headMedianPeakRssKiB?: number;
    };
  }[] = [];
  const nativeRoots = new Set<string>();
  const tasks = makeTasks(input, "");
  assert.equal(tasks.length, 7);
  const frozen = readJson(".qualification/frozen-schedule.json", isSchedule);
  const scheduled = tasks.map((task) => ({ id: task.id, orders: frozen.fullCli[task.id]! }));
  writeJson(join(out, "frozen-schedule.json"), {
    seed: 20261203,
    triplets: 18,
    blocks: 3,
    permutationsPerBlock: 6,
    positionCounts: { A1: [6, 6, 6], A2: [6, 6, 6], B: [6, 6, 6] },
    scheduled,
  });
  for (const task of tasks) {
    const width = task.threads ?? 1,
      env = observationEnvironment(width);
    env.GOMAXPROCS = "8";
    const isCheck = task.id.startsWith("check");
    const args = [
      ...task.args,
      "--no-config",
      ...(isCheck
        ? ["--corsa-path", backend, "--format", "json"]
        : task.id.startsWith("lint")
          ? ["--format", "json"]
          : task.id === "compile"
            ? ["--slow-threshold", "18446744073709551615"]
            : []),
    ];
    if (isCheck)
      for (const side of sides) {
        const qualificationOut = join(out, "qualification", task.id, side);
        const q: unknown = await qualifyCheck({
          binary: records[side].cli.path,
          expectedCliSha256: records[side].cli.sha256,
          backend,
          vueDir: vue,
          inputDir: input,
          out: qualificationOut,
          expectedFiles: corpus.sfcFiles,
          threads: width,
          args: args.filter(
            (value, index) => !(value === "--format" || args[index - 1] === "--format"),
          ),
          env,
          timeoutMs: 120000,
        });
        assert(
          object(q) &&
            typeof q.qualified === "boolean" &&
            (q.reason === null || typeof q.reason === "string"),
        );
        assert(q.qualified, `${task.id} ${side}: ${q.reason}`);
        const owner = join(out, "native-control", task.id, side);
        mkdirSync(owner, { recursive: true });
        const control = await runObservation({
          executable: records[side].cli.path,
          args,
          checkWitness: true,
          expectedCliSha256: records[side].cli.sha256,
          validate(sample) {
            assert.equal(sample.packet.status, 1);
            assert.equal(sample.packet.stderr, "");
            assert.deepEqual(fullPacket(Buffer.from(sample.packet.stdout)), expected);
          },
          cwd: input,
          env,
          rawDir: join(owner, "raw"),
          timeoutMs: 120000,
        });
        assert(invocationSucceeded(control, true));
        assert.equal(control.receipt.status, 1);
        const controlBytes = readFileSync(join(owner, "raw/stdout.bin"));
        new TextDecoder("utf-8", { fatal: true }).decode(controlBytes);
        assert.equal(readFileSync(join(owner, "raw/stderr.bin")).length, 0);
        assert.deepEqual(fullPacket(controlBytes), expected);
      }
    function normalize(p: Packet): Packet {
      if (task.id === "compile") {
        assert.equal(p.status, 0);
        assert.equal(p.stdout, "");
        assert.match(p.stderr, /^\u001b\[32m✓ 1000 files compiled in \d+\.\d{4}s\u001b\[0m\n$/u);
        return { ...p, stderr: p.stderr.replace(/ in \d+\.\d{4}s/u, " in <duration>s") };
      }
      if (task.id.startsWith("fmt")) {
        const lines = p.stderr.trimEnd().split("\n");
        const rows = lines.filter((line) => line.startsWith("Would reformat: "));
        assert.equal(new Set(rows).size, rows.length);
        assert.match(p.stderr, /Found 1000 file\(s\)/u);
        assert.match(p.stderr, /Checked 1000 file\(s\)/u);
        return {
          ...p,
          stderr:
            [...lines.filter((line) => !line.startsWith("Would reformat: ")), ...rows.sort()].join(
              "\n",
            ) + "\n",
        };
      }
      if (task.id.startsWith("lint")) {
        const value: unknown = JSON.parse(p.stdout);
        assert(Array.isArray(value) && value.length === 1000);
        const files: string[] = [];
        let errors = 0;
        for (const row of value) {
          assert(
            row &&
              typeof row === "object" &&
              typeof row.file === "string" &&
              Array.isArray(row.messages),
          );
          assert(Number.isSafeInteger(row.errorCount) && Number.isSafeInteger(row.warningCount));
          assert.equal(
            row.errorCount,
            row.messages.filter(
              (message: unknown) =>
                message &&
                typeof message === "object" &&
                "severity" in message &&
                message.severity === 2,
            ).length,
          );
          assert.equal(row.warningCount, 0);
          errors += row.errorCount;
          files.push(row.file.replace(/^\.\//u, ""));
        }
        assert.deepEqual(files.sort(), [...corpus.sfcFiles].sort());
        assert.equal(p.status, errors > 0 ? 1 : 0);
        assert.equal(p.stderr, "");
      }
      if (isCheck) {
        assert.deepEqual(fullPacket(Buffer.from(p.stdout)), expected);
        assert.deepEqual(
          fullPacket(Buffer.from(p.stdout))
            .files.filter((file) => file.file.endsWith(".vue"))
            .map((file) => file.file)
            .sort(),
          [...corpus.sfcFiles].sort(),
        );
        assert.equal(p.status, 1);
        assert.equal(p.stderr, "");
      }
      return p;
    }
    let expectedNormalized: Packet | undefined;
    const run = async (side: Side, id: string) => {
      const result = await invoke({
        binary: records[side].cli.path,
        args,
        cwd: input,
        env,
        owner: join(out, "timing", task.id, id),
        checkWitness: isCheck,
        validate(sample) {
          sample.packet = normalize(sample.packet);
          if (expectedNormalized)
            assert.deepEqual(sample.packet, expectedNormalized, `${task.id}/${id}`);
        },
      });
      const receipt = readJson(result.receipt, isCacheReceipt);
      assert.equal(receipt.cache.emptyBefore, true);
      assert.equal(existsSync(receipt.cache.root), false);
      assert.equal(nativeRoots.has(receipt.cache.root), false);
      nativeRoots.add(receipt.cache.root);
      return result;
    };
    const baseline = await run("base", "initial-base");
    expectedNormalized = baseline.packet;
    const candidate = await run("head", "initial-head");
    assert.deepEqual(candidate.packet, baseline.packet, task.id);
    const schedule = scheduled.find((item) => item.id === task.id);
    assert(schedule);
    const rows: Triplet<NativeSample>[] = [];
    for (const [index, order] of schedule.orders.entries()) {
      const values = {} as Record<Label, NativeSample>;
      for (const label of order) {
        values[label] = await run(label === "B" ? "head" : "base", `${index}-${label}`);
        assert.deepEqual(values[label].packet, baseline.packet, `${task.id} ${index} ${label}`);
      }
      rows.push({ index, order, ...values });
      writeJson(join(out, `${task.id}-partial.json`), rows);
    }
    const result = {
      ...summary(rows),
      baseMedianPeakRssKiB: median(rows.flatMap((row) => [row.A1.peakRssKiB, row.A2.peakRssKiB])),
      headMedianPeakRssKiB: median(rows.map((row) => row.B.peakRssKiB)),
    };
    const item = {
      name: `shipping-${task.id}`,
      kind: "actual-shipping-linux-gnu-cli-fresh-supported-cache-roots",
      args,
      env,
      packet: baseline.packet,
      triplets: rows,
      summary: result,
    };
    summaries.push({ name: item.name, kind: item.kind, summary: result });
    raw.push(item);
    writeJson(join(out, "observations.json"), raw);
    process.stdout.write(`${item.name} ${JSON.stringify(result)}\n`);
  }
  // Full artifact semantics outside the stats-only timing lane, with one shared output spelling.
  const outputs = join(out, "build-output");
  const inventory: ReturnType<typeof corpusInventory>[] = [];
  const buildCacheRoots: string[] = [];
  for (const side of sides) {
    const result = await invoke({
      binary: records[side].cli.path,
      args: [
        "build",
        ".",
        "--no-config",
        "--format",
        "json",
        "--threads",
        "1",
        "--slow-threshold",
        "18446744073709551615",
        "--output",
        outputs,
      ],
      cwd: input,
      env: observationEnvironment(1),
      owner: join(out, "build-artifacts", side),
      preserveSuccess: true,
    });
    assert.equal(result.packet.status, 0);
    const buildReceipt = readJson(result.receipt, isCacheReceipt);
    buildCacheRoots.push(buildReceipt.cache.root);
    const current = corpusInventory(outputs);
    assert.equal(current.files.length, 1000);
    assert(current.files.every((file) => file.path.endsWith(".json")));
    inventory.push(current);
    writeJson(join(out, `build-${side}-inventory.json`), current);
    renameSync(outputs, join(out, `build-output-${side}`));
  }
  assert.deepEqual(
    inventory[0]!.files,
    inventory[1]!.files,
    "all compiled JSON bytes/metadata must match",
  );
  assert.equal(corpusInventory(input).sha256, corpus.sha256);
  for (const side of sides) assert.equal(sha256(records[side].cli.path), records[side].cli.sha256);
  assert.equal(sha256(backend), "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4");
  assert.equal(buildCacheRoots.length, 2);
  await releaseVerifiedTransactionalOwners(buildCacheRoots);
  writeJson(join(out, "qualification.json"), {
    qualified: true,
    performanceQualified: false,
    corpus,
    backend,
    vue,
    normalization:
      "only source-owned build summary duration and fmt parallel file line order; raw Buffer outputs retained",
    rawCount: raw.length,
    summaries,
  });
  return { raw, summaries };
}
