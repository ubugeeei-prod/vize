/** Authenticate the exact original corpus sources with pinned Babel/Vue. */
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
const fixtureRoot = new URL("../../_fixtures/differential/compiler/", import.meta.url);
export const corpusRuntimeRoot = new URL(
  "../../_fixtures/differential/jsx/compiler-corpus-render-expressions-20261203/",
  import.meta.url,
);
export const corpusSourceRevision = "356d3248d435ce762380322ec086e17c82c799aa";
export const corpusSuccessorCases = [
  {
    id: "compiler/jsx/map-callback-list-body-12477",
    root: "jsx-map-callback-list-body-12477",
    sourceSha256: "9fb58806fb4c25fea57c828988b089b8efdfb804105ac22e491ea5b2e26d5137",
    originalSha256: "d8fc0a8dbe744a9f9bb6d33ab49381a8cd0486c0ff6f4054f7ea1b9f6a5066a6",
    successorSha256: "98e9484effa52bfdf5b9eac1acf49c997d0ef0a13977481e2e8cd4955ab50c5a",
    bindings: ["A", "B"],
    changedFacets: ["code", "errors"],
  },
  {
    id: "compiler/jsx/embedded-controls-11714",
    root: "jsx-embedded-controls-11714",
    sourceSha256: "6fe5ce0b36ef45373d70bf5493b6ea70c6f97cf201bc977861906562025d20db",
    originalSha256: "512f450f12f76fe839f2cddd57f96ca8cca2c89103014fcddcac14bd6e35d91d",
    successorSha256: "6436c766eea9655755efff84717922edc34d0eadbc61746c8adb655334848607",
    bindings: ["App"],
    changedFacets: ["code"],
  },
] as const;
export type CorpusSuccessorCase = (typeof corpusSuccessorCases)[number];
export interface CorpusModule {
  target: string;
  code: string;
  errors: string[];
  warnings: string[];
  scopedStyles: unknown[];
}
export const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const read = (path: string) => fs.readFileSync(new URL(path, fixtureRoot));
export function readCorpusPair(row: CorpusSuccessorCase) {
  const source = read(`${row.root}/App.jsx.txt`);
  const original = read(`${row.root}/modules.expected.json`);
  const successor = read(`${row.root}/modules.render-expressions-v1.expected.json`);
  authenticateCorpusPair(row, source, original, successor);
  return {
    source: source.toString("utf8"),
    original: JSON.parse(original.toString("utf8")) as CorpusModule[],
    successor: JSON.parse(successor.toString("utf8")) as CorpusModule[],
  };
}
export function authenticateCorpusPair(
  row: CorpusSuccessorCase,
  source: Buffer,
  original: Buffer,
  successor: Buffer,
) {
  assert.equal(sha256(source), row.sourceSha256, row.id);
  assert.equal(sha256(original), row.originalSha256, row.id);
  assert.equal(sha256(successor), row.successorSha256, row.id);
  const before = JSON.parse(original.toString("utf8")) as CorpusModule[];
  const after = JSON.parse(successor.toString("utf8")) as CorpusModule[];
  for (const packets of [before, after]) {
    assert.deepEqual(
      packets.map((packet) => packet.target),
      ["vdom", "vapor", "vdom-ssr", "vapor-ssr"],
    );
    for (const packet of packets)
      assert.deepEqual(Object.keys(packet), [
        "target",
        "code",
        "errors",
        "warnings",
        "scopedStyles",
      ]);
  }
  assert.deepEqual(after.slice(1), before.slice(1), "all three other targets stay exact");
  const suffix = (bytes: Buffer) => {
    const marker = Buffer.from('  {\n    "target": "vapor",\n');
    const start = bytes.indexOf(marker);
    assert.notEqual(start, -1);
    assert.equal(bytes.indexOf(marker, start + marker.length), -1);
    return bytes.subarray(start);
  };
  assert.deepEqual(
    suffix(successor),
    suffix(original),
    "complete other-target JSON bytes stay exact",
  );
  const first = before[0]!;
  const next = after[0]!;
  assert.deepEqual(
    Object.keys(first).filter(
      (key) =>
        JSON.stringify(first[key as keyof CorpusModule]) !==
        JSON.stringify(next[key as keyof CorpusModule]),
    ),
    row.changedFacets,
  );
  assert.deepEqual([next.errors, next.warnings, next.scopedStyles], [[], [], []]);
}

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
export const linkCorpusModule = (code: string) =>
  transformSync(code, { configFile: false, babelrc: false, plugins: [linker] }).code as string;
export function babelCorpusModule(source: string): string {
  return transformSync(source, {
    configFile: false,
    babelrc: false,
    plugins: [[jsx.default ?? jsx, { optimize: false }]],
  }).code as string;
}
type Runtime = typeof Vue;
type VNode = ReturnType<Runtime["createVNode"]>;
const runtimeEntries = {
  production: "vue/dist/vue.runtime-with-vapor.esm-browser.prod.js",
  development: "vue/dist/vue.runtime-with-vapor.esm-browser.js",
};
let development: Promise<Runtime> | undefined;
const importDiagnostics: string[] = [];
async function loadDevelopment() {
  development ??= (async () => {
    const previous = console.info;
    try {
      console.info = (...args: unknown[]) => {
        importDiagnostics.push(args.map(String).join(" "));
      };
      return (await import(
        pathToFileURL(require.resolve(runtimeEntries.development)).href
      )) as Runtime;
    } finally {
      console.info = previous;
    }
  })();
  return development;
}
export const corpusController = [
  {
    value: "alpha",
    rows: [
      { id: "a", name: "alpha" },
      { id: "b", name: "bravo" },
    ],
  },
  {
    value: "β<&",
    rows: [
      { id: "c", name: "charlie" },
      { id: "a", name: "able" },
      { id: "d", name: "delta" },
    ],
  },
  { value: "", rows: [{ id: "e", name: "echo" }] },
  { value: "omega", rows: [] },
] as const;

async function trace(row: CorpusSuccessorCase, code: string, runtime: Runtime) {
  const events: string[] = [],
    warnings: string[] = [],
    observations: unknown[] = [];
  const model = runtime.shallowReactive({ phase: 0 });
  const current = () => corpusController[model.phase]!;
  const items = new Proxy([], {
    get(target, key, receiver) {
      if (key === "map") {
        events.push("items:map");
        return Array.prototype.map;
      }
      if (key === "length") {
        events.push("items:length");
        return current().rows.length;
      }
      if (typeof key === "string" && /^(?:0|[1-9][0-9]*)$/u.test(key)) {
        const item = current().rows[Number(key)];
        return item == null
          ? undefined
          : {
              get name() {
                events.push(`item:name:${item.id}`);
                return item.name;
              },
            };
      }
      return Reflect.get(target, key, receiver);
    },
    has(target, key) {
      return typeof key === "string" && /^(?:0|[1-9][0-9]*)$/u.test(key)
        ? Number(key) < current().rows.length
        : Reflect.has(target, key);
    },
  });
  const state = {
    get value() {
      events.push("state:value");
      return current().value;
    },
  };
  const tag = (value: unknown) =>
    typeof value === "string" ? value : value === runtime.Fragment ? "Fragment" : String(value);
  const helpers = {
    ...runtime,
    createVNode(...args: Parameters<Runtime["createVNode"]>) {
      events.push(`vnode:${tag(args[0])}`);
      return runtime.createVNode(...args);
    },
    createElementVNode(...args: Parameters<Runtime["createElementVNode"]>) {
      events.push(`vnode:${tag(args[0])}`);
      return runtime.createElementVNode(...args);
    },
  };
  const project = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(project);
    if (!runtime.isVNode(value)) return value;
    assert.ok("dynamicProps" in value);
    assert.ok("dynamicChildren" in value);
    return {
      type: tag(value.type),
      props: value.props,
      patchFlag: value.patchFlag,
      dynamicProps: value.dynamicProps,
      dynamicChildren: value.dynamicChildren,
      children: project(value.children),
    };
  };
  const evaluate = new Script(
    `(function(Vue, items, state) {\n${linkCorpusModule(code)}\nreturn [${row.bindings.join(", ")}];\n})`,
  ).runInThisContext() as (
    runtime: Runtime,
    items: unknown[],
    stateValue: typeof state,
  ) => (() => VNode)[];
  const renders = evaluate(helpers, items, state).map((render, index) =>
    runtime.defineComponent({
      name: `Corpus${row.bindings[index]}`,
      setup: () => () => {
        events.push(`render:${row.bindings[index]}`);
        const node = render();
        observations.push({ binding: row.bindings[index], tree: project(node) });
        return node;
      },
    }),
  );
  const app = runtime.createApp({
    setup: () => () =>
      runtime.h(
        "main",
        null,
        renders.map((render) => runtime.h(render)),
      ),
  });
  app.config.warnHandler = (message) => {
    warnings.push(message);
  };
  const host = window.document.createElement("div");
  window.document.body.append(host);
  app.mount(host as unknown as Parameters<typeof app.mount>[0]);
  const phases: unknown[] = [];
  const snapshot = (phase: string) =>
    phases.push({
      phase,
      html: host.innerHTML,
      inputs: Array.from(host.querySelectorAll("input")).map((input) => input.value),
      events: events.slice(),
      warnings: warnings.slice(),
      observations: observations.slice(),
    });
  await runtime.nextTick();
  snapshot("initial");
  for (const phase of [1, 2, 3]) {
    model.phase = phase;
    await runtime.nextTick();
    snapshot(`update-${phase}`);
  }
  app.unmount();
  await runtime.nextTick();
  snapshot("unmount");
  host.remove();
  return phases;
}
export async function observeCorpusModule(row: CorpusSuccessorCase, code: string) {
  return {
    production: await trace(row, code, Vue),
    development: await trace(row, code, await loadDevelopment()),
  };
}
function warningControl(runtime: Runtime) {
  const messages: string[] = [],
    previous = console.warn;
  try {
    console.warn = (...args: unknown[]) => {
      messages.push(args.map(String).join(" "));
    };
    Reflect.apply(runtime.createVNode, undefined, [null]);
  } finally {
    console.warn = previous;
  }
  return messages;
}
export async function captureCorpusReference() {
  const dev = await loadDevelopment();
  const versions = {
    babel: require("@babel/core/package.json").version as string,
    jsx: require("@vue/babel-plugin-jsx/package.json").version as string,
    vue: Vue.version,
  };
  assert.deepEqual(versions, { babel: "7.29.0", jsx: "2.0.1", vue: "3.6.0-rc.10" });
  assert.equal(dev.version, versions.vue);
  const warningControls = { production: warningControl(Vue), development: warningControl(dev) };
  assert.deepEqual(warningControls.production, []);
  assert.deepEqual(warningControls.development, [
    "[Vue warn]: Invalid vnode type when creating vnode: null.",
  ]);
  const cases = [];
  for (const row of corpusSuccessorCases) {
    const { source } = readCorpusPair(row);
    const referenceCode = babelCorpusModule(source);
    cases.push({
      id: row.id,
      source,
      sourceSha256: sha256(source),
      referenceCode,
      reference: await observeCorpusModule(row, referenceCode),
    });
  }
  return {
    versions,
    optimize: false,
    sourceRevision: corpusSourceRevision,
    runtimes: Object.fromEntries(
      Object.entries(runtimeEntries).map(([mode, entry]) => [
        mode,
        { entry, sha256: sha256(fs.readFileSync(require.resolve(entry))) },
      ]),
    ),
    importDiagnostics,
    warningControls,
    controller: corpusController,
    cases,
  };
}
