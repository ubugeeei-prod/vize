import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  array,
  hash,
  native as checkedNative,
  object,
  pathArguments,
  prepared as checkedPrepared,
  read,
  string,
  tree,
  verifyInstalled,
  verifyHarness,
  verifyPathCustody,
} from "./vite-source-pair-data.ts";
import { Runtime } from "./vite-source-pair-runtime.ts";
import { devReceipts } from "./vite-source-pair-dev-receipts.ts";

const preparedPath = path.resolve(process.argv[2]);
const output = path.dirname(preparedPath);
const prepared = checkedPrepared(read(preparedPath));
const runtime = new Runtime(path.join(output, "verify-processes"), 10);
try {
  const resultPath = path.join(output, "receipts/result.json");
  assert.ok(fs.existsSync(resultPath), "missing/failed preparation cannot qualify a pair");
  const result = object(read(resultPath));
  const status = object(result.status),
    observedRows = array(result.observed).map(object),
    records = array(result.records).map(object),
    processes = array(result.processes).map(object),
    micro = array(result.micro);
  verifyInstalled(prepared, true);
  for (const role of ["base", "head"]) {
    assert.deepEqual(tree(prepared.variants[role].directory), prepared.variants[role].files);
    const source = prepared.source[role];
    assert.equal(
      (
        await runtime.run(
          ["git", "rev-parse", "HEAD"],
          source.root,
          "source-" + role + "-ref",
          {},
          false,
        )
      ).stdout.trim(),
      source.ref,
    );
    assert.equal(
      (
        await runtime.run(
          ["git", "status", "--porcelain", "--untracked-files=no"],
          source.root,
          "source-" + role + "-status",
          {},
          false,
        )
      ).stdout.trim(),
      "",
    );
  }
  for (const [file, digest] of Object.entries(prepared.hmrOracleOwners))
    for (const role of ["base", "head"])
      assert.equal(
        hash(path.join(prepared.source[role].root, file)),
        digest,
        "frozen phase oracle owner: " + file,
      );
  verifyHarness(prepared, path.join(output, "frozen-harness"));
  assert.equal(hash(path.join(prepared.consumer, "package-lock.json")), prepared.consumerLock);
  for (const name of ["NAPI_RS_NATIVE_LIBRARY_PATH", "NAPI_RS_FORCE_WASI"])
    delete process.env[name];
  const require = createRequire(path.join(prepared.consumer, "package.json"));
  const nativeValue: unknown = require("@vizejs/native");
  const native = checkedNative(nativeValue);
  assert.equal(native.getNativeBuildToken(), prepared.native.token);
  assert.equal(
    native,
    checkedNative(
      require(path.join(path.dirname(require.resolve("@vizejs/native")), prepared.native.binding)),
    ),
  );
  assert.equal(
    hash(path.join(path.dirname(require.resolve("@vizejs/native")), prepared.native.binding)),
    prepared.native.binaryHash,
  );
  let classifications = 0,
    paths = 0;
  for (const observed of observedRows.filter((row) => row.kind === "build")) {
    const stem = path.join(
      output,
      `receipts/build-${observed.mode}-${observed.modules}-${observed.role}-observed-counts.json`,
    );
    const vectors = array(read(stem + ".classifications.json")),
      counts = object(observed.native);
    assert.equal(hash(stem + ".classifications.json"), counts.classificationSha256);
    assert.equal(vectors.length, counts.classificationRows);
    for (const vector of vectors) {
      const v = object(vector),
        id = string(v.id);
      assert.deepEqual(native.classifyVitePluginRequest(id), v.facts, id);
      classifications++;
    }
    const pathVectors = verifyPathCustody(stem, counts);
    for (const [input, answer] of pathVectors) {
      const args: unknown = JSON.parse(string(input));
      assert.equal(native.resolveViteVuePath(...pathArguments(args)), answer, string(input));
      paths++;
    }
  }
  for (const row of processes) assert.equal(row.allOwnChildrenExited, true, string(row.tag));
  assert.equal(
    status.allOwnChildrenExited,
    true,
    "controller cleanup must finish before verification",
  );
  const preparation = object(read(path.join(output, "prepare-status.json")));
  assert.equal(preparation.complete, true);
  for (const row of array(preparation.processes).map(object))
    assert.equal(row.allOwnChildrenExited, true, string(row.tag));
  const buildRows = records.filter((row) => row.kind === "build");
  const devRows = records.filter((row) => row.kind === "dev");
  let replayedDevPhases = 0;
  const expectedDev = new Map<string, unknown>();
  const expectedDevWork = new Map<string, unknown>();
  for (const row of [...observedRows, ...devRows].filter((entry) => entry.kind === "dev")) {
    const tag = string(row.tag),
      stdout = fs.readFileSync(path.join(output, "receipts", tag + ".stdout.log"), "utf8");
    const parsed: unknown = JSON.parse(
      stdout
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .at(-1) ?? "null",
    );
    const pair = devReceipts(
      object(parsed),
      path.join(output, "receipts", tag + "-vectors"),
      prepared.consumer,
      row.cohort === "observed",
    );
    const key = String(row.mode) + "-" + String(row.modules);
    if (expectedDev.has(key))
      assert.deepEqual(pair.answers, expectedDev.get(key), "fresh full dev-packet replay differs");
    else expectedDev.set(key, pair.answers);
    if (row.cohort === "observed") {
      if (expectedDevWork.has(key))
        assert.deepEqual(
          pair.counts,
          expectedDevWork.get(key),
          "fresh full dev Native argument/file vectors differ",
        );
      else expectedDevWork.set(key, pair.counts);
    }
    replayedDevPhases += 5;
  }
  const complete =
    status.state === "COMPLETE_REVIEW_REQUIRED" &&
    !status.stopReason &&
    micro.length === 16 &&
    buildRows.length === 100 &&
    devRows.length === 60 &&
    observedRows.length === 16;
  const increased = [
    ...array(status.buildSummary ?? []).map(object),
    ...array(status.devSummary ?? []).map(object),
  ].filter(
    (row) =>
      Object.values(object(row.repeatedIncrease)).some(Boolean) ||
      Object.values(object(row.repeatedPhaseIncrease ?? {})).some(Boolean),
  );
  const decision = {
    decision: complete && increased.length === 0 ? "REVIEW_REQUIRED" : "HOLD",
    acceptance:
      "NONE; this workflow verifies receipts. Root must assess all CPU/RSS/wall/phase/AA cells and final merged-source qualification separately.",
    scope:
      "One isolated Linux source-pair job, same optimized Native image. No Windows13795/physical-pnpm/public-release acceptance.",
    productBase: prepared.source.base.ref,
    productHead: prepared.source.head.ref,
    native: prepared.native,
    complete,
    stopReason: status.stopReason ?? null,
    repeatedIncrease: increased,
    retainedCounts: {
      micro: micro.length,
      buildTimed: buildRows.length,
      devTimed: devRows.length,
      observed: observedRows.length,
      generationHelpers: processes.filter((row) => string(row.tag).startsWith("generate-")).length,
    },
    independentNativeReplay: { classifications, paths, allFieldsAndPathResultsEqual: true },
    independentDevPacketReplay: {
      phases: replayedDevPhases,
      rawCodeGraphWitnessesCanonicalBodiesAndFullVectorsEqual: true,
    },
  };
  fs.writeFileSync(path.join(output, "decision.json"), JSON.stringify(decision, null, 2) + "\n");
  const retained = [
    "prepare.json",
    "prepare-status.json",
    "decision.json",
    ...fs.readdirSync(output).filter((file) => file.endsWith(".log")),
  ];
  for (const item of Object.values(prepared.tarballs)) {
    assert.equal(hash(item.file), item.sha256);
    retained.push(path.relative(output, item.file));
  }
  for (const folder of [
    "receipts",
    "frozen-harness",
    "image-base",
    "image-head",
    "prepare-processes",
    "verify-processes",
  ])
    for (const file of Object.keys(tree(path.join(output, folder))))
      retained.push(folder + "/" + file);
  const manifest = retained.sort().map((file) => ({
    file,
    bytes: fs.statSync(path.join(output, file)).size,
    sha256: hash(path.join(output, file)),
  }));
  fs.writeFileSync(
    path.join(output, "manifest.json"),
    JSON.stringify({ files: manifest }, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      decision: decision.decision,
      complete,
      classifications,
      paths,
      repeatedIncrease: increased,
    }),
  );
  verifyInstalled(prepared, true);
  verifyHarness(prepared, path.join(output, "frozen-harness"));
} finally {
  await runtime.close();
}
