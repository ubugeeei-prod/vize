import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import type {
  ComponentOptions,
  ComponentPublicInstance,
  VueRuntime,
} from "../../../../../inspector/devtools/tests/options-binding-runtime-types.ts";

type Context = "root" | "child";
interface HostNode {
  tag: string;
  text: string | null;
  props: Record<string, unknown>;
  children: HostNode[];
}
interface HostTree {
  tag: string;
  text: string | null;
  props: Record<string, unknown>;
  children: HostTree[];
}
interface FixtureCase {
  id: string;
  source: string;
  member?: string;
  vueTree: HostTree;
  childVueTree?: HostTree;
}
interface FixturePack {
  vueVersion: string;
  cases: FixtureCase[];
}
interface PublicPacket {
  id: string;
  result: { code: string };
}
interface PacketPack {
  rows: PublicPacket[];
}
type Scalar = string | number | boolean | bigint | symbol;
type ScalarSnapshot = [kind: "string" | "number" | "boolean" | "bigint" | "symbol", value: Scalar];
type Snapshot =
  | ["null"]
  | ["undefined"]
  | ["function", string]
  | ["array" | "object", [string, Snapshot][]]
  | ScalarSnapshot;
type ObservedInstance = ComponentPublicInstance & Readonly<Record<string, unknown>>;
interface FixtureModule {
  default: ComponentOptions;
}
interface Observation {
  tree: HostTree;
  data: Snapshot;
  props: Snapshot;
  proxyValue: Snapshot;
  warnings: string[];
}
interface Comparison {
  id: string;
  context: Context;
  original: Observation;
  compiled: Observation;
}

const [packetsPath, repository] = process.argv.slice(2);
assert.ok(packetsPath && repository, "runtime.ts <exact public packets> <source repository>");
const spec: FixturePack = JSON.parse(
  fs.readFileSync(new URL("./cases.json", import.meta.url), "utf8"),
);
const packets: PacketPack = JSON.parse(fs.readFileSync(packetsPath, "utf8"));
const require = createRequire(path.join(repository, "inspector/devtools/package.json"));
const vueUrl = pathToFileURL(require.resolve("vue/dist/vue.runtime.esm-bundler.js")).href;
const vue: VueRuntime = await import(vueUrl);
assert.equal(vue.version, spec.vueVersion);
const make = (tag: string, text: string | null = null): HostNode => ({
  tag,
  text,
  props: {},
  children: [],
});
const renderer = vue.createRenderer<HostNode, HostNode>({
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
const tree = (node: HostNode): HostTree => ({
  tag: node.tag,
  text: node.text,
  props: node.props,
  children: node.children.map(tree),
});
// Separate module imports have distinct function identities. Preserve complete
// enumerable observations, including undefined and exact function source.
function snapshot(value: unknown): Snapshot {
  if (value === null) return ["null"];
  if (typeof value === "function") return ["function", Function.prototype.toString.call(value)];
  if (typeof value === "undefined") return ["undefined"];
  if (typeof value === "object")
    return [
      Array.isArray(value) ? "array" : "object",
      Object.entries(value).map(([key, entry]: [string, unknown]): [string, Snapshot] => [
        key,
        snapshot(entry),
      ]),
    ];
  return [typeof value, value] as ScalarSnapshot;
}
async function mount(
  code: string,
  independent: boolean,
  member: string,
  context: Context,
): Promise<Observation> {
  const options = (
    (await import(
      "data:text/javascript;base64," + Buffer.from(code).toString("base64")
    )) as FixtureModule
  ).default;
  const rendered: ComponentOptions = independent
    ? Object.create(Object.getPrototypeOf(options), {
        ...Object.getOwnPropertyDescriptors(options),
        render: {
          value(this: ObservedInstance) {
            return vue.h("p", vue.toDisplayString(this[member]));
          },
          writable: true,
          enumerable: true,
          configurable: true,
        },
      })
    : options;
  let childProxy: ObservedInstance | null = null;
  const root: ComponentOptions =
    context === "root"
      ? rendered
      : {
          render() {
            return vue.h(rendered, {
              ref: (proxy) => {
                childProxy = proxy as ObservedInstance | null;
              },
            });
          },
        };
  const warnings: string[] = [];
  const app = renderer.createApp(root);
  app.config.warnHandler = (message) => warnings.push(message);
  const host = make("root");
  const rootProxy = app.mount(host) as ObservedInstance;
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
const results: Comparison[] = [];
assert.equal(packets.rows.length, spec.cases.length);
assert.equal(new Set(packets.rows.map((row) => row.id)).size, spec.cases.length);
for (const entry of spec.cases) {
  const source = entry.source.split("<script>")[1]!.split("</script>")[0]!;
  const packet = packets.rows.find((row) => row.id === entry.id);
  assert.ok(packet);
  const linked = packet.result.code.replace('from "vue"', "from " + JSON.stringify(vueUrl));
  assert.notEqual(linked, packet.result.code);
  for (const context of ["root", "child"] as const) {
    const original = await mount(source, true, entry.member ?? "value", context);
    const compiled = await mount(linked, false, entry.member ?? "value", context);
    const expected = context === "child" ? (entry.childVueTree ?? entry.vueTree) : entry.vueTree;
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
process.stdout.write(JSON.stringify({ vueVersion: vue.version, vueUrl, results }, null, 2) + "\n");
