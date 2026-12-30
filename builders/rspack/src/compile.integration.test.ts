import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { rspack, type Stats } from "@rspack/core";
import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import { createSSRApp, type Component } from "vue";
import { renderToString } from "vue/server-renderer";
import { VizePlugin } from "./plugin/index.ts";
import { packageLoaderAliases } from "./test/helpers.ts";
import type { SourceMapV3 } from "./shared/source-map.ts";

const require = createRequire(import.meta.url);
const source = `<script>
export default {
  name: "MapProbe",
  data() { return { message: "<mapping>" }; }
};
</script>
<template><section :class="$style.probe">{{ message }}</section></template>
<style module>.probe { color: rgb(11, 22, 33); }</style>
<style module="theme">.accent { font-weight: bold; }</style>`;

interface BuildOptions {
  nativeCss?: boolean;
  namedExport?: boolean;
  sourceMap?: boolean;
  ssr?: boolean;
  files?: Record<string, string>;
}

async function compile(t: TestContext, options: BuildOptions) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rspack-compile-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "App.vue"), source);
  fs.writeFileSync(path.join(root, "entry.js"), 'export { default } from "./App.vue";');
  for (const [name, content] of Object.entries(options.files ?? {})) {
    const filename = path.join(root, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
  }
  const nativeCss = options.nativeCss ?? true;
  const outputPath = path.join(root, "dist");
  const compiler = rspack({
    mode: "production",
    target: options.ssr ? "node" : "web",
    context: root,
    entry: "./entry.js",
    devtool: "source-map",
    output: {
      path: outputPath,
      filename: "bundle.cjs",
      publicPath: "",
      library: { type: "commonjs2" },
    },
    optimization: { minimize: false, concatenateModules: false },
    experiments: { css: nativeCss },
    externals: {
      vue: `commonjs ${require.resolve("vue")}`,
      "vue/server-renderer": `commonjs ${require.resolve("vue/server-renderer")}`,
      "@vue/server-renderer": `commonjs ${require.resolve("vue/server-renderer")}`,
    },
    infrastructureLogging: { level: "error" },
    resolve: {
      alias: {
        "@blocks": path.join(root, "blocks"),
        "@script": path.join(root, "blocks/script.js") + "?variant=a#data",
        "@view": path.join(root, "blocks/view.html") + "#view",
      },
    },
    resolveLoader: { alias: packageLoaderAliases },
    module: {
      rules: [
        { test: /\.svg$/, type: "asset/source" },
        {
          test: /\.vue$/,
          loader: "@vizejs/rspack-plugin/loader",
          options: { ssr: options.ssr, sourceMap: options.sourceMap },
        },
        ...(!nativeCss
          ? [
              {
                test: /\.css$/,
                type: "javascript/auto",
                use: [
                  rspack.CssExtractRspackPlugin.loader,
                  {
                    loader: require.resolve("css-loader"),
                    options: {
                      modules: {
                        namedExport: options.namedExport,
                        localIdentName: "[local]__[hash:hex:6]",
                      },
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    },
    plugins: [
      new VizePlugin({ typescript: false, css: { native: nativeCss } }),
      ...(!nativeCss ? [new rspack.CssExtractRspackPlugin({ filename: "styles.css" })] : []),
    ],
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
  return { stats, root, outputPath };
}

async function build(t: TestContext, options: BuildOptions = {}) {
  const { stats, root, outputPath } = await compile(t, options);
  const info = stats.toJson({ all: false, errors: true, warnings: true });
  assert.equal(stats.hasErrors(), false, JSON.stringify(info.errors, null, 2));
  assert.equal(stats.hasWarnings(), false, JSON.stringify(info.warnings, null, 2));
  const filename = path.join(outputPath, "bundle.cjs");
  const code = fs.readFileSync(filename, "utf8");
  const map = JSON.parse(fs.readFileSync(filename + ".map", "utf8")) as SourceMapV3;
  const component = require(filename).default as Component & {
    __cssModules: Record<string, Record<string, string>>;
  };
  const css = fs
    .readdirSync(outputPath)
    .filter((file) => file.endsWith(".css"))
    .map((file) => fs.readFileSync(path.join(outputPath, file), "utf8"))
    .join("\n");
  return {
    code,
    map,
    component,
    css,
    root,
    dependencies: new Set(stats.compilation.fileDependencies),
  };
}

function traceExpression(code: string, map: SourceMapV3, expression: string) {
  const offset = code.indexOf(expression);
  assert.notEqual(offset, -1);
  const prefix = code.slice(0, offset);
  return originalPositionFor(new TraceMap(JSON.stringify(map)), {
    line: prefix.split("\n").length,
    column: offset - prefix.lastIndexOf("\n") - 1,
  });
}

function assertScriptMapping(code: string, map: SourceMapV3) {
  const original = traceExpression(code, map, 'name: "MapProbe"');
  assert.ok(original.source?.endsWith("/App.vue"));
  assert.equal(original.line, 3);
  assert.equal(original.column, 2);
  assert.ok(map.sourcesContent?.includes(source));
}

void test("final Rspack bundles map script lines and columns back to the Vue source", async (t) => {
  const result = await build(t);
  assertScriptMapping(result.code, result.map);
  assert.ok(result.component.__cssModules.$style.probe);
  assert.ok(result.css.includes(result.component.__cssModules.$style.probe));
});

void test("SSR output renders escaped content and retains its script source map", async (t) => {
  const result = await build(t, { ssr: true });
  assertScriptMapping(result.code, result.map);
  assert.doesNotMatch(result.code, /module\.hot/);
  const html = await renderToString(createSSRApp(result.component));
  assert.match(html, /&lt;mapping&gt;/);
  assert.ok(html.includes(result.component.__cssModules.$style.probe));
});

void test("sourceMap: false omits native Vue mappings even with Rspack devtool enabled", async (t) => {
  const result = await build(t, { sourceMap: false });
  assert.equal(result.map.sourcesContent?.includes(source), false);
});

for (const namedExport of [false, true]) {
  void test(`extracted CSS modules expose class names with css-loader ${namedExport ? "named" : "default"} exports`, async (t) => {
    const result = await build(t, { nativeCss: false, namedExport });
    assertScriptMapping(result.code, result.map);
    for (const [module, name] of [
      ["$style", "probe"],
      ["theme", "accent"],
    ]) {
      const className = result.component.__cssModules[module][name];
      assert.equal(typeof className, "string");
      assert.ok(className.length > 0);
      assert.ok(result.css.includes(className));
    }
  });
}

void test("script and template src use Rspack aliases and package exports", async (t) => {
  const script = 'export default { name: "ResolvedBlock" };';
  const { code, map, component, dependencies, root } = await build(t, {
    ssr: true,
    files: {
      "App.vue": '<script src="@blocks/script.js" /><template src="block-kit/view" />',
      "blocks/script.js": script,
      "node_modules/block-kit/package.json": JSON.stringify({
        exports: { "./view": "./view.html" },
      }),
      "node_modules/block-kit/view.html": "<p>Package view</p>",
    },
  });
  assert.equal(await renderToString(createSSRApp(component)), "<p>Package view</p>");
  assert.ok(dependencies.has(path.join(root, "blocks/script.js")));
  assert.ok(dependencies.has(path.join(root, "node_modules/block-kit/view.html")));
  const original = traceExpression(code, map, 'name: "ResolvedBlock"');
  assert.ok(original.source?.endsWith("/blocks/script.js"));
  assert.equal(original.line, 1);
  assert.equal(original.column, script.indexOf("name:"));
  assert.ok(map.sourcesContent?.includes(script));
});

void test("src blocks resolve imports and template assets beside their own files", async (t) => {
  const script = `// 🚀
import message from "./value.js";
export default { name: "NestedBlock", data() { return { message, literal: "./value.js" }; } };`;
  const { component, dependencies, root, code, map } = await build(t, {
    files: {
      "App.vue": '<script src="@blocks/script.js" /><template src="block-kit/view" />',
      "blocks/script.js": script,
      "blocks/value.js": 'export default "script sibling";',
      "value.js": 'export default "wrong script";',
      "node_modules/block-kit/package.json": JSON.stringify({
        exports: { "./view": { import: "./view.html" } },
      }),
      "node_modules/block-kit/view.html":
        '<div>{{ message }} {{ literal }}<img src="./icon.svg"></div>',
      "node_modules/block-kit/icon.svg": "template-sibling",
      "icon.svg": "wrong-asset",
    },
  });
  const html = await renderToString(createSSRApp(component));
  assert.match(html, /script sibling \.\/value\.js/);
  assert.match(html, /src="template-sibling"/);
  assert.ok(dependencies.has(path.join(root, "blocks/value.js")));
  assert.ok(dependencies.has(path.join(root, "node_modules/block-kit/icon.svg")));
  const original = traceExpression(code, map, 'name: "NestedBlock"');
  assert.ok(original.source?.endsWith("/blocks/script.js"));
  assert.equal(original.line, 3);
  assert.equal(original.column, "export default { ".length);
  assert.ok(map.sourcesContent?.includes(script));
});

void test("an unresolved module src identifies the block and its owner", async (t) => {
  await assert.rejects(
    build(t, { files: { "App.vue": '<template src="@blocks/missing.html" />' } }),
    /<template src=.*@blocks\/missing\.html.*not found.*App\.vue/,
  );
});

void test("src aliases can resolve to files with resource queries and fragments", async (t) => {
  const { component, dependencies, root } = await build(t, {
    files: {
      "App.vue": '<script src="@script" /><template src="@view" />',
      "blocks/script.js": 'export default { data() { return { msg: "From alias" }; } };',
      "blocks/view.html": "<p>{{ msg }}</p>",
    },
  });
  assert.equal(await renderToString(createSSRApp(component)), "<p>From alias</p>");
  for (const file of ["script.js", "view.html"]) {
    assert.ok(dependencies.has(path.join(root, "blocks", file)));
  }
});

for (const ssr of [false, true]) {
  void test(`SFC TSX renders and maps the JSX expression to its script (ssr: ${ssr})`, async (t) => {
    const sfc = `<script setup lang="tsx">
import { ref } from "vue";
const count = ref<number>(2);
const format = (value: number) => "hits " + value;
const Badge = () => <strong class="badge">{format(count.value)}</strong>;
</script>
<template><section><Badge /></section></template>
<style scoped>.badge { color: red }</style>`;
    const { component, code, map, css } = await build(t, { ssr, files: { "App.vue": sfc } });
    const html = await renderToString(createSSRApp(component));
    assert.match(html, /<strong[^>]*>hits 2<\/strong>/);
    const scope = /<strong[^>]* (data-v-\w+)/.exec(html)?.[1];
    assert.ok(scope, html);
    if (!ssr) assert.ok(css.includes(`.badge[${scope}]`), css);
    const location = traceExpression(code, map, "format(count.value)");
    assert.ok(location.source?.endsWith("/App.vue"), JSON.stringify(location));
    assert.equal(location.line, 5);
    assert.ok(map.sourcesContent?.includes(sfc));
  });
}

void test("a commented JSX tag and authored helper marker survive TSX assembly", async (t) => {
  const sfc = `<!-- <script lang="jsx"> -->
<script setup lang="tsx">
const message: string = "/*vize-sfc-helpers:0*/";
const Badge = () => <strong>{message}</strong>;
</script>
<template><section><Badge /></section></template>`;
  const { component } = await build(t, { files: { "App.vue": sfc } });
  const html = await renderToString(createSSRApp(component));
  assert.ok(html.includes("<strong>/*vize-sfc-helpers:0*/</strong>"), html);
});

void test("SFC JSX keeps the external script as the original source", async (t) => {
  const script = "export default function Badge() {\n  return <span>external</span>;\n}";
  const { component, code, map } = await build(t, {
    files: {
      "App.vue": '<script lang="jsx" src="./blocks/Badge.jsx" />',
      "blocks/Badge.jsx": script,
    },
  });
  assert.equal(await renderToString(createSSRApp(component)), "<span>external</span>");
  const location = traceExpression(code, map, '"external"');
  assert.ok(location.source?.endsWith("/blocks/Badge.jsx"), JSON.stringify(location));
  assert.equal(location.line, 2);
  assert.ok(map.sourcesContent?.includes(script));
});

async function sfcFailure(t: TestContext, files: Record<string, string>) {
  const { stats } = await compile(t, { files, sourceMap: false });
  const errors = stats.toJson({ all: false, errors: true }).errors ?? [];
  assert.equal(errors.length, 1, JSON.stringify(errors));
  return errors[0].message;
}

void test("SFC TSX errors point into the authored script including Unicode", async (t) => {
  const message = await sfcFailure(t, {
    "App.vue": `<template><p>雪</p></template>
<script lang="tsx">
export default () => {
  return <p title="雪">{x + }</p>;
};
</script>`.replaceAll("\n", "\r\n"),
  });
  assert.match(message, /App\.vue:4:28 Unexpected token/);
  assert.match(message, /4\s*\|\s+return <p title="雪">/);
});

void test("SFC JSX refuses conflicting authored Vue helper aliases", async (t) => {
  const message = await sfcFailure(t, {
    "App.vue": `<template><Badge /></template>
<script setup lang="tsx">
import { ref as _createElementVNode } from "vue";
const n = _createElementVNode(2);
const Badge = () => <span>{n.value}</span>;
</script>`,
  });
  assert.match(message, /ref as _createElementVNode.*in <script lang="tsx"> \(line 2\)/);
});

void test("SFC TSX failures name an external setup file", async (t) => {
  const message = await sfcFailure(t, {
    "App.vue": '<script setup lang="tsx" src="./Badge.tsx" />\n<template><Badge /></template>',
    "Badge.tsx": "const n = 1;\nconst Badge = () => <p>{n + }</p>;",
  });
  assert.match(message, /Badge\.tsx:2:29 \[SCRIPT_SETUP_SYNTAX\]/);
  assert.match(message, /Unexpected token/);
  assert.match(message, /2\s*\|\s+const Badge/);
});

void test("SFC JSX diagnostics can precede module shape analysis in an external script", async (t) => {
  const message = await sfcFailure(t, {
    "App.vue": '<script lang="jsx" src="./Badge.jsx" />',
    "Badge.jsx": "const n = 1;\nexport default () => <p>{n + }</p>;",
  });
  assert.match(message, /Badge\.jsx:2:30 Unexpected token/);
  assert.match(message, /2\s*\|\s+export default/);
});
