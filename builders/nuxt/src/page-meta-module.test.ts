import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createServer } from "vite";
import type { Plugin } from "vite";

import {
  createNuxtPageMetaModulePlugin,
  toNuxtPageMetaModuleId,
  toVizePageMetaModuleId,
} from "./page-meta-module.ts";

const PAGE = "/app/pages/index.vue";

void test("a page's metadata module maps between Vize's id and the file's id", () => {
  assert.equal(toNuxtPageMetaModuleId(`\0${PAGE}?macro=true`), `${PAGE}?macro=true`);
  assert.equal(toNuxtPageMetaModuleId(`${PAGE}?macro=true`), null);
  assert.equal(toNuxtPageMetaModuleId(`\0${PAGE}?vue&vize`), null);
  assert.equal(toNuxtPageMetaModuleId(`\0${PAGE}?macro=true&vize-page-meta=1`), null);
  assert.equal(toNuxtPageMetaModuleId("\0virtual:pages/generated.vue?macro=true"), null);

  assert.equal(toVizePageMetaModuleId(`\0${PAGE}?macro=true`), `\0${PAGE}?macro=true`);
  assert.equal(
    toVizePageMetaModuleId(`/@id/__x00__${PAGE}?macro=true&vize-page-meta=2`),
    `\0${PAGE}?macro=true&vize-page-meta=2`,
  );
  assert.equal(toVizePageMetaModuleId(`${PAGE}?macro=true`), null);
  assert.equal(toVizePageMetaModuleId("\0virtual:pages/generated.vue?macro=true"), null);
  assert.equal(toVizePageMetaModuleId("/@id/__x00__virtual:pages/generated.vue?macro=true"), null);
});

void test("only page metadata requests reach the hooks", () => {
  const plugin = createNuxtPageMetaModulePlugin();
  const resolves = (id: string) => plugin.resolveId.filter.id.test(id);
  const loads = (id: string) => plugin.load.filter.id.test(id);

  assert.deepEqual(
    [
      `${PAGE}?macro=true`,
      `/@id/__x00__${PAGE}?macro=true&vize-page-meta=12`,
      `/@id/__x00__${PAGE}?vize-page-meta=12&macro=true`,
      `${PAGE}?vue&vize`,
      `${PAGE}?macro=true&lang.ts`,
      "/app/composables/meta.ts?macro=true",
    ].map(resolves),
    [true, true, true, false, false, false],
  );
  assert.deepEqual(
    [`${PAGE}?macro=true`, `${PAGE}?macro=true&vize-page-meta=12`, `${PAGE}?vue&vize`].map(loads),
    [true, false, false],
  );
});

void test("the request takes the file's id only when Vize owns the module", async () => {
  const plugin = createNuxtPageMetaModulePlugin();
  const asked: string[] = [];
  const resolveWith = (answer: string | null) =>
    plugin.resolveId.handler.call(
      {
        resolve: async (source: string) => {
          asked.push(source);
          return answer === null ? null : { id: answer };
        },
      },
      `${PAGE}?macro=true`,
      "virtual:nuxt:routes.mjs",
      { ssr: true },
    );

  assert.equal(await resolveWith(`\0${PAGE}?macro=true`), `${PAGE}?macro=true`);
  // Nuxt's own compiler already serves the module under the file's id.
  assert.equal(await resolveWith(`${PAGE}?macro=true`), undefined);
  assert.equal(await resolveWith(null), undefined);
  assert.deepEqual(asked, [`${PAGE}?macro=true`, `${PAGE}?macro=true`, `${PAGE}?macro=true`]);

  // A revision names Vize's module directly and asks no other resolver.
  const revision = await plugin.resolveId.handler.call(
    { resolve: () => assert.fail("Vize's module needs no resolver") },
    `/@id/__x00__${PAGE}?macro=true&vize-page-meta=3`,
    `${PAGE}?macro=true`,
    undefined,
  );
  assert.equal(revision, `\0${PAGE}?macro=true&vize-page-meta=3`);
});

void test("each load re-exports a new revision of Vize's module", async () => {
  const plugin = createNuxtPageMetaModulePlugin();
  await plugin.resolveId.handler.call(
    { resolve: async () => ({ id: `\0${PAGE}?macro=true` }) },
    `${PAGE}?macro=true`,
    undefined,
    undefined,
  );
  assert.equal(
    plugin.load.handler(`${PAGE}?macro=true`),
    `export { default } from "/@id/__x00__${PAGE}?vize-page-meta=1&macro=true"\n`,
  );
  assert.equal(
    plugin.load.handler(`${PAGE}?macro=true`),
    `export { default } from "/@id/__x00__${PAGE}?vize-page-meta=2&macro=true"\n`,
  );
  assert.equal(plugin.load.handler(`\0${PAGE}?macro=true`), undefined);
});

void test("metadata ownership stays with its resolver in each environment", async () => {
  const plugin = createNuxtPageMetaModulePlugin();
  const client = { name: "client" };
  const ssr = { name: "ssr" };
  const resolve = (environment: object, id: string) =>
    plugin.resolveId.handler.call(
      { environment, resolve: async () => ({ id }) },
      `${PAGE}?macro=true`,
      undefined,
      undefined,
    );
  assert.equal(await resolve(client, `\0${PAGE}?macro=true`), `${PAGE}?macro=true`);
  assert.equal(await resolve(ssr, `${PAGE}?macro=true`), undefined);
  assert.equal(plugin.load.handler.call({ environment: ssr }, `${PAGE}?macro=true`), undefined);
  assert.match(
    plugin.load.handler.call({ environment: client }, `${PAGE}?macro=true`) ?? "",
    /vize-page-meta=1&macro=true/,
  );
  assert.equal(await resolve(client, `${PAGE}?macro=true`), undefined);
  assert.equal(plugin.load.handler.call({ environment: client }, `${PAGE}?macro=true`), undefined);
});

for (const kind of ["generated", "virtual", "aliased virtual"]) {
  void test(`another plugin keeps ownership of ${kind} page metadata`, async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-host-page-meta-")));
    const alias = "\0virtual:aliases/generated.vue?macro=true";
    const request =
      kind === "aliased virtual"
        ? "/@id/__x00__virtual:aliases/generated.vue?macro=true"
        : `${root.split(path.sep).join("/")}/generated-page.vue?macro=true`;
    const resolved = kind !== "generated" ? "\0virtual:pages/generated.vue?macro=true" : request;
    const code =
      'const __nuxt_page_meta = { title: "host-owned" }; export default __nuxt_page_meta;';
    const host: Plugin = {
      name: "host-generated-page-meta",
      resolveId(source) {
        if (source === request || source === alias) return resolved;
      },
      load(id) {
        if (id === resolved) return code;
      },
    };
    const server = await createServer({
      root,
      appType: "custom",
      configFile: false,
      logLevel: "silent",
      optimizeDeps: { noDiscovery: true },
      plugins: [createNuxtPageMetaModulePlugin() as unknown as Plugin, host],
      server: { middlewareMode: true, watch: null },
    });
    try {
      assert.equal((await server.transformRequest(request))?.code, code);
      const module = await server.moduleGraph.getModuleByUrl(request);
      assert.equal(module?.importedModules.size, 0);
    } finally {
      await server.close();
      fs.rmSync(root, { recursive: true });
    }
  });
}

/**
 * The part of the Vize plugin this bridges: a page's metadata under a virtual
 * id, produced from the compile cache, and a resolver that names the page file
 * when it is asked for that virtual id.
 */
function vizePageMetaModules(compiled: { meta: string }): Plugin {
  const isPageMeta = (id: string) =>
    id.split("?")[0].endsWith(".vue") && new URLSearchParams(id.split("?")[1]).has("macro");
  return {
    name: "vize-page-meta-stand-in",
    enforce: "pre",
    resolveId(source) {
      if (!isPageMeta(source)) return;
      return source.startsWith("\0") ? source.slice(1) : `\0${source}`;
    },
    load(id) {
      if (id.startsWith("\0") && isPageMeta(id)) {
        return `const __nuxt_page_meta = ${compiled.meta}\nexport default __nuxt_page_meta\n`;
      }
    },
  };
}

/** Nuxt 3.19.3's pages-macros-transform rewrites default re-export queries. */
function nuxt3PageMetaTransform(): Plugin {
  return {
    name: "nuxt:pages-macros-transform",
    enforce: "post",
    transform(code, id) {
      if (!new URLSearchParams(id.split("?")[1]).has("macro")) return;
      const source = /export \{ default \} from ("[^"]+")/.exec(code)?.[1];
      if (!source) return;
      // The legacy rewrite removes &macro=true but not a leading ?macro=true.
      const rewritten = JSON.parse(source).replace(
        /\?.+$/,
        (query: string) => `?macro=true&${query.replace(/^\?/, "").replace(/&macro=true/, "")}`,
      );
      return `export { default } from ${JSON.stringify(rewritten)}\n`;
    },
  };
}

async function servePageMeta(withBridge: boolean, withNuxt3Transform = false) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-page-meta-")));
  const file = path.join(root, "pages/index.vue").split(path.sep).join("/");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "<template><div /></template>\n");
  const compiled = { meta: '{ title: "first" }' };
  const server = await createServer({
    appType: "custom",
    configFile: false,
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
    plugins: [
      vizePageMetaModules(compiled),
      ...(withBridge ? [createNuxtPageMetaModulePlugin() as unknown as Plugin] : []),
      ...(withNuxt3Transform ? [nuxt3PageMetaTransform()] : []),
    ],
    root,
    server: { middlewareMode: true, watch: null },
  });
  const request = `${file}?macro=true`;

  /** The metadata a consumer of the request gets, through the modules it imports. */
  async function readMeta(): Promise<string> {
    const entry = await server.transformRequest(request);
    assert.ok(entry);
    const module = await server.moduleGraph.getModuleByUrl(request);
    assert.ok(module);
    const [imported] = module.importedModules;
    const source = imported ? await server.transformRequest(imported.url) : entry;
    return /const __nuxt_page_meta = (.*)/.exec(source?.code ?? "")?.[1] ?? "";
  }

  return {
    compiled,
    file,
    request,
    readMeta,
    server,
    async close() {
      await server.close();
      fs.rmSync(root, { recursive: true });
    },
  };
}

void test("a saved page serves its new metadata from the module Nuxt and Vite key on the file", async () => {
  const page = await servePageMeta(true);
  try {
    assert.equal(await page.readMeta(), '{ title: "first" }');
    const module = await page.server.moduleGraph.getModuleByUrl(page.request);
    assert.deepEqual(
      { id: module?.id, file: module?.file },
      { id: page.request, file: page.file },
      "Nuxt looks the module up as `file + ?macro=true` and Vite invalidates it by file",
    );

    // What the Vize plugin's hot update and Vite's watcher do on a save.
    page.compiled.meta = '{ title: "second" }';
    page.server.moduleGraph.onFileChange(page.file);

    assert.equal(await page.readMeta(), '{ title: "second" }');
  } finally {
    await page.close();
  }
});

void test("without the bridge the virtual module outlives the save", async () => {
  const page = await servePageMeta(false);
  try {
    assert.equal(await page.readMeta(), '{ title: "first" }');
    const module = await page.server.moduleGraph.getModuleByUrl(page.request);
    assert.equal(module?.id, `\0${page.request}`);

    page.compiled.meta = '{ title: "second" }';
    page.server.moduleGraph.onFileChange(page.file);

    assert.equal(await page.readMeta(), '{ title: "first" }');
  } finally {
    await page.close();
  }
});

void test("Nuxt 3's macro transform resolves the revision and serves saved metadata", async () => {
  const page = await servePageMeta(true, true);
  try {
    assert.equal(await page.readMeta(), '{ title: "first" }');
    const module = await page.server.moduleGraph.getModuleByUrl(page.request);
    assert.equal(module?.id, page.request);
    const [imported] = module!.importedModules;
    assert.equal(new URLSearchParams(imported.id!.split("?")[1]).getAll("macro").length, 1);

    page.compiled.meta = '{ title: "second" }';
    page.server.moduleGraph.onFileChange(page.file);
    assert.equal(await page.readMeta(), '{ title: "second" }');
  } finally {
    await page.close();
  }
});
