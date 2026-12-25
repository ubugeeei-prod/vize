import assert from "node:assert/strict";
import { test } from "node:test";
import type { VizeOptions } from "../types.ts";
import { getSfcModuleRequest, transformSfcModule } from "./sfc-module.ts";
import { createFilter } from "../utils/filter.ts";
import type { VizePluginState } from "./state.ts";
import { isPluginVueCustomElement } from "./plugin-vue-options.ts";

const source = "/app/src/Widget.ce.vue";
const dependency = "/app/node_modules/widgets/Widget.ce.vue";

void test("the default custom-element matcher includes dependency SFCs", () => {
  assert.deepEqual(
    [source, dependency, "/app/node_modules/widgets/Widget.vue"].map((file) =>
      isPluginVueCustomElement({}, file),
    ),
    [true, true, false],
  );
});

void test("configured custom-element patterns do not inherit the main SFC exclusion", () => {
  const options: VizeOptions[] = [
    { customElement: /\.ce\.vue$/ },
    { customElement: "**/*.ce.vue" },
    { customElement: [/\.ce\.vue$/, "**/Other.vue"] },
    { features: { customElement: /\.ce\.vue$/ } },
    { features: { customElement: "**/*.ce.vue" } },
  ];
  for (const configured of options) {
    assert.deepEqual(
      [source, dependency, "/app/node_modules/widgets/Widget.vue"].map((file) =>
        isPluginVueCustomElement(configured, file),
      ),
      [true, true, false],
    );
  }
});

void test("boolean custom-element options still apply uniformly to source and dependencies", () => {
  for (const enabled of [false, true]) {
    assert.deepEqual(
      [source, dependency].map((file) =>
        isPluginVueCustomElement({ customElement: enabled }, file),
      ),
      [enabled, enabled],
    );
  }
});

void test("the component pipeline keeps dependency CSS inside the custom element", async () => {
  const state = createState();
  // Dependency SFCs are admitted even when the ordinary source filter excludes them.
  assert.equal(state.filter(dependency), false);
  const request = getSfcModuleRequest(state, dependency);
  assert.deepEqual(request, {
    realPath: dependency,
    ssrId: false,
    virtual: false,
    nullPrefixed: false,
  });
  assert.ok(request);
  const result = await transformSfcModule(
    state,
    "<template><button>click</button></template><style>button{color:red}</style>",
    request,
  );
  const cssImports = [...result.code.matchAll(/^import (.*?)from "([^"\n]*type=style[^"\n]*)";/gm)];
  assert.deepEqual(
    cssImports.map((match) => ({
      binding: match[1].trim(),
      inline: new URLSearchParams(match[2].split("?")[1]).has("inline"),
    })),
    [{ binding: "_style_0", inline: true }],
  );
  assert.deepEqual(result.code.match(/^_sfc_main\.styles = .*;$/gm), [
    "_sfc_main.styles = [_style_0];",
  ]);
});

function createState(): VizePluginState {
  return {
    cache: new Map(),
    ssrCache: new Map(),
    collectedCss: new Map(),
    precompileMetadata: new Map(),
    pendingHmrUpdateTypes: new Map(),
    isProduction: true,
    root: "/app",
    clientViteBase: "/",
    serverViteBase: "/",
    server: null,
    filter: createFilter(),
    scanPatterns: null,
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
  };
}
