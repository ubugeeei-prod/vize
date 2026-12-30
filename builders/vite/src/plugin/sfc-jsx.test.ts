import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire, SourceMap } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import type { VizePluginState } from "./state.ts";

// `compiler.ts` takes `compileJsx` off the binding when it is first evaluated,
// so the spy is installed before any plugin module is imported.
const native = createRequire(import.meta.url)("@vizejs/native") as Record<string, unknown>;
const jsxCalls: {
  filename?: string;
  jsxMode?: string;
  jsxCompat?: string;
  vapor?: boolean;
  lang?: string;
}[] = [];
const compileJsx = native.compileJsx as (source: string, options?: object) => unknown;
native.compileJsx = (source: string, options?: (typeof jsxCalls)[number]) => {
  jsxCalls.push({ ...options });
  return compileJsx(source, options);
};
const { loadSfcModule } = await import("../test/sfc-module.ts");
const { VizeSfcCompileError } = await import("../compiler.ts");
const { findSfcJsxScript } = await import("./sfc-jsx.ts");
const { parseSync } = await import("oxc-parser");

const TSX_SETUP = `<script setup lang="tsx">
import { ref } from "vue";
const n = ref<number>(2);
const formatCount = (value: number) => \`#\${value}\`;
const Render = () => <span class="tsx">{formatCount(n.value)}</span>;
</script>

<template><div><p>static</p><Render /></div></template>
`;

const roots: string[] = [];
after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

function project(files: Record<string, string>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-sfc-jsx-")));
  roots.push(root);
  for (const [name, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, name), source);
  }
  return { root, file: (name: string) => path.join(root, name) };
}

function state(root: string, overrides: Partial<VizePluginState> = {}): VizePluginState {
  return {
    cache: new Map(),
    ssrCache: new Map(),
    collectedCss: new Map(),
    precompileMetadata: new Map(),
    pendingHmrUpdateTypes: new Map(),
    isProduction: false,
    root,
    clientViteBase: "/",
    serverViteBase: "/",
    server: null,
    filter: () => true,
    scanPatterns: ["**/*.vue"],
    precompileBatchSize: 128,
    ignorePatterns: [],
    mergedOptions: {},
    initialized: true,
    dynamicImportAliasRules: [],
    cssAliasRules: [],
    extractCss: false,
    componentsCssFileName: "assets/vize-components.css",
    clientViteDefine: {},
    serverViteDefine: {},
    logger: { log() {}, info() {}, warn() {}, error() {} } as never,
    ...overrides,
  } as VizePluginState;
}

/** The module parses as JavaScript, and binds each import name once. */
function assertLoweredModule(code: string, label: string): void {
  assert.doesNotMatch(code, /<span|<b>|<\/b>/, `${label}: no JSX is left for the bundler`);
  const parsed = parseSync("module.js", code, { sourceType: "module" });
  assert.deepEqual(parsed.errors, [], `${label}: the output parses as JavaScript`);
  const locals = parsed.program.body.flatMap((statement) =>
    statement.type === "ImportDeclaration"
      ? statement.specifiers.map((specifier) => specifier.local.name)
      : [],
  );
  assert.deepEqual(locals, [...new Set(locals)], `${label}: no import binding is declared twice`);
}

void test("JSX in <script setup lang=tsx> is lowered for the client, SSR and the dev server", async () => {
  const { root, file } = project({ "Va.vue": TSX_SETUP });
  const cases = [
    { label: "client build", ssr: false, server: null },
    { label: "SSR build", ssr: true, server: null },
    { label: "dev server", ssr: false, server: { watcher: { add() {} } } as never },
  ];
  for (const { label, ssr, server } of cases) {
    jsxCalls.length = 0;
    const result = await loadSfcModule(state(root, { server }), file("Va.vue"), { ssr });
    assert.ok(result, label);
    assertLoweredModule(result.code, label);
    assert.match(
      result.code,
      /_createElementVNode\("span", \{ class: "tsx" \}, \[\s+formatCount\(n\.value\)\s+\]\)/,
      `${label}: the JSX element becomes a VNode, which client and server renderers both render`,
    );
    assert.match(result.code, ssr ? /ssrRender/ : /_sfc_render/, label);
    if (server) assert.match(result.code, /import\.meta\.hot/, `${label}: HMR code stays`);
    assert.equal(jsxCalls.length, 1, `${label}: one JSX lowering per module`);
    assert.equal(jsxCalls[0].lang, "tsx", label);
  }
});

void test("a position inside the lowered JSX maps back to its line in the .vue file", async () => {
  const { root, file } = project({ "Va.vue": TSX_SETUP });
  for (const ssr of [false, true]) {
    const result = await loadSfcModule(state(root), file("Va.vue"), { ssr });
    assert.ok(result?.map, `ssr=${ssr}: the module keeps a map`);
    const offset = result.code.indexOf("formatCount(n.value)");
    const before = result.code.slice(0, offset);
    const line = before.split("\n").length - 1;
    const column = offset - (before.lastIndexOf("\n") + 1);
    const entry = new SourceMap(result.map as never).findEntry(line, column) as {
      originalLine?: number;
      originalSource?: string;
    };
    assert.equal(
      entry.originalLine,
      TSX_SETUP.split("\n").findIndex((text) => text.includes("<span")),
      `ssr=${ssr}: the JSX child traces to its authored line`,
    );
    assert.equal(entry.originalSource, file("Va.vue"), `ssr=${ssr}`);
  }
});

void test("lang=jsx and a normal <script lang=tsx> beside <script setup> are lowered", async () => {
  const { root, file } = project({
    "Jsx.vue": `<script setup lang="jsx">
const label = "jsx";
const Render = () => <b>{label}</b>;
</script>
<template><Render /></template>
`,
    "Both.vue": `<script lang="tsx">
export const Badge = (props) => <b class="badge">{props.text}</b>;
</script>
<script setup lang="tsx">
const Render = () => <span><Badge text="both" /></span>;
</script>
<template><Render /></template>
`,
  });
  for (const ssr of [false, true]) {
    jsxCalls.length = 0;
    const jsx = await loadSfcModule(state(root), file("Jsx.vue"), { ssr });
    assert.ok(jsx);
    assertLoweredModule(jsx.code, `lang=jsx ssr=${ssr}`);
    assert.match(jsx.code, /_createElementVNode\("b", null, \[\s+label\s+\]\)/);
    assert.equal(jsxCalls[0]?.lang, "jsx");

    const both = await loadSfcModule(state(root), file("Both.vue"), { ssr });
    assert.ok(both);
    assertLoweredModule(both.code, `normal and setup scripts ssr=${ssr}`);
    assert.match(both.code, /_createElementVNode\("b", \{ class: "badge" \}/);
    assert.match(both.code, /_resolveDynamicComponent\(Badge\), \{ text: "both" \}/);
  }
});

void test("an SFC without a JSX script block is left to the SFC compiler alone", async () => {
  const source = `<script setup lang="ts">
const markup: string = "<span>not jsx</span>";
</script>
<template><p>{{ markup }}</p></template>
`;
  const { root, file } = project({ "Plain.vue": source });
  for (const ssr of [false, true]) {
    jsxCalls.length = 0;
    const result = await loadSfcModule(state(root), file("Plain.vue"), { ssr });
    assert.ok(result);
    assert.equal(jsxCalls.length, 0, `ssr=${ssr}: no JSX lowering call`);
    assert.match(result.code, /"<span>not jsx<\/span>"/, `ssr=${ssr}`);
  }
});

void test("the JSX options of the plugin reach the lowering, and its errors fail the compile", async () => {
  const { root, file } = project({ "Va.vue": TSX_SETUP });
  jsxCalls.length = 0;
  await loadSfcModule(state(root, { mergedOptions: { jsxCompat: "babel" } }), file("Va.vue"));
  assert.equal(jsxCalls[0]?.jsxCompat, "babel");

  // A setup binding that escapes into the returned bindings cannot be a Vapor
  // JSX component, so this mode reports a diagnostic instead of emitting code.
  const vapor = state(root, { mergedOptions: { jsxMode: "vapor" } });
  await assert.rejects(loadSfcModule(vapor, file("Va.vue")), (error: unknown) => {
    assert.ok(error instanceof VizeSfcCompileError);
    assert.equal(error.filePath, file("Va.vue"));
    assert.match(error.message, /Va\.vue/);
    assert.match(error.message, /in <script lang="tsx"> \(line 1\)/);
    return true;
  });
  assert.equal(jsxCalls.at(-1)?.jsxMode, "vapor");
});

void test("ignores script tags in HTML comments without moving later script lines", () => {
  const comment = '<!-- 雪 <script lang="jsx"> -->';
  assert.equal(
    findSfcJsxScript(comment + '\n<script lang="ts">const n: number = 1</script>'),
    null,
  );
  const source = [
    comment,
    "<!--",
    "<script setup lang=jsx></script>",
    "-->",
    '<script setup lang="tsx">const App = () => <div /></script>',
  ].join("\r\n");
  assert.deepEqual(findSfcJsxScript(source), { lang: "tsx", line: 5 });
  const quoted = '<template><p title="<!--" /></template>\n<script setup lang="tsx"></script>';
  assert.deepEqual(findSfcJsxScript(quoted), { lang: "tsx", line: 2 });
});

void test("a > or a lang inside a quoted attribute value does not end or name the script tag", async () => {
  assert.deepEqual(findSfcJsxScript(`<template />\n<script setup data-note=">" lang="tsx">`), {
    lang: "tsx",
    line: 2,
  });
  assert.deepEqual(
    findSfcJsxScript(`<script setup generic="T extends Array<string>" lang='jsx'>`),
    { lang: "jsx", line: 1 },
  );
  assert.equal(findSfcJsxScript(`<script setup lang="ts" data-x='lang="tsx"'>`), null);
  assert.equal(findSfcJsxScript(`<script setup lang="tsx-like">`), null);
  assert.deepEqual(
    findSfcJsxScript(`<script lang="ts">\n</script>\n<script setup lang=tsx>`),
    { lang: "tsx", line: 3 },
    "a later script tag is still read",
  );

  const { root, file } = project({
    "Quoted.vue": TSX_SETUP.replace("<script setup", `<script setup data-note=">"`),
  });
  const result = await loadSfcModule(state(root), file("Quoted.vue"));
  assert.ok(result);
  assertLoweredModule(result.code, "quoted > before lang");
});

void test("SSR lowers JSX to VNodes whatever jsxMode or vapor ask of the client", async () => {
  const { root, file } = project({ "Va.vue": TSX_SETUP });
  for (const mergedOptions of [{ jsxMode: "vapor" as const }, { vapor: true }]) {
    jsxCalls.length = 0;
    const result = await loadSfcModule(state(root, { mergedOptions }), file("Va.vue"), {
      ssr: true,
    });
    assert.ok(result);
    assertLoweredModule(result.code, `ssr ${JSON.stringify(mergedOptions)}`);
    assert.match(result.code, /_createElementVNode\("span"/);
    assert.equal(jsxCalls[0]?.jsxMode, "vdom");
    assert.equal(jsxCalls[0]?.vapor, false);
  }
});

void test("an authored vue import that binds a JSX helper's local name fails the compile", async () => {
  const { root, file } = project({
    "Clash.vue": `<template><Render /></template>
<script setup lang="tsx">
import { ref as _createElementVNode } from "vue";
const n = _createElementVNode(2);
const Render = () => <span>{n.value}</span>;
</script>
`,
  });
  for (const ssr of [false, true]) {
    await assert.rejects(
      loadSfcModule(state(root), file("Clash.vue"), { ssr }),
      (error: unknown) => {
        assert.ok(error instanceof VizeSfcCompileError);
        assert.equal(error.filePath, file("Clash.vue"));
        assert.match(error.message, /`ref as _createElementVNode`/);
        assert.match(error.message, /in <script lang="tsx"> \(line 2\)/);
        return true;
      },
    );
  }
});

void test("a script-only Vapor default export keeps its generated marker through JSX lowering", async () => {
  for (const lang of ["jsx", "tsx"]) {
    const source = `<script lang="${lang}">
import { ref } from "vue";
export default () => {
  const count = ref${lang === "tsx" ? "<number>" : ""}(1);
  return <button onClick={() => count.value++}><em>{count.value}</em></button>;
};
</script>`;
    const { root, file } = project({ "Button.vue": source });
    for (const server of [null, { watcher: { add() {} } } as never]) {
      const result = await loadSfcModule(
        state(root, { server, mergedOptions: { vapor: true } }),
        file("Button.vue"),
      );
      assert.ok(result?.map);
      assertLoweredModule(result.code, lang);
      assert.match(result.code, /_sfc_main\.__vapor = true\nexport default _sfc_main/);
      assert.match(result.code, /_template\("<button/);
      if (server) assert.match(result.code, /import\.meta\.hot/);
      const offset = result.code.indexOf("count = ref");
      assert.ok(offset > 0);
      const lines = result.code.slice(0, offset).split("\n");
      const position = new SourceMap(result.map as never).findEntry(
        lines.length - 1,
        lines.at(-1)!.length,
      ) as { originalLine?: number };
      assert.equal(position.originalLine, 3);
    }
  }
});

void test("a script-only Vapor component keeps its styles and custom blocks beside the lowered JSX", async () => {
  const { root, file } = project({
    "Styled.vue": `<script lang="jsx">
export const Helper = () => <i>helper</i>;
export default () => <button class="probe"><em>styled</em></button>;
</script>
<style scoped>
.probe { color: red; }
</style>
<i18n lang="json">{ "en": {} }</i18n>`,
  });
  for (const server of [null, { watcher: { add() {} } } as never]) {
    const plugin = state(root, {
      server,
      mergedOptions: { vapor: true, customBlocks: true } as never,
    });
    const result = await loadSfcModule(plugin, file("Styled.vue"));
    assert.ok(result?.map);
    assertLoweredModule(result.code, "styled");
    assert.match(result.code, /_template\("<button/);
    const style = /import "([^"]*Styled\.vue[^"]*type=style[^"]*)"/.exec(result.code);
    assert.ok(style);
    const { loadHook } = await import("./load.ts");
    const css = loadHook(plugin, style[1]);
    assert.ok(css && typeof css !== "string");
    const [, scope] = /_sfc_main\.__scopeId = "(data-v-\w+)"/.exec(result.code)!;
    assert.ok(css.code.includes(`.probe[${scope}]`), css.code);
    const templates = [...result.code.matchAll(/_template\("(.*?)", /g)].map((match) => match[1]);
    // Only the SFC's own component is scoped, as with VDOM output.
    assert.deepEqual(templates, [
      "<i>helper</i>",
      `<button ${scope} class=\\"probe\\"><em ${scope}>styled</em></button>`,
    ]);
    assert.equal(result.code.split("\n_sfc_main.__vapor = true\n").length, 2);
    assert.equal(result.code.split("\nexport default _sfc_main").length, 2);
  }
});

void test("a JSX syntax error is shown where its author wrote it", async () => {
  const source = `<template><p>雪</p></template>
<script lang="tsx">
import { ref } from "vue";
export default () => {
  const count = ref<number>(1);
  return <p title="雪">{count.value + }</p>;
};
</script>
`;
  const { root, file } = project({
    "Broken.vue": source,
    "Crlf.vue": source.replaceAll("\n", "\r\n"),
  });
  for (const name of ["Broken.vue", "Crlf.vue"]) {
    for (const ssr of [false, true]) {
      await assert.rejects(loadSfcModule(state(root), file(name), { ssr }), (error: unknown) => {
        assert.ok(error instanceof VizeSfcCompileError);
        assert.equal(
          error.message,
          `[vize] Compilation failed in ${file(name)}:\n  - Unexpected token (6:38)`,
        );
        assert.deepEqual(error.loc, { file: file(name), line: 6, column: 37 });
        assert.equal(
          error.frame,
          [
            "4  |  export default () => {",
            "5  |    const count = ref<number>(1);",
            '6  |    return <p title="雪">{count.value + }</p>;',
            `   |  ${" ".repeat(37)}^`,
            "7  |  };",
            "8  |  </script>",
          ].join("\n"),
        );
        return true;
      });
    }
  }
});

void test("a JSX syntax error is not looked for in a commented-out script", async () => {
  const { root, file } = project({
    "Commented.vue": `<!-- 雪
<script lang="tsx">
const ignored = ;
</script>
-->
<script lang="tsx">
export default () => <p>{value + }</p>;
</script>
`,
  });
  for (const ssr of [false, true]) {
    await assert.rejects(
      loadSfcModule(state(root), file("Commented.vue"), { ssr }),
      (error: unknown) => {
        assert.ok(error instanceof VizeSfcCompileError);
        assert.deepEqual(error.loc, { file: file("Commented.vue"), line: 7, column: 33 });
        return true;
      },
    );
  }
});

void test("a JSX error in the second of two scripts is shown there", async () => {
  const broken = "const Broken = () => <p>{value + }</p>;";
  const source = `<script setup lang="tsx">\n// setup\n</script>\n<script lang="tsx">\n${broken}\n</script>\n`;
  const { root, file } = project({ "Adjacent.vue": source });
  for (const ssr of [false, true]) {
    await assert.rejects(
      loadSfcModule(state(root), file("Adjacent.vue"), { ssr }),
      (error: unknown) => {
        assert.ok(error instanceof VizeSfcCompileError);
        assert.deepEqual(error.loc, {
          file: file("Adjacent.vue"),
          line: 5,
          column: broken.indexOf("}</p>"),
        });
        return true;
      },
    );
  }
});
