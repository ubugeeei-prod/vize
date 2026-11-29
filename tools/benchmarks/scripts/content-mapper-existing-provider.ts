/** One source-bound existing-product observer. It never builds or publishes a native image. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cpus, totalmem } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  CHECKER_COUNT_PLAN,
  validateCheckerCountPlan,
  requireCheckerCountConsumers,
} from "./content-mapper-checker-count.ts";

import {
  hash,
  json,
  retainProvider,
  save,
  validateAuthority,
} from "./content-mapper-provider-custody.ts";
import {
  installConsumers,
  measure,
  capture,
  assertConsumerUnchanged,
  type Host,
} from "./content-mapper-provider-runtime.ts";
import { balancedOrders, median, PAIR_ORDER_SEED } from "./content-mapper-pair-report.ts";
import { requireHostIdentity, type HostIdentity } from "./content-mapper-replay-host-run.ts";
import { generateScaleProject, writeProject } from "./scale-project-generator.ts";
import { gate } from "./typecheck-scaling-gate.ts";
import { requireNativeInverse, refusalSource } from "./content-mapper-native-packet.ts";

// Discover only the explicitly named output before strict validation, so even
// an unknown-option rerun cannot leave that output's old success table eligible.
const hinted = parseArgs({
  options: { out: { type: "string" } },
  strict: false,
  allowPositionals: true,
}).values.out;
assert.ok(typeof hinted === "string");
const output = resolve(hinted);
// A failed rerun cannot leave either earlier successful presentation eligible.
const invalidate = (): void => {
  for (const file of ["summary.json", "summary.md"]) rmSync(join(output, file), { force: true });
};
if (existsSync(output)) invalidate();

try {
  const { values } = parseArgs({
    options: {
      authority: { type: "string" },
      out: { type: "string" },
      cohort: { type: "string", default: "existing-provider" },
    },
  });
  assert.ok(values.authority && values.out);
  assert.ok(values.cohort === "existing-provider" || values.cohort === "ts7-checkers16");
  const checkerCountCohort = values.cohort === "ts7-checkers16";
  mkdirSync(output, { recursive: false });
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.1");
  const git = (...args: string[]): string =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  const observer = git("rev-parse", "HEAD").trim();
  assert.equal(observer, process.env.GITHUB_SHA);
  assert.equal(
    observer,
    process.env.REVIEWED_OBSERVER_SHA,
    "dispatch must name the reviewed exact driver commit",
  );
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  const authority = json(resolve(values.authority));
  validateAuthority(authority);
  const checkerCountPlan = checkerCountCohort
    ? json(fileURLToPath(new URL("./content-mapper-checker-count-plan.json", import.meta.url)))
    : undefined;
  if (checkerCountCohort) {
    validateCheckerCountPlan(checkerCountPlan, hash(readFileSync(resolve(values.authority))));
    assert.equal(hash(readFileSync(process.execPath)), CHECKER_COUNT_PLAN.nodeSha256);
    save(join(output, "checker-count-plan.json"), checkerCountPlan);
  }
  assert.equal(authority.sourceHead, process.env.EXPECTED_PROVIDER_HEAD);
  const provider = await retainProvider(authority, output);
  const environment = { ...process.env };
  for (const key of ["GH_TOKEN", "GITHUB_TOKEN", "NPM_TOKEN", "NODE_AUTH_TOKEN"])
    delete environment[key];
  // Exact trees, not a possibly truncated compare API roster. No native build.
  execFileSync(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", authority.releaseSource, authority.source],
    { env: environment, stdio: "pipe" },
  );
  assert.equal(git("rev-parse", `${authority.source}^{tree}`).trim(), authority.tree);
  if (authority.providerKind === "private-release") {
    const frozen = authority.privateSource!;
    for (const [file, expected] of Object.entries({
      ...frozen.sourceFiles,
      ...frozen.sdkSources,
      ...frozen.emitterSources,
    }))
      assert.equal(
        hash(git("show", `${authority.source}:${file}`)),
        expected,
        `private source receipt differs from Git: ${file}`,
      );
  }
  const actualCommit = git("cat-file", "-p", authority.source);
  const parents = actualCommit
    .split("\n\n", 1)[0]!
    .split("\n")
    .filter((line) => line.startsWith("parent "));
  assert.ok(
    authority.source === authority.sourceHead || parents.includes(`parent ${authority.sourceHead}`),
  );
  writeFileSync(join(output, "actual-source-commit.txt"), actualCommit);
  writeFileSync(
    join(output, "all-source-differences.patch"),
    git("diff", "--binary", "--no-ext-diff", authority.releaseSource, authority.source),
  );
  writeFileSync(
    join(output, "all-source-differences.stat"),
    git("diff", "--stat", authority.releaseSource, authority.source),
  );
  for (const file of ["Cargo.toml", "npm/native/scripts/build-ci.mjs", "npm/cli/package.json"]) {
    writeFileSync(
      join(output, file.replaceAll("/", "__")),
      git("show", `${authority.source}:${file}`),
    );
  }
  const consumers = await installConsumers(
    provider,
    join(output, "consumers"),
    checkerCountCohort ? "source-only" : "public-source-public",
  );
  if (checkerCountCohort) requireCheckerCountConsumers(consumers);
  writeFileSync(
    join(output, "receiver-negative-controls.log"),
    execFileSync(
      process.execPath,
      ["--test", "tests/tooling/content-mapper-existing-provider.test.ts"],
      {
        env: {
          ...environment,
          VIZE_OBSERVER_TS6: join(consumers[0]!.root, "node_modules/ts6/lib/typescript.js"),
        },
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      },
    ),
  );
  const corpusRoot = realpathSync(join(output, "consumers"));
  const allCases = [
    { id: "vue-35", options: { kind: "vue", sfcs: 35, parityPlants: true } },
    { id: "vue-100", options: { kind: "vue", sfcs: 100, parityPlants: true } },
    { id: "vue-1000", options: { kind: "vue", sfcs: 1000, parityPlants: true } },
    { id: "giant-1-1000blocks", options: { kind: "giant", sfcs: 1, giantBlocks: 1000 } },
  ] as const;
  const cases = checkerCountCohort ? allCases.filter((item) => item.id === "vue-1000") : allCases;
  const ledger: Array<{ path: string; sha256: string }> = [];
  const projects = new Map<string, ReturnType<typeof generateScaleProject>>();
  const directories = new Map<string, string>();
  for (const item of cases) {
    const project = generateScaleProject(item.options);
    projects.set(item.id, project);
    const sorted = [...project.files].sort((a, b) => a[0].localeCompare(b[0]));
    const sourceBytes = sorted.map(([file, text]) => `${file}\0${text}\0`).join("");
    if (item.id === "vue-1000")
      assert.equal(
        hash(sourceBytes),
        "f6ac9b340df6ec78c303cd427fe758ad44c0c02798f7c0e57ec0fee74a53d12a",
      );
    for (const consumer of consumers) {
      const directory = join(consumer.root, "projects", item.id);
      writeProject(directory, project.files);
      writeFileSync(
        join(directory, "tsconfig.vize.json"),
        JSON.stringify({
          extends: "./tsconfig.json",
          compilerOptions: { incremental: false },
          contentMappers: [{ package: "vize", extensions: [".vue"] }],
        }),
      );
      directories.set(`${consumer.id}/${item.id}`, directory);
      for (const file of [...project.files.keys(), "tsconfig.vize.json"]) {
        const path = join(directory, file);
        ledger.push({ path, sha256: hash(readFileSync(path)) });
      }
    }
  }
  save(join(output, "authored-and-config-ledger.json"), ledger);
  const expected = new Map<string, HostIdentity>();
  const observations: any[] = [];
  const admit = (host: Host, corpus: string, sample: any): void => {
    const key = `${host}/${corpus}`,
      project = projects.get(corpus)!;
    requireHostIdentity(sample.identity, expected.get(key));
    expected.set(key, sample.identity);
    const authored = gate("tsc-vize-mapper", sample.diagnostics, project.plants);
    assert.equal(authored.ok, true, JSON.stringify(authored));
    sample.authoredControls = authored;
  };
  const firstCorpus = checkerCountCohort ? "vue-1000" : "vue-35";
  const firstHost: Host = checkerCountCohort ? "ts7-default" : "tsrs-fast";
  const countFor = (id: "A" | "B" | "C"): 16 | undefined =>
    checkerCountCohort && id === "B" ? 16 : undefined;
  // The first receiver image use is retained separately; no NAPI preload ran before it.
  for (const consumer of consumers) {
    const sample = measure(
      consumer,
      directories.get(`${consumer.id}/${firstCorpus}`)!,
      join(output, "evidence", "first-image", consumer.id),
      corpusRoot,
      firstHost,
      "first-image",
      countFor(consumer.id),
    );
    save(join(dirname(sample.receipt), "raw-observation.json"), {
      consumer: consumer.id,
      host: firstHost,
      corpus: firstCorpus,
      ...sample,
      cohortAdmissionPending: true,
    });
    admit(firstHost, firstCorpus, sample);
    observations.push({ consumer: consumer.id, host: firstHost, corpus: firstCorpus, ...sample });
    save(join(output, "raw-observations.json"), observations);
  }
  const hosts: Host[] = checkerCountCohort ? ["ts7-default"] : ["tsrs-fast", "ts7-default"];
  for (const item of cases)
    for (const host of hosts) {
      const orders = balancedOrders(consumers, 0, PAIR_ORDER_SEED);
      for (let order = 0; order < orders.length; order++)
        for (const consumer of orders[order]!) {
          const sample = measure(
            consumer,
            directories.get(`${consumer.id}/${item.id}`)!,
            join(output, "evidence", host, item.id, String(order), consumer.id),
            corpusRoot,
            host,
            "balanced",
            countFor(consumer.id),
          );
          save(join(dirname(sample.receipt), "raw-observation.json"), {
            consumer: consumer.id,
            host,
            corpus: item.id,
            order,
            ...sample,
            cohortAdmissionPending: true,
          });
          admit(host, item.id, sample);
          observations.push({ consumer: consumer.id, host, corpus: item.id, order, ...sample });
          save(join(output, "raw-observations.json"), observations);
        }
    }
  const shape: any[] = [];
  if (!checkerCountCohort) {
    // Full native packet custody is an untimed contrast, never part of a wall result.
    const parser = (
      await import(
        pathToFileURL(join(consumers[0]!.root, "node_modules/ts6/lib/typescript.js")).href
      )
    ).default;
    const giant = projects.get("giant-1-1000blocks")!;
    const authoredGiant = giant.files.get("src/App.vue")!;
    const refusal = refusalSource(authoredGiant);
    for (const host of hosts) {
      const packets = new Map<string, any>();
      for (const consumer of consumers) {
        const result = capture(
          consumer,
          directories.get(`${consumer.id}/giant-1-1000blocks`)!,
          join(output, "packets", host, consumer.id),
          corpusRoot,
          host,
        );
        admit(host, "giant-1-1000blocks", result);
        const proof = json(result.nativeProof);
        assert.equal(proof.imageSha256, consumer.image.sha256);
        if (consumer.id === "B") assert.equal(proof.token, authority.image.token);
        packets.set(consumer.id, result);
      }
      const head = consumers.find((consumer) => consumer.id === "B")!;
      const control = join(head.root, "projects", "giant-refusal");
      const files = new Map(giant.files);
      files.set("src/App.vue", refusal.text);
      writeProject(control, files);
      writeFileSync(
        join(control, "tsconfig.vize.json"),
        readFileSync(join(directories.get("B/giant-1-1000blocks")!, "tsconfig.vize.json")),
      );
      const result = capture(
        head,
        control,
        join(output, "packets", host, "B-refusal"),
        corpusRoot,
        host,
      );
      const refusalProof = json(result.nativeProof);
      assert.equal(refusalProof.imageSha256, head.image.sha256);
      assert.equal(refusalProof.token, authority.image.token);
      requireHostIdentity(result.identity, expected.get(`${host}/giant-1-1000blocks`));
      const originalPacket = packets.get("B");
      assert.equal(
        json(join(originalPacket.packetDirectory, "request.json")).params.content,
        authoredGiant,
      );
      assert.equal(json(join(result.packetDirectory, "request.json")).params.content, refusal.text);
      const inverse = requireNativeInverse(
        parser,
        authoredGiant,
        json(join(originalPacket.packetDirectory, "result.json")),
        json(join(result.packetDirectory, "result.json")),
      );
      shape.push({
        host,
        original: originalPacket.packetDirectory,
        refusal: result.packetDirectory,
        inverse,
      });
      save(join(output, "native-shape-and-inverse.json"), shape);
    }
  }
  if (checkerCountCohort) {
    requireCheckerCountConsumers(consumers);
    assert.equal(observations.filter((row) => row.phase === "first-image").length, 3);
    assert.equal(observations.filter((row) => row.phase === "balanced").length, 18);
    assert.equal(observations.length, 21);
    assert.deepEqual(
      balancedOrders(
        consumers.map((item) => item.id),
        0,
        PAIR_ORDER_SEED,
      ),
      CHECKER_COUNT_PLAN.orders,
    );
  }
  for (const file of ledger)
    assert.equal(
      hash(readFileSync(file.path)),
      file.sha256,
      `authored input changed: ${file.path}`,
    );
  for (const consumer of consumers) assertConsumerUnchanged(consumer);
  const cells = cases.flatMap((item) =>
    hosts.map((host) => ({
      corpus: item.id,
      host,
      consumers: consumers.map((consumer) => {
        const rows = observations.filter(
          (row) =>
            row.phase === "balanced" &&
            row.corpus === item.id &&
            row.host === host &&
            row.consumer === consumer.id,
        );
        assert.equal(rows.length, 6);
        return {
          consumer: consumer.id,
          samples: rows.length,
          medianWallMs: median(rows.map((row) => row.wallMs)),
          maxWallMs: Math.max(...rows.map((row) => row.wallMs)),
          everyRecordedWallWithin500ms: rows.every((row) => row.wallMs <= 500),
          medianRawCpuSeconds: median(
            rows.map((row) => row.resources.userSeconds + row.resources.systemSeconds),
          ),
          maximumRawRssKiB: Math.max(...rows.map((row) => row.resources.maxRssKiB)),
        };
      }),
    })),
  );
  const summary = {
    schema: checkerCountCohort
      ? "vize.ts7-checker-count-observation.v1"
      : "vize.existing-provider-cold-observation.v1",
    checkerCountPlan,
    observer,
    authority,
    machine: {
      platform: process.platform,
      arch: process.arch,
      cpu: cpus()[0]?.model,
      cpus: cpus().length,
      totalmem: totalmem(),
    },
    scope: checkerCountCohort
      ? "One fixed source7225 NAPI/CLI/SDK and exact officialTS7 binary; A/C unchanged default checker count versus B --checkers16. Configuration attribution only; no product default change or full P1/release/500ms admission."
      : "One same-host official public0.815 versus exact existing source NAPI/npm delivery plus independent official A/A image. All source/profile/SDK/JS differences retained; no single-PR causal attribution or full P1/release/500ms admission.",
    cacheScope:
      "Fresh process and physically external empty application caches per sample; Node/config/incremental caches disabled. OS page caches are not evicted. First image use retained separately.",
    diagnosticScope:
      "Authored file/line/allowed-code/multiplicity/status gate plus exact within-host full diagnostic identity across all variants/replicates; relative fingerprints are not independent message/range goldens.",
    resourceScope:
      "Raw GNU time user/system/maxRSS observations retained; supervisor overhead included in whole wall. Not concurrent process-tree RSS/PSS qualification.",
    seed: PAIR_ORDER_SEED,
    balancedOrders: balancedOrders(
      consumers.map((consumer) => consumer.id),
      0,
      PAIR_ORDER_SEED,
    ),
    observations,
    cells,
    nativeShapeAndInverse: shape,
    admission: {
      wholeCohortIdentity: true,
      nativeSourceShapeAndInverse: checkerCountCohort ? null : true,
      p112093Complete: false,
      release: false,
    },
  };
  save(join(output, "summary.json"), summary);
  const lines = [
    checkerCountCohort
      ? "# Same-source official TS7 checker-count observations"
      : "# Existing source NAPI delivery observations",
    "",
    summary.scope,
    "",
    "First-image samples are retained separately. The table uses six balanced application-cache-cold samples per consumer; it is not full P1/500ms admission.",
    "",
    checkerCountCohort
      ? "| Case | Host | Default A median/max ms | Checkers16 B median/max ms | Default C median/max ms | B every recorded wall ≤500ms |"
      : "| Case | Host | Official A median/max ms | Source B median/max ms | Official C median/max ms | B every recorded wall ≤500ms |",
    "|---|---|---:|---:|---:|:---:|",
  ];
  for (const cell of cells) {
    const values = cell.consumers.map(
      (row) => `${row.medianWallMs.toFixed(2)}/${row.maxWallMs.toFixed(2)}`,
    );
    lines.push(
      `| ${cell.corpus} | ${cell.host} | ${values.join(" | ")} | ${cell.consumers[1]!.everyRecordedWallWithin500ms} |`,
    );
  }
  writeFileSync(join(output, "summary.md"), `${lines.join("\n")}\n`);
} catch (error) {
  invalidate();
  save(join(output, "failure.json"), {
    error: String(error),
    stack: (error as Error).stack,
    timingSummaryWithheld: true,
  });
  throw error;
}
