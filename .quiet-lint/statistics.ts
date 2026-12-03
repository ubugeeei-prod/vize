/** Exact fraction decisions over one preregistered 31-block series. */
import assert from "node:assert/strict";
export type Ratio = readonly [bigint, bigint];
export function ratio(n: number, d: number): Ratio {
  assert.ok(Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(d) && d > 0);
  return [BigInt(n), BigInt(d)];
}
export function compare(a: Ratio, b: Ratio): number {
  const delta = a[0] * b[1] - b[0] * a[1];
  return delta < 0n ? -1 : delta > 0n ? 1 : 0;
}
export function describe(values: readonly Ratio[]) {
  assert.equal(values.length, 31);
  const sorted = [...values].sort(compare);
  return { lower: sorted[9]!, median: sorted[15]!, upper: sorted[21]! };
}
export function display(r: Ratio) {
  return { numerator: String(r[0]), denominator: String(r[1]), value: Number(r[0]) / Number(r[1]) };
}
export function decide(aa: readonly Ratio[], ab: readonly Ratio[], rss: readonly Ratio[]) {
  const a = describe(aa),
    b = describe(ab);
  assert.equal(rss.length, 5);
  const memory = [...rss].sort(compare)[2]!;
  const gates = {
    aaLower: compare(a.lower, [98n, 100n]) >= 0,
    aaUpper: compare(a.upper, [102n, 100n]) <= 0,
    abUpper: compare(b.upper, [105n, 100n]) <= 0,
    abNoSupportedSlowdown: compare(b.lower, [1n, 1n]) <= 0,
    rssMedian: compare(memory, [105n, 100n]) <= 0,
  };
  return {
    status: Object.values(gates).every(Boolean) ? "PASS" : "HOLD",
    gates,
    aa: { lower: display(a.lower), median: display(a.median), upper: display(a.upper) },
    ab: { lower: display(b.lower), median: display(b.median), upper: display(b.upper) },
    rssMedian: display(memory),
    series: { aa: aa.map(display), ab: ab.map(display), rss: rss.map(display) },
  };
}
