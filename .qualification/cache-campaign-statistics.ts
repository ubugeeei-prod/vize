/** Exact one-sided sign/order-statistic bound, with per-endpoint alpha exactly 1/240. */
import assert from "node:assert/strict";

export interface RatioSample {
  index: number;
  numerator: number;
  denominator: number;
}
export interface MedianUpperBound {
  observations: number;
  orderStatistic: number;
  selectedPairIndex: number;
  numerator: number;
  denominator: number;
  ratio: number;
  upperAtMostOne: boolean;
  tailProbability: { numerator: string; denominator: string };
  alpha: { numerator: 1; denominator: 240 };
}

function choose(n: number, k: number): bigint {
  let value = 1n;
  for (let index = 1; index <= k; index++) value = (value * BigInt(n - index + 1)) / BigInt(index);
  return value;
}
export function upperOrderStatistic(n: number): { rank: number; tail: bigint; outcomes: bigint } {
  assert(Number.isSafeInteger(n) && n > 0, "invalid exact sample count");
  const outcomes = 2n ** BigInt(n);
  for (let rank = 1; rank <= n; rank++) {
    let tail = 0n;
    for (let count = rank; count <= n; count++) tail += choose(n, count);
    if (tail * 240n <= outcomes) return { rank, tail, outcomes };
  }
  assert.fail("sample is too small for a finite one-sided median upper bound at alpha 1/240");
}

export function medianRatioUpperBound(samples: readonly RatioSample[]): MedianUpperBound {
  const { rank, tail, outcomes } = upperOrderStatistic(samples.length);
  assert.equal(
    new Set(samples.map((sample) => sample.index)).size,
    samples.length,
    "duplicate paired observation",
  );
  for (const sample of samples) {
    assert(Number.isSafeInteger(sample.index) && sample.index >= 0);
    assert(
      Number.isSafeInteger(sample.numerator) && sample.numerator > 0,
      "ratio numerator must be a positive exact integer",
    );
    assert(
      Number.isSafeInteger(sample.denominator) && sample.denominator > 0,
      "ratio denominator must be a positive exact integer",
    );
  }
  const sorted = [...samples].sort((a, b) => {
    const left = BigInt(a.numerator) * BigInt(b.denominator),
      right = BigInt(b.numerator) * BigInt(a.denominator);
    return left < right ? -1 : left > right ? 1 : a.index - b.index;
  });
  const selected = sorted[rank - 1]!;
  return {
    observations: samples.length,
    orderStatistic: rank,
    selectedPairIndex: selected.index,
    numerator: selected.numerator,
    denominator: selected.denominator,
    ratio: selected.numerator / selected.denominator,
    upperAtMostOne: selected.numerator <= selected.denominator,
    tailProbability: { numerator: tail.toString(), denominator: outcomes.toString() },
    alpha: { numerator: 1, denominator: 240 },
  };
}
