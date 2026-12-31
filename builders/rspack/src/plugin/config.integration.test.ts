import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { rspack, type RuleSetRule, type Stats } from "@rspack/core";
import { TraceMap, originalPositionFor, sourceContentFor } from "@jridgewell/trace-mapping";
import { VizePlugin } from "./index.ts";
import { packageLoaderAliases } from "../test/helpers.ts";
import type { VizeRspackPluginOptions, VizeSfcLoaderOptions } from "../types/index.ts";

const loader = "@vizejs/rspack-plugin/loader";
const source = `<script>export default { name: "ConfigProbe" }</script>
<template><div class="config-probe">Hello</div></template>
<style>.config-probe { color: rgb(11, 22, 33); }</style>`;

async function build(
  t: TestContext,
  vueRule: RuleSetRule,
  options: {
    plugin?: VizeRspackPluginOptions;
    rules?: RuleSetRule[];
    entry?: string;
    sourceMap?: boolean;
    files?: Record<string, string>;
  } = {},
) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rspack-config-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    "entry.js": options.entry ?? 'import App from "./src/App.vue"; console.log(App);',
    "src/App.vue": source,
    ...options.files,
  };
  for (const [name, content] of Object.entries(files)) {
    const filename = path.join(root, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
  }

  const outputPath = path.join(root, "dist");
  const compiler = rspack({
    mode: "production",
    context: root,
    entry: "./entry.js",
    devtool: options.sourceMap ? "source-map" : false,
    output: { path: outputPath, filename: "bundle.js" },
    optimization: { minimize: false, concatenateModules: false },
    experiments: { css: true },
    externals: {
      vue: "commonjs vue",
      "vue/server-renderer": "commonjs vue/server-renderer",
      "@vue/server-renderer": "commonjs @vue/server-renderer",
    },
    infrastructureLogging: { level: "error" },
    resolveLoader: { alias: packageLoaderAliases },
    module: { rules: [vueRule, ...(options.rules ?? [])] },
    plugins: [new VizePlugin({ typescript: false, css: { native: true }, ...options.plugin })],
  });
  const stats = await new Promise<Stats>((resolve, reject) => {
    compiler.run((error, result) => {
      compiler.close((closeError) => {
        if (error || closeError) reject(error ?? closeError);
        else if (!result) reject(new Error("Rspack did not return stats"));
        else resolve(result);
      });
    });
  });
  const info = stats.toJson({ all: false, errors: true, modules: true, source: true });
  assert.equal(stats.hasErrors(), false, JSON.stringify(info.errors, null, 2));
  const css = Object.keys(stats.compilation.assets)
    .filter((name) => name.endsWith(".css"))
    .map((name) => fs.readFileSync(path.join(outputPath, name), "utf8"))
    .join("\n");
  const cssMap = options.sourceMap
    ? fs.readFileSync(path.join(outputPath, "bundle.css.map"), "utf8")
    : undefined;
  return { css, cssMap, modules: info.modules ?? [] };
}

for (const lightning of [false, true]) {
  void test(`style maps trace rules to both SFC blocks and external CSS (Lightning CSS: ${lightning})`, async (t) => {
    const sfc = `<template><div>🍀</div></template>
<style scoped>
.first { padding: 2px; }
</style>
<style scoped>.second { margin: 3px; }</style>
<style scoped src="./other.css"></style>`;
    const external = "\n\n.external { display: block; }";
    const { css, cssMap } = await build(
      t,
      { test: /\.vue$/, loader },
      {
        sourceMap: true,
        rules: lightning
          ? [{ test: /\.css$/, type: "css/auto", use: ["builtin:lightningcss-loader"] }]
          : [],
        files: { "src/App.vue": sfc, "src/other.css": external },
      },
    );
    assert.ok(cssMap);
    const map = new TraceMap(cssMap);
    for (const [selector, file, line, column, content] of [
      [".first", "App.vue", 3, 0, sfc],
      [".second", "App.vue", 5, "<style scoped>".length, sfc],
      [".external", "other.css", 3, 0, external],
    ] as const) {
      const index = css.indexOf(selector);
      assert.notEqual(index, -1);
      const prefix = css.slice(0, index);
      const pos = originalPositionFor(map, {
        line: prefix.split("\n").length,
        column: index - prefix.lastIndexOf("\n") - 1,
      });
      assert.ok(pos.source && pos.source.endsWith("/" + file), JSON.stringify(pos));
      assert.deepEqual([pos.line, pos.column], [line, column]);
      assert.equal(sourceContentFor(map, pos.source), content);
    }
  });
}

void test("preprocessors that restart their maps at line one keep distinct inline origins", async (t) => {
  const sfc = `<template><div/></template>
<style scoped lang="scss">.first { color: red; }</style>
<style scoped lang="scss">.second { color: blue; }</style>
<style lang="scss">.third { color: black; }</style>`;
  const { css, cssMap } = await build(
    t,
    { test: /\.vue$/, loader },
    {
      sourceMap: true,
      rules: [{ test: /\.scss$/, type: "css/auto", use: ["./preprocessor.cjs"] }],
      files: {
        "src/App.vue": sfc,
        // Sass emits the block text. Stylus can read back the full file while
        // still reporting positions relative to the extracted block.
        "preprocessor.cjs": `module.exports = function(block) {
        const content = block.includes(".second") ? this.fs.readFileSync(this.resourcePath, "utf8") : block;
        this.callback(null, block, {
          version: 3, sources: [this.resourcePath], sourcesContent: [content], names: [], mappings: "AAAA"
        });
      };`,
      },
    },
  );
  assert.ok(cssMap);
  const map = new TraceMap(cssMap);
  assert.deepEqual(map.sourcesContent, [sfc]);
  for (const [i, selector] of [".first", ".second", ".third"].entries()) {
    const offset = css.indexOf(selector);
    assert.notEqual(offset, -1);
    const prefix = css.slice(0, offset);
    const pos = originalPositionFor(map, {
      line: prefix.split("\n").length,
      column: offset - prefix.lastIndexOf("\n") - 1,
    });
    assert.deepEqual([pos.line, pos.column], [i + 2, sfc.split("\n")[i + 1].indexOf(selector)]);
  }
});

for (const [prefix, mappings, line] of [
  ["\n", "AACA", 3], // Block-relative
  ["\n", "AAEA", 3], // Already composed
  ["\n\n", "AAEA", 4], // Overlaps a blank line inside the block
] as const) {
  void test(`preprocessor with full SFC content traces ${mappings} to line ${line}`, async (t) => {
    const sfc =
      '<template><div/></template>\n<style scoped lang="scss">' +
      prefix +
      ".a { color:red; }</style>";
    const { css, cssMap } = await build(
      t,
      { test: /\.vue$/, loader },
      {
        sourceMap: true,
        rules: [{ test: /\.scss$/, type: "css/auto", use: ["./preprocessor.cjs"] }],
        files: {
          "src/App.vue": sfc,
          "preprocessor.cjs": `module.exports = function(block) {
          this.callback(null, block.trimStart(), {
            version: 3, sources: [this.resourcePath], names: [],
            sourcesContent: [this.fs.readFileSync(this.resourcePath, "utf8")],
            mappings: "${mappings}"
          });
        };`,
        },
      },
    );
    assert.ok(cssMap);
    const offset = css.indexOf(".a[");
    assert.notEqual(offset, -1);
    const before = css.slice(0, offset);
    const map = new TraceMap(cssMap);
    const pos = originalPositionFor(map, {
      line: before.split("\n").length,
      column: offset - before.lastIndexOf("\n") - 1,
    });
    assert.deepEqual([pos.line, pos.column], [line, 0]);
    assert.deepEqual(map.sourcesContent, [sfc]);
  });
}

void test("SFC compiler options select renderer tags and the generated helper module", async (t) => {
  const options = {
    compilerOptions: {
      customRenderer: true,
      customElements: ["x-button"],
      runtimeModuleName: "./scene-runtime.js",
    },
  } satisfies VizeSfcLoaderOptions;
  const { modules } = await build(
    t,
    { test: /\.vue$/, loader, options },
    {
      files: {
        "src/scene-runtime.js": 'export * from "vue";',
        "src/App.vue": `<script setup>import { ref } from "vue"; const count = ref(7)</script>
<template><scene><x-button>{{ count }}</x-button></scene></template>`,
      },
    },
  );
  const code = String(modules.find((module) => module.name === "./src/App.vue")?.source);
  assert.match(code, /import \{[^}]*toDisplayString[^}]*\} from ["']\.\/scene-runtime\.js["']/);
  assert.match(code, /import \{\s*ref\s*\} from ["']vue["']/);
  assert.match(code, /createElementBlock\("scene"/);
  assert.match(code, /createElementVNode\("x-button"/);
  assert.doesNotMatch(code, /resolveComponent/);
});

for (const cloneCssRule of [false, true]) {
  void test(`production retains used SFC styles with sideEffects: false (${cloneCssRule ? "cloned" : "fallback"} rules)`, async (t) => {
    const result = await build(
      t,
      { test: /\.vue$/, loader, sideEffects: false },
      {
        rules: cloneCssRule
          ? [{ test: /\.css$/, type: "css/auto", use: ["builtin:lightningcss-loader"] }]
          : [],
        entry:
          'import App from "./src/App.vue"; import Unused from "./src/Unused.vue"; console.log(App);',
        files: { "src/Unused.vue": source.replaceAll("config-probe", "unused-probe") },
      },
    );
    assert.match(result.css, /\.config-probe/);
    assert.doesNotMatch(result.css, /\.unused-probe/);
  });
}

for (const [name, conditions] of [
  ["issuer", { issuer: /\.js$/ }],
  ["empty resource query", { resourceQuery: /^$/ }],
] satisfies Array<[string, Partial<RuleSetRule>]>) {
  void test(`style sub-requests are independent of the main rule's ${name}`, async (t) => {
    const result = await build(t, { test: /\.vue$/, loader, ...conditions });
    assert.match(result.css, /\.config-probe/);
  });
}

for (const [name, conditions] of [
  ["issuer", { issuer: /other-entry\.js$/ }],
  ["resource query", { resourceQuery: /raw/ }],
] satisfies Array<[string, Partial<RuleSetRule>]>) {
  void test(`main requests still honor the original ${name} filter`, async (t) => {
    const result = await build(
      t,
      { test: /\.vue$/, loader, ...conditions },
      { rules: [{ test: /\.vue$/, type: "asset/source" }] },
    );
    const main = result.modules.find((module) => module.name === "./src/App.vue");
    assert.equal(main?.moduleType, "asset/source");
    assert.equal(main?.source, source);
    assert.equal(result.css, "");
  });
}

for (const [name, conditions, rejectedPath] of [
  ["include", { include: /[/\\]src[/\\]/ }, "outside/App.vue"],
  ["exclude", { exclude: /[/\\]excluded[/\\]/ }, "src/excluded/App.vue"],
  ["resource", { resource: /[/\\]src[/\\]App\.vue$/ }, "outside/App.vue"],
] satisfies Array<[string, Partial<RuleSetRule>, string]>) {
  void test(`the ${name} file filter applies to both main and style requests`, async (t) => {
    const query = "?vue&type=style&index=0&lang=css";
    const result = await build(
      t,
      { test: /\.vue$/, loader, ...conditions },
      {
        entry:
          `import App from "./src/App.vue";\n` +
          `import raw from "./${rejectedPath}";\n` +
          `import rawStyle from "./${rejectedPath}${query}";\n` +
          `console.log(App, raw, rawStyle);`,
        files: { [rejectedPath]: source },
        rules: [
          {
            test: /\.vue$/,
            include: (filename) => filename.replaceAll("\\", "/").endsWith(`/${rejectedPath}`),
            type: "asset/source",
          },
        ],
      },
    );
    assert.match(result.css, /\.config-probe/);
    for (const suffix of ["", query]) {
      const excluded = result.modules.find(
        (module) => module.name === `./${rejectedPath}${suffix}`,
      );
      assert.equal(excluded?.moduleType, "asset/source");
      assert.equal(excluded?.source, source);
    }
  });
}

for (const explicitCss of [false, true]) {
  void test(`manual JSON options preserve SSR and ${explicitCss ? "override" : "inherit"} the CSS mode`, async (t) => {
    const options = JSON.stringify({
      ssr: true,
      hotReload: false,
      ...(explicitCss ? { css: { native: false } } : {}),
    });
    const result = await build(
      t,
      {
        test: /\.vue$/,
        oneOf: [
          {
            resourceQuery: /type=style/,
            type: "css/module",
            parser: { namedExports: !explicitCss },
            use: ["@vizejs/rspack-plugin/style-loader"],
          },
          { loader, options },
        ],
      },
      {
        plugin: { autoRules: false },
        files: { "src/App.vue": source.replace("<style>", "<style module>") },
      },
    );
    const main = result.modules.find((module) => module.name === "./src/App.vue");
    const compiled = String(main?.source);
    assert.match(compiled, /\bssrRender\b/);
    assert.match(compiled, /import \* as _cssModule_0 from /);
    if (explicitCss) assert.match(compiled, /__vize_resolve_css_module__/);
    else assert.doesNotMatch(compiled, /__vize_resolve_css_module__/);
    assert.notEqual(result.css, "");
  });
}

for (const isProduction of [true, false]) {
  void test(`CSS variable names follow the SFC production override (${isProduction})`, async (t) => {
    const result = await build(
      t,
      { test: /\.vue$/, loader, options: { isProduction } },
      {
        files: {
          "src/App.vue": `<script setup>const accent = "red"; const frame = "blue"</script>
<template><p>text</p></template>
<style scoped>p { color: v-bind(accent); }</style>
<style src="./frame.css"></style>`,
          "src/frame.css": "p { border-color: v-bind(frame); }",
        },
      },
    );
    const name = /(?:^|[\s{])color:\s*var\(--([\w-]+)\)/.exec(result.css)?.[1];
    assert.ok(name, result.css);
    const code = String(result.modules.find((module) => module.name === "./src/App.vue")?.source);
    assert.match(code, /useCssVars/);
    assert.ok(code.includes(`"${name}"`), code);
    assert.equal(name.endsWith("-accent"), !isProduction);
    const external = /border-color:\s*var\(--([\w-]+)\)/.exec(result.css)?.[1];
    assert.ok(external, result.css);
    assert.notEqual(external, name);
    assert.ok(code.includes(`"${external}"`), code);
    assert.equal(external.endsWith("-frame"), !isProduction);
  });
}

void test("scoped styles keep separate specificity before Lightning CSS rewrites selectors", async (t) => {
  const { css } = await build(
    t,
    { test: /\.vue$/, loader },
    {
      rules: [
        {
          test: /\.css$/,
          type: "css/auto",
          use: [
            {
              loader: "builtin:lightningcss-loader",
              options: { targets: "Chrome 120", pseudoClasses: { hover: "hot" } },
            },
          ],
        },
      ],
      files: {
        "src/App.vue": `<template><div class="root"/></template>
<style scoped>
.root :deep(#a), .root :deep(.b) { color: red; }
.root :deep(.a::before), .root :deep(.b::before) { content: "ok"; }
</style>
<style scoped src="./other.css"></style>
<style>.root .panel .b { color: blue; }</style>`,
        "src/other.css": ".root :deep(.b:hover) { padding: 42px; }",
      },
    },
  );
  // Wrapping #a and .b in :is() would give the second branch ID specificity.
  // Pseudo-elements are also invalid in an :is() argument.
  const scope = /\[data-v-[0-9a-f]+\]/.exec(css)?.[0];
  assert.ok(scope, css);
  const normalized = css.replaceAll(scope, "[scope]").replaceAll(/\s+/g, " ");
  assert.match(normalized, /\.root\[scope\] #a,\s*\.root\[scope\] \.b\s*\{/);
  assert.match(normalized, /\.root\[scope\] \.a::?before,\s*\.root\[scope\] \.b::?before\s*\{/);
  assert.match(normalized, /\.root\[scope\] \.b\.hot\s*\{/);
  assert.match(normalized, /\.root \.panel \.b\s*\{/);
  assert.doesNotMatch(css, /:deep\(/);
});

void test("adjacent Lightning CSS keeps its own error recovery policy for scoped styles", async (t) => {
  const buildStyle = (errorRecovery?: boolean) =>
    build(
      t,
      { test: /\.vue$/, loader },
      {
        rules: [
          {
            test: /\.css$/,
            type: "css/auto",
            use: [
              {
                loader: "builtin:lightningcss-loader",
                options: {
                  targets: "Chrome 120",
                  ...(errorRecovery === undefined ? {} : { errorRecovery }),
                },
              },
            ],
          },
        ],
        files: {
          "src/App.vue": '<template><div/></template><style scoped src="./other.css"></style>',
          "src/other.css": ".root :deep(#a), .root :deep(.b) { *zoom: 1; color: red; }",
        },
      },
    );
  for (const recovery of [undefined, true]) {
    const { css } = await buildStyle(recovery);
    assert.match(
      css,
      /\.root\[data-v-[0-9a-f]+\] #a,\s*\.root\[data-v-[0-9a-f]+\] \.b\s*\{\s*color: red/,
    );
    assert.doesNotMatch(css, /:deep\(|\*zoom/);
  }
  await assert.rejects(buildStyle(false), /Unexpected token|CSS parse error/);
});
