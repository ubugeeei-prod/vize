import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const fixture = fileURLToPath(
  new URL("../_fixtures/differential/compiler/escaped-script-binding-identities/", import.meta.url),
);
const read = (name: string) => fs.readFileSync(path.join(fixture, name));
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const receipt = JSON.parse(read("capture.json").toString("utf8"));
const beforeBytes = read("baseline.observation.json");
const afterBytes = read("result.expected.json");
assert.equal(hash(beforeBytes), receipt.baseline.observationSha256);
assert.equal(hash(afterBytes), receipt.outputs["result.expected.json"]);
assert.equal(hash(read("module.expected.txt")), receipt.outputs["module.expected.txt"]);
const before = JSON.parse(beforeBytes.toString("utf8"));
const after = JSON.parse(afterBytes.toString("utf8"));
assert.equal(after.code, read("module.expected.txt").toString("utf8"));

for (const oracle of [
  { manifest: new URL("../../cli/npm/vize/package.json", import.meta.url), version: "3.5.35" },
  { manifest: new URL("../package.json", import.meta.url), version: "3.6.0-beta.10" },
]) {
  test(`original escaped-binding modules render through Vue ${oracle.version}`, async (t) => {
    const require = createRequire(oracle.manifest);
    const vuePackage = require.resolve("vue/package.json");
    const vueRequire = createRequire(vuePackage);
    const serverPackage = vueRequire.resolve("@vue/server-renderer/package.json");
    assert.equal(JSON.parse(fs.readFileSync(vuePackage, "utf8")).version, oracle.version);
    assert.equal(JSON.parse(fs.readFileSync(serverPackage, "utf8")).version, oracle.version);
    assert.equal(createRequire(serverPackage).resolve("vue/package.json"), vuePackage);
    const vue = vueRequire("vue");
    const server = vueRequire("@vue/server-renderer");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-binding-runtime-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const modules = path.join(root, "node_modules");
    fs.mkdirSync(path.join(modules, "@vue"), { recursive: true });
    fs.symlinkSync(path.dirname(vuePackage), path.join(modules, "vue"), "dir");
    fs.symlinkSync(path.dirname(serverPackage), path.join(modules, "@vue/server-renderer"), "dir");
    const observations = [];
    for (const [name, packet] of [
      ["before", before],
      ["after", after],
    ] as const) {
      const module = path.join(root, `${name}.mjs`);
      fs.writeFileSync(module, packet.code);
      assert.equal(fs.readFileSync(module, "utf8"), packet.code);
      const component = (await import(pathToFileURL(module).href)).default;
      const app = vue.createSSRApp(component);
      const warnings: string[] = [];
      app.config.warnHandler = (message: string) => warnings.push(message);
      observations.push({ name, html: await server.renderToString(app), warnings });
    }
    assert.deepEqual(observations, [
      {
        name: "before",
        html: "<p></p>",
        warnings: ['Property "count" was accessed during render but is not defined on instance.'],
      },
      { name: "after", html: "<p>雪🌸</p>", warnings: [] },
    ]);
  });
}
