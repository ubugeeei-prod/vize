import assert from "node:assert/strict";

export type Condition = "A1" | "A2" | "B";
export interface Trial {
  block: number;
  condition: Condition;
  milliseconds: number;
  peakRssKiB: number;
}
const percent = (value: number) => 100 * Math.expm1(value);

function interval(effects: readonly number[]) {
  assert.equal(effects.length, 6, "use every preregistered block exactly once");
  const means: number[] = [];
  function enumerate(depth: number, sum: number) {
    if (depth === effects.length) {
      means.push(sum / effects.length);
      return;
    }
    for (const effect of effects) enumerate(depth + 1, sum + effect);
  }
  enumerate(0, 0);
  assert.equal(means.length, 46_656);
  means.sort((a, b) => a - b);
  return {
    lowerPercent: percent(means[Math.floor(0.025 * (means.length - 1))]!),
    upperPercent: percent(means[Math.ceil(0.975 * (means.length - 1))]!),
    resamples: means.length,
    method:
      "Approximate empirical block-bootstrap percentiles; exhaustive empirical enumeration is not exact confidence coverage",
  };
}

/** Keep each block's null pair and candidate contrast; never select samples. */
export function analyzeBlocks(trials: readonly Trial[]) {
  assert.equal(trials.length, 18, "all scheduled passes must be retained");
  const endpoint = (key: "milliseconds" | "peakRssKiB") => {
    const blocks = Array.from({ length: 6 }, (_, index) => {
      const block = index + 1;
      const rows = trials.filter((row) => row.block === block);
      assert.equal(rows.length, 3, `block ${block}`);
      const value = (condition: Condition) => {
        const cells = rows.filter((row) => row.condition === condition);
        assert.equal(cells.length, 1, `block ${block} condition ${condition}`);
        const found = cells[0]![key];
        assert.ok(Number.isFinite(found) && found > 0, `${key} must be a measured positive value`);
        return found;
      };
      const a1 = value("A1"),
        a2 = value("A2"),
        b = value("B");
      return {
        block,
        a1,
        a2,
        b,
        effect: Math.log(b / ((a1 + a2) / 2)),
        nullEffect: Math.log(a2 / a1),
      };
    });
    const effects = blocks.map((block) => block.effect);
    return {
      blocks: blocks.map(({ block, a1, a2, b, effect, nullEffect }) => ({
        block,
        a1,
        a2,
        b,
        effectPercent: percent(effect),
        nullPercent: percent(nullEffect),
      })),
      effectPercent: percent(effects.reduce((sum, value) => sum + value, 0) / effects.length),
      interval: interval(effects),
      nullInterval: interval(blocks.map((block) => block.nullEffect)),
    };
  };
  const latency = endpoint("milliseconds"),
    rss = endpoint("peakRssKiB");
  return {
    latency,
    rss,
    performanceHold: latency.interval.upperPercent > 0 || rss.interval.upperPercent > 0,
    correctnessAndFinalReviewStillRequired: true,
    promotionAllowed: false,
  };
}
