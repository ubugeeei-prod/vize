import assert from "node:assert/strict";
import { createRequire } from "node:module";

const fromPackage = createRequire(new URL("../../package.json", import.meta.url));
const fromTsdown = createRequire(fromPackage.resolve("tsdown"));
const fromCssPlugin = createRequire(fromTsdown.resolve("@tsdown/css"));
const lightningCss = fromCssPlugin("lightningcss") as {
  transform(options: {
    filename: string;
    code: Uint8Array;
    errorRecovery: false;
    visitor: { Rule(rule: unknown): void };
  }): { warnings: unknown[] };
};

/** Match the parsed class and green declaration to an evaluated component's CSS map. */
export function assertGreenCssModule(css: string, expectedClass: string): void {
  assert.ok(expectedClass.length > 0);
  const rules: unknown[] = [];
  const result = lightningCss.transform({
    filename: "style.css",
    code: Buffer.from(css),
    errorRecovery: false,
    visitor: {
      Rule(rule) {
        rules.push(rule);
      },
    },
  });
  assert.deepEqual(result.warnings, []);
  assert.equal(rules.length, 1);
  const rule = rules[0] as {
    type: string;
    value: {
      selectors: unknown;
      declarations: { declarations: unknown; importantDeclarations: unknown };
      rules: unknown;
    };
  };
  assert.equal(rule.type, "style");
  assert.deepEqual(rule.value.selectors, [[{ type: "class", name: expectedClass }]]);
  assert.deepEqual(rule.value.rules, []);
  assert.deepEqual(rule.value.declarations.importantDeclarations, []);
  assert.deepEqual(rule.value.declarations.declarations, [
    {
      property: "color",
      value: { type: "rgb", r: 0, g: 128, b: 0, alpha: 1 },
    },
  ]);
}
