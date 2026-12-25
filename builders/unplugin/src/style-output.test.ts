import { test } from "node:test";
import { extractStyleBlocks, generateOutput, generateScopeId, toStyleBlockInfo } from "./style.ts";
import type { CompiledModule, StyleBlockInfo, StyleBlockNapi } from "./types.ts";

function makeBlock(over: Partial<StyleBlockInfo> = {}): StyleBlockInfo {
  return {
    content: "",
    src: null,
    lang: null,
    scoped: false,
    module: false,
    index: 0,
    ...over,
  };
}

function makeCompiled(over: Partial<CompiledModule> = {}): CompiledModule {
  return {
    code: "export default {}",
    scopeId: "abc123",
    hasScoped: false,
    styles: [],
    ...over,
  };
}

void test("extractStyleBlocks returns ordered StyleBlockInfo for scoped scss + css module", (t) => {
  const source = [
    `<template><div class="a">hi</div></template>`,
    `<style scoped lang="scss">`,
    `.a { color: red; }`,
    `</style>`,
    `<style module>`,
    `.b { color: blue; }`,
    `</style>`,
  ].join("\n");

  const blocks = extractStyleBlocks(source);

  t.assert.equal(blocks.length, 2);

  t.assert.equal(blocks[0].index, 0);
  t.assert.equal(blocks[0].lang, "scss");
  t.assert.equal(blocks[0].scoped, true);
  t.assert.equal(blocks[0].module, false);
  t.assert.match(blocks[0].content, /\.a \{ color: red; \}/);

  t.assert.equal(blocks[1].index, 1);
  t.assert.equal(blocks[1].lang, null);
  t.assert.equal(blocks[1].scoped, false);
  t.assert.equal(blocks[1].module, true);
  t.assert.match(blocks[1].content, /\.b \{ color: blue; \}/);
});

void test("extractStyleBlocks surfaces a named css module as the module name string", (t) => {
  const source = [
    `<template><div class="b">hi</div></template>`,
    `<style module="cls">`,
    `.b { color: blue; }`,
    `</style>`,
  ].join("\n");

  const blocks = extractStyleBlocks(source);

  t.assert.equal(blocks.length, 1);
  t.assert.equal(blocks[0].module, "cls");
  t.assert.equal(blocks[0].scoped, false);
  t.assert.equal(blocks[0].index, 0);
});

void test("toStyleBlockInfo maps napi block module flag to boolean|string", (t) => {
  const base: StyleBlockNapi = {
    content: ".x{}",
    scoped: true,
    module: false,
    index: 3,
  };

  const plain = toStyleBlockInfo(base);
  t.assert.equal(plain.module, false);
  t.assert.equal(plain.lang, null);
  t.assert.equal(plain.src, null);
  t.assert.equal(plain.scoped, true);
  t.assert.equal(plain.index, 3);

  const unnamed = toStyleBlockInfo({ ...base, module: true });
  t.assert.equal(unnamed.module, true);

  const named = toStyleBlockInfo({ ...base, module: true, moduleName: "foo" });
  t.assert.equal(named.module, "foo");

  const withSrc = toStyleBlockInfo({ ...base, src: "./a.css", lang: "scss" });
  t.assert.equal(withSrc.src, "./a.css");
  t.assert.equal(withSrc.lang, "scss");
});

void test("generateScopeId is deterministic and returns an 8-char hex id", (t) => {
  const source = `<template><div>x</div></template><style scoped>.a{}</style>`;
  const a = generateScopeId("/project/src/App.vue", "/project", false, source);
  const b = generateScopeId("/project/src/App.vue", "/project", false, source);

  t.assert.equal(a, b);
  t.assert.match(a, /^[0-9a-f]{8}$/);
});

void test("a scoped default export receives its scope ID before export", (t) => {
  const out = generateOutput(
    makeCompiled({ code: "export default { name: 'A' }", scopeId: "abc123", hasScoped: true }),
    { hostCss: "preprocessors", filePath: "/proj/App.vue" },
  );

  t.assert.match(out, /const _sfc_main = \{ name: 'A' \}/);
  t.assert.equal(/^export default \{/m.test(out), false);
  t.assert.match(out, /_sfc_main\.__scopeId = "data-v-abc123";/);
  t.assert.match(out, /export default _sfc_main;/);
  t.assert.equal(out.includes("document.createElement"), false);
});

void test("an unscoped default export keeps its component options", (t) => {
  const out = generateOutput(makeCompiled({ code: "export default {}", hasScoped: false }), {
    hostCss: "preprocessors",
    filePath: "/proj/App.vue",
  });

  t.assert.match(out, /const _sfc_main = \{\}/);
  t.assert.match(out, /export default _sfc_main;/);
  t.assert.equal(out.includes("__scopeId"), false);
});

void test("plain CSS is injected when the host has no CSS pipeline", (t) => {
  const out = generateOutput(
    makeCompiled({
      code: "export default {}",
      scopeId: "abc123",
      css: ".x{color:red}",
      styles: [makeBlock({ content: ".x{color:red}" })],
    }),
    { hostCss: "none", filePath: "/proj/App.vue" },
  );

  t.assert.match(out, /export const __vize_css__ = ".x\{color:red\}";/);
  t.assert.match(out, /const __vize_css_id__ = "vize-style-abc123";/);
  t.assert.match(out, /document\.createElement\("style"\)/);
  t.assert.match(out, /document\.head\.appendChild\(style\)/);
  t.assert.equal(out.includes("type=style"), false);
  t.assert.match(out, /export default _sfc_main;/);
});

void test("a CSS pipeline receives styles in block order", (t) => {
  const out = generateOutput(
    makeCompiled({
      scopeId: "abc123",
      hasScoped: true,
      css: ".y[data-v-abc123]{}",
      styles: [makeBlock({ content: ".y{}", scoped: true }), makeBlock({ index: 1 })],
    }),
    { hostCss: "preprocessors", filePath: "/proj/App.vue" },
  );
  t.assert.match(
    out,
    /^import "\/proj\/App\.vue\?vue&type=style&index=0&scoped=data-v-abc123&lang\.css";\nimport "\/proj\/App\.vue\?vue&type=style&index=1&lang\.css";/,
  );
  t.assert.equal(out.includes("__vize_css__"), false);
  t.assert.equal(out.includes("document.createElement"), false);
});

void test("CSS imports require a host pipeline", (t) => {
  const compiled = makeCompiled({
    css: '@import "./base.css";',
    styles: [makeBlock({ content: '@import "./base.css";' })],
  });
  t.assert.throws(
    () =>
      generateOutput(compiled, {
        hostCss: "none",
        filePath: "/proj/App.vue",
      }),
    /\/proj\/App\.vue: CSS @import in <style> needs a bundler CSS pipeline/,
  );
  const out = generateOutput(compiled, {
    hostCss: "preprocessors",
    filePath: "/proj/App.vue",
  });
  t.assert.match(out, /import "\/proj\/App\.vue\?vue&type=style&index=0&lang\.css";/);
});

void test("delegated scoped SCSS and CSS modules retain their bindings", (t) => {
  const out = generateOutput(
    makeCompiled({
      code: "export default {}",
      scopeId: "abc123",
      hasScoped: true,
      styles: [
        makeBlock({ lang: "scss", scoped: true, index: 0 }),
        makeBlock({ module: true, index: 1 }),
      ],
    }),
    { hostCss: "preprocessors", filePath: "/proj/App.vue" },
  );

  t.assert.match(
    out,
    /import "\/proj\/App\.vue\?vue&type=style&index=0&scoped=data-v-abc123&lang\.css";/,
  );
  t.assert.match(
    out,
    /import \$style from "\/proj\/App\.vue\?vue&type=style&index=1&module&lang\.module\.css";/,
  );
  t.assert.match(out, /_sfc_main\.__cssModules = _sfc_main\.__cssModules \|\| \{\};/);
  t.assert.match(out, /_sfc_main\.__cssModules\["\$style"\] = \$style;/);
  t.assert.match(out, /__cssModules\["\$style"\] = \$style;\nexport default _sfc_main;/);
  t.assert.equal(out.includes("document.createElement"), false);
  t.assert.match(out, /_sfc_main\.__scopeId = "data-v-abc123";/);
});

void test("a named CSS module uses its name in the request and binding", (t) => {
  const out = generateOutput(
    makeCompiled({
      code: "export default {}",
      scopeId: "zzz",
      hasScoped: false,
      styles: [makeBlock({ module: "cls", index: 0 })],
    }),
    { hostCss: "preprocessors", filePath: "/proj/App.vue" },
  );

  t.assert.match(
    out,
    /import cls from "\/proj\/App\.vue\?vue&type=style&index=0&module=cls&lang\.module\.css";/,
  );
  t.assert.match(out, /_sfc_main\.__cssModules\["cls"\] = cls;/);
});

void test("inline output supports CSS modules and rejects preprocessors", (t) => {
  const options = {
    hostCss: "none",
    filePath: "/proj/App.vue",
  } as const;
  const modules = generateOutput(
    makeCompiled({
      code: "export default {}",
      css: ".x_a{}",
      styles: [makeBlock({ module: true, content: ".a{}" }), makeBlock({ index: 1 })],
    }),
    options,
  );
  t.assert.match(modules, /export const __vize_css__ = ".x_a\{\}";/);
  t.assert.equal(modules.includes("type=style"), false);
  t.assert.equal(modules.includes("import "), false);

  t.assert.throws(
    () =>
      generateOutput(
        makeCompiled({ css: ".p{}", styles: [makeBlock({ lang: "scss", scoped: true })] }),
        options,
      ),
    /\/proj\/App\.vue: <style lang="scss"> needs a bundler CSS pipeline/,
  );
});

void test("a standalone render function gets a scoped component export", (t) => {
  const out = generateOutput(
    makeCompiled({
      code: "export function render() { return 1; }",
      scopeId: "rrr",
      hasScoped: true,
      styles: [],
    }),
    { hostCss: "preprocessors", filePath: "/proj/App.vue" },
  );

  t.assert.match(out, /export function render\(\) \{ return 1; \}/);
  t.assert.match(out, /const _sfc_main = \{\};/);
  t.assert.match(out, /_sfc_main\.__scopeId = "data-v-rrr";/);
  t.assert.match(out, /_sfc_main\.render = render;/);
  t.assert.match(out, /export default _sfc_main;/);
});

void test("an unscoped render function gets a component export", (t) => {
  const out = generateOutput(
    makeCompiled({
      code: "export function render() { return 1; }",
      scopeId: "rrr",
      hasScoped: false,
      styles: [],
    }),
    { hostCss: "preprocessors", filePath: "/proj/App.vue" },
  );

  t.assert.match(out, /const _sfc_main = \{\};/);
  t.assert.match(out, /_sfc_main\.render = render;/);
  t.assert.equal(out.includes("__scopeId"), false);
});

// A later plain block overrides an earlier CSS Module of equal specificity, so
// the imports follow the blocks, as with @vitejs/plugin-vue.
void test("style blocks are imported in source order around CSS Modules", (t) => {
  const styles = [
    makeBlock({ index: 0 }),
    makeBlock({ index: 1, module: true }),
    makeBlock({ index: 2, scoped: true }),
    makeBlock({ index: 3, module: "named" }),
    makeBlock({ index: 4, src: "./theme.css" }),
  ];
  const imports = (out: string) => out.split("\n").filter((line) => line.startsWith("import "));

  t.assert.deepEqual(
    imports(
      generateOutput(makeCompiled({ hasScoped: true, styles }), {
        hostCss: "preprocessors",
        filePath: "/proj/App.vue",
      }),
    ),
    [
      'import "/proj/App.vue?vue&type=style&index=0&lang.css";',
      'import $style from "/proj/App.vue?vue&type=style&index=1&module&lang.module.css";',
      'import "/proj/App.vue?vue&type=style&index=2&scoped=data-v-abc123&lang.css";',
      'import named from "/proj/App.vue?vue&type=style&index=3&module=named&lang.module.css";',
      'import "./theme.css";',
    ],
  );

  // Webpack style files: the namespace imports keep their place, and the
  // class-name bindings follow every import.
  const files = generateOutput(makeCompiled({ styles: styles.slice(0, 3) }), {
    hostCss: "preprocessors",
    filePath: "/proj/App.vue",
    styleRequest: (block) => `./App.vue.${block.index}.css`,
  });
  t.assert.deepEqual(imports(files), [
    'import "./App.vue.0.css";',
    'import * as __vize_css_module_1__ from "./App.vue.1.css";',
    'import "./App.vue.2.css";',
  ]);
  t.assert.ok(
    files.indexOf("const $style = __vize_css_module_locals__(__vize_css_module_1__);") >
      files.indexOf('import "./App.vue.2.css";'),
  );
});
