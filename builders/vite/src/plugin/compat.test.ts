import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  createPostTransformPlugin,
  createVueCompatPlugin,
  transformScopedPreprocessorCss,
} from "./compat.ts";
import { oxContentModuleToSfc } from "./markdown.ts";
import { getEnvironmentCache, type VizePluginState } from "./state.ts";
import { generateOutput } from "../utils/index.ts";

function createState(overrides: Partial<VizePluginState> = {}): VizePluginState {
  return {
    cache: new Map(),
    ssrCache: new Map(),
    collectedCss: new Map(),
    precompileMetadata: new Map(),
    pendingHmrUpdateTypes: new Map(),
    isProduction: false,
    root: "/src",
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
    logger: {
      log() {},
      info() {},
      warn() {},
      error() {},
    } as never,
    ...overrides,
  };
}

const virtualSfcId = path.join("/virtual", "Card.setup.ts");
const virtualSfcSource = `
<script setup lang="ts">
const msg = 'hello'
</script>

<template>
  <div class="card">{{ msg }}</div>
</template>

<style>
.card { color: rebeccapurple; }
</style>
`;

const oxContentFixture = readFileSync(
  path.resolve(import.meta.dirname, "../test/fixtures/ox-content/Page.module.txt"),
  "utf8",
);

{
  const state = createState();
  const plugin = createVueCompatPlugin(state, {});
  const api = plugin.api as {
    options: {
      template: {
        compilerOptions: {
          directiveTransforms: Record<string, unknown>;
          nodeTransforms: unknown[];
        };
      };
    };
  };
  const nodeTransform = () => undefined;
  const directiveTransform = () => undefined;

  api.options.template.compilerOptions.nodeTransforms.push(nodeTransform);
  api.options.template.compilerOptions.directiveTransforms.model = directiveTransform;

  assert.equal(
    api.options.template.compilerOptions.nodeTransforms[0],
    nodeTransform,
    "Vue ecosystem plugins should be able to append template compiler node transforms",
  );
  assert.equal(
    api.options.template.compilerOptions.directiveTransforms.model,
    directiveTransform,
    "Vue ecosystem plugins should be able to register directive transforms",
  );
}

{
  const state = createState();
  const plugin = createPostTransformPlugin(state);
  const result = await plugin.transform?.(virtualSfcSource, virtualSfcId, {
    ssr: true,
  });

  assert.ok(result && typeof result === "object", "SSR virtual SFC transforms should succeed");
  assert.doesNotMatch(
    result.code,
    /__vize_css__/,
    "SSR post-transforms should not inject client CSS runtime exports",
  );
  assert.doesNotMatch(
    result.code,
    /document\.createElement/,
    "SSR post-transforms should stay free of document-based side effects",
  );
  assert.deepEqual(
    result.map,
    { mappings: "" },
    "SSR post-transforms end the source map chain without allocating a discarded OXC map",
  );
}

// #11210: the emitter returns JavaScript, so its output is not re-printed
// through Vite's TypeScript strip.
for (const ssr of [false, true]) {
  const state = createState();
  const plugin = createPostTransformPlugin(state);
  const result = await plugin.transform?.(virtualSfcSource, virtualSfcId, { ssr });
  assert.ok(result && typeof result === "object");
  const compiled = getEnvironmentCache(state, ssr).get(virtualSfcId);
  assert.ok(compiled, "the post-transform compiles into the environment cache");
  assert.equal(
    result.code,
    generateOutput(compiled, {
      isProduction: false,
      isDev: false,
      ssr,
      extractCss: false,
      filePath: virtualSfcId,
    }),
    "generated virtual SFC output must reach Vite as emitted",
  );
}

// #14813: virtual SFCs from other plugins use the same HMR policy.
for (const hmr of [false, true, undefined]) {
  for (const ssr of [false, true]) {
    const state = createState({
      server: { config: { server: { hmr } }, watcher: { add() {} } } as never,
    });
    const plugin = createPostTransformPlugin(state);
    const result = await plugin.transform?.(virtualSfcSource, virtualSfcId, { ssr });
    assert.ok(result && typeof result === "object");
    assert.equal(result.code.includes("vizeRerender"), !ssr && hmr !== false);
    assert.ok(result.code.includes(`_sfc_main.__file = ${JSON.stringify(virtualSfcId)};`));
    assert.match(result.code, /vize_style_0/);
  }
}

{
  const state = createState({
    filter: () => false,
  });
  const plugin = createPostTransformPlugin(state);
  const markdownSfcId = path.join("/docs", "Page.md");
  const result = await plugin.transform?.(virtualSfcSource, markdownSfcId, {
    ssr: false,
  });

  assert.ok(
    result && typeof result === "object",
    "Markdown modules that contain transformed SFC source should compile by default",
  );
  assert.doesNotMatch(
    result.code,
    /^<template>/,
    "Compiled Markdown SFC modules should not leak raw SFC blocks to Rolldown",
  );
  assert.match(
    result.code,
    /export default _sfc_main/,
    "Compiled Markdown SFC modules should export the component",
  );
  assert.match(
    result.code,
    /import "\/docs\/Page\.md\.__vize_style_0\.css\?vue=&type=style&index=0&lang=css&vize-file=%2Fdocs%2FPage%2Emd";/,
    "Virtual SFC styles should use Vite CSS imports in development",
  );
  assert.doesNotMatch(result.code, /__vize_css__/, "Virtual SFC CSS must not bypass Vite");
}

{
  const source = oxContentModuleToSfc(oxContentFixture);
  assert.ok(source, "Ox Content's generated module contract should produce an SFC");
  assert.match(source, /export const frontmatter = \{"title":"Markdown fixture"/);
  assert.match(source, /Hello \{\{ frontmatter\.title \}\}/);
  assert.match(
    source,
    /&#x3C;MyCard>&#123;&#123; mustStayInert &#125;&#125;&#x3C;\/MyCard>/,
    "Markdown code fences should remain escaped template text",
  );
}

for (const ssr of [false, true]) {
  const state = createState({ filter: () => false });
  const plugin = createPostTransformPlugin(state);
  const markdownId = path.join("/docs", "Page.md");
  const result = await plugin.transform?.(oxContentFixture, markdownId, { ssr });

  assert.ok(
    result && typeof result === "object",
    `Ox Content ${ssr ? "SSR" : "DOM"} output should compile`,
  );
  assert.match(result.code, /export const frontmatter/);
  assert.match(result.code, /export const toc/);
  assert.match(result.code, /frontmatter\.title/);
  assert.doesNotMatch(
    result.code,
    /_ctx\.mustStayInert/,
    "Vue expressions inside fenced code must stay inert",
  );
}

{
  const state = createState({
    filter: (id) => id.endsWith(".mdx"),
  });
  const plugin = createPostTransformPlugin(state);
  const mdxSfcId = path.join("/docs", "Page.mdx");
  const result = await plugin.transform?.(virtualSfcSource, mdxSfcId, {
    ssr: false,
  });

  assert.ok(
    result && typeof result === "object",
    "Custom extensions included by plugin options should compile when they contain SFC source",
  );
}

{
  const state = createState({
    filter: () => true,
  });
  const plugin = createPostTransformPlugin(state);
  const result = await plugin.transform?.(
    `export default "<template><div /></template>";`,
    path.join("/docs", "literal.md"),
    {
      ssr: false,
    },
  );

  assert.equal(
    result,
    null,
    "Post-transform should ignore regular JavaScript modules that merely contain SFC-looking strings",
  );
}

{
  const state = createState({
    filter: () => true,
  });
  const plugin = createPostTransformPlugin(state);
  const result = await plugin.transform?.(
    virtualSfcSource,
    path.join("/src", "Card.vue.tsx?vue&vize"),
    {
      ssr: false,
    },
  );

  assert.equal(result, null, "Post-transform should ignore generated TSX Vue virtual modules");
}

{
  const transformed = transformScopedPreprocessorCss(
    ".rrevdjwu > .group + .group { color: red; }",
    "\0/src/MkSuperMenu.vue?vue=&type=style&index=0&scoped=data-v-menu&lang=scss.scss",
  );

  assert.equal(
    transformed,
    ".rrevdjwu > .group + .group[data-v-menu]{color: red;}",
    "Scoped preprocessor CSS should be scoped after preprocessing, matching Vue selector placement",
  );
}

{
  const transformed = transformScopedPreprocessorCss(
    ".rrevdjwu > .group + .group { color: red; }",
    "/src/MkSuperMenu.vue?vue=&type=style&index=0&scoped=data-v-menu&lang=scss.scss",
  );

  assert.equal(
    transformed,
    ".rrevdjwu > .group + .group[data-v-menu]{color: red;}",
    "CSS-visible style IDs should still receive scoped preprocessor post-processing",
  );
}

{
  const state = createState({
    isProduction: true,
    extractCss: true,
  });
  const plugin = createPostTransformPlugin(state);
  const result = await plugin.transform?.(virtualSfcSource, virtualSfcId, {
    ssr: false,
  });

  assert.ok(
    result && typeof result === "object",
    "Production virtual SFC transforms should succeed",
  );
  assert.match(
    result.code,
    /import "\/virtual\/Card\.setup\.ts\.__vize_style_0\.css\?vue=&type=style&index=0&lang=css&vize-file=%2Fvirtual%2FCard%2Esetup%2Ets";/,
    "Production virtual SFC transforms should emit Vite-visible plain CSS imports",
  );
  assert.doesNotMatch(
    result.code,
    /__vize_css__/,
    "Production virtual SFC transforms should not inline CSS when extraction is enabled",
  );
  assert.equal(
    state.collectedCss.has(virtualSfcId),
    false,
    "Production virtual SFC transforms should let Vite collect emitted style imports",
  );
  assert.match(
    result.code,
    /import ".*Card\.setup\.ts\.__vize_style_0\.css\?vue=&type=style&index=0&lang=css&vize-file=[^"\n]+";/,
    "Production virtual SFC transforms should emit a virtual style import",
  );
}

console.log("✅ vite-plugin-vize compat tests passed!");
