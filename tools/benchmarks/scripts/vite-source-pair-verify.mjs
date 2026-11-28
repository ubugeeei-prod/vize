import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const preparedPath = path.resolve(process.argv[2]);
const output = path.dirname(preparedPath);
const hash = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const tree = (directory) =>
  Object.fromEntries(
    fs
      .readdirSync(directory, { recursive: true })
      .sort()
      .filter((file) => fs.statSync(path.join(directory, file)).isFile())
      .map((file) => [file, hash(path.join(directory, file))]),
  );
const prepared = JSON.parse(fs.readFileSync(preparedPath));
const resultPath = path.join(output, "receipts/result.json");
assert.ok(fs.existsSync(resultPath), "missing/failed preparation cannot qualify a pair");
const result = JSON.parse(fs.readFileSync(resultPath));
for (const role of ["base", "head"]) {
  assert.deepEqual(tree(prepared.variants[role].directory), prepared.variants[role].files);
  const source = prepared.source[role];
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: source.root, encoding: "utf8" }).trim(),
    source.ref,
  );
  assert.equal(
    execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
      cwd: source.root,
      encoding: "utf8",
    }).trim(),
    "",
  );
}
assert.deepEqual(tree(path.join(output, "frozen-harness")), prepared.harness);
assert.equal(hash(path.join(prepared.consumer, "package-lock.json")), prepared.consumerLock);
for (const name of ["NAPI_RS_NATIVE_LIBRARY_PATH", "NAPI_RS_FORCE_WASI"]) delete process.env[name];
const require = createRequire(path.join(prepared.consumer, "package.json"));
const native = require("@vizejs/native");
assert.equal(native.getNativeBuildToken(), prepared.native.token);
assert.equal(
  native,
  require(path.join(path.dirname(require.resolve("@vizejs/native")), prepared.native.binding)),
);
assert.equal(
  hash(path.join(path.dirname(require.resolve("@vizejs/native")), prepared.native.binding)),
  prepared.native.binaryHash,
);
let classifications = 0,
  paths = 0;
for (const observed of result.observed.filter((row) => row.kind === "build")) {
  const stem = path.join(
    output,
    `receipts/build-${observed.mode}-${observed.modules}-${observed.role}-observed-counts.json`,
  );
  const vectors = JSON.parse(fs.readFileSync(stem + ".classifications.json"));
  assert.equal(hash(stem + ".classifications.json"), observed.native.classificationSha256);
  for (const { id, facts } of vectors) {
    assert.deepEqual(native.classifyVitePluginRequest(id), facts, id);
    classifications++;
  }
  const pathVectors = JSON.parse(fs.readFileSync(stem + ".paths.json"));
  assert.equal(hash(stem + ".paths.canonical.json"), observed.native.pathSha256);
  for (const [input, answer] of pathVectors) {
    assert.equal(native.resolveViteVuePath(...JSON.parse(input)), answer, input);
    paths++;
  }
}
for (const row of result.processes) assert.equal(row.allOwnChildrenExited, true, row.tag);
const buildRows = result.records.filter((row) => row.kind === "build");
const devRows = result.records.filter((row) => row.kind === "dev");
const complete =
  result.status.state === "COMPLETE_REVIEW_REQUIRED" &&
  !result.status.stopReason &&
  result.micro.length === 16 &&
  buildRows.length === 100 &&
  devRows.length === 60 &&
  result.observed.length === 16;
const increased = [
  ...(result.status.buildSummary ?? []),
  ...(result.status.devSummary ?? []),
].filter(
  (row) =>
    Object.values(row.repeatedIncrease).some(Boolean) ||
    Object.values(row.repeatedPhaseIncrease ?? {}).some(Boolean),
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
  stopReason: result.status.stopReason ?? null,
  repeatedIncrease: increased,
  retainedCounts: {
    micro: result.micro.length,
    buildTimed: buildRows.length,
    devTimed: devRows.length,
    observed: result.observed.length,
    generationHelpers: result.processes.filter((row) => row.tag.startsWith("generate-")).length,
  },
  independentNativeReplay: { classifications, paths, allFieldsAndPathResultsEqual: true },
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
for (const folder of ["receipts", "frozen-harness", "image-base", "image-head"])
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
