import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

type Case = {
  id: string;
  script: string;
  nativeKeys: string[];
  runtimeData?: Record<string, number>;
};
const pack = JSON.parse(
  readFileSync(
    new URL("../../davinci/vize_l2/tests/fixtures/vue_options_local_returns.json", import.meta.url),
    "utf8",
  ),
) as { schema: string; version: number; vueVersion: string; cases: Case[] };
const require = createRequire(new URL("../../npm/devtools/package.json", import.meta.url));
const vue = require("vue") as typeof import("vue");

test("original Options return scopes initialize the pinned real Vue instance", async () => {
  assert.equal(pack.schema, "vize.vue.options.return-scope");
  assert.equal(pack.version, 1);
  assert.equal(vue.version, pack.vueVersion);
  assert.equal(vue.version, "3.5.35");
  const renderer = vue.createRenderer<object, object>({
    patchProp() {},
    insert() {},
    remove() {},
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    setText() {},
    setElementText() {},
    parentNode: () => null,
    nextSibling: () => null,
  });
  let observed = 0;
  for (const entry of pack.cases) {
    if (entry.runtimeData === undefined) continue;
    // Import the unchanged authored ESM, including its actual strict lexical
    // scopes. Neither compiler's binding analysis supplies the runtime data.
    const module = (await import(
      `data:text/javascript;base64,${Buffer.from(entry.script).toString("base64")}`
    )) as { default: object };
    const options = module.default;
    const app = renderer.createApp({ ...options, render: () => vue.h("div") });
    const instance = app.mount({});
    try {
      assert.deepEqual({ ...instance.$data }, entry.runtimeData, entry.id);
      assert.deepEqual(Object.keys(instance.$data), Object.keys(entry.runtimeData), entry.id);
      for (const [name, value] of Object.entries(entry.runtimeData))
        assert.equal((instance as unknown as Record<string, unknown>)[name], value, entry.id);
      observed += 1;
    } finally {
      app.unmount();
    }
  }
  assert.equal(observed, 29);
});
