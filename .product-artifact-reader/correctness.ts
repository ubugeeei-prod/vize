import assert from "node:assert/strict";
import { basename } from "node:path";
import {
  actualArtifact,
  cargoRows,
  oneLaw,
  realPackets,
} from "../.product-diagnostics/contract.ts";
import { Evidence } from "./evidence.ts";
import { expected, expectedBytes, type ArtifactPolicy } from "./policy.ts";
import { decode, hash, object } from "./state.ts";
export function correctness(e: Evidence, policy: ArtifactPolicy) {
  assert(policy.lane === "fx4" || policy.lane === "ref-value");
  const manifest = expected(policy.lane),
    count = policy.lane === "fx4" ? 29 : 34,
    sourceCount = policy.lane === "fx4" ? 60 : 65;
  assert.equal(
    manifest.source,
    policy.lane === "fx4"
      ? "1eeb313a6b27731e9b87a6e3958808070370bb8a"
      : "e10124ee5af29de36b86b65583bb0dc1aa3edb1b",
  );
  return checkCorrectnessCustody(e, expectedBytes(policy.lane), count, sourceCount);
}
/** Pure wire-custody validator. Production caller supplies only frozen local manifests above. */
export function checkCorrectnessCustody(
  e: Evidence,
  manifestBytes: Buffer,
  count: number,
  sourceCount: number,
) {
  const manifest: unknown = JSON.parse(decode(manifestBytes));
  object(manifest);
  assert.equal(manifest.total, count);
  assert.deepEqual(e.json("evidence/manifest.json"), manifest);
  assert.equal(e.source("evidence/source/", manifest), sourceCount);
  const receipt = e.json("evidence/receipt.json");
  assert.equal(receipt.status, "PASS");
  assert.equal(receipt.source, manifest.source);
  assert.equal(receipt.tree, manifest.tree);
  assert.equal(receipt.manifestSha256, hash(manifestBytes));
  object(receipt.runtime);
  const backendImage = e.image(receipt.runtime.retained);
  assert.equal(backendImage.name, "evidence/elf/corsa-7.0.2");
  object(manifest.runtime);
  assert.equal(backendImage.sha256, manifest.runtime.sha256);
  const backend = e.process("backend-version");
  assert.equal(backend.executable, receipt.runtime.original);
  assert.deepEqual(backend.args, ["--version"]);
  assert.equal(e.text("evidence/backend-version.stdout").trim(), manifest.runtime.version);
  assert.equal(e.row("evidence/backend-version.stderr").bytes, 0);
  const rust = e.process("rust-version");
  assert.equal(rust.executable, "rustc");
  assert.deepEqual(rust.args, ["--version", "--verbose"]);
  assert(e.text("evidence/rust-version.stdout").startsWith("rustc 1.100.0 "));
  assert(Array.isArray(manifest.targets) && Array.isArray(receipt.targets));
  assert.equal(manifest.targets.length, 3);
  assert.equal(receipt.targets.length, 3);
  const names = ["backend-version", "rust-version"],
    elfs = [backendImage],
    laws: string[] = [];
  let ignored = 0,
    nativeLaws = 0;
  for (const [index, input] of manifest.targets.entries()) {
    object(input);
    assert(
      Array.isArray(input.selector) &&
        Array.isArray(input.requiredFeatures) &&
        Array.isArray(input.laws),
    );
    const row: unknown = receipt.targets[index];
    object(row);
    assert.equal(row.package, input.package);
    object(row.elf);
    assert(Array.isArray(row.laws));
    assert.equal(row.laws.length, input.laws.length);
    const label = `target-${index}`,
      build = e.process(label + "-build");
    names.push(label + "-build");
    assert.equal(build.executable, "cargo");
    assert.deepEqual(build.args, [
      "test",
      "--locked",
      "--profile",
      "ci",
      "-p",
      input.package,
      ...input.selector,
      "--no-run",
      "--message-format=json-render-diagnostics",
    ]);
    const artifact = actualArtifact(
      cargoRows(e.text(`evidence/${label}-build.stdout`)),
      String(input.target),
      true,
      "ci",
      input.requiredFeatures as string[],
    );
    assert.deepEqual(row.artifact, artifact);
    assert.equal(row.elf.original, artifact.executable);
    assert(String(artifact.executable).startsWith(String(build.cwd) + "/target/ci/deps/"));
    const image = e.image(row.elf.retained);
    assert.equal(image.name, `evidence/elf/${input.package}-${input.target}`);
    elfs.push(image);
    const list = e.process(label + "-list");
    names.push(label + "-list");
    object(row.elf.retained);
    assert.equal(list.executable, row.elf.retained.path);
    assert.deepEqual(list.args, ["--list"]);
    const listing = e.text(`evidence/${label}-list.stdout`).split(/\r?\n/u);
    for (const [lawIndex, law] of input.laws.entries()) {
      object(law);
      assert(typeof law.name === "string" && typeof law.ignored === "boolean");
      assert.equal(listing.filter((line) => line === law.name + ": test").length, 1);
      const lawLabel = `${label}-law-${String(lawIndex).padStart(2, "0")}`,
        process = e.process(lawLabel);
      names.push(lawLabel);
      assert.equal(process.executable, row.elf.retained.path);
      assert.deepEqual(process.args, [
        law.name,
        "--exact",
        ...(law.ignored ? ["--ignored"] : []),
        "--nocapture",
        "--test-threads=1",
      ]);
      oneLaw(e.text(`evidence/${lawLabel}.stdout`), law.name);
      const saved: unknown = row.laws[lawIndex];
      object(saved);
      assert.equal(saved.name, law.name);
      assert.equal(saved.ignoredExplicitlySelected, law.ignored);
      if (law.realPackets) {
        nativeLaws++;
        realPackets(e.text(`evidence/${lawLabel}.stderr`));
        assert.equal(saved.realPositivePackets, 9);
        object(saved.realNegativePackets);
        assert.equal(saved.realNegativePackets.count, 18);
      } else {
        assert.equal(saved.realPositivePackets, null);
        assert.equal(saved.realNegativePackets, null);
      }
      if (law.ignored) ignored++;
      laws.push(law.name);
    }
  }
  assert.equal(laws.length, count);
  assert.equal(receipt.lawCount, count);
  assert.equal(ignored, 1);
  assert.equal(nativeLaws, 1);
  assert.equal(new Set(laws).size, count);
  assert.deepEqual(e.processNames(), names.sort());
  for (const label of names) {
    const process = e.process(label);
    object(process.environment);
    assert.equal(process.environment.RUSTUP_TOOLCHAIN, "1.100.0");
    assert.equal(process.environment.CARGO_BUILD_JOBS, "2");
    assert.equal(process.environment.INSTA_UPDATE, "no");
    assert.equal(process.environment.VIZE_TEST_REQUIRE_TSGO, "1");
    assert.equal(process.environment.VIZE_TEST_DISABLE_TSGO, null);
    assert.equal(process.environment.CORSA_PATH, receipt.runtime.original);
    assert.equal(process.environment.VIZE_TEST_TSGO_PATH, receipt.runtime.original);
  }
  const archivedElfs = [...e.members.values()]
    .filter((row) => row.elf)
    .map((row) => row.name)
    .sort();
  assert.deepEqual(archivedElfs, elfs.map((row) => row.name).sort());
  assert.equal(elfs.length, 4);
  return {
    scope:
      "focused correctness wire custody; official ZIP and frozen controller authentication are separate mandatory caller checks",
    source: manifest.source,
    tree: manifest.tree,
    laws,
    lawCount: count,
    sourceImages: sourceCount,
    rawRecords: names.length * 4,
    nativePositivePackets: 9,
    nativeNegativeArrays: 18,
    negativeAuthority:
      "exact source-bound law assertions plus genuine passed test, not separate fabricated runtime logs",
    elfs,
  };
}
