import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

type Case = {
  id: string;
  script: string;
  runtimeOwnKeys: string[];
  runtimeProtoKind: string;
  runtimeProtoValue: number | null;
};
const pack = JSON.parse(
  readFileSync(
    new URL(
      "../../davinci/vize_l2/tests/fixtures/vue_options_prototype_returns.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { schema: string; version: number; vueVersion: string; cases: Case[] };
const require = createRequire(new URL("../../npm/devtools/package.json", import.meta.url));
const vue = require("vue") as typeof import("vue");

test("unchanged ESM distinguishes local prototype setters from every own-property form in real Vue", async () => {
  assert.equal(pack.schema, "vize.vue.options.prototype-return");
  assert.equal(pack.version, 1);
  assert.equal(vue.version, pack.vueVersion);
  assert.equal(vue.version, "3.5.35");
  assert.equal(pack.cases.length, 7);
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
  for (const entry of pack.cases) {
    const module = (await import(
      `data:text/javascript;base64,${Buffer.from(entry.script).toString("base64")}`
    )) as { default: object };
    const app = renderer.createApp({ ...module.default, render: () => vue.h("div") });
    const instance = app.mount({}) as unknown as Record<string, unknown> & {
      $data: Record<string, unknown>;
    };
    try {
      const data = instance.$data;
      assert.deepEqual(Object.keys(data), entry.runtimeOwnKeys, entry.id);
      assert.equal(data.localOnly, 2, entry.id);
      assert.equal(instance.localOnly, 2, entry.id);
      assert.equal(instance.moduleOnly, undefined, entry.id);
      assert.deepEqual(
        Object.getOwnPropertyDescriptor(vue.toRaw(data), "localOnly"),
        { value: 2, writable: true, enumerable: true, configurable: true },
        entry.id,
      );
      const descriptor = Object.getOwnPropertyDescriptor(vue.toRaw(data), "__proto__");
      if (entry.runtimeProtoKind.endsWith("prototype")) {
        assert.equal(descriptor, undefined, entry.id);
        assert.equal(instance.__proto__, undefined, entry.id);
        if (entry.runtimeProtoKind === "prototype") {
          assert.deepEqual(
            Object.keys(Object.getPrototypeOf(vue.toRaw(data))),
            ["inherited"],
            entry.id,
          );
          assert.equal((data.__proto__ as { inherited: number }).inherited, 1, entry.id);
        } else assert.equal(Object.getPrototypeOf(vue.toRaw(data)), Object.prototype, entry.id);
      } else {
        assert.ok(descriptor, entry.id);
        assert.equal(descriptor.enumerable, true, entry.id);
        assert.equal(descriptor.configurable, true, entry.id);
        assert.equal(instance.__proto__, data.__proto__, entry.id);
        if (entry.runtimeProtoKind === "setter") {
          assert.equal(typeof descriptor.set, "function", entry.id);
          assert.equal(typeof descriptor.get, "undefined", entry.id);
          assert.equal(instance.__proto__, undefined, entry.id);
          instance.__proto__ = 7;
          assert.equal(data.localOnly, 7, entry.id);
          assert.equal(instance.localOnly, 7, entry.id);
        } else if (entry.runtimeProtoKind === "method") {
          assert.equal(descriptor.writable, true, entry.id);
          assert.equal(typeof instance.__proto__, "function", entry.id);
          assert.equal((instance.__proto__ as () => number)(), entry.runtimeProtoValue, entry.id);
        } else {
          if (entry.runtimeProtoKind === "getter") {
            assert.equal(typeof descriptor.get, "function", entry.id);
            assert.equal(typeof descriptor.set, "undefined", entry.id);
          } else assert.equal(descriptor.writable, true, entry.id);
          assert.equal(instance.__proto__, entry.runtimeProtoValue, entry.id);
        }
      }
      assert.deepEqual(Object.keys(data), entry.runtimeOwnKeys, entry.id);
    } finally {
      app.unmount();
    }
  }
});
