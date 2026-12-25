import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const fixture = fileURLToPath(
  new URL("../_fixtures/differential/compiler/escaped-prop-string-keys/", import.meta.url),
);
const read = (name: string) => fs.readFileSync(path.join(fixture, name));
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const receipt = JSON.parse(read("capture.json").toString("utf8"));
assert.equal(hash(read("Layout.vue.txt")), receipt.inputSha256);
for (const name of ["module.expected.txt", "result.expected.json"])
  assert.equal(hash(read(name)), receipt.outputs[name]);
assert.equal(hash(read("baseline.observation.json")), receipt.baseline.observationSha256);
assert.deepEqual(JSON.parse(read("baseline.observation.json").toString("utf8")), {
  Err: {
    code: "SCRIPT_SETUP_ANALYSIS",
    loc: null,
    message:
      "<script setup> analysis refused: unsupported defineProps destructure `{ 'mes\\u0073age': local }`",
  },
});
const packet = JSON.parse(read("result.expected.json").toString("utf8"));
assert.equal(packet.code, read("module.expected.txt").toString("utf8"));

for (const oracle of [
  { manifest: new URL("../../cli/npm/vize/package.json", import.meta.url), version: "3.5.35" },
  { manifest: new URL("../package.json", import.meta.url), version: "3.6.0-beta.10" },
]) {
  test(`escaped prop strings retain Vue ${oracle.version} metadata and actual SSR output`, async (t) => {
    const require = createRequire(oracle.manifest);
    const vuePackage = require.resolve("vue/package.json");
    const vueRequire = createRequire(vuePackage);
    const serverPackage = vueRequire.resolve("@vue/server-renderer/package.json");
    assert.equal(JSON.parse(fs.readFileSync(vuePackage, "utf8")).version, oracle.version);
    assert.equal(JSON.parse(fs.readFileSync(serverPackage, "utf8")).version, oracle.version);
    assert.equal(createRequire(serverPackage).resolve("vue/package.json"), vuePackage);
    const compiler = vueRequire("@vue/compiler-sfc");
    assert.equal(compiler.version, oracle.version);
    for (const key of ["'mes\\u0073age'", "['mes\\u0073age']"]) {
      const source = read("Layout.vue.txt").toString("utf8").replace("'mes\\u0073age'", key);
      const parsed = compiler.parse(source, { filename: "Layout.vue" });
      assert.deepEqual(parsed.errors, []);
      const script = compiler.compileScript(parsed.descriptor, { id: "Layout.vue" });
      assert.deepEqual(script.bindings, {
        message: "props",
        local: "props-aliased",
        __propsAliases: { local: "message" },
      });
    }
    assert.deepEqual(packet.bindings, {
      bindings: { message: "props", local: "props-aliased" },
      isScriptSetup: true,
      propsAliases: { local: "message" },
    });
    const vue = vueRequire("vue");
    const server = vueRequire("@vue/server-renderer");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-escaped-props-runtime-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const modules = path.join(root, "node_modules");
    fs.mkdirSync(path.join(modules, "@vue"), { recursive: true });
    fs.symlinkSync(path.dirname(vuePackage), path.join(modules, "vue"), "dir");
    fs.symlinkSync(path.dirname(serverPackage), path.join(modules, "@vue/server-renderer"), "dir");
    const file = path.join(root, "component.mjs");
    fs.writeFileSync(file, packet.code);
    const component = (await import(pathToFileURL(file).href)).default;
    for (const [props, expected] of [
      [{ message: "雪🌸" }, "<p>雪🌸</p>"],
      [{}, "<p></p>"],
    ] as const) {
      const app = vue.createSSRApp(component, props);
      const warnings: string[] = [];
      app.config.warnHandler = (message: string) => warnings.push(message);
      assert.equal(await server.renderToString(app), expected);
      assert.deepEqual(warnings, []);
    }
  });
}
