import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const SPEC = {
  schema: "vize.oxlint.balanced-resource-plan.v1",
  comparisonScope:
    "JS-source-only screen with COMMON-675 native provider on both sides; not A historical-native or full-product qualification",
  maximumRssScope:
    "BSD time Darwin bytes: largest accounted per-process peak, not simultaneous tree RSS/PSS or summed memory",
  base: "7c868fc07770f0e552375c4d348e09103a5a2150",
  head: "de671e75c62c63047cb15193e6548c5679117bc8",
  node: "v24.14.0",
  npm: "11.9.0",
  oxlint: "1.86.0",
  platform: "darwin",
  arch: "arm64",
  runnerClass: "blacksmith-12vcpu-macos-15",
  native: {
    producerRun: "46135232235",
    producerAttempt: 1,
    producerJob: "140948934679",
    source: "6757fcb20a58deed8a4c69f00b821ff3290ad99e",
    artifactId: "15259158767",
    artifactName: "native-image-6757fcb20a58deed8a4c69f00b821ff3290ad99e-darwin-arm64-1",
    artifactDigest: "sha256:ca22ec2527e91ff6838615419e126103ae2218861934d4c8cd0f3b99ec1267f1",
    binaryName: "vize-vitrine.darwin-arm64.node",
    binaryBytes: 323984640,
    binarySha256: "cd7f8aa1e7fbd9afa00d98bdcd4532575dbab29d0df1240b0c97a847b2e92049",
    token: "ad91cc556808dfa7d4202532a02d96a4",
    closureAChangesSha256: "026d8a48db9cb70a6c7dc9d2f354bfd362e958c8cbfc1e6d9186edc7d8da1878",
    closureBChangesSha256: "9f2c5f1422aaeba32279b578a7398c7e4fbc9ee566a63381d271379d6798b0c7",
    rebuildAllowed: false,
  },
  input: {
    files: 1000,
    bytesPerFile: 1613,
    sourceSha256: "b7e95ad4b1274a5c90e981c31c8a83606c90c90547929f8a57c663f5461a334d",
    rules: ["a11y/alt-text", "vue/no-multi-spaces"],
    threads: 1,
  },
  cycles: 8,
  warmups: ["A", "B", "B", "A", "B", "A", "A", "B"],
  processTimeoutMs: 10000,
  measurementBudgetMs: 2700000,
  metrics: ["cpu-user-plus-system-seconds", "maximum-rss-bytes", "wall-seconds"],
  sourceEffect:
    "eight-cycle df7 PRIMARY for both mean log(B)-mean log(A) and arithmetic mean(B)-mean(A); row df31 diagnostic only",
  familyAlpha: 0.05,
  primaryBounds: 6,
  metricEstimandAlpha: 0.05 / 6,
  regressionMargin: 0,
  decision:
    "HOLD unless all six one-sided familywise95% upper cycle log/raw source-effect bounds are <= 0 with nonzero variances; original log AB/BA sign/order/control/drift gates also remain; invalid/inconclusive HOLD",
  fixedSamples: true,
  sourceReleaseCredit: false,
  nativeBeforeAfterCredit: false,
} as const;

export type Variant = "A" | "B";
export type Condition = "AA" | "AB" | "BB" | "BA";
export const CONDITIONS: readonly Condition[] = ["AA", "AB", "BB", "BA"];
export const PAIRS: Readonly<Record<Condition, readonly [Variant, Variant]>> = {
  AA: ["A", "A"],
  AB: ["A", "B"],
  BB: ["B", "B"],
  BA: ["B", "A"],
};
const ROWS: readonly (readonly number[])[] = [
  [0, 1, 3, 2],
  [1, 2, 0, 3],
  [2, 3, 1, 0],
  [3, 0, 2, 1],
];
export interface Block {
  readonly cycle: number;
  readonly row: number;
  readonly conditions: readonly Condition[];
  readonly variants: readonly Variant[];
}
function needed<T>(value: T | undefined): T {
  assert.notEqual(value, undefined);
  return value as T;
}
export function schedule(): readonly Block[] {
  const blocks: Block[] = [];
  for (let cycle = 0; cycle < SPEC.cycles; cycle++) {
    for (let slot = 0; slot < ROWS.length; slot++) {
      const row = (cycle + slot) % ROWS.length;
      const conditions = needed(ROWS[row]).map((index) => needed(CONDITIONS[index]));
      blocks.push({
        cycle,
        row,
        conditions,
        variants: conditions.flatMap((condition) => PAIRS[condition]),
      });
    }
  }
  return blocks;
}
export function validateDesign(blocks = schedule()): void {
  assert.equal(blocks.length, 32);
  const counts = new Map<Condition, number>();
  const positions = Array.from({ length: 4 }, () => new Map<Condition, number>());
  const sourcePositions = Array.from({ length: 8 }, () => new Map<Variant, number>());
  const carryovers = new Map<string, number>();
  let runs = 0;
  for (const block of blocks) {
    assert.equal(new Set(block.conditions).size, 4);
    assert.equal(block.variants.filter((variant) => variant === "A").length, 4);
    assert.equal(block.variants.filter((variant) => variant === "B").length, 4);
    block.conditions.forEach((condition, position) => {
      counts.set(condition, (counts.get(condition) ?? 0) + 1);
      const map = needed(positions[position]);
      map.set(condition, (map.get(condition) ?? 0) + 1);
      if (position > 0) {
        const key = `${needed(block.conditions[position - 1])}>${condition}`;
        carryovers.set(key, (carryovers.get(key) ?? 0) + 1);
      }
    });
    block.variants.forEach((variant, position) => {
      const map = needed(sourcePositions[position]);
      map.set(variant, (map.get(variant) ?? 0) + 1);
      runs++;
    });
  }
  assert.equal(runs, 256);
  for (const condition of CONDITIONS) {
    assert.equal(counts.get(condition), 32);
    for (const map of positions) assert.equal(map.get(condition), 8);
  }
  assert.equal(carryovers.size, 12);
  for (const count of carryovers.values()) assert.equal(count, 8);
  for (const map of sourcePositions) {
    assert.equal(map.get("A"), 16);
    assert.equal(map.get("B"), 16);
  }
}
export function designManifest(): {
  readonly spec: typeof SPEC;
  readonly blocks: readonly Block[];
  readonly sha256: string;
} {
  const blocks = schedule();
  validateDesign(blocks);
  const sha256 = createHash("sha256")
    .update(JSON.stringify({ spec: SPEC, blocks }))
    .digest("hex");
  return { spec: SPEC, blocks, sha256 };
}
