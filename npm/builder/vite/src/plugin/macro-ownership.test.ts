import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createServer, type Plugin } from "vite";
import { vize } from "./index.ts";
import { compileFile } from "../compiler.ts";
import { loadHook, transformHook } from "./load.ts";
import { DevRequestFacts } from "./request-facts.ts";
import type { VizePluginState } from "./state.ts";
import { createNuxtPageMetaModulePlugin } from "../../../../framework/nuxt/src/page-meta-module.ts";

function state(): VizePluginState {
  return {
    root: path.resolve("/project"),
    cache: new Map(),
    ssrCache: new Map(),
    collectedCss: new Map(),
    precompileMetadata: new Map(),
    pendingHmrUpdateTypes: new Map(),
    isProduction: false,
    server: {},
    filter: () => true,
    scanPatterns: [],
    ignorePatterns: [],
    precompileBatchSize: 128,
    mergedOptions: { nuxtPageMeta: true },
    initialized: true,
    dynamicImportAliasRules: [],
    cssAliasRules: [],
    extractCss: false,
    componentsCssFileName: "assets/vize-components.css",
    clientViteBase: "/",
    serverViteBase: "/",
    clientViteDefine: {},
    serverViteDefine: {},
    logger: { log() {}, info() {}, warn() {}, error() {} },
  } as unknown as VizePluginState;
}

for (const id of [
  "\0qa:host-owned:/project/pages/host.vue?macro=true",
  "\0virtual:pages/generated.vue?macro=true",
  "\0virtual:pages/generated.vue.ts?macro=true",
  "\0virtual:pages/generated.vue.tsx?definePage",
  "\0file:///project/pages/host.vue?macro=true",
  "\0qa%3Ahost-owned%3A/project/pages/host.vue?macro=true",
  "/@id/__x00__virtual:pages/generated.vue?macro=true",
  "/@id/__x00__qa%3Ahost-owned%3A/project/pages/host.vue?macro=true",
]) {
  for (const ssr of [false, true]) {
    for (const hook of ["load", "transform"]) {
      void test(`foreign macro ${hook} delegates before classifying ${JSON.stringify(id)} (ssr=${ssr})`, async () => {
        const current = state();
        let calls = 0;
        current.requestFacts = Object.assign(new DevRequestFacts(), {
          classify() {
            calls++;
            throw new Error("foreign virtual modules must not enter the native classifier");
          },
        });
        const result =
          hook === "load"
            ? loadHook(current, id, { ssr })
            : await transformHook(current, "export default { client: import.meta.client };", id, {
                ssr,
              });
        assert.equal(result, null);
        assert.equal(calls, 0);
        assert.equal(current.cache.size, 0);
        assert.equal(current.ssrCache.size, 0);
      });
    }
  }
}

void test("the reserved absolute macro protocol retains Windows, UNC and missing-file transforms", async () => {
  const current = state();
  for (const id of [
    "\0/project/Missing.vue?macro=true",
    "\0C:/project/Page.vue?macro=true",
    "\0C:\\project\\Page.vue?macro=true",
    "\0\\\\server\\share\\Page.vue?macro=true",
    "\0vize:/project/Page.vue.ts?macro=true",
    "\0vize-ssr:/project/Page.vue.ts?macro=true",
  ]) {
    const result = await transformHook(
      current,
      "export default { client: import.meta.client };",
      id,
    );
    assert(result && typeof result.code === "string", id);
    assert.doesNotMatch(result.code, /import\.meta\.client/);
  }
});

void test("absolute macro ids retain extracted artifacts, private revisions and the empty fallback", () => {
  const current = state();
  const file = path.join(current.root, "pages/owned.vue").split(path.sep).join("/");
  for (const ssr of [false, true]) {
    const title = ssr ? "server-owned" : "client-owned";
    const compiled = compileFile(
      file,
      new Map(),
      { nuxtPageMeta: true, ssr },
      `<script setup>definePageMeta({ title: ${JSON.stringify(title)} })</script><template><p>page</p></template>`,
    );
    (ssr ? current.ssrCache : current.cache).set(file, compiled);
  }
  for (const ssr of [false, true]) {
    for (const query of [
      "?macro=true",
      "?vize-page-meta=1&macro=true",
      "?macro=true&vize-page-meta=2",
    ]) {
      const loaded = loadHook(current, `\0${file}${query}`, { ssr });
      assert(loaded && typeof loaded === "object");
      assert(loaded.code.includes(ssr ? "server-owned" : "client-owned"));
      assert.equal(
        loadHook(current, `${file}${query}`, { ssr }),
        null,
        "host canonical ids are delegated",
      );
    }
  }
  const plain = path.join(current.root, "pages/plain.vue").split(path.sep).join("/");
  current.cache.set(
    plain,
    compileFile(plain, new Map(), { nuxtPageMeta: true }, "<template><p>plain</p></template>"),
  );
  assert.deepEqual(loadHook(current, `\0${plain}?macro=true`), {
    code: "export default {}",
    map: null,
  });
});

for (const bridge of [false, true]) {
  for (const kind of ["namespaced physical page", "virtual alias", "canonical host id"]) {
    for (const environment of ["client", "ssr"]) {
      void test(`actual SDK leaves ${kind} metadata with its post host provider (${environment}, bridge=${bridge})`, async () => {
        const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-foreign-macro-")));
        const file = path.join(root, "pages/host.vue").split(path.sep).join("/");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(
          file,
          '<script setup>definePageMeta({title:"authored"})</script><template><p>page</p></template>',
        );
        const canonical = `${file}?macro=true`;
        const alias = "\0virtual:aliases/host.vue?macro=true";
        const request =
          kind === "virtual alias" ? "/@id/__x00__virtual:aliases/host.vue?macro=true" : canonical;
        const resolved =
          kind === "canonical host id" ? canonical : `\0qa:host-owned:${file}?macro=true`;
        const hostCode =
          'const __nuxt_page_meta = {title:"host-owned"}; export default __nuxt_page_meta;';
        const loads: string[] = [];
        const host: Plugin = {
          name: "host-page-meta-owner",
          enforce: "post",
          resolveId: {
            order: "pre",
            handler(source) {
              if (source === request || source === alias || source === resolved) return resolved;
            },
          },
          load(id) {
            if (id !== resolved) return;
            loads.push(this.environment.name);
            return hostCode;
          },
        };
        const server = await createServer({
          root,
          configFile: false,
          appType: "custom",
          logLevel: "silent",
          optimizeDeps: { noDiscovery: true },
          plugins: [
            ...vize({ configMode: false, nuxtPageMeta: true, scanPatterns: [] }),
            ...(bridge ? [createNuxtPageMetaModulePlugin() as unknown as Plugin] : []),
            host,
          ],
          server: { middlewareMode: true, watch: null },
        });
        try {
          if (environment === "client") {
            assert.equal(
              (await server.environments.client.transformRequest(request))?.code,
              hostCode,
            );
          } else {
            const ssr = await server.ssrLoadModule(request);
            assert.deepEqual(ssr.default, { title: "host-owned" });
          }
          assert.deepEqual(loads, [environment]);
        } finally {
          await server.close();
          fs.rmSync(root, { recursive: true, force: true });
        }
      });
    }
  }
}
