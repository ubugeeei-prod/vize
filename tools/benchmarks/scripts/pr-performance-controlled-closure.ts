/** A1/A2/B entire-image control; this never replaces the original timing outcome. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTROL_BASE,
  CONTROL_HEAD,
  CONTROL_EPOCH,
  controlledPins,
  validateControlledImages,
} from "./pr-performance-controlled-builds.ts";
export function controlledImageClosure(options: {
  baseSource: string;
  headSource: string;
  out: string;
}) {
  controlledPins(options.baseSource, options.headSource);
  const images = validateControlledImages(),
    a1 = images[0]!,
    a2 = images[1]!,
    b = images[2]!;
  const aa = a1.bytes.equals(a2.bytes),
    ab = a1.bytes.equals(b.bytes);
  const report = {
    schema: 1,
    mode: "prospective-common-path-epoch-A1-A2-B",
    source: { A1: CONTROL_BASE, A2: CONTROL_BASE, B: CONTROL_HEAD },
    outcome: aa && ab ? "all-three-whole-images-identical" : "three-image-control-hold",
    newControlledInput: {
      SOURCE_DATE_EPOCH: CONTROL_EPOCH,
      explanation:
        "new reproducible producer input; not the original observation recipe or recovered original ELF proof",
    },
    original: {
      advisoryRun: 47204917065,
      lintOneThreadPairedRatio: 1.052890241174925,
      checkOneThreadSingleRssRatio: 1.0736376824116307,
      embeddedCliElf: false,
      originalFailureRetained: true,
    },
    comparisons: { A1_A2_whole: aa, A1_B_whole: ab },
    newTimingDraws: 0,
    nativeProductInvocations: 0,
    acceptance:
      "all three positive, nonempty normal CLI ELF byte buffers equal, including code/data/metadata; no masks or remapping",
    images: images.map(({ bytes, ...row }) => row),
  };
  mkdirSync(options.out, { recursive: false });
  writeFileSync(join(options.out, "report.json"), JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
  });
  writeFileSync(
    join(options.out, "summary.md"),
    `## Controlled A1/A2/B normal CLI images\n\n${report.outcome}\n\nA1/A2 ${CONTROL_BASE}; B ${CONTROL_HEAD}. A/A whole equality ${aa}; A/B whole equality ${ab}.\n\nSame actual source/target lexical paths with fresh retained target epochs. SOURCE_DATE_EPOCH=${CONTROL_EPOCH} is a NEW controlled input, not the original recipe. All images/receipts retained; baked allocator date/time verified. Zero timing or product invocations; no masks or path remapping. Original lint1T +5.29% paired and check1T +7.36% single-RSS candidates remain retained; original artifact has no ELF.\n`,
    { flag: "wx" },
  );
  console.log(
    JSON.stringify({ outcome: report.outcome, comparisons: report.comparisons, newTimingDraws: 0 }),
  );
  assert.ok(aa && ab, "three-image-control-hold; no partial image acceptance");
}
