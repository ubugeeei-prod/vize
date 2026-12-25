// A style block's module id names no file on disk. `load` therefore maps the
// module to its block in the `.vue` file, as @vitejs/plugin-vue does. Without
// that map a preprocessor's own map ends at the id, and Vite warns that it
// "points to missing source files" for every preprocessor block of a dev
// server with CSS source maps on (every Nuxt dev server).
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { createLogger, createServer } from "vite";

import { vize } from "../index.ts";
import type { CompiledModule } from "../types.ts";
import { blockSourceMap, type SourceMapV3 } from "../utils/source-map.ts";
import { getVirtualStyleContent, getVirtualStyleSourceMap } from "./load-style.ts";

const require = createRequire(import.meta.url);
const { installStandIns } = require("../../../shared/test-preprocessors.cjs") as {
  installStandIns: (root: string) => void;
};

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** `[generated line, generated column, source line, source column]`, all from 0. */
function segments(map: SourceMapV3): number[][] {
  const decoded: number[][] = [];
  const state = [0, 0, 0, 0];
  for (const [line, text] of map.mappings.split(";").entries()) {
    state[0] = 0;
    for (const field of text.split(",").filter(Boolean)) {
      let value = 0;
      let shift = 0;
      let index = 0;
      for (const digit of field) {
        const bits = BASE64.indexOf(digit);
        value += (bits & 31) << shift;
        shift += 5;
        if (bits & 32) continue;
        state[index++] += value & 1 ? -(value >>> 1) : value >>> 1;
        value = 0;
        shift = 0;
      }
      decoded.push([line, state[0], state[2], state[3]]);
    }
  }
  return decoded;
}

/** Every segment must land on the character it was generated from. */
function assertTracesCharacters(map: SourceMapV3, code: string): void {
  const generated = code.split("\n");
  const authored = (map.sourcesContent?.[0] ?? "").split("\n");
  for (const [line, column, sourceLine, sourceColumn] of segments(map)) {
    assert.equal(
      authored[sourceLine]?.[sourceColumn],
      generated[line]?.[column],
      `${line}:${column} -> ${sourceLine}:${sourceColumn}`,
    );
  }
}

const SFC = `<script setup>
const accent = "red";
</script>

<template>
  <div class="root"><p class="title">é</p></div>
</template>

<style scoped lang="scss">
  .root { color: v-bind(accent); width: v-bind("size + 'px'"); top: 0; }
.title {
  color: blue;
}
</style>

<style scoped>
.plain { color: red; }
</style>
`;

function compiled(source: string): CompiledModule {
  const blocks = [...source.matchAll(/<style([^>]*)>([^]*?)<\/style>/g)];
  return {
    source,
    code: "export default {}",
    scopeId: "abc12345",
    hasScoped: true,
    styles: blocks.map(([, attrs, content], index) => ({
      content,
      lang: /lang="(\w+)"/.exec(attrs)?.[1] ?? null,
      scoped: attrs.includes("scoped"),
      module: false,
      index,
    })),
  };
}

const devServer = (css: boolean) =>
  ({ server: { config: { css: { devSourcemap: css } } } }) as never;

void test("blockSourceMap maps unchanged and edited lines to their columns", () => {
  const source = "<style>\n  a { b: v-bind(c); d: e }\nf { g: h }\n</style>\n";
  const block = "a { b: v-bind(c); d: e }\nf { g: h }";
  const code = "a { b: var(--x-c); d: e }\nf { g: h }";
  const map = blockSourceMap("/app/A.vue", source, source.indexOf("a {"), block, code);
  assert.ok(map);
  assert.deepEqual(map.sources, ["/app/A.vue"]);
  assert.deepEqual(map.sourcesContent, [source]);
  assertTracesCharacters(map, code);
  assert.deepEqual(segments(map), [
    // `a { b: v` up to where `v-bind(` and `var(` part ways.
    [0, 0, 1, 2],
    [0, 2, 1, 4],
    [0, 4, 1, 6],
    [0, 5, 1, 7],
    [0, 7, 1, 9],
    // `c); d: e }`: after the edit, one column further left in the block.
    [0, 15, 1, 16],
    [0, 16, 1, 17],
    [0, 17, 1, 18],
    [0, 19, 1, 20],
    [0, 20, 1, 21],
    [0, 22, 1, 23],
    [0, 24, 1, 25],
    // The second line starts at column 0 of its own source line.
    [1, 0, 2, 0],
    [1, 2, 2, 2],
    [1, 4, 2, 4],
    [1, 5, 2, 5],
    [1, 7, 2, 7],
    [1, 9, 2, 9],
  ]);
  // Lines that no longer pair up are not guessed at.
  assert.equal(blockSourceMap("/app/A.vue", source, 10, block, "a { b: c }"), null);
});

void test("a preprocessor block maps to its lines in the SFC", () => {
  const module = compiled(SFC);
  const options = { scopeId: module.scopeId, scoped: "data-v-abc12345", lang: "scss" };
  const code = getVirtualStyleContent(module.styles![0], options);
  assert.equal(
    code,
    `.root { color: var(--abc12345-accent); width: var(--c1791ff6); top: 0; }\n.title {\n  color: blue;\n}`,
  );
  const map = getVirtualStyleSourceMap(
    devServer(true),
    "/app/App.vue",
    module,
    module.styles![0],
    code,
    options,
  );
  assert.ok(map);
  assert.deepEqual(map.sources, ["/app/App.vue"]);
  assert.deepEqual(map.sourcesContent, [SFC]);
  assertTracesCharacters(map, code);
  const mapped = segments(map);
  // `.root` sits after two spaces on line 10; `é` above it is one column wide.
  assert.deepEqual(mapped[0], [0, 0, 9, 2]);
  // `top: 0; }` follows both edits, `.title {` starts the next line.
  assert.deepEqual(
    mapped.filter(([line, column]) => line === 0 && column >= code.indexOf("top")),
    [
      [0, 63, 9, 63],
      [0, 64, 9, 64],
      [0, 65, 9, 65],
      [0, 66, 9, 66],
      [0, 68, 9, 68],
      [0, 69, 9, 69],
      [0, 71, 9, 71],
    ],
  );
  assert.deepEqual(
    mapped.find(([line]) => line === 1),
    [1, 0, 10, 0],
  );
  assert.deepEqual(mapped.at(-1), [3, 0, 12, 0]);
});

void test("no map where Vite keeps none, or where the lines were rewritten", () => {
  const module = compiled(SFC);
  const [scss, plain] = module.styles!;
  const scssOptions = { scopeId: module.scopeId, scoped: "data-v-abc12345", lang: "scss" };
  const scssCode = getVirtualStyleContent(scss, scssOptions);
  const map = (state: never, block = scss, code = scssCode, options = scssOptions) =>
    getVirtualStyleSourceMap(state, "/app/App.vue", module, block, code, options);

  // CSS source maps are off by default, and a build has no dev server.
  assert.equal(map(devServer(false)), null);
  assert.equal(map({ server: null } as never), null);
  // Newer Vite resolves the setting into `dev.sourcemap.css`.
  assert.ok(map({ server: { config: { dev: { sourcemap: { js: true, css: true } } } } } as never));
  // Scoped plain CSS is rewritten across lines before Vite reads it.
  const plainOptions = { ...scssOptions, lang: "css" };
  assert.equal(
    map(devServer(true), plain, getVirtualStyleContent(plain, plainOptions), plainOptions),
    null,
  );
  // A `<style src>` module is its own file, and a stale module has no place.
  assert.equal(map(devServer(true), { ...scss, src: "/app/theme.scss" }), null);
  assert.equal(map(devServer(true), { ...scss, content: ".other {}" }, ".other {}"), null);
});

void test("vite dev + scss: the style map names the SFC and no source is missing", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-vite-scss-map-")));
  const warnings: string[] = [];
  const logger = createLogger("warn");
  logger.warn = (message) => void warnings.push(message);
  logger.warnOnce = (message) => void warnings.push(message);
  try {
    installStandIns(root);
    fs.writeFileSync(path.join(root, "App.vue"), SFC);
    const server = await createServer({
      root,
      configFile: false,
      customLogger: logger,
      plugins: [vize({ configMode: false })],
      css: { devSourcemap: true },
      resolve: { alias: [{ find: /^vue$/u, replacement: require.resolve("vue") }] },
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { middlewareMode: true, ws: false },
      appType: "custom",
    });
    try {
      const component = await server.transformRequest("/App.vue");
      const request = /import "([^"]+type=style&index=0[^"]+)"/.exec(component?.code ?? "")?.[1];
      assert.ok(request, component?.code);
      const style = await server.transformRequest(request);
      const inline = /sourceMappingURL=data:application\/json;base64,([\w+/=]+)/.exec(
        style?.code ?? "",
      )?.[1];
      assert.ok(inline, style?.code);
      assert.deepEqual(warnings, []);
      const map = JSON.parse(Buffer.from(inline, "base64").toString()) as SourceMapV3;
      assert.deepEqual(map.sources, [path.join(root, "App.vue")]);
      assert.deepEqual(map.sourcesContent, [SFC]);
      // The stand-in maps the start of its output to the start of the block:
      // `.root` on line 10 of the SFC, after two spaces.
      assert.deepEqual(segments(map), [[0, 0, 9, 2]]);
    } finally {
      await server.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
