import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Runtime } from "./vite-source-pair-runtime.ts";
import {
  array,
  canonicalPaths,
  hash,
  object,
  read,
  string,
  tree,
  verifyInstalled,
  write,
  type Prepared,
  type Row,
  type Files,
} from "./vite-source-pair-data.ts";
import { phases, schedule, medians, increases } from "./vite-source-pair-statistics.ts";
import { devReceipts } from "./vite-source-pair-dev-receipts.ts";
export class Cohorts {
  readonly records: Row[] = [];
  readonly observed: Row[] = [];
  readonly micro: Row[] = [];
  readonly status: Row;
  readonly root: string;
  readonly p: Prepared;
  readonly output: string;
  readonly runtime: Runtime;
  constructor(p: Prepared, output: string, runtime: Runtime) {
    this.p = p;
    this.output = output;
    this.runtime = runtime;
    this.root = p.consumer;
    this.status = {
      source: p.source,
      state: "RUNNING",
      performanceAcceptance: "NONE; continuation gates are not equivalence proofs",
      stages: [],
    };
  }
  save(): void {
    write(path.join(this.output, "result.json"), {
      status: this.status,
      records: this.records,
      observed: this.observed,
      micro: this.micro,
      processes: this.runtime.rows,
    });
  }
  install(role: string): void {
    verifyInstalled(this.p);
    const image = this.p.variants[role],
      plugin = path.join(this.root, "node_modules/@vizejs/vite-plugin/dist");
    assert.deepEqual(tree(image.directory), image.files);
    assert.ok(!fs.lstatSync(plugin).isSymbolicLink());
    fs.rmSync(plugin, { recursive: true });
    fs.cpSync(image.directory, plugin, { recursive: true });
    assert.deepEqual(tree(plugin), image.files);
  }
  caches(): void {
    for (const name of [".vize", ".vite"]) {
      const cache = path.join(this.root, "node_modules", name);
      if (fs.existsSync(cache)) assert.ok(!fs.lstatSync(cache).isSymbolicLink());
      fs.rmSync(cache, { recursive: true, force: true });
    }
  }
  async generate(mode: string, modules: number, context: string): Promise<Files> {
    verifyInstalled(this.p);
    await this.runtime.run(
      [process.execPath, "generate.ts", "1000", "0", mode.split("-")[0], String(modules)],
      this.root,
      `generate-${context}-${mode}-${modules}`,
      {},
      false,
    );
    if (mode === "inline-absolute") {
      const app = path.join(this.root, "src/app.ts");
      fs.writeFileSync(
        app,
        fs
          .readFileSync(app, "utf8")
          .replaceAll(
            'from "./components/',
            "from " + JSON.stringify(path.join(this.root, "src/components") + "/").slice(0, -1),
          ),
      );
    }
    return tree(path.join(this.root, "src"));
  }
  nativeVectors(
    tag: string,
    kind: string,
  ): { counts: Row; classifications: unknown; paths: unknown } {
    const stem = path.join(this.output, tag + "-counts.json"),
      counts = object(read(stem));
    assert.equal(counts.token, this.p.native.token);
    assert.equal(counts.classifyCalls, 65027);
    assert.equal(counts.compileCalls, 8);
    assert.equal(counts.compileFiles, 1000);
    const classifications = array(read(stem + ".classifications.json"));
    assert.equal(classifications.length, counts.uniqueClassifications);
    const raw = read(stem + ".paths.json"),
      paths = canonicalPaths(raw);
    assert.equal(paths.length, 1000);
    assert.equal(new Set(paths.map((row) => string(row[0]))).size, 1000);
    assert.equal(counts.resolvePathCalls, 2000);
    assert.equal(counts.resolvePathAbsoluteCalls, kind === "inline-absolute" ? 2000 : 0);
    fs.writeFileSync(stem + ".paths.canonical.json", JSON.stringify(paths) + "\n");
    Object.assign(counts, {
      classificationRows: classifications.length,
      classificationSha256: hash(stem + ".classifications.json"),
      pathRows: paths.length,
      rawPathSha256: hash(stem + ".paths.json"),
      pathSha256: hash(stem + ".paths.canonical.json"),
    });
    return { counts, classifications, paths };
  }
  async builds(): Promise<boolean> {
    const summaries: Row[] = [];
    for (const [mode, modules] of [
      ["inline", 1],
      ["local", 1],
      ["barrel", 200],
      ["barrel", 800],
      ["inline-absolute", 1],
    ] as const) {
      const inputs = await this.generate(mode, modules, "build"),
        rows: Row[] = [];
      let prior: ReturnType<Cohorts["nativeVectors"]> | undefined, expected: Files | undefined;
      for (const role of ["base", "head"]) {
        this.install(role);
        this.caches();
        const tag = `build-${mode}-${modules}-${role}-observed`;
        const { metrics } = await this.runtime.run(
          [
            process.execPath,
            "--import",
            "./count-build-cache.ts",
            "node_modules/vite/bin/vite.js",
            "build",
            "--app",
          ],
          this.root,
          tag,
          { P1_REQUEST_RECEIPT: path.join(this.output, tag + "-counts.json") },
          true,
          true,
        );
        const packet = this.nativeVectors(tag, mode);
        if (prior)
          assert.deepEqual(packet, prior, "full Native work/classification/path payload mismatch");
        prior = packet;
        const outputs = tree(path.join(this.root, "dist"));
        if (expected) assert.deepEqual(outputs, expected);
        expected = outputs;
        fs.cpSync(path.join(this.root, "dist"), path.join(this.output, tag + "-dist"), {
          recursive: true,
        });
        this.observed.push({
          kind: "build",
          mode,
          modules,
          role,
          native: packet.counts,
          inputs,
          outputs,
          instrumentedResource: metrics,
        });
        this.save();
      }
      for (const { cohort, round, order } of schedule())
        for (const label of order) {
          this.install(label.split("-")[0]);
          this.caches();
          const { metrics } = await this.runtime.run(
            [process.execPath, "node_modules/vite/bin/vite.js", "build", "--app"],
            this.root,
            `build-${mode}-${modules}-${cohort}-${round}-${label}`,
          );
          assert.deepEqual(tree(path.join(this.root, "dist")), expected);
          const row = { kind: "build", mode, modules, cohort, round, label, ...metrics };
          this.records.push(row);
          rows.push(row);
          this.save();
        }
      assert.deepEqual(tree(path.join(this.root, "src")), inputs);
      summaries.push({
        mode,
        modules,
        repeatedIncrease: increases(rows),
        medians: Object.fromEntries(
          ["cpuSeconds", "rssBytes", "wallMs"].map((metric) => [metric, medians(rows, metric)]),
        ),
      });
    }
    this.status.buildSummary = summaries;
    return !summaries.some((row) => Object.values(object(row.repeatedIncrease)).some(Boolean));
  }
  async dev(): Promise<void> {
    const summaries: Row[] = [];
    for (const [mode, modules] of [
      ["local", 1],
      ["barrel", 200],
      ["barrel", 800],
    ] as const) {
      const inputs = await this.generate(mode, modules, "dev"),
        rows: Row[] = [];
      let expected: Row | undefined, nativeWork: Row | undefined;
      for (const { cohort, round, order } of [
        { cohort: "observed", round: 0, order: ["base", "head"] },
        ...schedule(),
      ])
        for (const label of order) {
          this.install(label.split("-")[0]);
          this.caches();
          const tag = `dev-${mode}-${modules}-${cohort}-${round}-${label}`;
          const argv = [
            process.execPath,
            ...(cohort === "observed" ? ["--import", "./count-native.ts"] : []),
            "qualified-dev-bench.ts",
            "1000",
          ];
          const { metrics, stdout } = await this.runtime.run(
            argv,
            this.root,
            tag,
            { P1_DEV_VECTORS: path.join(this.output, tag + "-vectors") },
            true,
            cohort === "observed",
          );
          const json: unknown = JSON.parse(
            stdout
              .split("\n")
              .filter((line) => line.startsWith("{"))
              .at(-1) ?? "null",
          );
          const result = object(json),
            { answers: hashes, counts } = devReceipts(
              result,
              path.join(this.output, tag + "-vectors"),
              this.root,
              cohort === "observed",
            );
          for (const phase of phases) {
            const p = object(result[phase]);
            if (phase !== "firstLoad") {
              const count = phase.startsWith("oneComponent") ? 1 : 1000;
              assert.equal(p.clientReflects, count);
              assert.equal(p.ssrReflects, count);
              assert.equal(p.sawChange, true);
              assert.deepEqual(object(p.stale).client, []);
              assert.deepEqual(object(p.stale).ssr, []);
            }
          }
          if (expected) assert.deepEqual(hashes, expected);
          expected = hashes;
          const row: Row = {
            kind: "dev",
            mode,
            modules,
            cohort,
            round,
            label,
            ...metrics,
            startMs: result.startMs,
          };
          for (const phase of phases) {
            const p = object(result[phase]);
            for (const key of ["clientMs", "ssrMs", "entryClientMs", "entrySsrMs"])
              if (p[key] !== undefined) row[phase + "." + key] = p[key];
            if (phase !== "firstLoad") row[phase + ".watcherMs"] = p.watcherMs;
          }
          if (cohort === "observed") {
            for (const [phase, calls, files] of [
              ["firstLoad", 16, 2000],
              ["oneComponent", 2, 2],
              ["oneComponentRestore", 2, 2],
              ["sharedType", 16, 2000],
              ["sharedTypeRestore", 16, 2000],
            ] as const)
              assert.deepEqual(object(counts[phase]).native, { calls, files });
            if (nativeWork) assert.deepEqual(counts, nativeWork);
            nativeWork = counts;
            this.observed.push({ ...row, native: counts, outputs: hashes, inputs });
          } else {
            this.records.push(row);
            rows.push(row);
          }
          assert.deepEqual(tree(path.join(this.root, "src")), inputs);
          verifyInstalled(this.p);
          this.save();
        }
      const metrics = [
        "startMs",
        ...phases.flatMap((phase) =>
          [
            "clientMs",
            "ssrMs",
            "entryClientMs",
            "entrySsrMs",
            ...(phase === "firstLoad" ? [] : ["watcherMs"]),
          ].map((key) => phase + "." + key),
        ),
      ].filter((metric) => rows.every((row) => row[metric] !== undefined));
      const phaseMedians = Object.fromEntries(
        metrics.map((metric) => [metric, medians(rows, metric)]),
      );
      summaries.push({
        mode,
        modules,
        repeatedIncrease: increases(rows),
        medians: Object.fromEntries(
          ["cpuSeconds", "rssBytes", "wallMs"].map((metric) => [metric, medians(rows, metric)]),
        ),
        phaseMedians,
        repeatedPhaseIncrease: Object.fromEntries(
          Object.entries(phaseMedians).map(([metric, m]) => [
            metric,
            Math.min(m.head, m["head-control"]) > Math.max(m.base, m["base-control"]),
          ]),
        ),
      });
    }
    this.status.devSummary = summaries;
  }
}
