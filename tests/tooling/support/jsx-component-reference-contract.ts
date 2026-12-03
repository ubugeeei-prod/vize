/** Independent JSX component-value semantics; this helper does not invoke Vize. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Script } from "node:vm";
import { Vue, window } from "../jsx-vapor-oracle/runtime.ts";
type VNode = ReturnType<typeof Vue.createVNode>;

const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
const versions = {
  babel: require("@babel/core/package.json").version as string,
  jsx: require("@vue/babel-plugin-jsx/package.json").version as string,
  vue: Vue.version,
};
assert.deepEqual(versions, { babel: "7.29.0", jsx: "2.0.1", vue: "3.6.0-rc.10" });

const props = 'id={read("id")} is={read("is")}';
const child = '{read("slot")}';
const bound = (value: string) =>
  `const Local = ${value};\nconst render = () => receive(<Local ${props}>${child}</Local>);`;
const member = (value: string) =>
  `const types = { get Current() { events.push("tag:get"); return ${value}; } };\n` +
  `const render = () => receive(<types.Current ${props}>${child}</types.Current>);`;
export const componentReferenceInputs = [
  { id: "bound-registered-string", source: bound('"Widget"') },
  { id: "member-registered-string", source: member('"Widget"') },
  { id: "bound-unregistered-string", source: bound('"unknown-widget"') },
  { id: "bound-null", source: bound("null") },
  { id: "bound-false", source: bound("false") },
  { id: "bound-empty-string", source: bound('""') },
  { id: "bound-undefined", source: bound("undefined") },
  { id: "bound-zero", source: bound("0") },
  { id: "bound-function-authored-is", source: bound("FunctionComponent") },
  { id: "bound-object-authored-is", source: bound("ObjectComponent") },
  { id: "member-function-authored-is", source: member("FunctionComponent") },
] as const;
export const componentChildPolicyInputs = [
  {
    id: "call-expression-function-slots",
    source: `const Local = ObjectComponent;\nconst render = () => receive(<Local id={read("id")}>{getSlotValue("function")}</Local>);`,
  },
  {
    id: "call-expression-object-slots",
    source: `const Local = ObjectComponent;\nconst render = () => receive(<Local id={read("id")}>{getSlotValue("object")}</Local>);`,
  },
  {
    id: "identifier-function-slots",
    source: `const Local = ObjectComponent;\nconst slotValue = getSlotValue("function");\nconst render = () => receive(<Local id={read("id")}>{slotValue}</Local>);`,
  },
  {
    id: "identifier-object-slots",
    source: `const Local = ObjectComponent;\nconst slotValue = getSlotValue("object");\nconst render = () => receive(<Local id={read("id")}>{slotValue}</Local>);`,
  },
  {
    id: "identifier-default-retains-later-binding-read",
    source: `const Local = ObjectComponent;\nlet slotValue = "before";\nconst render = () => receive(<Local id={read("id")}>{slotValue}</Local>, () => { events.push("slot:rebind"); slotValue = "after"; });`,
  },
  {
    id: "sequence-expression-lazy-default",
    source: `const Local = ObjectComponent;\nconst render = () => receive(<Local id={read("id")}>{(events.push("child:sequence"), read("child"))}</Local>);`,
  },
  {
    id: "member-expression-lazy-default",
    source: `const Local = ObjectComponent;\nconst render = () => receive(<Local id={read("id")}>{slotSource.value}</Local>);`,
  },
] as const;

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

type VueRuntime = typeof Vue;
async function trace(
  code: string,
  Vue: VueRuntime,
  observeChildren = false,
  onPhase?: (phase: unknown) => void,
) {
  const events: string[] = [];
  const observations: unknown[] = [];
  const warnings: string[] = [];
  const model = Vue.shallowReactive({ tick: 0 });
  const read = (name: string) => {
    events.push(`prop:${name}`);
    return `${name}:${model.tick}`;
  };
  const functionSlot = () => {
    events.push("slot:function");
    return [read("function-slot")];
  };
  const objectSlots = {
    get [Symbol.toStringTag]() {
      events.push("slot:tag:get");
      return undefined;
    },
    get default() {
      events.push("slot:default:get");
      return functionSlot;
    },
  };
  const getSlotValue = (kind: string) => {
    events.push(`slot:get:${kind}`);
    return kind === "function" ? functionSlot : objectSlots;
  };
  const slotSource = {
    get value() {
      events.push("child:member");
      return read("member");
    },
  };
  const FunctionComponent = Object.assign(
    (
      values: Readonly<Record<string, unknown>>,
      context: { slots: Record<string, (() => VNode[]) | undefined> },
    ) => {
      events.push("function-render");
      return Vue.h("b", { id: values.id }, [
        String(values.is ?? "missing"),
        context.slots.default?.(),
      ]);
    },
    { props: ["id", "is"] },
  );
  const ObjectComponent = Vue.defineComponent({
    props: ["id", "is"],
    setup(values, { slots }) {
      return () => {
        events.push("object-render");
        return Vue.h("strong", { id: values.id }, [
          String(values.is ?? "missing"),
          slots.default?.(),
        ]);
      };
    },
  });
  function receive(node: VNode, rebind?: () => void): VNode {
    events.push("receive");
    rebind?.();
    assert.ok("dynamicProps" in node);
    let children;
    if (observeChildren) {
      const slots = node.children;
      assert.ok(slots != null && typeof slots === "object" && !Array.isArray(slots));
      assert.ok("default" in slots && typeof slots.default === "function");
      const fn = slots.default;
      events.push("invoke-one");
      const first: unknown = fn();
      events.push("invoke-two");
      const second: unknown = fn();
      children = {
        keys: Object.keys(slots),
        objectIdentity: slots === objectSlots,
        functionIdentity: fn === functionSlot,
        first,
        second,
        freshArray: first !== second,
      };
    }
    observations.push({
      ...(observeChildren ? { children } : {}),
      type: Object.is(node.type, Vue.Comment)
        ? { kind: "comment" }
        : node.type === FunctionComponent
          ? { kind: "function", identity: "FunctionComponent" }
          : node.type === ObjectComponent
            ? { kind: "object", identity: "ObjectComponent" }
            : { kind: typeof node.type, value: node.type },
      props: {
        keys: Object.keys(node.props ?? {}),
        id: node.props?.id ?? null,
        hasIs: node.props != null && Object.hasOwn(node.props, "is"),
        is: node.props?.is ?? null,
      },
      patchFlag: node.patchFlag,
      dynamicProps: node.dynamicProps,
    });
    return node;
  }
  const evaluate = new Script(
    `(function(Vue, read, events, receive, FunctionComponent, ObjectComponent, getSlotValue, slotSource) {\n${code}\nreturn render;\n})`,
  ).runInThisContext() as (
    vue: typeof Vue,
    property: typeof read,
    eventLog: typeof events,
    callback: typeof receive,
    functional: typeof FunctionComponent,
    component: typeof ObjectComponent,
    slotFactory: typeof getSlotValue,
    source: typeof slotSource,
  ) => () => VNode;
  const render = evaluate(
    Vue,
    read,
    events,
    receive,
    FunctionComponent,
    ObjectComponent,
    getSlotValue,
    slotSource,
  );
  const app = Vue.createApp({ setup: () => () => render() });
  app.component(
    "Widget",
    Vue.defineComponent({
      setup() {
        return () => {
          events.push("registered-widget-render");
          return Vue.h("i", null, "registered");
        };
      },
    }),
  );
  app.config.warnHandler = (message) => warnings.push(message);
  const host = window.document.createElement("div");
  window.document.body.append(host);
  app.mount(host as unknown as Parameters<typeof app.mount>[0]);
  const phases: unknown[] = [];
  const snapshot = (phase: string) => {
    phases.push({
      phase,
      html: host.innerHTML,
      events: events.slice(),
      observations: observations.slice(),
      warnings: warnings.slice(),
    });
    onPhase?.(phases.at(-1));
  };
  await Vue.nextTick();
  snapshot("initial");
  for (const tick of [1, 2]) {
    model.tick = tick;
    await Vue.nextTick();
    snapshot(`tick-${tick}`);
  }
  app.unmount();
  await Vue.nextTick();
  snapshot("unmount");
  host.remove();
  return phases;
}

const entries = {
  production: "vue/dist/vue.runtime-with-vapor.esm-browser.prod.js",
  development: "vue/dist/vue.runtime-with-vapor.esm-browser.js",
};
let developmentLoad: Promise<{ runtime: VueRuntime; importMessages: string[] }> | undefined;
async function loadDevelopment() {
  if (developmentLoad) return developmentLoad;
  developmentLoad = loadDevelopmentEntry();
  return developmentLoad;
}
async function loadDevelopmentEntry() {
  const importMessages: string[] = [];
  const info = console.info;
  let development: VueRuntime;
  try {
    console.info = (...values: unknown[]) => {
      importMessages.push(values.map(String).join(" "));
    };
    development = (await import(
      pathToFileURL(require.resolve(entries.development)).href
    )) as VueRuntime;
  } finally {
    console.info = info;
  }
  assert.equal(development.version, versions.vue);
  assert.deepEqual(importMessages, [
    "You are running a development build of Vue.\nMake sure to use the production build (*.prod.js) when deploying for production.",
  ]);
  return { runtime: development, importMessages };
}
async function captureModules(
  inputs: readonly { id: string; source: string }[],
  observeChildren = false,
) {
  const { runtime: development, importMessages } = await loadDevelopment();
  const runtimes = { production: Vue, development };
  const cases = [];
  for (const input of inputs) {
    const reference = transformSync(input.source, {
      configFile: false,
      babelrc: false,
      plugins: [[jsx.default ?? jsx, { optimize: false }]],
    }).code as string;
    const linked = transformSync(reference, {
      configFile: false,
      babelrc: false,
      plugins: [linker],
    }).code as string;
    const expected = {
      production: await trace(linked, runtimes.production, observeChildren),
      development: await trace(linked, runtimes.development, observeChildren),
    };
    cases.push({ ...input, reference, expected });
  }
  return {
    sourceAuditRef: "8353b9248b7d7e1093f213a8be3db9985c2233d9",
    observer:
      "Babel optimize:false; separately pinned production/development with-vapor Vue entries; no Vize invocation",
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

export async function captureComponentReferenceContract() {
  return captureModules(componentReferenceInputs);
}

export async function captureComponentChildPolicyContract() {
  return captureModules(componentChildPolicyInputs, true);
}

/** Additive scope/array controls use authored observations before receive. */
export async function captureAdditionalComponentPolicies(
  inputs: readonly { id: string; source: string }[],
) {
  return captureModules(inputs);
}

/** Candidate observation shares only the runtime observer, never compiler output. */
export async function observeComponentChildPolicyCandidate(code: string) {
  const { runtime: development } = await loadDevelopment();
  const linked = transformSync(code, {
    configFile: false,
    babelrc: false,
    plugins: [linker],
  }).code as string;
  return {
    production: await trace(linked, Vue, true),
    development: await trace(linked, development, true),
  };
}

export const retainedSlotPolicyInputs = [
  {
    id: "classic-default-function-retains-arguments-and-array-return",
    source: `const Local = ObjectComponent; const render = () => receive(<Local id={read("id")}>{function () { events.push("classic:arguments:" + arguments.length); return [read("classic")]; }}</Local>);`,
  },
  {
    id: "sole-object-retains-default-getter",
    source: `const Local = ObjectComponent; const render = () => receive(<Local id={read("id")}>{{ get default() { events.push("object:get"); return getSlotValue("function"); } }}</Local>);`,
  },
  {
    id: "inline-object-getter-overrides-unread-lazy-default",
    source: `const Local = ObjectComponent; const render = () => receive(<Local id={read("id")} v-slots={{ get default() { events.push("forward:get"); return getSlotValue("function"); } }}>{(events.push("default:child"), read("child"))}</Local>);`,
  },
] as const;

export function captureRetainedSlotPolicyContract() {
  return captureModules(retainedSlotPolicyInputs, true);
}

/** Additive observer for value/scope/original-byte packets without slot reads. */
export async function observeComponentValueCandidate(code: string) {
  const { runtime: development } = await loadDevelopment();
  const linked = transformSync(code, {
    configFile: false,
    babelrc: false,
    plugins: [linker],
  }).code as string;
  return {
    production: await trace(linked, Vue, false),
    development: await trace(linked, development, false),
  };
}

/** Additive actual-candidate route; old paired observers remain unchanged. */
export async function observeComponentValueCandidateMode(
  code: string,
  mode: "production" | "development",
  onPhase?: (phase: unknown) => void,
) {
  const runtime = mode === "production" ? Vue : (await loadDevelopment()).runtime;
  const linked = transformSync(code, {
    configFile: false,
    babelrc: false,
    plugins: [linker],
  }).code as string;
  return trace(linked, runtime, false, onPhase);
}
