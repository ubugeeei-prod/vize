// A component's `<style>` blocks reach the page in source order, whether or
// not a block is a CSS Module: a later plain block overrides an earlier
// `<style module>` of equal specificity, as with @vitejs/plugin-vue.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { StyleBlockInfo } from "./types.ts";
import { generateOutput } from "../test/shaped-output.ts";

function styleImports(styles: StyleBlockInfo[], customElement = false): string[] {
  const output = generateOutput(
    {
      code: `
import { openBlock as _openBlock } from "vue"
const _sfc_main = { name: "Ordered" }
export default _sfc_main
`,
      scopeId: "ordered1",
      hasScoped: styles.some((style) => style.scoped),
      styles,
    },
    { isProduction: false, isDev: false, customElement, filePath: "/src/Ordered.vue" },
  );
  return output
    .split("\n")
    .filter((line) => line.startsWith("import ") && !line.includes('from "vue"'))
    .map((line) => line.replace(/\?vue=.*$/, ""));
}

function block(index: number, over: Partial<StyleBlockInfo> = {}): StyleBlockInfo {
  return {
    content: `.a${index} { color: red; }`,
    lang: "css",
    scoped: false,
    module: false,
    index,
    ...over,
  };
}

void test("style blocks are imported in source order around CSS Modules", () => {
  assert.deepEqual(
    styleImports([
      block(0),
      block(1, { module: true }),
      block(2, { scoped: true, lang: "scss" }),
      block(3, { module: "named" }),
      block(4),
    ]),
    [
      'import "/src/Ordered.vue.__vize_style_0.css',
      'import $style from "/src/Ordered.vue.__vize_style_1.module.css',
      'import "/src/Ordered.vue.__vize_style_2.scss',
      'import named from "/src/Ordered.vue.__vize_style_3.module.css',
      'import "/src/Ordered.vue.__vize_style_4.css',
    ],
  );
});

void test("an external <style src> keeps its place between the blocks around it", () => {
  assert.deepEqual(
    styleImports([
      block(0, { module: true }),
      block(1, { src: "pkg/theme.css", external: true }),
      block(2),
    ]),
    [
      'import $style from "/src/Ordered.vue.__vize_style_0.module.css',
      'import "pkg/theme.css";',
      'import "/src/Ordered.vue.__vize_style_2.css',
    ],
  );
});

void test("custom element styles keep source order", () => {
  assert.deepEqual(styleImports([block(0), block(1, { lang: "scss" })], true), [
    'import _style_0 from "/src/Ordered.vue.__vize_style_0.css',
    'import _style_1 from "/src/Ordered.vue.__vize_style_1.scss',
  ]);
});
