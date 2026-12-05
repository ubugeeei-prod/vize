import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(path.join(process.argv[2], "npm/devtools/package.json"));
const vueUrl = pathToFileURL(require.resolve("vue/dist/vue.runtime.esm-bundler.js")).href;
const vue = await import(vueUrl);
assert.equal(vue.version, "3.5.35");
const rows = [];
const tree = (node) => ({
  tag: node.tag,
  text: node.text,
  props: node.props,
  children: node.children.map(tree),
});
for (const initial of [null, ""]) {
  for (const value of ["", "kept"]) {
    for (const form of ["h", "block"]) {
      const calls = [];
      const make = (tag, text = null) => ({ tag, text, props: {}, children: [] });
      const hooks = {
        patchProp(node, name, _before, after) {
          node.props[name] = after;
        },
        insert(node, parent) {
          parent.children.push(node);
        },
        remove() {},
        createElement: (tag) => make(tag, initial),
        createText: (text) => make("#text", text),
        createComment: (text) => make("#comment", text),
        setText(node, text) {
          node.text = text;
        },
        setElementText(node, text) {
          calls.push({ kind: "setElementText", text });
          node.text = text;
          node.children = [];
        },
        parentNode: () => null,
        nextSibling: () => null,
      };
      // Element initialization alone changes. Other host models stay exact.
      assert.deepEqual(hooks.createText(""), make("#text", ""));
      assert.deepEqual(hooks.createComment(""), make("#comment", ""));
      const renderer = vue.createRenderer(hooks);
      const app = renderer.createApp({
        render() {
          if (form === "h") return vue.h("p", value);
          vue.openBlock();
          return vue.createElementBlock("p", null, value, 1);
        },
      });
      const host = make("root");
      app.mount(host);
      assert.equal(host.text, null);
      rows.push({ initial, value, form, tree: tree(host), calls });
      app.unmount();
    }
  }
}
const select = (initial, value, form) =>
  rows.find((row) => row.initial === initial && row.value === value && row.form === form);
assert.notDeepEqual(select(null, "", "h").tree, select(null, "", "block").tree);
assert.deepEqual(select(null, "", "h").calls, [{ kind: "setElementText", text: "" }]);
assert.deepEqual(select(null, "", "block").calls, []);
for (const value of ["", "kept"]) {
  assert.deepEqual(select("", value, "h").tree, select("", value, "block").tree);
}
assert.deepEqual(select(null, "kept", "h").tree, select("", "kept", "h").tree);
assert.deepEqual(select(null, "kept", "block").tree, select("", "kept", "block").tree);
process.stdout.write(
  JSON.stringify(
    {
      scope: "published Vue host primitive controls only; no Vize compiler/candidate loaded",
      vueVersion: vue.version,
      vueUrl,
      rows,
    },
    null,
    2,
  ) + "\n",
);
