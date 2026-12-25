import assert from "node:assert/strict";
import { test } from "node:test";
import type { DevEnvironment, EnvironmentModuleNode, HotUpdateOptions } from "vite";
import { compileFile } from "../compiler.ts";
import type { VizePluginState } from "./state.ts";
import { recordSfcLoad, recordSfcTransform } from "./sfc-source-history.ts";
import { handleHotUpdateEnvironmentHook } from "./hot-update-environment.ts";

const file = "/src/App.vue";
const authored =
  '<script setup lang="ts">const props=defineProps<{count:number}>()</script><template><p>before {{props.count}}</p></template>';
const transformed = authored.replace("<{count:number}>", "");
const compile = (source: string) =>
  compileFile(file, new Map(), { sourceMap: false, ssr: false, vapor: false }, source);

await test("host-transformed template saves compare two actual transformed compiler inputs", async () => {
  const cache = new Map([[file, compile(transformed)]]);
  recordSfcLoad(cache, file, authored);
  recordSfcTransform(cache, file, transformed);
  const state = {
    cache,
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
  const module = { id: file, url: "/App.vue", type: "js" } as EnvironmentModuleNode;
  const sent: unknown[] = [];
  let transforms = 0;
  let invalidations = 0;
  const environment = {
    name: "client",
    moduleGraph: {
      getModulesByFile(path: string) {
        return path === file ? new Set([module]) : undefined;
      },
      getModuleById(id: string) {
        return id === file ? module : undefined;
      },
      invalidateModule() {
        invalidations++;
      },
    },
    hot: {
      send(message: unknown) {
        sent.push(message);
      },
    },
    pluginContainer: { resolveId: async () => null },
    async transformRequest(url: string) {
      assert.equal(url, "/App.vue");
      transforms++;
      cache.set(file, compile(transformed.replace("before", "after")));
      return { code: "compiled" };
    },
  } as unknown as DevEnvironment;
  const result = await handleHotUpdateEnvironmentHook(state, environment, {
    type: "update",
    file,
    timestamp: 1,
    modules: [module],
    read: async () => authored.replace("before", "after"),
    server: {},
  } as HotUpdateOptions);
  assert.deepEqual(result, [module]);
  assert.equal(transforms, 1);
  assert.equal(invalidations, 2);
  assert.equal(state.pendingHmrUpdateTypes.get(file), "template-only");
  assert.deepEqual(sent, [
    { type: "custom", event: "vize:rerender", data: { ids: [cache.get(file)!.scopeId] } },
  ]);
  assert.equal(cache.get(file)!.source, transformed.replace("before", "after"));
});
