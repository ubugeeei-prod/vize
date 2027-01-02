import assert from "node:assert/strict";
import vm from "node:vm";
import type { HmrContext } from "vite";

import { compileFile } from "../compiler.ts";
import { generateHmrCode, VIZE_RERENDER_EVENT, type HmrUpdateType } from "../hmr.ts";
import { toVirtualId } from "../virtual.ts";
import { handleHotUpdateHook } from "./hmr.ts";
import type { VizePluginState } from "./state.ts";

// A template-only save may rerender the component and keep its setup state,
// but the compiled module runs again whenever one of its imports changes. That
// run must reload the component, or the setup keeps what the old composable
// returned while the template already calls the new one.

const vueFile = "/src/Page.vue";
const page = (template: string, script = "const v = useFresh();") =>
  `<script setup lang="ts">\n${script}\n</script>\n<template><p>${template} {{ v }}</p></template>\n`;

function hotUpdate(previousSource: string, nextSource: string) {
  const previous = compileFile(
    vueFile,
    new Map(),
    { root: "/src", sourceMap: false, ssr: false, vapor: false },
    previousSource,
  );
  const module = { url: toVirtualId(vueFile) };
  const sent: unknown[] = [];
  const state = {
    cache: new Map([[vueFile, previous]]),
    ssrCache: new Map(),
    collectedCss: new Map(),
    precompileMetadata: new Map(),
    pendingHmrUpdateTypes: new Map(),
    isProduction: false,
    mergedOptions: {},
    cssAliasRules: [],
    clientViteBase: "/",
    root: "/src",
    filter: () => true,
    logger: { log() {}, error() {} },
  } as unknown as VizePluginState;
  const ctx = {
    file: vueFile,
    server: {
      moduleGraph: {
        getModulesByFile: (id: string) => (id === module.url ? new Set([module]) : undefined),
        invalidateModule() {},
      },
      ws: { send: (payload: unknown) => sent.push(payload) },
    },
    read: async () => nextSource,
  } as unknown as HmrContext;
  return { state, ctx, sent, scopeId: previous.scopeId };
}

{
  const { state, ctx, sent, scopeId } = hotUpdate(page("a"), page("b"));
  await handleHotUpdateHook(state, ctx);
  assert.equal(state.pendingHmrUpdateTypes.get(vueFile), "template-only");
  assert.deepEqual(
    sent,
    [{ type: "custom", event: VIZE_RERENDER_EVENT, data: { ids: [scopeId] } }],
    "a template-only save names the SFC it may rerender",
  );
}

{
  const { state, ctx, sent } = hotUpdate(page("a"), page("a", "const v = useFresh() + 1;"));
  await handleHotUpdateHook(state, ctx);
  assert.equal(state.pendingHmrUpdateTypes.get(vueFile), "full-reload");
  assert.deepEqual(sent, [], "a script save asks for no rerender");
}

// Vue's rerender keeps the existing component options, including __scopeId.
// Changing the first or last scoped block must replace those options even
// when the same save changes a template or CSS hash.
for (const scoped of [false, true]) {
  const styled = (text: string, color: string, scope: boolean) =>
    page(text) + `<style${scope ? " scoped" : ""}>p { color: ${color}; }</style>`;
  const before = styled("a", "red", scoped);
  for (const after of [styled("b", "red", !scoped), styled("a", "blue", !scoped)]) {
    const { state, ctx, sent } = hotUpdate(before, after);
    assert.deepEqual(await handleHotUpdateHook(state, ctx), [{ url: toVirtualId(vueFile) }]);
    assert.equal(state.pendingHmrUpdateTypes.get(vueFile), "full-reload");
    assert.deepEqual(sent, []);
  }

  const { state, ctx, sent, scopeId } = hotUpdate(before, styled("b", "blue", scoped));
  await handleHotUpdateHook(state, ctx);
  assert.equal(state.pendingHmrUpdateTypes.get(vueFile), "template-only");
  assert.deepEqual(sent, [
    { type: "custom", event: VIZE_RERENDER_EVENT, data: { ids: [scopeId] } },
  ]);
}

// Run the emitted HMR code the way the Vite client does: `hot.data` survives
// re-executions of one module, and the listeners of the previous instance
// receive the custom events sent before an update.
function browserModule(hmrId: string) {
  const data: Record<string, unknown> = {};
  let listeners: Array<(payload: { ids: string[] }) => void> = [];
  const send = (ids: string[]) => {
    for (const listener of listeners) listener({ ids });
  };
  const execute = (updateType: HmrUpdateType, compiled = ""): unknown => {
    listeners = [];
    const hot = {
      data,
      accept() {},
      on(event: string, listener: (payload: { ids: string[] }) => void) {
        if (event === VIZE_RERENDER_EVENT) listeners.push(listener);
      },
    };
    const sfcMain: Record<string, unknown> = {};
    const code = generateHmrCode(hmrId, updateType, compiled).replaceAll("import.meta.hot", "hot");
    vm.runInNewContext(code, { hot, _sfc_main: sfcMain });
    return sfcMain.__hmrUpdateType;
  };
  return { send, execute };
}

{
  const hmrId = "page123";
  const { send, execute } = browserModule(hmrId);
  execute("full-reload");
  send([hmrId]);
  assert.equal(execute("template-only"), "template-only", "its own save rerenders");
  assert.equal(
    execute("template-only"),
    "full-reload",
    "a re-execution after an import changed reloads, though the output is cached",
  );
  send(["other456"]);
  assert.equal(execute("template-only"), "full-reload", "another SFC's save does not rerender");
  send([hmrId]);
  assert.equal(execute("full-reload"), "full-reload", "a script save still reloads");
  assert.equal(execute("template-only"), "full-reload", "the request is read once");
}

// A rerender keeps the state of the `setup` that ran last. The compiler returns
// an import from `setup` only once the template uses it, so a template that
// first reads one has to run `setup` again.
for (const script of ["", " vapor"]) {
  const compiled = (template: string) =>
    compileFile(
      vueFile,
      new Map(),
      { root: "/src", sourceMap: false, ssr: false, vapor: false },
      `<script setup lang="ts"${script}>
import { ref } from "vue";
import { format, parse } from "./format";
const clicks = ref(0);
let last = 1;
</script>
<template>${template}</template>`,
    ).code;
  const hmrId = "leaf123";
  const { send, execute } = browserModule(hmrId);
  const save = (template: string) => {
    send([hmrId]);
    return execute("template-only", compiled(template));
  };
  execute("full-reload", compiled("<p>{{ clicks }}</p>"));
  assert.deepEqual(
    {
      text: save("<b>{{ clicks + last }}</b>"),
      firstUse: save("<p>{{ format(clicks) }}</p>"),
      lastUse: save("<p>{{ clicks }}</p>"),
      useAgain: save("<p>{{ format(clicks) }}</p>"),
      anotherImport: save("<p>{{ parse(format(clicks)) }}</p>"),
      firstRef: save('<p ref="clicks">{{ format(1) }}</p>'),
    },
    {
      text: "template-only",
      firstUse: "full-reload",
      lastUse: "template-only",
      useAgain: "template-only",
      anotherImport: "full-reload",
      // Only Vapor returns a setter for the template refs.
      firstRef: script === "" ? "template-only" : "full-reload",
    },
    `<script setup${script}>`,
  );
}

// A Vapor setup with nothing left to return needs no binding either.
{
  const compiled = (template: string) =>
    compileFile(
      vueFile,
      new Map(),
      { root: "/src", sourceMap: false, ssr: false, vapor: false },
      `<script setup vapor lang="ts">\nimport { format } from "./format";\n</script>\n<template>${template}</template>`,
    ).code;
  const hmrId = "empty123";
  const { send, execute } = browserModule(hmrId);
  execute("full-reload", compiled("<p>{{ format(1) }}</p>"));
  send([hmrId]);
  assert.equal(execute("template-only", compiled("<p>static</p>")), "template-only");
}

console.log("✅ vite-plugin-vize dependency re-run HMR tests passed!");
