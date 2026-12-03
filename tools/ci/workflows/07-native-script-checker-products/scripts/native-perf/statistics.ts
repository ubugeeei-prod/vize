/** Exact integer paired statistics, without offsets, A/A adjustment or outlier removal. */
import { get, integer, requireThat } from "./guards.ts";

interface Fraction {
  numerator: bigint;
  denominator: bigint;
}
function ratio(numerator: number | bigint, denominator: number | bigint): Fraction {
  const n = BigInt(numerator),
    d = BigInt(denominator);
  requireThat(d > 0n, "positive denominator required");
  return { numerator: n, denominator: d };
}
function wire(value: Fraction) {
  return { numerator: String(value.numerator), denominator: String(value.denominator) };
}
function compare(a: Fraction, b: Fraction): number {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}
export function binomial(n: number, k: number): bigint {
  integer(n, "n");
  integer(k, "k");
  requireThat(k <= n, "k exceeds n");
  let result = 1n;
  for (let index = 1; index <= k; index++)
    result = (result * BigInt(n - index + 1)) / BigInt(index);
  return result;
}
export const JOINT_CELLS = 125;
export function pairedStats(pairs: readonly (readonly [number, number])[]) {
  requireThat(pairs.length === 31, "exactly31 raw paired batches required");
  const ratios = pairs.map(([before, after]) =>
    ratio(integer(after, "after elapsed", 1), integer(before, "before elapsed", 1)),
  );
  const sorted = [...ratios].sort(compare),
    one = ratio(1, 1);
  const at = (index: number) => wire(get(sorted, index, "ordered ratio"));
  const slower = ratios.filter((value) => compare(value, one) > 0).length;
  const faster = ratios.filter((value) => compare(value, one) < 0).length,
    n = slower + faster;
  let signNumerator = 0n;
  for (let k = slower; k <= n; k++) signNumerator += binomial(n, k);
  const signDenominator = 1n << BigInt(n),
    median = get(sorted, 15, "median"),
    jointUpper = get(sorted, 25, "joint upper");
  const aaLower = get(sorted, 5, "A/A lower"),
    aaUpper = get(sorted, 25, "A/A upper");
  return {
    raw_batches: pairs.map(([baseline_ns, candidate_ns]) => ({ baseline_ns, candidate_ns })),
    ratios: ratios.map(wire),
    minimum: at(0),
    median: at(15),
    maximum: at(30),
    slower,
    faster,
    equal: 31 - n,
    sign_test_n: n,
    slower_sign_p: wire(ratio(signNumerator, signDenominator)),
    descriptive_median_interval: { lower: at(9), upper: at(21), coverage: "32566275/33554432" },
    simultaneous_upper: {
      rank: 26,
      ratio: at(25),
      tail: "206368/2147483648",
      joint_cells: JOINT_CELLS,
    },
    no_increase_supported: compare(jointUpper, one) <= 0,
    regression_detected: compare(median, one) > 0 && signNumerator * 2500n <= signDenominator,
    aa_control_interval: {
      lower_rank: 6,
      upper_rank: 26,
      lower: at(5),
      upper: at(25),
      two_sided_error: "412736/2147483648",
      joint_cells: JOINT_CELLS,
      excludes_one: compare(aaLower, one) > 0 || compare(aaUpper, one) < 0,
    },
  };
}
