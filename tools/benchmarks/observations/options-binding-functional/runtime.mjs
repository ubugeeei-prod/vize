import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const [packetsPath, repository] = process.argv.slice(2);
assert.ok(packetsPath && repository, "runtime.mjs <exact public packets> <source repository>");
const spec = JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const packets = JSON.parse(fs.readFileSync(packetsPath, "utf8"));
// This observer writes the complete pair before either assertion can fail.
const capturePath = process.env.VIZE_OPTIONS_BINDING_PAIR_CAPTURE;
assert.ok(capturePath, "an isolated pair capture path is required");
const captureFd = fs.openSync(capturePath, "wx", 0o600);
const capture = (row) => {
  fs.writeFileSync(captureFd, JSON.stringify(row) + "\n");
  fs.fsyncSync(captureFd);
};
capture({ type: "started", expectedPairs: spec.cases.length * 2 });
const require = createRequire(path.join(repository, "npm/devtools/package.json"));
const vueUrl = pathToFileURL(require.resolve("vue/dist/vue.runtime.esm-bundler.js")).href;
const vue = await import(vueUrl);
assert.equal(vue.version, spec.vueVersion);
const make = (tag, text = null) => ({ tag, text, props: {}, children: [] });
const renderer = vue.createRenderer({
  patchProp(node, name, _before, after) {
    node.props[name] = after;
  },
  insert(node, parent) {
    parent.children.push(node);
  },
  remove() {},
  createElement: (tag) => make(tag, ""),
  createText: (text) => make("#text", text),
  createComment: (text) => make("#comment", text),
  setText(node, text) {
    node.text = text;
  },
  setElementText(node, text) {
    node.text = text;
    node.children = [];
  },
  parentNode: () => null,
  nextSibling: () => null,
});
const tree = (node) => ({
  tag: node.tag,
  text: node.text,
  props: node.props,
  children: node.children.map(tree),
});
// Separate module imports have distinct function identities. Preserve complete
// enumerable observations, including undefined and exact function source.
function snapshot(value) {
  if (value === null) return ["null"];
  if (typeof value === "function") return ["function", Function.prototype.toString.call(value)];
  if (typeof value === "undefined") return ["undefined"];
  if (typeof value === "object")
    return [
      Array.isArray(value) ? "array" : "object",
      Object.entries(value).map(([key, entry]) => [key, snapshot(entry)]),
    ];
  return [typeof value, value];
}
async function mount(code, independent, member, context) {
  const options = (
    await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"))
  ).default;
  const rendered = independent
    ? Object.create(Object.getPrototypeOf(options), {
        ...Object.getOwnPropertyDescriptors(options),
        render: {
          value() {
            return vue.h("p", vue.toDisplayString(this[member]));
          },
          writable: true,
          enumerable: true,
          configurable: true,
        },
      })
    : options;
  let childProxy = null;
  const root =
    context === "root"
      ? rendered
      : {
          render() {
            return vue.h(rendered, {
              ref: (proxy) => {
                childProxy = proxy;
              },
            });
          },
        };
  const warnings = [];
  const app = renderer.createApp(root);
  app.config.warnHandler = (message) => warnings.push(message);
  const host = make("root");
  const rootProxy = app.mount(host);
  const instance = context === "root" ? rootProxy : childProxy;
  assert.ok(instance);
  const result = {
    tree: tree(host),
    data: snapshot({ ...instance.$data }),
    props: snapshot({ ...instance.$props }),
    proxyValue: snapshot(instance[member]),
    warnings,
  };
  app.unmount();
  return result;
}
const results = [];
assert.equal(packets.rows.length, spec.cases.length);
assert.equal(new Set(packets.rows.map((row) => row.id)).size, spec.cases.length);
for (const entry of spec.cases) {
  const source = entry.source.split("<script>")[1].split("</script>")[0];
  const packet = packets.rows.find((row) => row.id === entry.id);
  assert.ok(packet);
  const linked = packet.result.code.replace('from "vue"', "from " + JSON.stringify(vueUrl));
  assert.notEqual(linked, packet.result.code);
  for (const context of ["root", "child"]) {
    const original = await mount(source, true, entry.member ?? "value", context);
    const compiled = await mount(linked, false, entry.member ?? "value", context);
    const expected = context === "child" ? (entry.childVueTree ?? entry.vueTree) : entry.vueTree;
    capture({ type: "pair", id: entry.id, context, expected, original, compiled });
    assert.deepEqual(
      original.tree,
      expected,
      entry.id + ": independent authored-module authority changed",
    );
    assert.deepEqual(
      compiled,
      original,
      entry.id + ": complete host tree/enumerable instance/warnings changed",
    );
    results.push({ id: entry.id, context, original, compiled });
  }
}
capture({ type: "complete", pairs: results.length });
fs.closeSync(captureFd);
process.stdout.write(JSON.stringify({ vueVersion: vue.version, vueUrl, results }, null, 2) + "\n");
