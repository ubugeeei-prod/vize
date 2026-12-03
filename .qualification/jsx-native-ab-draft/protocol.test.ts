/** Source/packet inventory controls only; importing the draft has no compiler side effects. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { draft, normalNapiOptions, proposedPairs, targets } from "./protocol.ts";

const directory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(directory, "../..");
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const json = (file: string) => JSON.parse(readFileSync(path.join(directory, file), "utf8"));
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repository, maxBuffer: 16 * 1024 * 1024 });

test("all 75 lifecycle files and six shared suppliers remain exact original bytes", () => {
  const inventory = json("kernel-inventory.json");
  assert.equal(inventory.commit, "3feac3de4fd045eb1d2427fccdd0b8aa730547fa");
  assert.equal(inventory.files.length, 75);
  const paths = git("ls-tree", "-r", "--name-only", inventory.commit, "--", ".qualification")
    .toString()
    .trim()
    .split("\n");
  assert.deepEqual(
    inventory.files.map((file: { path: string }) => file.path),
    paths,
  );
  for (const file of inventory.files) {
    const current = readFileSync(path.join(repository, file.path));
    assert.deepEqual(current, git("show", `${inventory.commit}:${file.path}`), file.path);
    assert.equal(current.length, file.bytes);
    assert.equal(sha256(current), file.sha256);
  }
  const supplier = JSON.parse(
    readFileSync(path.join(repository, ".qualification/observer-composition.json"), "utf8"),
  );
  assert.equal(supplier.supplier, "392b2e363fc3cbf3b3b5b45990d91963b9d6fc75");
  assert.equal(supplier.files.length, 6);
  for (const file of supplier.files) {
    const current = readFileSync(path.join(repository, file.path));
    assert.deepEqual(current, git("show", `${supplier.supplier}:${file.path}`), file.path);
    assert.equal(current.length, file.bytes);
    assert.equal(sha256(current), file.sha256);
  }
});
test("original historical controls retain exact raw packets, source hashes and 15 head modules", () => {
  for (const [file, expected] of [
    ["child-value-profile.rs", "17af4279aaf194226325c7268def05e67a5f2d545bb5dfde9b160113a641b8c7"],
    ["F4.raw.json", "bce6813137fd397511a9d4b925b06a69b872b805a00ab32736b0aa6b3a874886"],
    ["combined-plan.755.json", "868f2dcf96dfbadf6ca7a23a5f7de5f872e4ed3b9b4be0b45e9b4d162ce7a20f"],
    [
      "two-source-plan.original.json",
      "0e26bed80ae86410ea98a1478609e9fb9444d72532956c5c450207f976b27e57",
    ],
    ["head-code-packet.json", "49d1c6f96ede0a7d81f69985f91bf9a9efe4f37cb8ff3ebfac897d455cd24f51"],
  ])
    assert.equal(sha256(readFileSync(path.join(directory, "historical", file!))), expected, file);
  const raw = json("historical/F4.raw.json"),
    packet = json("historical/head-code-packet.json"),
    workloads = json("workloads.json");
  assert.equal(raw.rows.length, 15);
  assert.equal(packet.length, 15);
  assert.equal(workloads.rows.length, 15);
  for (const [index, row] of workloads.rows.entries()) {
    assert.equal(row.case, ["plain", "mixed", "slots"][Math.floor(index / 5)]);
    assert.equal(row.target, targets[index % 5]);
    const historical = raw.rows[index],
      module = packet[index];
    assert.deepEqual(
      [row.case, row.target, row.source, row.historicalCodeSha256],
      [historical.case, historical.target, historical.source, historical.outputs],
    );
    assert.equal(row.sourceSha256, sha256(row.source));
    assert.deepEqual(
      [module.case, module.target, module.source],
      [row.case, row.target, row.source],
    );
    assert.equal(sha256(module.code), historical.outputs.head);
    assert.equal(module.iterationsPerSample, 500);
  }
  assert.equal(
    workloads.normalNapiFullPackets,
    null,
    "no historical hash packet is invented into a normal public NAPI packet",
  );
});
test("20 original public preflight inputs and baseline bytes are pinned independently of timing", () => {
  const registration = json("preflight-source.json");
  assert.equal(registration.sourceCommit, "d8440544139f004a86b546d6c86c96e1b2a6e188");
  assert.equal(registration.files.length, 3);
  for (const file of registration.files) {
    const actual = git("show", `${registration.sourceCommit}:${file.path}`);
    assert.equal(actual.length, file.bytes);
    assert.equal(sha256(actual), file.sha256);
  }
  assert.deepEqual(
    registration.files.slice(0, 2).map((file: { sha256: string }) => file.sha256),
    [
      draft.publicPreflight.originalInputsAndFullPackets.packetsSha256,
      draft.publicPreflight.originalInputsAndFullPackets.receiptSha256,
    ],
  );
  const original = JSON.parse(
    git("show", `${registration.sourceCommit}:${registration.files[0].path}`).toString(),
  );
  assert.equal(original.length, 20);
  assert.deepEqual(
    registration.sourceInput,
    original.map(({ id, source, sourceSha256, options }: Record<string, unknown>) => ({
      id,
      source,
      sourceSha256,
      options,
    })),
  );
  for (const row of registration.sourceInput) assert.equal(sha256(row.source), row.sourceSha256);
  assert.equal(draft.publicPreflight.totalCallsAcrossTwoImages, 40);
});
test("proposed ABBA and AA/HH schedule preserves all original per-row call counts", () => {
  assert.equal(proposedPairs.length, 24);
  assert.deepEqual(
    ["ab", "aa", "hh"].map((kind) => proposedPairs.filter((pair) => pair.kind === kind).length),
    [12, 6, 6],
  );
  for (let block = 0; block < 6; block++) {
    const pairs = proposedPairs.filter((pair) => pair.block === block);
    assert.deepEqual(
      pairs.filter((pair) => pair.kind === "ab").flatMap((pair) => pair.order),
      ["base", "head", "head", "base"],
    );
    assert.deepEqual(
      pairs.filter((pair) => pair.kind === "aa").map((pair) => pair.order),
      [["base", "base"]],
    );
    assert.deepEqual(
      pairs.filter((pair) => pair.kind === "hh").map((pair) => pair.order),
      [["head", "head"]],
    );
  }
  const count = draft.measurement.callsPerRow;
  assert.equal(count.initialUntimed + count.warmup + count.batches * count.timedPerBatch, 1551);
  assert.equal(15 * 1551, 23265);
  assert.equal(48 * 15 * 3 * 500, 1080000);
  assert.equal(48 * 23265, draft.measurement.proposedTotalCalls.total);
  assert.equal(draft.inference.ratioLimit, 1);
  assert.equal(draft.inference.regressionTolerance, 0);
  assert.equal(draft.sourcePins.base, null);
  assert.equal(draft.sourcePins.head, null);
  assert.equal(draft.execution, "HOLD");
  assert.equal(draft.inference.execution, "HOLD");
});
test("proposed17-endpoint rank12 bound has exact conservative family arithmetic", () => {
  const inference = draft.inference,
    selected = inference.chosenEndpointsAndFixedSampleInference;
  assert.equal(inference.primaryRows, 15);
  assert.equal(inference.primaryEndpoints, 17);
  assert.equal(draft.measurement.guardianWallAndRssPrimary, true);
  assert.equal(inference.familywiseAlpha, "1/20");
  assert.equal(inference.perEndpointAlpha, "1/340");
  const pairs = proposedPairs.filter((pair) => pair.kind === "ab");
  assert.equal(pairs.length, selected.abPairs);
  assert.equal(
    pairs.filter((pair) => pair.order[0] === "base").length,
    selected.orderBalance.baseThenHead,
  );
  assert.equal(
    pairs.filter((pair) => pair.order[0] === "head").length,
    selected.orderBalance.headThenBase,
  );
  assert.equal(selected.upperRankOneBased, 12);
  // n=12: rank11 tail=(choose(12,11)+choose(12,12))/2^12;
  // rank12 tail=choose(12,12)/2^12. This is arithmetic, not an observer.
  const outcomes = 2n ** 12n;
  assert.equal(outcomes, 4096n);
  assert(13n * 340n > outcomes, "rank11 cannot satisfy per-endpoint1/340");
  assert(1n * 340n <= outcomes, "rank12 tail1/4096 satisfies per-endpoint1/340");
  assert(17n * 20n <= outcomes, "union bound17/4096 <= familywise1/20");
  assert.equal(selected.exactOneSidedTail, "1/4096");
  assert.equal(inference.ratioLimit, 1);
  assert.equal(inference.regressionTolerance, 0);
  assert.equal(selected.reviewStatus, "PROPOSED FOR ROOT REVIEW; execution HOLD");
  assert.equal(draft.sourcePins.fourLockSha256, null);
  assert.equal(draft.publicPreflight.frozenActualHeadFullPackets, null);
  assert.equal(draft.cache.endpointSpecificWitnessAndEmptyRootPolicy, null);
  assert.deepEqual(draft.build.loaderAdmissionPrerequisites.rejectAmbientOverrides, [
    "NAPI_RS_NATIVE_LIBRARY_PATH",
    "NAPI_RS_FORCE_WASI",
    "VIZE_ALLOW_NATIVE_VERSION_MISMATCH",
  ]);
});
test("normal public target options preserve all five backend selections", () => {
  assert.deepEqual(targets.map(normalNapiOptions), [
    { lang: "jsx", jsxMode: "vdom", jsxCompat: "native", ssr: false, sourceMap: false },
    { lang: "jsx", jsxMode: "vdom", jsxCompat: "babel", ssr: false, sourceMap: false },
    { lang: "jsx", jsxMode: "vapor", jsxCompat: "native", ssr: false, sourceMap: false },
    { lang: "jsx", jsxMode: "vdom", jsxCompat: "native", ssr: true, sourceMap: false },
    { lang: "jsx", jsxMode: "vapor", jsxCompat: "native", ssr: true, sourceMap: false },
  ]);
});
