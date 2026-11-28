import assert from "node:assert/strict";
import * as historical from "./plan.ts";

export { counts, sampleCount, tripletOrder, validatePacketCounts } from "./plan.ts";
export const sfcSlotNames = [
  "vue/no-deprecated-slot-attribute",
  "vue/no-deprecated-slot-scope-attribute",
] as const;
export const bareNativeNames = historical.oldNativeNames.filter(
  (name) => !sfcSlotNames.some((slot) => slot === name),
);
export type Family = historical.Family | "old-bare" | "sfc-slots";
export type Route = historical.Route | "native-sfc" | "native-sfc-reused";
export type Arm = { side: "base" | "head"; family: Family; route: Route };
export type Lane = { id: string; base: Arm; head: Arm };

const same = (id: string, family: Family, route: Route): Lane => ({
  id,
  base: { side: "base", family, route },
  head: { side: "head", family, route },
});
export const invalidHistoricalLanes = historical.lanes.filter(
  (lane) => lane.base.family === "old-native" && lane.base.route.startsWith("native"),
);
export const lanes: readonly Lane[] = [
  ...historical.lanes.filter((lane) => !invalidHistoricalLanes.includes(lane)),
  ...(["template", "native", "native-reused"] as const).map((route) =>
    same(`old13-${route}`, "old-bare", route),
  ),
  ...(["sfc", "native-sfc", "native-sfc-reused"] as const).map((route) =>
    same(`original-sfc2-${route}`, "sfc-slots", route),
  ),
];
export const coordinates = lanes.flatMap((lane) => [
  { lane, phase: "cold" as const, count: 1 },
  ...historical.counts.map((count) => ({ lane, phase: "warm" as const, count })),
]);

function originalArm(arm: Arm): historical.Arm {
  assert.ok(arm.family !== "sfc-slots", "original-SFC input must be explicit");
  assert.ok(arm.route !== "native-sfc" && arm.route !== "native-sfc-reused");
  return {
    ...arm,
    family: arm.family === "old-bare" ? "old-native" : arm.family,
    route: arm.route,
  };
}

export function inputKey(arm: Arm): string {
  if (arm.family === "sfc-slots") return "original-sfc2";
  return historical.inputKey(originalArm(arm));
}

export function inputs(arm: Arm, count: number): string {
  assert.ok(historical.counts.includes(count as (typeof historical.counts)[number]));
  if (arm.family !== "sfc-slots") {
    return historical.inputs(originalArm(arm), count);
  }
  assert.ok(["sfc", "native-sfc", "native-sfc-reused"].includes(arm.route));
  // Template-only original SFCs retain the actual SFC callback owner. No script,
  // component/slot binding, reconstruction or raw-template capability is inferred.
  return `${Array.from({ length: count }, (_, index) =>
    JSON.stringify({
      filename: `/元/Case${index.toString().padStart(5, "0")}.vue`,
      source: '<template><div slot="header" slot-scope="props"><span>雪😀</span></div></template>',
    }),
  ).join("\n")}\n`;
}

export function expectedNames(family: Family): readonly string[] | null {
  return family === "old-bare"
    ? bareNativeNames
    : family === "sfc-slots"
      ? sfcSlotNames
      : historical.expectedNames(family);
}

export function historicalCoverage() {
  return historical.coordinates.map(({ lane, phase, count }) => {
    const invalid = invalidHistoricalLanes.includes(lane);
    return {
      id: `${lane.id}-${phase}-${count}`,
      original: { lane, phase, count, input_key: historical.inputKey(lane.base) },
      status: invalid ? "invalid-historical-capability-premise" : "retained-positive-coordinate",
      positive_coordinate: invalid ? null : `${lane.id}-${phase}-${count}`,
      refusal_control: invalid ? `old-native-${lane.base.route}` : null,
      original_inputs_retained_at: invalid
        ? [`old15-template-${phase}-${count}`, `old13-${lane.base.route}-${phase}-${count}`]
        : [`${lane.id}-${phase}-${count}`],
      original_rules: historical.expectedNames(lane.base.family),
      ...(invalid
        ? {
            bare_native_rules: bareNativeNames,
            original_sfc_rules: sfcSlotNames,
            original_sfc_coordinates: [
              `original-sfc2-native-sfc-${phase}-${count}`,
              `original-sfc2-native-sfc-reused-${phase}-${count}`,
            ],
          }
        : {}),
    };
  });
}
