import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { VizePluginState } from "./state.ts";
import { resolveIdHook } from "./resolve.ts";

function writeFixtureFile(filePath: string, content = ""): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function createTempProject(prefix: string): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix + "-")));
  writeFixtureFile(
    path.join(root, "package.json"),
    JSON.stringify({ name: "resolve-fixture", private: true }),
  );
  writeFixtureFile(path.join(root, "app/pages/index.vue"), "<template />\n");
  return root;
}

function expectResolvedId(result: Awaited<ReturnType<typeof resolveIdHook>>): string {
  assert(result);
  return typeof result === "string" ? result : result.id;
}

function createState(root: string): VizePluginState {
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
    logger: {
      log() {},
      info() {},
      warn() {},
      error() {},
    } as never,
  };
}

void test("compiled SFC importers retain Vue runtime resolution without owning authored scripts", async () => {
  const projectRoot = createTempProject("build-vue-compiled-importer");
  try {
    const importer = path.join(projectRoot, "app", "pages", "index.vue");
    const compiledImporter = `${importer}.ts`;
    const vueRoot = path.join(projectRoot, "node_modules", "vue");
    const vueBundlerEntry = path.join(vueRoot, "dist", "vue.runtime.esm-bundler.js");
    writeFixtureFile(
      path.join(vueRoot, "package.json"),
      JSON.stringify({ name: "vue", main: "index.js" }, null, 2),
    );
    writeFixtureFile(path.join(vueRoot, "index.js"), "module.exports = {};");
    writeFixtureFile(vueBundlerEntry, "export const resolveComponent = () => null;");

    const state = createState(projectRoot);
    state.server = null;

    const resolved = await resolveIdHook(
      {
        resolve: async (id) => (id === "vue" ? { id: "#entry" } : null),
      },
      state,
      "vue",
      compiledImporter,
      undefined,
    );

    assert.equal(
      expectResolvedId(resolved),
      vueBundlerEntry,
      "Build imports from compiled .vue.ts modules must not let Nuxt's #entry alias replace Vue runtime imports",
    );

    const tsxResolved = await resolveIdHook(
      { resolve: async (id) => (id === "vue" ? { id: "#entry" } : null) },
      state,
      "vue",
      `${importer}.tsx`,
      undefined,
    );
    assert.equal(expectResolvedId(tsxResolved), vueBundlerEntry);

    // An authored script with the same stem belongs to its own module provider.
    writeFixtureFile(compiledImporter, "export const value = 42;");
    for (const foreign of [
      compiledImporter,
      "virtual:demo.vue.ts",
      path.join(projectRoot, "missing.vue.ts"),
    ]) {
      const foreignResolved = await resolveIdHook(
        { resolve: async (id) => (id === "vue" ? { id: "#entry" } : null) },
        state,
        "vue",
        foreign,
        undefined,
      );
      assert.equal(
        foreignResolved,
        null,
        `Foreign importer must keep its host resolver: ${foreign}`,
      );
    }
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});
