/** Prospective normal-CLI image closure; the original wall result stays untouched. */
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifyPrPerformanceBuildPair } from "./pr-performance-build.ts";
import { bytesHash, compareElfImages } from "./pr-performance-image-elf.ts";

const BASE = "ec062b5343ba8ce917b3c621124f6516ae05a0cb";
const HEAD = "7472da9b664c5419f50a061c45b8a754598b7b72";
export function imageClosure(options: {
  baseSource: string;
  headSource: string;
  baseBin: string;
  headBin: string;
  buildReceipts: string;
  out: string;
}) {
  assert.equal(options.baseSource, BASE, "frozen source-pair admission before any workload");
  assert.equal(options.headSource, HEAD, "frozen source-pair admission before any workload");
  const receipts = resolve(options.buildReceipts),
    out = resolve(options.out);
  const record = (value: unknown): Record<string, unknown> => {
    assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
    return value as Record<string, unknown>;
  };
  const pair = record(
    verifyPrPerformanceBuildPair(join(receipts, "base.json"), join(receipts, "head.json")),
  );
  const binary = (side: "base" | "head", expected: string) => {
    const receipt = record(pair[side]);
    assert.equal(receipt.sourceSha, expected);
    assert.equal(receipt.binary, resolve(side === "base" ? options.baseBin : options.headBin));
    const retained = record(receipt.retainedBinary);
    assert.equal(typeof retained.path, "string");
    const path = resolve(String(retained.path));
    assert.equal(path, join(receipts, side + ".json.binary", "vize"));
    const physical = lstatSync(path);
    assert.ok(physical.isFile() && !physical.isSymbolicLink());
    const bytes = readFileSync(path);
    assert.equal(bytes.length, retained.bytes);
    assert.equal(bytesHash(bytes), retained.sha256);
    assert.equal(retained.sha256, receipt.binarySha256);
    assert.equal(retained.bytes, receipt.binaryBytes);
    return bytes;
  };
  const comparison = compareElfImages(binary("base", BASE), binary("head", HEAD));
  mkdirSync(out, { recursive: false });
  for (const side of ["base", "head"] as const) {
    writeFileSync(
      join(out, `${side}-unwind-start-partitions.json`),
      JSON.stringify(comparison[side].unwindStartPartitions) + "\n",
      { flag: "wx" },
    );
  }
  const report = {
    schema: 1,
    source: { base: BASE, head: HEAD },
    outcome: comparison.wholeImagesEqual
      ? "whole-normal-cli-images-identical"
      : "different-images-hold",
    automaticClosureRequires:
      "entire nonempty actual normal CLI ELF bytes equal; no masking or path remap",
    original: {
      run: 47186348304,
      checkOneThreadRatio: 1.1037052238037106,
      status: "regression candidate; never rewritten",
    },
    newTimingDraws: 0,
    nativeWorkloadDraws: 0,
    recipe: pair,
    ...comparison,
    limits:
      "EH-header start partitions do not validate FDE pointers/ranges or named function identities. Entire executable-section comparisons cover every instruction/body/gap byte independently. Partial/section equality never closes this hold. Original ELFs were not retained; these are prospective builds.",
  };
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  writeFileSync(
    join(out, "summary.md"),
    `## Prospective normal CLI image closure\n\n${report.outcome}\n\nBase ${BASE}; head ${HEAD}.\n\nWhole images equal: ${comparison.wholeImagesEqual}. Executable sections equal: ${comparison.executableSectionsEqual}. Allocated sections equal: ${comparison.allocatedSectionsEqual}. EH-header start partitions equal: ${comparison.unwindStartPartitionsEqual}; no FDE/function identity is granted.\n\nDifferent sections: ${comparison.differingSections.join(", ") || "none"}.\n\nOriginal check (1T) +10.3705% candidate is retained. Zero new timing draws. Partial equality is HOLD; no masks or path remap. Full normal ELFs, source/build receipts and inventories are retained.\n`,
    { flag: "wx" },
  );
  console.log(
    JSON.stringify({
      outcome: report.outcome,
      newTimingDraws: 0,
      differingSections: comparison.differingSections,
    }),
  );
  assert.equal(
    comparison.wholeImagesEqual,
    true,
    "different-images-hold; retained raw ELF and inventories must be audited",
  );
  return report;
}
