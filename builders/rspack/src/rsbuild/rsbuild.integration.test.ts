// Real Rsbuild builds through `pluginVize`: SFCs compile, TypeScript is
// stripped, and every style block flows through Rsbuild's own CSS rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { eachMapping, TraceMap } from "@jridgewell/trace-mapping";
import { workspaceRoot } from "../test/helpers.ts";
import { createRsbuild, type RsbuildConfig, type RsbuildPlugin } from "@rsbuild/core";
import { createSSRApp, type Component } from "vue";
import { renderToString } from "vue/server-renderer";
import { pluginVize, type PluginVizeOptions } from "./index.ts";

const require = createRequire(import.meta.url);

const app = `<script setup lang="ts">
import { ref } from "vue";
const props = defineProps<{ label: string }>();
const count = ref<number>(0);
const step: number = 2;
function bump(): void { count.value += step; }
</script>
<template>
  <button class="counter" :class="$style.accent" @click="bump">{{ props.label }}: {{ count }}</button>
</template>
<style scoped>
.counter { color: rgb(11, 22, 33); }
</style>
<style module>
.accent { font-weight: 700; }
</style>`;

interface BuildOptions {
  config?: RsbuildConfig;
  plugin?: PluginVizeOptions;
  plugins?: RsbuildPlugin[];
  files?: Record<string, string>;
}

function project(t: TestContext, files: Record<string, string>): string {
  // Rspack reports resources by their real path (macOS links the tmpdir).
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rsbuild-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const filename = path.join(root, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
  }
  return root;
}

function read(dir: string, extension: string): string {
  if (!fs.existsSync(dir)) return "";
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(extension))
    .map((file) => fs.readFileSync(path.join(dir, file), "utf8"))
    .join("\n");
}

async function build(t: TestContext, options: BuildOptions = {}) {
  const root = project(t, {
    "src/index.ts": 'import App from "./App.vue";\nexport default App;\n',
    "src/App.vue": app,
    ...options.files,
  });
  const rsbuild = await createRsbuild({
    cwd: root,
    rsbuildConfig: {
      logLevel: "error",
      mode: "production",
      plugins: [...(options.plugins ?? []), pluginVize(options.plugin)],
      source: { entry: { index: "./src/index.ts" } },
      output: {
        minify: false,
        filenameHash: false,
        externals: { vue: "Vue" },
        sourceMap: false,
      },
      performance: { chunkSplit: { strategy: "all-in-one" } },
      ...options.config,
    },
  });
  await rsbuild.build();
  const dist = path.join(root, "dist");
  return { root, js: read(dist, ".js"), css: read(dist, ".css") };
}

/** Build for Node as CommonJS and render the default export to HTML. */
async function render(
  t: TestContext,
  plugin?: PluginVizeOptions,
  config: RsbuildConfig = {},
  files?: Record<string, string>,
): Promise<string> {
  const { root, js } = await build(t, {
    plugin,
    files,
    config: {
      ...config,
      output: {
        target: "node",
        module: false,
        minify: false,
        filenameHash: false,
        sourceMap: false,
        externals: {
          vue: `commonjs ${require.resolve("vue")}`,
          "vue/server-renderer": `commonjs ${require.resolve("vue/server-renderer")}`,
          "@vue/server-renderer": `commonjs ${require.resolve("vue/server-renderer")}`,
        },
      },
      tools: { rspack: { output: { library: { type: "commonjs2" } } } },
    },
  });
  assert.match(js, /\S/);
  const bundle = path.join(root, "dist", "index.js");
  const component = require(bundle).default as Component;
  return renderToString(createSSRApp(component, { label: "Clicks" }));
}

void test("compiles <script setup lang='ts'> and strips its types", async (t) => {
  const { js } = await build(t);
  assert.match(js, /Clicks|label/);
  assert.doesNotMatch(js, /defineProps</);
  assert.doesNotMatch(js, /const step: number/);
  assert.doesNotMatch(js, /function bump\(\): void/);
  assert.match(js, /data-v-[0-9a-f]{8}/);
});

void test("Rsbuild preserves opt-in template mappings through SWC and bundling", async (t) => {
  const { root } = await build(t, {
    files: {
      "src/App.vue": `<script setup lang="ts">
const label: string = "hello"
</script>
<template>
  <p>{{ label }}</p>
</template>`,
    },
    plugin: { loaderOptions: { sourceMap: true, compilerOptions: { templateSourceMap: true } } },
    config: {
      output: { minify: false, externals: { vue: "Vue" }, sourceMap: { js: "source-map" } },
    },
  });
  const map = new TraceMap(read(path.join(root, "dist"), ".js.map"));
  const lines = new Set<number>();
  eachMapping(map, ({ source, originalLine }) => {
    if (source?.endsWith("App.vue") && originalLine) lines.add(originalLine);
  });
  assert.ok(lines.has(2), "missing script mapping");
  assert.ok(lines.has(5), "missing template mapping");
});

void test("extracts scoped CSS and CSS Modules through Rsbuild's CSS rule", async (t) => {
  const { js, css } = await build(t);
  assert.match(css, /\.counter\[data-v-[0-9a-f]{8}\]\s*\{\s*color: (?:#0b1621|rgb\(11, 22, 33\))/);
  const accent = /\.(accent-[\w-]+)\s*\{\s*font-weight: 700/.exec(css);
  assert.ok(accent, `expected a hashed CSS Modules class in:\n${css}`);
  assert.ok(js.includes(accent[1]), "the $style binding must reference the hashed class");
  assert.doesNotMatch(css, /\.accent\s*\{/);
});

void test("injects styles from JS with output.injectStyles", async (t) => {
  const { js, css } = await build(t, {
    config: {
      output: {
        injectStyles: true,
        minify: false,
        filenameHash: false,
        externals: { vue: "Vue" },
        sourceMap: false,
      },
    },
  });
  assert.equal(css, "");
  assert.match(js, /\.counter\[data-v-[0-9a-f]{8}\]/);
  assert.match(js, /accent-[\w-]+/);
});

void test("renders the component on a client compile with bound $style", async (t) => {
  const html = await render(t, { loaderOptions: { ssr: false } });
  assert.match(
    html,
    /<button class="counter accent-[\w-]+" data-v-[0-9a-f]{8}(?:="")?>Clicks: 0<\/button>/,
  );
});

for (const ssr of [false, true]) {
  void test(`sibling SFCs keep their own scopes and content with ssr=${ssr}`, async (t) => {
    const html = await render(
      t,
      { loaderOptions: { ssr } },
      {},
      {
        "src/App.vue": `<script setup>
import First from "./First.vue"
import Second from "./Second.vue"
</script>
<template><main><First /><Second /></main></template>`,
        "src/First.vue": "<template><p>first</p></template><style scoped>p { color: red }</style>",
        "src/Second.vue":
          "<template><p>second</p></template><style scoped>p { color: blue }</style>",
      },
    );
    const ids = [...html.matchAll(/<p (data-v-[0-9a-f]{8})(?:="")?>(\w+)<\/p>/g)];
    assert.deepEqual(
      ids.map((match) => match[2]),
      ["first", "second"],
    );
    assert.notEqual(ids[0][1], ids[1][1]);
  });

  void test(`loaderOptions.compilerOptions selects the SFC runtime (ssr: ${ssr})`, async (t) => {
    const html = await render(
      t,
      {
        loaderOptions: {
          ssr,
          compilerOptions: {
            customRenderer: true,
            customElements: ["x-button"],
            runtimeModuleName: "./scene-runtime.js",
          },
        },
      },
      {},
      {
        "src/App.vue": `<script setup lang="ts">
import { ref } from "vue";
const count = ref<number>(7);
</script>
<template><scene><x-button>{{ count }}</x-button></scene></template>`,
        "src/scene-runtime.js": `export * from "vue";
export const toDisplayString = value => "scene-" + value;
export function ref() { throw new Error("authored Vue imports must stay on Vue"); }
export function resolveComponent(tag) { throw new Error("unexpected component: " + tag); }`,
      },
    );
    // The client render uses our helper. SSR keeps the server renderer's interpolation.
    assert.match(html, /<scene\b/);
    assert.ok(html.includes(`<x-button>${ssr ? "7" : "scene-7"}</x-button>`), html);
  });
}

for (const ssr of [false, true]) {
  void test(`compilerOptions preserves template spaces through Rsbuild (ssr: ${ssr})`, async (t) => {
    const html = await render(
      t,
      { loaderOptions: { ssr, compilerOptions: { whitespace: "preserve" } } },
      {},
      { "src/App.vue": "<template><p>left   right</p></template>" },
    );
    assert.match(html, />left   right<\/p>/);
  });
}

void test("compiles for SSR on Node targets by default", async (t) => {
  const html = await render(t);
  assert.match(
    html,
    /<button class="counter accent-[\w-]+" data-v-[0-9a-f]{8}(?:="")?>Clicks: 0<\/button>/,
  );
});

void test("routes <style lang='postcss'> and <style src> through the CSS rule", async (t) => {
  const { css } = await build(t, {
    files: {
      "src/App.vue": `<template><p class="a">a</p><p class="b">b</p></template>
<style lang="postcss" scoped>.a { color: red; }</style>
<style src="./shared.css" scoped></style>`,
      "src/shared.css": ".b { color: blue; }",
    },
  });
  assert.match(css, /\.a\[data-v-[0-9a-f]{8}\]/);
  assert.match(css, /\.b\[data-v-[0-9a-f]{8}\]/);
});

void test("supports Rsbuild's built-in CSS (css: true)", async (t) => {
  const { js, css } = await build(t, { config: { css: true } });
  assert.match(css, /\.counter\[data-v-[0-9a-f]{8}\]/);
  const accent = /\.([\w-]*accent[\w-]*)\s*\{\s*font-weight: 700/.exec(css);
  assert.ok(accent, `expected a CSS Modules class in:\n${css}`);
  assert.notEqual(accent[1], "accent");
  assert.ok(js.includes(accent[1]), "the $style binding must reference the hashed class");

  for (const ssr of [false, true]) {
    const html = await render(t, { loaderOptions: { ssr } }, { css: true });
    assert.match(html, /<button class="counter [\w-]+" data-v-[0-9a-f]{8}(?:="")?>/);
  }
});

for (const builtin of [false, true]) {
  void test(`routes TSX scoped styles through Rsbuild (css: ${builtin})`, async (t) => {
    const { js, css } = await build(t, {
      plugin: { jsx: true },
      config: { css: builtin },
      files: {
        "src/index.ts": 'import App from "./App.tsx"; console.log(App);',
        "src/App.tsx":
          'export default function App() { return <div class="box"><style scoped>{`.box { color: red }`}</style>box</div> }',
      },
    });
    const id = /\.box\[(data-v-[\da-f]+)\]/.exec(css)?.[1];
    assert.ok(id, css);
    assert.ok(js.includes(id));
    assert.doesNotMatch(js, /vize-style-|__vize_css__/);
  });
}

void test("compiles Vue JSX and TSRX modules when enabled", async (t) => {
  const counter = fs.readFileSync(
    path.join(workspaceRoot, "tests", "_fixtures", "tsrx", "mount", "counter.tsrx"),
    "utf8",
  );
  const html = await render(
    t,
    { jsx: true, tsrx: { ssr: false }, loaderOptions: { ssr: false } },
    {},
    {
      "src/index.ts": 'export { default } from "./App.tsx";\n',
      "src/App.tsx": `import { Counter } from "./counter.tsrx";
const label: string = "from tsx";
export default function App() {
  return (
    <div class="jsx-app">
      <p>{label}</p>
      <Counter title="tsrx" step={1} />
    </div>
  );
}
`,
      "src/counter.tsrx": counter,
    },
  );
  assert.match(html, /<div class="jsx-app"><p>from tsx<\/p>/);
  assert.match(html, /<h1>TSRX<\/h1>/);
});

for (const ssr of [false, true]) {
  void test(`SFC JSX reaches the standard Rsbuild TypeScript pipeline (ssr: ${ssr})`, async (t) => {
    const html = await render(
      t,
      { loaderOptions: { ssr } },
      {},
      {
        "src/App.vue": `<script setup lang="jsx">
import Badge from "./Badge.vue";
const Label = () => <b>local</b>;
</script>
<template><section><Badge /><Label /></section></template>`,
        "src/Badge.vue": `<script lang="tsx">
export default function Badge() { return <span>ok</span>; }
</script>`,
      },
    );
    assert.equal(html, '<section label="Clicks"><span>ok</span><b>local</b></section>');
  });
}

void test("SFC JSX preserves the scoped Vapor component and its default export", async (t) => {
  const { js, css } = await build(t, {
    plugin: { loaderOptions: { vapor: true } },
    files: {
      "src/App.vue": `<script lang="jsx">
export default () => <button class="probe"><em>styled</em></button>;
</script>
<style scoped>.probe { color: red }</style>`,
    },
  });
  const scope = /\.probe\[(data-v-\w+)\]/.exec(css)?.[1];
  assert.ok(scope, css);
  assert.ok(js.includes(`<button ${scope}`), js);
  assert.ok(js.includes(`<em ${scope}>styled</em>`), js);
  assert.match(js, /__vapor\s*=\s*true/);
});

void test("refuses to run next to @rsbuild/plugin-vue", async (t) => {
  const pluginVue: RsbuildPlugin = { name: "rsbuild:vue", setup() {} };
  await assert.rejects(build(t, { plugins: [pluginVue] }), /@rsbuild\/plugin-vue/);
});

void test("binds an expression used only in an external CSS Module", async (t) => {
  const { js, css } = await build(t, {
    files: {
      "src/App.vue": `<script setup>const accent = "teal"</script>
<template><p :class="$style.card">card</p></template>
<style module src="./shared.css" />`,
      "src/shared.css": ".card { color: v-bind(accent); }",
    },
  });
  const name = /color:\s*var\(--([\w-]+)\)/.exec(css)?.[1];
  assert.ok(name, css);
  assert.match(js, /useCssVars/);
  assert.ok(js.includes(`"${name}"`));
  assert.doesNotMatch(css, /data-v-/);
});

for (const builtin of [false, true]) {
  void test(`scopes deep selectors before Lightning CSS rewrites them (css: ${builtin})`, async (t) => {
    const { js, css } = await build(t, {
      config: {
        css: builtin,
        tools: { lightningcssLoader: { targets: "Chrome 120", pseudoClasses: { hover: "hot" } } },
      },
      files: {
        "src/App.vue": `<template><div class="root" :class="$style.card"/></template>
<style scoped>.root :deep(#a), .root :deep(.b) { color: red; }</style>
<style scoped src="./external.css"></style>
<style module scoped>.card { border-left: 2px solid green; }</style>
<style>.root .panel .b { color: blue; }</style>`,
        "src/external.css": ".root :deep(.b:hover) { padding: 42px; }",
      },
    });
    const scope = /\[data-v-[0-9a-f]+\]/.exec(css)?.[0];
    assert.ok(scope, css);
    const normalized = css.replaceAll(scope, "[scope]").replaceAll(/\s+/g, " ");
    assert.match(normalized, /\.root\[scope\] #a,\s*\.root\[scope\] \.b\s*\{/);
    assert.match(normalized, /\.root\[scope\] \.b\.hot\s*\{/);
    assert.match(normalized, /\.root \.panel \.b\s*\{/);
    const card = /\.([\w-]*card[\w-]*)\[scope\]/.exec(normalized)?.[1];
    assert.ok(card && card !== "card" && js.includes(card), css);
    assert.doesNotMatch(css, /:deep\(/);
  });
}

for (const builtin of [false, true]) {
  for (const errorRecovery of [undefined, true, false]) {
    void test(`respects Lightning CSS errorRecovery=${errorRecovery} (css: ${builtin})`, async (t) => {
      let errors = "";
      const result = build(t, {
        config: {
          css: builtin,
          logLevel: "silent",
          tools: {
            lightningcssLoader: {
              targets: "Chrome 120",
              ...(errorRecovery === undefined ? {} : { errorRecovery }),
            },
          },
        },
        plugins: [
          {
            name: "capture-css-errors",
            setup(api) {
              api.onAfterEnvironmentCompile(({ stats }) => {
                errors = stats?.toString({ all: false, errors: true }) ?? "";
              });
            },
          },
        ],
        files: {
          "src/App.vue": '<template><div/></template><style scoped src="./other.css"></style>',
          "src/other.css": ".root :deep(.b) { *zoom: 1; color: red; }",
        },
      });
      if (errorRecovery === false) {
        await assert.rejects(result, /Rspack build failed/);
        assert.match(errors, /builtin:lightningcss-loader/);
        assert.doesNotMatch(errors, /\[vize\] CSS parse error/);
        return;
      }
      const { css } = await result;
      assert.match(css, /\.root\[data-v-[\da-f]+\] \.b\s*\{\s*color: red/);
      assert.doesNotMatch(css, /\*zoom|:deep\(/);
    });
  }
}

for (const importLoaders of [0, 1]) {
  void test(`preserves css-loader importLoaders: ${importLoaders} before Lightning CSS`, async (t) => {
    const { css } = await build(t, {
      config: {
        css: false,
        tools: {
          // Rsbuild computes importLoaders after merging tools.cssLoader.
          bundlerChain(chain, { CHAIN_ID }) {
            chain.module
              .rule(CHAIN_ID.RULE.CSS)
              .oneOf(CHAIN_ID.ONE_OF.CSS_MAIN)
              .use(CHAIN_ID.USE.CSS)
              .tap((options) => ({
                ...(typeof options === "object" ? options : {}),
                importLoaders,
              }));
          },
          lightningcssLoader: { targets: "Chrome 120", pseudoClasses: { hover: "hot" } },
        },
      },
      files: {
        "src/App.vue": `<template><div class="root"/></template>
<style scoped>
@import "./imported.css";
.root :deep(.b:hover) { color: red; }
</style>`,
        "src/imported.css": ".imported:hover { color: blue; }",
      },
    });
    assert.match(css, /\.root\[data-v-[0-9a-f]+\] \.b\.hot/);
    assert.match(css, importLoaders ? /\.imported\.hot/ : /\.imported:hover/);
  });
}

for (const [version, override, indexed] of [
  ["3.6.0-rc.19", undefined, false],
  ["3.6.0-rc.20", undefined, true],
  ["3.6.0-rc.20", false, false],
  ["3.6.0-rc.19", true, true],
] as const) {
  void test(`Vapor createIf matches Vue ${version} with override ${override}`, async (t) => {
    const { js } = await build(t, {
      files: {
        "node_modules/vue/package.json": JSON.stringify({ name: "vue", version }),
        "src/App.vue": `<script setup vapor>import { ref } from "vue"; const ok = ref(true)</script>
<template><p v-if="ok">yes</p><b v-else>no</b></template>`,
      },
      plugin: { loaderOptions: { compilerOptions: { vaporIndexedIf: override } } },
    });
    assert.match(js, /createIf/);
    assert.equal(/\? 0 : 1,/.test(js), indexed, js);
  });
}
