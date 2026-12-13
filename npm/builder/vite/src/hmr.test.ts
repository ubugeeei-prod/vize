import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

import { compileFile } from "./compiler.ts";
import type { CompiledModule } from "./types.ts";
import { detectHmrUpdateType, generateHmrCode, hasHmrChanges } from "./hmr.ts";
import { generateOutput } from "./utils/index.ts";

const baseModule: CompiledModule = {
  code: "export default {}",
  scopeId: "scope1234",
  hasScoped: false,
  templateHash: "template-a",
  styleHash: "style-a",
  scriptHash: "script-a",
  macroArtifacts: [],
  styles: [],
};

const templateOnlyModule: CompiledModule = {
  ...baseModule,
  templateHash: "template-b",
};
assert.equal(hasHmrChanges(baseModule, templateOnlyModule), true);
assert.equal(detectHmrUpdateType(baseModule, templateOnlyModule), "template-only");

const styleOnlyModule: CompiledModule = {
  ...baseModule,
  styleHash: "style-b",
};
assert.equal(hasHmrChanges(baseModule, styleOnlyModule), true);
assert.equal(detectHmrUpdateType(baseModule, styleOnlyModule), "style-only");

const fullReloadModule: CompiledModule = {
  ...baseModule,
  scriptHash: "script-b",
};
assert.equal(hasHmrChanges(baseModule, fullReloadModule), true);
assert.equal(detectHmrUpdateType(baseModule, fullReloadModule), "full-reload");

const unchangedModule: CompiledModule = {
  ...baseModule,
};
assert.equal(hasHmrChanges(baseModule, unchangedModule), false);
assert.equal(
  detectHmrUpdateType(baseModule, unchangedModule),
  "full-reload",
  "Callers must short-circuit no-op updates before generating HMR output",
);

const generatedCodeChangedModule: CompiledModule = {
  ...baseModule,
  code: "export default { name: 'Changed' }",
};
assert.equal(
  hasHmrChanges(baseModule, generatedCodeChangedModule),
  true,
  "HMR must react when generated code changes even if native section hashes stay stable",
);
assert.equal(
  detectHmrUpdateType(baseModule, generatedCodeChangedModule),
  "full-reload",
  "Generated code changes outside section hashes should conservatively reload the component",
);

const cssChangedWithoutStyleHashModule: CompiledModule = {
  ...baseModule,
  css: ".root { color: blue; }",
};
assert.equal(
  hasHmrChanges(baseModule, cssChangedWithoutStyleHashModule),
  true,
  "HMR must react when compiled CSS changes even if the style hash is missing or unchanged",
);
assert.equal(
  detectHmrUpdateType(baseModule, cssChangedWithoutStyleHashModule),
  "style-only",
  "CSS-only fallback changes should keep the style-only HMR path",
);

const styleMetadataChangedModule: CompiledModule = {
  ...baseModule,
  styles: [
    {
      content: ".root { color: red; }",
      src: null,
      lang: null,
      scoped: false,
      module: true,
      index: 0,
    },
  ],
};
assert.equal(
  hasHmrChanges(baseModule, styleMetadataChangedModule),
  true,
  "HMR must react when style metadata changes the generated module shape",
);
assert.equal(
  detectHmrUpdateType(baseModule, styleMetadataChangedModule),
  "full-reload",
  "Style pipeline metadata changes can affect imports or CSS modules and should reload",
);

// A Vapor component renders through its hoisted render alias, which a rerender can swap.
function emittedUpdateType(script: string, isProduction: boolean) {
  const compiled = compileFile(
    "/src/Counter.vue",
    new Map(),
    { sourceMap: false, ssr: false, vapor: false, isProd: isProduction },
    `<script setup vapor lang="ts">
import { ref } from "vue";
const clicks = ref(0);${script}
</script>
<template><button @click="clicks++">{{ clicks }}</button></template>`,
  );
  const output = generateOutput(compiled, {
    isProduction,
    isDev: !isProduction,
    hmrUpdateType: "template-only",
  });
  return /_sfc_main\.__hmrUpdateType = "([^"]*)"/.exec(output)?.[1];
}
assert.equal(emittedUpdateType("", false), "template-only");
// A binding that takes the alias's name moves the alias, not the update type.
assert.equal(emittedUpdateType("\nconst __vaporRender = 1;", false), "template-only");
assert.equal(emittedUpdateType("", true), undefined);

console.log("✅ vite-plugin-vize hmr tests passed!");

// #14813: some test hosts expose a hot stub without Vite's persistent data.
{
  const code = generateHmrCode("stub", "full-reload", "").replaceAll("import.meta.hot", "hot");
  assert.doesNotThrow(() =>
    runInNewContext(code, {
      hot: { accept() {}, on() {} },
      _sfc_main: {},
    }),
  );
  const listeners = new Map<string, (value: { ids: string[] }) => void>();
  const data: { vizeRerender?: boolean; vizeSetupBindings?: string[] } = { vizeRerender: true };
  runInNewContext(code, {
    hot: {
      data,
      accept() {},
      on(event: string, listener: (value: { ids: string[] }) => void) {
        listeners.set(event, listener);
      },
    },
    _sfc_main: {},
  });
  assert.equal(data.vizeRerender, false);
  listeners.get("vize:rerender")!({ ids: ["stub"] });
  assert.equal(data.vizeRerender, true);
  listeners.get("vize:rerender")!({ ids: ["other"] });
  assert.equal(data.vizeRerender, false);
}
