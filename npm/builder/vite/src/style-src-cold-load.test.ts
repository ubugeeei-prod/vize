import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { createServer } from "vite";
import { vize } from "./index.ts";

const require = createRequire(import.meta.url);
const SCOPE = "data-v-cold";

function project(t: TestContext, src = "bar/baz.css", scoped = false) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-cold-src-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file: string, text: string) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  write("package.json", '{"private":true,"type":"module"}');
  write("bar/package.json", '{"name":"bar","version":"1.0.0","exports":{"./baz.css":"./baz.css"}}');
  write("bar/baz.css", ".baz { color: red; }");
  write(
    "Foo.vue",
    '<template><div class="baz">Foo</div></template>\n' +
      '<i18n>{"locale":"en"}</i18n>\n' +
      `<style ${scoped ? "scoped " : ""}src="${src}"></style>\n`,
  );
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.symlinkSync(path.join(root, "bar"), path.join(root, "node_modules/bar"), "junction");
  fs.symlinkSync(
    path.dirname(require.resolve("vue/package.json")),
    path.join(root, "node_modules/vue"),
    "junction",
  );
  const file = path.join(root, "Foo.vue");
  const style = `${path.join(root, "bar/baz.css")}?vue&type=style&index=0&lang=css&vize-file=${encodeURIComponent(file)}${scoped ? `&scoped=${SCOPE}` : ""}`;
  return { root, write, file, style };
}

async function load(root: string, id: string, ssr: boolean) {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [vize({ configMode: false, scanPatterns: [] })],
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    const environment = ssr ? server.environments.ssr : server.environments.client;
    return await environment.pluginContainer.load(id);
  } finally {
    await server.close();
  }
}

for (const ssr of [false, true]) {
  for (const scoped of [false, true]) {
    void test(`#14547 cold style-only load resolves a package src (ssr=${ssr}, scoped=${scoped})`, async (t) => {
      const { root, write, style } = project(t, "bar/baz.css", scoped);
      const selector = scoped ? `.baz[${SCOPE}]` : ".baz";
      const css = (color: string) =>
        scoped ? `${selector}{color: ${color};}` : `${selector} { color: ${color}; }`;
      // The host retains the SFC module, but each run starts with an empty
      // plugin cache and loads only its CSS request, as in Vitest's warm run.
      assert.deepEqual(await load(root, style, ssr), {
        code: css("red"),
        map: null,
      });
      write("bar/baz.css", ".baz { color: blue; }");
      assert.deepEqual(await load(root, style, ssr), {
        code: css("blue"),
        map: null,
      });
    });
  }

  void test(`#14547 relative style src remains a cold-load control (ssr=${ssr})`, async (t) => {
    const { root, style } = project(t, "./bar/baz.css");
    assert.deepEqual(await load(root, style, ssr), {
      code: ".baz { color: red; }",
      map: null,
    });
  });

  void test(`#14547 cold custom-block load prepares its owner's package style src (ssr=${ssr})`, async (t) => {
    const { root, file } = project(t);
    assert.deepEqual(await load(root, `${file}?vue&type=i18n&index=0`, ssr), {
      code: '{"locale":"en"}',
      map: null,
    });
  });

  void test(`#14547 a missing package style src still rejects (ssr=${ssr})`, async (t) => {
    const { root, file, style } = project(t, "missing-14547/baz.css");
    await assert.rejects(load(root, style, ssr), {
      message:
        '[vize] <style src="missing-14547/baz.css"> not found: the bundler resolved no file for this module request from ' +
        file,
    });
  });
}
