import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { build, createLogger } from "vite";
import { vize } from "./index.ts";

const require = createRequire(import.meta.url);

void test("#14327 a bare Vue runtime alias resolves once and matches its absolute control", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-reported-vue-alias-")));
  try {
    fs.mkdirSync(path.join(root, "src"));
    fs.mkdirSync(path.join(root, "node_modules"));
    fs.symlinkSync(
      path.dirname(require.resolve("vue/package.json")),
      path.join(root, "node_modules/vue"),
      "dir",
    );
    fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
    for (const file of ["App.vue", "main.ts"]) {
      fs.copyFileSync(
        new URL(`../test/fixtures/issue-14327/${file}.txt`, import.meta.url),
        path.join(root, "src", file),
      );
    }
    const modules: string[] = [];
    const outputs: string[] = [];
    for (const replacement of [
      "vue/dist/vue.runtime.esm-bundler.js",
      require.resolve("vue/dist/vue.runtime.esm-bundler.js"),
    ]) {
      const warnings: string[] = [];
      const runtimeEntries = new Set<string>();
      const logger = createLogger("silent");
      logger.warn = (message) => {
        warnings.push(message);
      };
      const result = await build({
        root,
        configFile: false,
        customLogger: logger,
        plugins: [
          vize({ configMode: false }),
          {
            name: "observe-vue-runtime-entry",
            moduleParsed(module) {
              if (module.id.endsWith("/vue.runtime.esm-bundler.js")) runtimeEntries.add(module.id);
            },
          },
        ],
        resolve: { alias: [{ find: "vue", replacement }] },
        build: {
          write: false,
          minify: false,
          rollupOptions: { input: path.join(root, "src/main.ts") },
        },
      });
      assert(!Array.isArray(result) && "output" in result);
      const chunks = result.output.filter((item) => item.type === "chunk");
      assert.equal(chunks.length, 1);
      assert.deepEqual(warnings, [], replacement);
      outputs.push(chunks[0].code);
      modules.push(...runtimeEntries);
    }
    assert.equal(modules.length, 2, "each build includes exactly one Vue runtime entry");
    assert.equal(
      outputs[0],
      outputs[1],
      "the original bare alias keeps the complete control bundle",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
