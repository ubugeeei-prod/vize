/** Original Babel output and actual pinned Vue runtimes; never invokes Vize. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Script } from "node:vm";
import { Vue, window } from "../jsx-vapor-oracle/runtime.ts";
const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
const versions = {
  babel: require("@babel/core/package.json").version as string,
  jsx: require("@vue/babel-plugin-jsx/package.json").version as string,
  vue: Vue.version,
};
assert.deepEqual(versions, { babel: "7.29.0", jsx: "2.0.1", vue: "3.6.0-rc.10" });
const props = 'id={read("id")}';
export const resolvedAssetInputs = [
  {
    id: "registered-asset-slots",
    source: `const render = () => report(<Widget ${props}>{read("slot")}</Widget>);`,
  },
  {
    id: "unregistered-asset-slots",
    source: `const render = () => report(<MissingWidget ${props}>{read("slot")}</MissingWidget>);`,
  },
  {
    id: "unbound-keepalive-is-an-asset-with-array-children",
    source: `const render = () => report(<KeepAlive ${props}>{read("slot")}</KeepAlive>);`,
  },
  {
    id: "unbound-fragment-is-a-runtime-value",
    source: `const render = () => report(<Fragment ${props}>{read("slot")}</Fragment>);`,
  },
  {
    id: "asset-resolution-stays-in-each-callback-invocation",
    source: `const run = callback => { events.push("run:before"); const first = callback(); events.push("run:between"); callback(); events.push("run:after"); return first; }; const render = () => report(run(() => <Widget ${props}>{read("slot")}</Widget>));`,
  },
  {
    id: "callback-bindings-do-not-capture-runtime-imports",
    source: `const render = (_resolveComponent, _createVNode, _Fragment, _isVNode) => report(<Widget ${props}>{read("slot")}</Widget>);`,
  },
  {
    id: "escaped-bindings-retain-values-and-cannot-capture-imports",
    source: `const \\u005fresolveComponent = 11, \\u005fcreateVNode = 12, \\u005fFragment = 13, \\u005fisVNode = 14; const render = () => { events.push("authored:" + _resolveComponent + ":" + _createVNode + ":" + _Fragment + ":" + _isVNode); return report(<Widget ${props}>{"_resolveComponent _createVNode _Fragment _isVNode"}</Widget>); };`,
  },
  {
    id: "fragment-imports-cannot-capture-unresolved-typeof-references",
    source: `const render = () => { events.push("free:" + typeof _resolveComponent + ":" + typeof _createVNode + ":" + typeof _Fragment + ":" + typeof _isVNode); return report(<Fragment ${props}>{read("slot")}</Fragment>); };`,
  },
] as const;

interface BabelTypes {
  variableDeclaration(kind: string, nodes: unknown[]): unknown;
  variableDeclarator(pattern: unknown, expression: unknown): unknown;
  objectPattern(properties: unknown[]): unknown;
  objectProperty(key: unknown, value: unknown): unknown;
  identifier(name: string): unknown;
}
const linker = ({ types: t }: { types: BabelTypes }) => ({
  visitor: {
    ImportDeclaration(path: {
      node: { source: { value: string }; specifiers: { imported: unknown; local: unknown }[] };
      replaceWith(value: unknown): void;
    }) {
      assert.equal(path.node.source.value, "vue");
      path.replaceWith(
        t.variableDeclaration("const", [
          t.variableDeclarator(
            t.objectPattern(path.node.specifiers.map((s) => t.objectProperty(s.imported, s.local))),
            t.identifier("Vue"),
          ),
        ]),
      );
    },
  },
});
const linked = (code: string) =>
  transformSync(code, { configFile: false, babelrc: false, plugins: [linker] }).code as string;
type Runtime = typeof Vue;
type VNode = ReturnType<Runtime["createVNode"]>;
const entries = {
  production: "vue/dist/vue.runtime-with-vapor.esm-browser.prod.js",
  development: "vue/dist/vue.runtime-with-vapor.esm-browser.js",
};
let development: Promise<Runtime> | undefined;
let importMessages: string[] = [];
function loadDevelopment() {
  development ??= (async () => {
    const previous = console.info;
    try {
      console.info = (...values: unknown[]) => {
        importMessages.push(values.map(String).join(" "));
      };
      return (await import(pathToFileURL(require.resolve(entries.development)).href)) as Runtime;
    } finally {
      console.info = previous;
    }
  })();
  return development;
}

async function trace(code: string, runtime: Runtime) {
  const events: string[] = [],
    warnings: string[] = [],
    observations: unknown[] = [];
  const model = runtime.shallowReactive({ tick: 0 });
  const read = (name: string) => {
    events.push(`read:${name}`);
    return `${name}:${model.tick}`;
  };
  const Widget = runtime.defineComponent({
    props: ["id"],
    setup(values, { slots }) {
      return () => {
        events.push("widget:render");
        return runtime.h("b", { id: values.id }, slots.default?.());
      };
    },
  });
  const helpers = {
    ...runtime,
    resolveComponent(...args: Parameters<Runtime["resolveComponent"]>) {
      events.push(`resolve:${args[0]}:${args[1] ?? false}`);
      return runtime.resolveComponent(...args);
    },
  };
  const item = (value: unknown): unknown =>
    runtime.isVNode(value)
      ? {
          kind: "vnode",
          type:
            typeof value.type === "string"
              ? value.type
              : value.type === runtime.Fragment
                ? "Fragment"
                : typeof value.type,
          children: typeof value.children === "string" ? value.children : null,
        }
      : { kind: typeof value, value };
  function report(node: VNode): VNode {
    events.push("report");
    assert.ok(runtime.isVNode(node));
    const raw = node.children;
    let children: unknown;
    if (Array.isArray(raw)) children = { kind: "array", length: raw.length, items: raw.map(item) };
    else if (raw && typeof raw === "object") {
      const fn = "default" in raw ? raw.default : undefined;
      let first: unknown, second: unknown;
      if (typeof fn === "function") {
        events.push("slot:one");
        first = fn();
        events.push("slot:two");
        second = fn();
      }
      const flags =
        typeof fn === "function"
          ? Object.fromEntries(
              ["_c", "_d", "_n"].map((key) => [
                key,
                Object.getOwnPropertyDescriptor(fn, key)?.value ?? null,
              ]),
            )
          : null;
      children = {
        kind: "slots",
        keys: Object.keys(raw),
        ownMarker: Object.hasOwn(raw, "_"),
        flags,
        first: Array.isArray(first) ? first.map(item) : (first ?? null),
        second: Array.isArray(second) ? second.map(item) : (second ?? null),
        freshArray: first !== second,
      };
    } else children = { kind: typeof raw, value: raw };
    observations.push({
      type:
        node.type === Widget
          ? { kind: "registered", identity: "Widget" }
          : node.type === runtime.Fragment
            ? { kind: "runtime", identity: "Fragment" }
            : { kind: typeof node.type, value: node.type },
      props: { keys: Object.keys(node.props ?? {}), id: node.props?.id ?? null },
      patchFlag: node.patchFlag,
      dynamicProps: "dynamicProps" in node ? node.dynamicProps : null,
      children,
    });
    return node;
  }
  const evaluate = new Script(
    `(function(Vue,read,events,report){\n${linked(code)}\nreturn render;\n})`,
  ).runInThisContext() as (
    vue: Runtime,
    property: typeof read,
    eventLog: typeof events,
    receiver: typeof report,
  ) => () => VNode;
  const render = evaluate(helpers, read, events, report);
  const app = runtime.createApp({ setup: () => () => render() });
  app.component("Widget", Widget);
  app.config.warnHandler = (message) => warnings.push(message);
  const host = window.document.createElement("div");
  window.document.body.append(host);
  app.mount(host as unknown as Parameters<typeof app.mount>[0]);
  const phases: unknown[] = [];
  const snapshot = (phase: string) =>
    phases.push({
      phase,
      html: host.innerHTML,
      events: events.slice(),
      warnings: warnings.slice(),
      observations: observations.slice(),
    });
  await runtime.nextTick();
  snapshot("initial");
  for (const tick of [1, 2]) {
    model.tick = tick;
    await runtime.nextTick();
    snapshot(`tick-${tick}`);
  }
  app.unmount();
  await runtime.nextTick();
  snapshot("unmount");
  host.remove();
  return phases;
}

export async function observeResolvedAssetCandidate(code: string) {
  return {
    production: await trace(code, Vue),
    development: await trace(code, await loadDevelopment()),
  };
}
export async function captureResolvedAssetReference() {
  const cases = [];
  for (const input of resolvedAssetInputs) {
    const reference = transformSync(input.source, {
      configFile: false,
      babelrc: false,
      plugins: [[jsx.default ?? jsx, { optimize: false }]],
    }).code as string;
    cases.push({ ...input, reference, expected: await observeResolvedAssetCandidate(reference) });
  }
  assert.deepEqual(importMessages, [
    "You are running a development build of Vue.\nMake sure to use the production build (*.prod.js) when deploying for production.",
  ]);
  return {
    observer:
      "Original Babel optimize:false plus separately pinned actual Vue runtimes; no Vize invocation",
    versions,
    runtimes: Object.fromEntries(
      Object.entries(entries).map(([mode, entry]) => [
        mode,
        {
          entry,
          sha256: createHash("sha256")
            .update(fs.readFileSync(require.resolve(entry)))
            .digest("hex"),
        },
      ]),
    ),
    developmentImportMessages: importMessages,
    cases,
  };
}
