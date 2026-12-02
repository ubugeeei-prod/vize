/** Raw ref metadata and mounted updates of VNodes returned through arbitrary JS. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { Script } from "node:vm";
import type { VNode } from "vue";
import { Vue, window } from "../jsx-vapor-oracle/runtime.ts";
const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
assert.equal(Vue.version, "3.6.0-rc.10");
assert.equal(require("@babel/core/package.json").version, "7.29.0");
assert.equal(require("@vue/babel-plugin-jsx/package.json").version, "2.0.1");
interface Input {
  id: string;
  source: string;
  preamble?: string;
  code?: string;
  referenceOnly?: boolean;
}
interface BabelFactory {
  objectProperty(imported: unknown, local: unknown): unknown;
  variableDeclaration(kind: string, declarations: unknown[]): unknown;
  variableDeclarator(pattern: unknown, value: unknown): unknown;
  objectPattern(properties: unknown[]): unknown;
  identifier(name: string): unknown;
}
const linker = ({ types: t }: { types: BabelFactory }) => ({
  visitor: {
    ImportDeclaration(path: {
      node: { source: { value: string }; specifiers: { imported: unknown; local: unknown }[] };
      replaceWith(node: unknown): void;
    }) {
      assert.equal(path.node.source.value, "vue");
      path.replaceWith(
        t.variableDeclaration("const", [
          t.variableDeclarator(
            t.objectPattern(
              path.node.specifiers.map((specifier) =>
                t.objectProperty(specifier.imported, specifier.local),
              ),
            ),
            t.identifier("Vue"),
          ),
        ]),
      );
    },
  },
});
function refShape(value: unknown): unknown {
  if (Array.isArray(value)) return { kind: "array", items: value.map(refShape) };
  if (value instanceof window.HTMLElement) return { kind: "element", tag: value.localName };
  return { kind: value === null ? "null" : typeof value };
}
function normalizedRef(value: VNode["ref"]): unknown {
  if (value == null) return null;
  if (Array.isArray(value)) return value.map(normalizedRef);
  return { owner: value.i != null, kind: typeof value.r, f: value.f, key: value.k ?? null };
}
async function trace(code: string, mutate: boolean) {
  const callbacks: unknown[] = [];
  const nodes: unknown[] = [];
  const warnings: string[] = [];
  const state = Vue.shallowReactive({
    id: "first",
    className: "one",
    slotText: "alpha",
    bind: (value: unknown) => {
      callbacks.push(refShape(value));
    },
  });
  const Local = Vue.defineComponent({
    props: ["id"],
    setup(props, { attrs, slots }) {
      return () => Vue.h("li", { ...attrs, id: props.id }, slots.default?.() ?? []);
    },
  });
  function receive(node: VNode): VNode {
    if (mutate) {
      assert.ok(node.props);
      node.props.class = state.className;
    }
    assert.ok("dynamicProps" in node);
    nodes.push({
      ref: normalizedRef(node.ref),
      hasRefFor: node.props != null && Object.hasOwn(node.props, "ref_for"),
      refFor: node.props?.ref_for ?? null,
      patchFlag: node.patchFlag,
      dynamicProps: node.dynamicProps,
    });
    return node;
  }
  const evaluate = new Script(
    `(function(Vue, state, receive, LocalComponent) {\n${code}\n})`,
  ).runInThisContext() as (
    vue: typeof Vue,
    model: typeof state,
    callback: typeof receive,
    component: typeof Local,
  ) => () => VNode;
  const render = evaluate(Vue, state, receive, Local);
  const app = Vue.createApp({ setup: () => () => render() });
  app.config.warnHandler = (message) => {
    warnings.push(message);
  };
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const vm = app.mount(host as unknown as Parameters<typeof app.mount>[0]);
  const rows: unknown[] = [];
  function snapshot(phase: string) {
    rows.push({
      phase,
      html: host.innerHTML,
      picked: refShape(vm.$refs.picked),
      callbacks: callbacks.slice(),
      nodes: nodes.slice(),
      warnings: warnings.slice(),
    });
  }
  await Vue.nextTick();
  snapshot("initial");
  for (const [phase, values] of [
    ["id-and-class", { id: "next", className: "two" }],
    ["class-only", { className: "three" }],
    ["id-only", { id: "last" }],
    ["slot-only", { slotText: "beta" }],
  ] as const) {
    Object.assign(state, values);
    await Vue.nextTick();
    snapshot(phase);
  }
  app.unmount();
  await Vue.nextTick();
  snapshot("unmount");
  host.remove();
  return rows;
}
const inputs = JSON.parse(fs.readFileSync(0, "utf8")) as Input[];
const frozen = JSON.parse(
  fs.readFileSync(
    new URL(
      "../../_fixtures/differential/jsx/render-expression-vnode-metadata-reference-20261203.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { cases: { id: string; source: string; reference: string; expected: unknown }[] };
const captures = [];
for (const input of inputs) {
  const reference = transformSync(
    `const Local = LocalComponent;\nconst render = () => ${input.source};`,
    {
      configFile: false,
      babelrc: false,
      plugins: [[jsx.default ?? jsx, { optimize: false }]],
    },
  ).code as string;
  const linked = transformSync(reference, {
    configFile: false,
    babelrc: false,
    plugins: [linker],
  }).code;
  const expected = await trace(`${linked}\nreturn render;`, input.id.startsWith("mutable-"));
  const capture = { id: input.id, source: input.source, reference, expected };
  const original = frozen.cases.find((entry) => entry.id === input.id);
  assert.ok(original, input.id);
  assert.deepEqual(capture, original, `${input.id}: immutable independent reference capture`);
  captures.push(capture);
  if (!input.referenceOnly) {
    assert.equal(typeof input.preamble, "string");
    assert.equal(typeof input.code, "string");
    const actual = await trace(
      `const Local = LocalComponent;\n${input.preamble}\n${input.code}\nreturn () => render({}, []);`,
      input.id.startsWith("mutable-"),
    );
    process.stdout.write(JSON.stringify({ ...capture, candidate: input.code, actual }) + "\n");
    assert.deepEqual(actual, expected, `${input.id}: pinned ref metadata and full mounted updates`);
  }
}
if (inputs.some((input) => input.referenceOnly)) {
  process.stdout.write(JSON.stringify(captures) + "\n");
}
