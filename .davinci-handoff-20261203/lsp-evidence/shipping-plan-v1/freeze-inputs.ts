/** Read-only Git/evidence inventory for this SOURCE-only proposal. No product commands. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROJECTS } from "./schedule.ts";

const repository = "/tmp/vize-davinci-lsp-20261202";
const destination = dirname(fileURLToPath(import.meta.url));
const base = "84748875ab04d3cf114faa33335ebf8f6f8e4150",
  head = "33e2e9a06563117e7fa87d02cb034e7d44e333ac";
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const git = (...args: string[]): Buffer =>
  execFileSync("git", args, { cwd: repository, timeout: 10000, maxBuffer: 32 * 1024 * 1024 });
const show = (ref: string, path: string): Buffer => git("show", `${ref}:${path}`);
const save = (name: string, data: unknown): void =>
  writeFileSync(join(destination, name), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
const object = (value: unknown): Record<string, unknown> => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
};

const names = git("ls-tree", "-r", "--name-only", base, "tests/tooling/support")
  .toString()
  .trim()
  .split("\n")
  .filter((name) => name.includes("/real-project-lsp-") || name.includes("/lsp/"));
names.push(
  "tests/_fixtures/vue-ecosystem-fixtures.json",
  "tests/differential/build-receipt.ts",
  "tools/ci/workflows/03-lsp-resources/scripts/build-the-shipped-linux-cli-recipe.sh",
  "tools/ci/workflows/03-lsp-resources/scripts/build-the-shipped-linux-cli-recipe.sh.pkl",
  "Cargo.toml",
  "crates/vize/Cargo.toml",
  "crates/vize/build.rs",
  ".cargo/config.toml",
  "rust-toolchain.toml",
  "package.json",
  "pnpm-lock.yaml",
  "crates/vize_canon/src/batch/virtual_project/identity.rs",
  "crates/vize_canon/src/batch/runtime_deps/vue.rs",
  "crates/vize_canon/src/batch/type_checker/installed_sources/persistent.rs",
  "crates/vize_canon/src/batch/type_checker/installed_storage.rs",
  "crates/vize_canon/src/batch/type_checker.rs",
  "crates/vize_canon/src/batch/virtual_project/project.rs",
);
const files = [...new Set(names)].sort().map((path) => {
  const bytes = show(base, path),
    candidate = show(head, path);
  assert.deepEqual(candidate, bytes, `owning support changed unexpectedly: ${path}`);
  return { path, bytes: bytes.length, sha256: sha(bytes), baseEqualsHead: true };
});
const registryBytes = show(base, "tests/_fixtures/vue-ecosystem-fixtures.json"),
  registry = object(JSON.parse(registryBytes.toString()));
assert(Array.isArray(registry.projects));
const projectRows = registry.projects;
const projects = PROJECTS.map((id) => {
  const value = projectRows.find((value: unknown) => object(value).id === id);
  const project = object(value);
  assert.equal(project.id, id);
  return project;
});
const donor = "3feac3de4fd045eb1d2427fccdd0b8aa730547fa";
const donors = ["owned-process-group.ts", "raw-command.ts", "raw-bytes.ts", "work-budget.ts"].map(
  (name) => {
    const path = `.qualification/${name}`,
      bytes = show(donor, path);
    return {
      source: donor,
      path,
      bytes: bytes.length,
      sha256: sha(bytes),
      transferHostedCredit: false,
    };
  },
);
const samplerSource = "7c7308a9e2b265e54cafea00448bd81a06f4546a";
const samplerPath = "tests/performance/support/current-baseline/sample-rss.ts",
  samplerBytes = show(samplerSource, samplerPath);
assert.equal(sha(samplerBytes), "4f678d5674206981cb2f8864849d025fc65c03cffa14c8f9a75966da7abaec2b");
const probePath = "/tmp/vize-lsp-route-profile.rs",
  probeBytes = readFileSync(probePath);
assert.equal(sha(probeBytes), "41e48c0877472164cf28da73f98c90b3ebada16924670e4e96640ba26daddb0e");

const oldRoot = "/tmp/vize-lsp-parser-storage-46954109336/retained-small/vize/vize";
const oldSummaryPath = join(oldRoot, "route-results/summary.json"),
  oldSummaryBytes = readFileSync(oldSummaryPath),
  oldSummary = object(JSON.parse(oldSummaryBytes.toString()));
assert(Array.isArray(oldSummary.summaries));
const oldAnalyses = oldSummary.summaries.map((value: unknown) => {
  const summary = object(value);
  assert(Array.isArray(summary.analyses));
  return {
    workload: summary.workload,
    fullPacketEqual: summary.fullPacketEqual,
    analyses: summary.analyses.map((value: unknown) => {
      const analysis = object(value);
      return {
        metric: analysis.metric,
        originalCalibrated: analysis.calibrated,
        originalAA: analysis.aa,
        positiveCandidateDeltas: analysis.positiveCandidateDeltas,
        repeatableIncrease: analysis.repeatableIncrease,
      };
    }),
  };
});
assert.deepEqual(
  oldAnalyses.map((value) => value.workload),
  ["runtime", "seed", "oversized", "unique", "repeat", "cap_miss"],
);
assert.equal(
  oldAnalyses
    .flatMap((value) => value.analyses)
    .filter((value) => value.repeatableIncrease === true).length,
  9,
);
const receipt = (name: string): unknown =>
  JSON.parse(readFileSync(join(oldRoot, `route-frozen/${name}/receipt.json`), "utf8"));
const historicalPaths = [
  "/tmp/vize-davinci-lsp-evidence-20261202/shard1/differential/lsp-sessions/17002-1-eqPlJV/client.bin",
  "/tmp/vize-davinci-lsp-evidence-20261202/shard1/differential/lsp-sessions/17002-1-eqPlJV/server.bin",
  "/tmp/vize-davinci-lsp-evidence-20261202/shard1/differential/lsp-sessions/17002-1-eqPlJV/observation.json",
  "/tmp/vize-lsp-primevue-wire-46777307163/artifact.zip",
  "/tmp/vize-lsp-primevue-wire-46777307163/archive-manifest.json",
  "/tmp/vize-lsp-primevue-wire-46777307163/audit-prime.json",
  "/tmp/vize-lsp-primevue-wire-46777307163/client.bin",
  "/tmp/vize-lsp-primevue-wire-46777307163/server.bin",
  "/tmp/vize-lsp-primevue-wire-46777307163/observation.json",
  "/tmp/vize-lsp-trace32-46902246316/wire/differential/lsp-sessions/28491-1-IWXtug/client.bin",
  "/tmp/vize-lsp-trace32-46902246316/wire/differential/lsp-sessions/28491-1-IWXtug/observation.json",
];
const historicalFiles = historicalPaths.map((path) => {
  const bytes = readFileSync(path),
    stat = statSync(path, { bigint: true });
  return {
    path,
    bytes: bytes.length,
    mode: (Number(stat.mode) & 0o777).toString(8),
    mtimeNs: stat.mtimeNs.toString(),
    sha256: sha(bytes),
  };
});
const callgraphPaths = [
  "real-project-lsp-audit.ts",
  "real-project-lsp-authored-oracle-session.ts",
  "real-project-lsp-authored-oracle.ts",
  "real-project-lsp-authored-utils.ts",
  "real-project-lsp-file-lifecycle-utils.ts",
  "real-project-lsp-file-lifecycle.ts",
  "real-project-lsp-importer-overlay.ts",
  "lsp/session.ts",
];
const oldCallgraphSource = "25dafde2ef926d0903cd03581d9e3f9362045c50";
const callgraph = callgraphPaths.map((suffix) => {
  const path = `tests/tooling/support/${suffix}`;
  assert.deepEqual(show(oldCallgraphSource, path), show(base, path));
  return {
    path,
    oldDiagnosticSource: oldCallgraphSource,
    baseEqualsOld: true,
    sha256: sha(show(base, path)),
  };
});

save("source-closure.json", {
  schema: "vize.normal-wire.source-closure.v1",
  base,
  head,
  noExecution: true,
  files,
  donors,
  sampler: {
    source: samplerSource,
    path: samplerPath,
    bytes: samplerBytes.length,
    sha256: sha(samplerBytes),
    defaultMs: 330000,
    explicitMs: 624000,
    transferHostedCredit: false,
  },
});
save("project-contracts.json", {
  source: base,
  registryPath: "tests/_fixtures/vue-ecosystem-fixtures.json",
  registrySha256: sha(registryBytes),
  entireOriginalProjectRows: projects,
});
save("historical-wire-proof.json", {
  schema: "vize.normal-wire.historical-attribution.v1",
  noCurrentPerformanceCredit: true,
  files: historicalFiles,
  unchangedCallgraph: callgraph,
  hoppscotchCritical:
    "first importer overlay definition; request10 after importer version3/copycreate",
  primevueCritical:
    "repaired dependency completion; request14 after dependency version4 and overlaycopydelete",
  successfulOldHoppscotch: { requests: 25, notifications: 27, clientMessages: 52 },
  currentPrimevueExecutionObserved: false,
});
save("old-cache-holds.json", {
  schema: "vize.normal-wire.old-holds.v1",
  run: 46954109336,
  productBase: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
  productHead: "38c52f3f94f087c11fc46e57ab7700bd198fea19",
  actualLibtestCarrierReceipts: { base: receipt("base"), head: receipt("candidate") },
  originalSummary: { path: oldSummaryPath, sha256: sha(oldSummaryBytes) },
  fixedTripletsPerWorkload: 81,
  allSamples: 1458,
  workloads: oldAnalyses,
  heldCells: 9,
  unchanged: true,
  noTransferTo33: true,
  caveat:
    "Original calibrated B-mean(A1,A2) median/95%bootstrap and whole-libtest HWM remain historical. Test inventory/image differences confound cache attribution; runtime has0parses yet+38us. No HWM/cache-size claim, compensation by repeat win, retry or source33credit.",
  archive: {
    path: "/tmp/vize-lsp-parser-controls-46954109336.zip",
    sha256: "7e203e8f7d0d8c71fe834aab6d0bf5b25cfacd7fc71314acca9ce05c374af281",
    files: 6685,
    reconstruction: "/tmp/vize-lsp-parser-storage-46954109336/receipt.json",
  },
});
writeFileSync(join(destination, "original-route-profile.rs"), probeBytes, { flag: "wx" });
