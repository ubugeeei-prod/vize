import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { build, type Plugin, type Rollup } from "vite";
import { vize } from "./index.ts";

void test("foreign virtual Vue TypeScript modules keep their provider's exports", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-foreign-vue-ts-")));
  const ids = [".ts", ".tsx"].flatMap((extension) =>
    ["", "?import", "?vue", "?vize", "?macro=true", "?nuxt_component"].map(
      (query) => `virtual:demo.vue${extension}${query}`,
    ),
  );
  const loaded: string[] = [];
  const provider: Plugin = {
    name: "foreign-virtual-demo",
    resolveId(id) {
      if (ids.includes(id)) return id;
    },
    load(id) {
      if (!ids.includes(id)) return;
      loaded.push(id);
      return "export const value = 42;";
    },
  };
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  fs.writeFileSync(
    path.join(root, "main.ts"),
    [
      ...ids.map((id, index) => `import { value as v${index} } from ${JSON.stringify(id)};`),
      `export const values = [${ids.map((_, index) => `v${index}`).join(",")}];`,
    ].join("\n"),
  );
  try {
    const result = (await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [...vize({ configMode: false }), provider],
      build: {
        write: false,
        minify: false,
        rollupOptions: { input: path.join(root, "main.ts"), preserveEntrySignatures: "strict" },
      },
    })) as Rollup.RollupOutput;
    const entry = result.output.find((output) => output.type === "chunk" && output.isEntry);
    assert(entry?.type === "chunk");
    const module = await import(
      `data:text/javascript;base64,${Buffer.from(entry.code).toString("base64")}`
    );
    assert.deepEqual(
      module.values,
      ids.map(() => 42),
    );
    assert.deepEqual(loaded.sort(), [...ids].sort());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
