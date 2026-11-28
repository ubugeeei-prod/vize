import assert from "node:assert/strict";

export const counts = [1, 1_000, 5_000, 20_000] as const;
export const sampleCount = 5;
export const oldNativeNames = [
  "a11y/form-control-has-label",
  "a11y/no-access-key",
  "a11y/no-autofocus",
  "a11y/placeholder-label-option",
  "html/deprecated-attr",
  "vapor/no-inline-template",
  "vue/component-file-name-casing",
  "vue/no-deprecated-html-element-is",
  "vue/no-deprecated-inline-template",
  "vue/no-deprecated-slot-attribute",
  "vue/no-deprecated-slot-scope-attribute",
  "vue/no-deprecated-v-on-native-modifier",
  "vue/no-deprecated-v-on-number-modifiers",
  "vue/no-inline-style",
  "vue/valid-v-on",
] as const;
export const pairNames = ["html/deprecated-attr", "vue/no-inline-style"] as const;
export const configuredNames = [
  "vue/no-restricted-html-elements",
  "vue/no-restricted-static-attribute",
] as const;

export type Family = "default" | "old-native" | "attribute-pair" | "configured";
export type Route = "template" | "sfc" | "jsx" | "tsrx" | "native" | "native-reused";
export type Arm = { side: "base" | "head"; family: Family; route: Route };
export type Lane = { id: string; base: Arm; head: Arm };

const same = (id: string, family: Family, route: Route): Lane => ({
  id,
  base: { side: "base", family, route },
  head: { side: "head", family, route },
});
export const lanes: readonly Lane[] = [
  ...(["template", "sfc", "jsx", "tsrx"] as const).map((route) =>
    same(`default-${route}`, "default", route),
  ),
  ...(["template", "native", "native-reused"] as const).map((route) =>
    same(`old15-${route}`, "old-native", route),
  ),
  ...(["template", "native", "native-reused"] as const).map((route) =>
    same(`attribute-pair-${route}`, "attribute-pair", route),
  ),
  ...(["template", "jsx", "tsrx"] as const).map((route) =>
    same(`configured-${route}`, "configured", route),
  ),
  ...(["native", "native-reused"] as const).map((route): Lane => ({
    id: `configured-${route}`,
    base: { side: "base", family: "configured", route: "template" },
    head: { side: "head", family: "configured", route },
  })),
];

export const coordinates = lanes.flatMap((lane) => [
  { lane, phase: "cold" as const, count: 1 },
  ...counts.map((count) => ({ lane, phase: "warm" as const, count })),
]);

export function tripletOrder(index: number): readonly ("base1" | "head" | "base2")[] {
  assert.ok(Number.isSafeInteger(index) && index >= 0);
  const orders = [
    ["base1", "head", "base2"],
    ["head", "base2", "base1"],
    ["base2", "base1", "head"],
  ] as const;
  return orders[index % orders.length]!;
}

export function inputKey(arm: Arm): string {
  const family =
    arm.family === "old-native" || arm.family === "attribute-pair" ? "existing" : arm.family;
  const route = arm.route.startsWith("native") ? "template" : arm.route;
  return `${family}-${route}`;
}

export function inputs(arm: Arm, count: number): string {
  assert.ok(counts.includes(count as (typeof counts)[number]));
  const route = arm.route.startsWith("native") ? "template" : arm.route;
  const rows = Array.from({ length: count }, (_, index) => {
    let body =
      arm.family === "default"
        ? `<section id="box-${index}"><span>{{ value }}</span><img src="/image.png" alt="A photo"/></section>`
        : arm.family === "configured"
          ? [
              '<div legacy="雪😀"><span data-old/></div>',
              '<section legacy :legacy="value"><input data-old/></section>',
              '<div class="x"><span/></div>',
            ][index % 3]!
          : '<div style="color: red" align="center" accesskey="s"><span autofocus style="x"/><img hspace="3"/></div>';
    if (route === "jsx") {
      body =
        arm.family === "configured"
          ? [
              '<div legacy="雪😀"><span data-old/></div>',
              "<section legacy><input data-old/></section>",
              '<div className="x"><span/></div>',
            ][index % 3]!
          : `<section id="box-${index}"><span>{value}</span><img src="/image.png" alt="A photo"/></section>`;
    }
    if (route === "tsrx") {
      body =
        arm.family === "configured"
          ? [
              '<div legacy="雪😀"><span data-old/></div>',
              "<section legacy><input data-old/></section>",
              '<div class="x"><span/></div>',
            ][index % 3]!
          : `<section id="box-${index}"><span>雪😀</span><img src="/image.png" alt="A photo"/></section>`;
    }
    const source =
      route === "sfc"
        ? `<script setup>const value = '雪😀';</script><template>${body}</template>`
        : route === "jsx"
          ? `const value = '雪😀'; export const View = () => (${body});`
          : route === "tsrx"
            ? `export function View() @{\n${body}\n}\n`
            : body;
    const extension = route === "jsx" ? "tsx" : route === "tsrx" ? "tsrx" : "vue";
    return JSON.stringify({
      filename: `/元/Case${index.toString().padStart(5, "0")}.${extension}`,
      source,
    });
  });
  return `${rows.join("\n")}\n`;
}

export function validatePacketCounts(
  value: unknown,
  expected: { files: number; findings: number; errors: number; warnings: number },
): void {
  assert.ok(value && typeof value === "object");
  const packet = value as Record<string, unknown>;
  for (const key of ["files", "findings", "errors", "warnings"] as const)
    assert.equal(packet[key], expected[key], `${key} omitted or changed`);
  assert.equal(expected.findings, expected.errors + expected.warnings);
  assert.ok(
    typeof packet.elapsed_ns === "string" && /^[1-9]\d*$/u.test(packet.elapsed_ns),
    "missing positive API duration",
  );
}

export function expectedNames(family: Family): readonly string[] | null {
  return family === "old-native"
    ? oldNativeNames
    : family === "attribute-pair"
      ? pairNames
      : family === "configured"
        ? configuredNames
        : null;
}
