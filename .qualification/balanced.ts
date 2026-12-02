import assert from "node:assert/strict";
export type Phase = "a1" | "a2" | "b";
export const permutations: readonly (readonly Phase[])[] = [
  ["a1", "a2", "b"],
  ["a1", "b", "a2"],
  ["a2", "a1", "b"],
  ["a2", "b", "a1"],
  ["b", "a1", "a2"],
  ["b", "a2", "a1"],
];
export const planFor = (blocks: 3 | 4): readonly (readonly Phase[])[] =>
  Array.from({ length: blocks }, () => permutations).flat();
export interface Endpoint {
  a1: number;
  a2: number;
  b: number;
}
export const inferenceProtocol = {
  estimator:
    "For each triplet, log(B/sqrt(A1*A2)); average all six orders within each fixed block; average block log ratios.",
  uncertainty:
    "One-sided95% Student t upper bound on the mean block log ratio, exponentiated. df2 critical2.9199855803537258 for3 blocks; df3 critical2.3533634348018264 for4 blocks. Assumes independent representative blocks and approximately normal block log means; not a universal performance guarantee.",
  control:
    "Raw same-binary A2/A1 values remain separate. No control subtraction, median subtraction, borrowed tolerance, outlier removal, optional stopping, or added trials.",
  hold: "Any invalid/missing trial, functional/output mismatch, degenerate zero block variance/standard error, non-finite uncertainty, or endpoint upper bound>1 holds qualification. Every scenario and endpoint must pass independently before parent review. Known helper regressions remain held independently of normal stdio results.",
};
export function summarizeEndpoint(rows: readonly Endpoint[], blocks: 3 | 4) {
  assert.equal(rows.length, blocks * permutations.length);
  for (const row of rows)
    for (const value of Object.values(row)) assert.ok(Number.isFinite(value) && value > 0);
  const logs = rows.map(({ a1, a2, b }) => Math.log(b) - (Math.log(a1) + Math.log(a2)) / 2);
  const blockLogRatios = Array.from(
    { length: blocks },
    (_, block) => logs.slice(block * 6, block * 6 + 6).reduce((sum, value) => sum + value, 0) / 6,
  );
  const meanLogRatio = blockLogRatios.reduce((sum, value) => sum + value, 0) / blocks;
  const constantBlocks = blockLogRatios.every((value) => value === blockLogRatios[0]);
  const variance = constantBlocks
    ? 0
    : blockLogRatios.reduce((sum, value) => sum + (value - meanLogRatio) ** 2, 0) / (blocks - 1);
  const standardError = Math.sqrt(variance / blocks);
  const critical = blocks === 3 ? 2.9199855803537258 : 2.3533634348018264;
  const upper95 = Math.exp(meanLogRatio + critical * standardError);
  const inferenceAdmitted =
    Number.isFinite(variance) &&
    variance > 0 &&
    Number.isFinite(standardError) &&
    standardError > 0 &&
    Number.isFinite(upper95);
  const median = (values: number[]): number =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  return {
    trials: rows.length,
    blocks,
    blockLogRatios,
    meanLogRatio,
    standardError,
    geometricMeanRatio: Math.exp(meanLogRatio),
    upper95,
    inferenceAdmitted,
    uncertaintyHold: inferenceAdmitted ? null : "non-finite or degenerate block uncertainty",
    medianRatio: median(rows.map((row) => row.b / Math.sqrt(row.a1 * row.a2))),
    sameBinaryMedianRatio: median(rows.map((row) => row.a2 / row.a1)),
    sameBinaryRatios: rows.map((row) => row.a2 / row.a1),
    eligibleForParentReview: inferenceAdmitted && upper95 <= 1,
  };
}
