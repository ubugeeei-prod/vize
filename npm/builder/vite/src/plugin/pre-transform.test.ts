import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";
import { build, createServer, type Plugin, type Rollup } from "vite";
import { vize } from "./index.ts";

const require = createRequire(import.meta.url);

void test("#14650 pre transforms receive the authored Vue id and their code reaches build and dev", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-pre-transform-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "src"));
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.symlinkSync(
    path.dirname(require.resolve("vue/package.json")),
    path.join(root, "node_modules/vue"),
    "junction",
  );
  fs.writeFileSync(
    path.join(root, "index.html"),
    '<div id="app"></div><script type="module" src="/src/main.ts"></script>',
  );
  fs.writeFileSync(
    path.join(root, "src/main.ts"),
    "import {createApp} from 'vue'; import App from './App.vue'; createApp(App).mount('#app');",
  );
  const authored =
    '<script setup lang="ts">stripMe({layout: false}); const msg = "hello";</script><template><p>{{ msg }}</p></template>';
  const file = path.join(root, "src/App.vue");
  fs.writeFileSync(file, authored);
  let rewrites = 0;
  const strip = (): Plugin => ({
    name: "test:strip-macro",
    enforce: "pre",
    transform(code, id) {
      if (id.endsWith(".vue") && code.includes("stripMe(")) {
        rewrites++;
        return code.replace(/stripMe\([^)]*\)/u, "");
      }
    },
  });
  const bundled = (await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [strip(), ...vize({ configMode: false })],
    build: { write: false, minify: false },
  })) as Rollup.RollupOutput;
  assert.ok(rewrites > 0, "the host plugin must see the authored .vue id");
  for (const chunk of bundled.output) {
    if (chunk.type === "chunk") assert.doesNotMatch(chunk.code, /stripMe/u);
  }
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [strip(), ...vize({ configMode: false })],
    server: { middlewareMode: true },
  });
  try {
    const before = rewrites;
    const response = await server.transformRequest("/src/App.vue");
    assert.ok(response);
    assert.ok(rewrites > before, "dev must also run the upstream pre transform");
    assert.doesNotMatch(response.code, /stripMe/u);
    assert.equal(fs.readFileSync(file, "utf8"), authored);
  } finally {
    await server.close();
  }
});
