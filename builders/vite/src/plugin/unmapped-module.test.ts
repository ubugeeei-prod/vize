/**
 * An SFC whose compiled module has no authored positions must end the source
 * map chain. With `map: null`, Vite applied the map of an earlier transform
 * (Vue Router's `definePage` removal) to the generated module, and coverage
 * counted its `setup` function as authored code.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createServer, type Plugin } from "vite";
import { vize } from "./index.ts";

const require = createRequire(import.meta.url);
const MACRO = "definePage({ redirect: '/new' })";

/** Removes a macro and keeps every line in place, like Vue Router. */
function removeMacro(file: string): Plugin {
  return {
    name: "host:remove-macro",
    enforce: "pre",
    transform(code, id) {
      if (id !== file || !code.includes(MACRO)) return null;
      const lines = code.split("\n").length;
      return {
        code: code.replace(MACRO, ""),
        map: {
          version: 3,
          sources: [file],
          sourcesContent: [code],
          names: [],
          mappings: ["AAAA", ...Array<string>(lines - 1).fill("AACA")].join(";"),
        },
      };
    },
  };
}

async function transformPage(name: string, source: string) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "vize-unmapped-"));
  const file = path.join(root, name).replaceAll("\\", "/");
  fs.writeFileSync(file, source);
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [removeMacro(file), vize({ configMode: false })],
    resolve: { alias: [{ find: /^vue$/u, replacement: require.resolve("vue") }] },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    const result = await server.environments.client.transformRequest(`/${name}`);
    assert.ok(result, name);
    return result;
  } finally {
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

void test("a module without authored code does not inherit an earlier transform's map", async () => {
  const result = await transformPage(
    "Old.vue",
    `<script setup lang="ts">\n// Redirect legacy links.\n${MACRO}\n</script>\n`,
  );
  assert.match(result.code, /setup\(/);
  assert.ok(result.map);
  assert.equal(result.map.mappings, "");
});

void test("a module without authored code does not inherit the map of its SFC text", async () => {
  const result = await transformPage(
    "Blank.vue",
    `<script setup lang="ts">\n// Redirect legacy links.\n\n</script>\n`,
  );
  assert.match(result.code, /setup\(/);
  assert.ok(result.map);
  assert.equal(result.map.mappings, "");
});

void test("a module with authored code keeps its own map after the same transform", async () => {
  const result = await transformPage(
    "Page.vue",
    `<script setup lang="ts">\n${MACRO}\nconst title = "authored";\nconsole.log(title);\n</script>\n`,
  );
  assert.ok(result.map && "sources" in result.map);
  assert.notEqual(result.map.mappings, "");
  assert.deepEqual(
    result.map.sources.map((entry) => path.basename(entry)),
    ["Page.vue"],
  );
});
