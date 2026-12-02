/** Observe raw slots before component slot normalization and across mounted updates. */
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
interface Capture {
  id: string;
  source: string;
  reference: string;
  expected: unknown;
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
function marker(value: object, name: string) {
  const own = Object.getOwnPropertyDescriptor(value, name);
  return { own: own != null, value: own?.value ?? null };
}
function project(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(project);
  if (Vue.isVNode(value))
    return {
      type: value.type === Vue.Text ? "Text" : value.type,
      children: project(value.children),
    };
  if (value === null || typeof value !== "object") return { type: typeof value, value };
  throw Error("unexpected raw slot value");
}
async function trace(code: string) {
  const events: string[] = [];
  const observations: unknown[] = [];
  const warnings: string[] = [];
  const model = Vue.shallowReactive({ id: "first", slotText: "alpha" });
  const state = {
    get id() {
      events.push("prop-id");
      return model.id;
    },
    get slotText() {
      events.push("slot-text");
      return model.slotText;
    },
  };
  const externalDefault = () => {
    events.push("external-default-call");
    return [`external:${state.slotText}`];
  };
  Object.defineProperty(externalDefault, "_d", { value: false });
  const externalTail = () => {
    events.push("external-tail-call");
    return [`|tail:${state.slotText}`];
  };
  const externalSlots = {
    get default() {
      events.push("default-getter");
      return externalDefault;
    },
    get tail() {
      events.push("tail-getter");
      return externalTail;
    },
  };
  function getSlots() {
    events.push("slots-expression");
    return externalSlots;
  }
  const Local = Vue.defineComponent({
    props: ["id"],
    setup(props, { slots }) {
      return () =>
        Vue.h("li", { id: props.id }, [...(slots.default?.() ?? []), ...(slots.tail?.() ?? [])]);
    },
  });
  function receive(node: VNode): VNode {
    events.push("receive");
    const slots = node.children;
    assert.ok(slots != null && typeof slots === "object" && !Array.isArray(slots));
    assert.ok("default" in slots && typeof slots.default === "function");
    const fn = slots.default;
    const before = {
      keys: Object.keys(slots),
      marker: marker(slots, "_"),
      owner: "_ctx" in slots && slots._ctx != null,
      functionKeys: Object.getOwnPropertyNames(fn),
      name: fn.name,
      length: fn.length,
      n: marker(fn, "_n"),
      c: marker(fn, "_c"),
      d: marker(fn, "_d"),
      objectIdentity: slots === externalSlots,
      functionIdentity: fn === externalDefault,
    };
    events.push("invoke-one");
    const first: unknown = fn();
    events.push("invoke-two");
    const second: unknown = fn();
    observations.push({
      ...before,
      first: project(first),
      second: project(second),
      freshArray: first !== second,
      freshFirstNode:
        Array.isArray(first) && Array.isArray(second) && Vue.isVNode(first[0])
          ? first[0] !== second[0]
          : null,
      after: { n: marker(fn, "_n"), c: marker(fn, "_c"), d: marker(fn, "_d") },
    });
    return node;
  }
  const evaluate = new Script(
    `(function(Vue, state, receive, LocalComponent, getSlots) {\n${code}\n})`,
  ).runInThisContext() as (
    vue: typeof Vue,
    model: typeof state,
    callback: typeof receive,
    component: typeof Local,
    slotsFactory: typeof getSlots,
  ) => () => VNode;
  const render = evaluate(Vue, state, receive, Local, getSlots);
  const app = Vue.createApp({ setup: () => () => render() });
  app.config.warnHandler = (message) => {
    warnings.push(message);
  };
  const host = window.document.createElement("div");
  window.document.body.append(host);
  app.mount(host as unknown as Parameters<typeof app.mount>[0]);
  const rows: unknown[] = [];
  function snapshot(phase: string) {
    rows.push({
      phase,
      html: host.innerHTML,
      events: events.slice(),
      observations: observations.slice(),
      warnings: warnings.slice(),
    });
  }
  await Vue.nextTick();
  snapshot("initial");
  for (const [phase, values] of [
    ["id-only", { id: "second" }],
    ["slot-only", { slotText: "beta" }],
  ] as const) {
    Object.assign(model, values);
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
const fixture = new URL(
  "../../_fixtures/differential/jsx/render-expression-raw-slots-reference-20261203.json",
  import.meta.url,
);
const frozen = JSON.parse(fs.readFileSync(fixture, "utf8")) as { cases: Capture[] };
const captures: Capture[] = [];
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
  const capture = {
    id: input.id,
    source: input.source,
    reference,
    expected: await trace(`${linked}\nreturn render;`),
  };
  const original = frozen.cases.find((entry) => entry.id === input.id);
  assert.ok(original, input.id);
  assert.deepEqual(capture, original, `${input.id}: immutable raw-slot reference`);
  captures.push(capture);
  if (!input.referenceOnly) {
    assert.equal(typeof input.code, "string");
    assert.equal(typeof input.preamble, "string");
    const actual = await trace(
      `const Local = LocalComponent;\n${input.preamble}\n${input.code}\nreturn () => render({}, []);`,
    );
    process.stdout.write(JSON.stringify({ ...capture, candidate: input.code, actual }) + "\n");
    assert.deepEqual(
      actual,
      capture.expected,
      `${input.id}: raw slot markers, closure calls and mounted updates`,
    );
  }
}
if (inputs.some((input) => input.referenceOnly))
  process.stdout.write(JSON.stringify(captures) + "\n");
