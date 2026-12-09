import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { toolingProgram } from "./support/program-path.ts";

const runtime = new URL(
  "../../crates/vize_carton/src/config/loader/module-runtime.mjs",
  import.meta.url,
).href;

for (const engine of ["vite", "vite-plus"]) {
  void test(`#14646 nearest ${engine} remains authoritative when NODE_PATH also names its node_modules`, () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-node-path-")));
    try {
      const parent = join(root, "parent");
      const child = join(parent, "child");
      const modules = join(child, "node_modules");
      const store = join(root, "store", engine);
      const outer = join(parent, "node_modules", engine);
      for (const directory of [modules, store, outer]) mkdirSync(directory, { recursive: true });
      const manifest = JSON.stringify({ name: engine, type: "module", exports: "./index.mjs" });
      for (const directory of [store, outer])
        writeFileSync(join(directory, "package.json"), manifest);
      writeFileSync(
        join(store, "index.mjs"),
        `
import { pathToFileURL } from 'node:url';
export async function loadConfigFromFile(_env, adapter) {
  const { default: config } = await import(pathToFileURL(adapter).href);
  return { config, dependencies: [] };
}`,
      );
      writeFileSync(join(outer, "index.mjs"), "throw new Error('enclosing engine executed');");
      symlinkSync(store, join(modules, engine), "junction");
      writeFileSync(join(child, "package.json"), '{"type":"module"}');
      const config = join(child, "vite.config.mjs");
      const source = "export default {vue:{formatter:{printWidth:97}}};";
      writeFileSync(config, source);
      // Native spelling is the failing Windows case; slash spelling and no
      // NODE_PATH are controls. Each subprocess gets a fresh module.globalPaths.
      for (const nodePath of ["", modules, modules.split(sep).join("/")]) {
        const result = execFileSync(
          process.execPath,
          [toolingProgram("runtime/read-selected-vite-config.js"), runtime, config],
          {
            cwd: child,
            env: { ...process.env, NODE_PATH: nodePath },
            encoding: "utf8",
            timeout: 10_000,
          },
        );
        assert.deepEqual(JSON.parse(result), { vue: { formatter: { printWidth: 97 } } });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
