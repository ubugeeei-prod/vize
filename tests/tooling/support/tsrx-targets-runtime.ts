/** Load untouched full modules through parsed import resolution and real runtimes. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const [target, inputPath, outputPath] = process.argv.slice(2);
assert((target === "ssr" || target === "vapor") && inputPath && outputPath);
const input = JSON.parse(readFileSync(inputPath, "utf8"));
assert.equal(input.schema, "vize.tsrx.target-runtime-input");
const ui = createRequire(new URL("../../../npm/ui/package.json", import.meta.url));
const ssrProvider = createRequire(
  process.env.VIZE_TEST_VUE_PACKAGE ?? new URL("../../../npm/ui/package.json", import.meta.url),
);
const ssrOwner = createRequire(ssrProvider.resolve("vue/package.json"));
const babel = ui("@babel/core");
const dataUrl = (code: string): string =>
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const runtimeUrl = (specifier: string): string => {
  const runtime = ssrOwner(specifier);
  const names = Object.keys(runtime).filter(
    (name) => name !== "default" && /^[A-Za-z_$][\w$]*$/u.test(name),
  );
  return dataUrl(
    `import runtime from ${JSON.stringify(pathToFileURL(ssrOwner.resolve(specifier)).href)};\n` +
      names.map((name) => `export const ${name} = runtime.${name};`).join("\n"),
  );
};
let vue: any;
let vueUrl: string;
let serverUrl: string | undefined;
let renderer: any;
if (target === "ssr") {
  vue = ssrOwner("vue");
  renderer = ssrOwner("@vue/server-renderer");
  assert.equal(vue.version, "3.5.35");
  assert.equal(ssrOwner("@vue/server-renderer/package.json").version, vue.version);
  vueUrl = runtimeUrl("vue");
  serverUrl = runtimeUrl("@vue/server-renderer");
} else {
  const { Window } = await import(pathToFileURL(ui.resolve("happy-dom")).href);
  const window = new Window();
  const globals = globalThis as unknown as Record<string, unknown>;
  for (const name of [
    "window",
    "document",
    "Document",
    "Node",
    "Text",
    "Comment",
    "Element",
    "HTMLElement",
    "SVGElement",
    "Event",
    "ShadowRoot",
  ])
    globals[name] = name === "window" ? window : window[name];
  const owner = createRequire(ui.resolve("vue-vapor-runtime/package.json"));
  assert.equal(owner("./package.json").version, "3.6.0-rc.9");
  vueUrl = dataUrl(
    readFileSync(
      ui.resolve("vue-vapor-runtime/dist/vue.runtime-with-vapor.esm-browser.js"),
      "utf8",
    ),
  );
  vue = await import(vueUrl);
  assert.equal(vue.version, "3.6.0-rc.9");
}
let sequence = 0;
async function load(code: string, helper?: string): Promise<any> {
  const rewritten = babel.transformSync(code, {
    configFile: false,
    babelrc: false,
    plugins: [
      () => ({
        visitor: {
          ImportDeclaration(path: any) {
            const name = path.node.source.value;
            const resolved =
              name === "vue"
                ? vueUrl
                : name === "@vue/server-renderer" || name === "vue/server-renderer"
                  ? serverUrl
                  : name === "\0plugin-vue:export-helper" && helper !== undefined
                    ? dataUrl(helper)
                    : undefined;
            assert(resolved, `unsupported actual module import ${name}`);
            path.node.source.value = resolved;
          },
        },
      }),
    ],
  });
  assert.equal(typeof rewritten?.code, "string");
  return import(dataUrl(rewritten.code + `\n// retained whole-module clone ${sequence++}`));
}
function tree(node: any): unknown {
  if (node.nodeType === 3 || node.nodeType === 8) return [node.nodeType, node.data];
  assert.equal(node.nodeType, 1);
  return [
    1,
    node.localName,
    node.namespaceURI,
    [...node.attributes]
      .map((attribute) => [attribute.name, attribute.value])
      .sort(([a], [b]) => a.localeCompare(b)),
    [...node.childNodes].map(tree),
  ];
}
async function mount(component: any, props: unknown, html?: string) {
  const host = document.body.appendChild(document.createElement("div"));
  if (html !== undefined) host.innerHTML = html;
  const original: any[] = [];
  const collect = (node: any): void => {
    for (const child of node.childNodes) {
      original.push(child);
      collect(child);
    }
  };
  collect(host);
  const app = (html === undefined ? vue.createVaporApp : vue.createVaporSSRApp)(component, props);
  assert.equal(app._component, component, "actual loaded component passed without replacement");
  const diagnostics: string[] = [];
  app.config.warnHandler = (message: string) => diagnostics.push(message);
  app.config.errorHandler = (error: unknown) => diagnostics.push(String(error));
  app.mount(host);
  await vue.nextTick();
  const nodes = [...host.childNodes];
  const retained = original.map((node) => host.contains(node));
  const observed = nodes.map(tree);
  app.unmount();
  await vue.nextTick();
  const unmounted = [...host.childNodes].map(tree);
  host.remove();
  return { nodes, trace: { tree: observed, retained, diagnostics, unmounted } };
}
const frame: any = {
  target,
  nativeModules: 0,
  completed: 0,
  contexts: 3,
  skipped: 0,
  rows: [],
  failure: null,
};
try {
  for (const entry of input.inputs.filter((entry: any) => entry.row.target === target)) {
    const row = entry.row;
    const native = await load(row.code);
    const component = native[row.exportName];
    assert(component && typeof component.setup === "function");
    assert.equal(component.__vapor === true, target === "vapor");
    frame.nativeModules++;
    const observed: any = { id: row.id, contexts: [] };
    frame.rows.push(observed);
    if (target === "ssr") {
      assert.equal(typeof component.ssrRender, "function");
      const official = await load(entry.official.code, entry.official.helper);
      for (const [index, props] of entry.contexts.entries()) {
        const executions = [];
        for (const candidate of [component, official.default]) {
          const app = vue.createSSRApp(candidate, props);
          assert.equal(app._component, candidate);
          const warnings: string[] = [];
          app.config.warnHandler = (message: string) => warnings.push(message);
          const context: any = {};
          const html = await renderer.renderToString(app, context);
          executions.push({ html, warnings, modules: [...(context.modules ?? [])] });
        }
        observed.contexts.push({
          props,
          native: executions[0],
          official: executions[1],
          calls: native.calls ?? null,
        });
        assert.equal(executions[0]?.html, executions[1]?.html);
        assert.deepEqual(
          executions.map((execution) => execution.warnings),
          [[], []],
        );
        // SFC module registration is an SFC product fact; TSRX has no forged SFC unit.
        assert.deepEqual(executions[0]?.modules, []);
        if (index === 0) {
          const forbidden = new Proxy(Object.create(null), {
            get(_, key) {
              throw Error(`static TSRX render read ${String(key)}`);
            },
          });
          const chunks: string[] = [];
          assert.equal(
            component.ssrRender(forbidden, (chunk: string) => chunks.push(chunk), forbidden, {}),
            undefined,
          );
          assert.equal(chunks.join(""), executions[0]?.html);
          observed.staticProbe = chunks;
        }
        if (row.setupCounter) assert.equal(native.calls, index + 1);
      }
    } else {
      assert.equal(component.__multiRoot, false);
      for (const [index, props] of entry.contexts.entries()) {
        const reference = entry.official[index];
        const official = await load(reference.code, reference.helper);
        const expected = await mount(official.default, props);
        const mounted = await mount(component, props);
        const clone = await mount(component, props);
        const hydrated = await mount(component, props, reference.html);
        observed.contexts.push({
          props,
          native: mounted.trace,
          clone: clone.trace,
          hydrated: hydrated.trace,
          official: expected.trace,
          calls: native.calls ?? null,
        });
        assert.deepEqual(mounted.trace.tree, expected.trace.tree);
        assert.deepEqual(clone.trace.tree, expected.trace.tree);
        assert.deepEqual(hydrated.trace.tree, expected.trace.tree);
        assert.deepEqual(
          [
            mounted.trace.diagnostics,
            clone.trace.diagnostics,
            hydrated.trace.diagnostics,
            expected.trace.diagnostics,
          ],
          [[], [], [], []],
        );
        assert(
          hydrated.trace.retained.every(Boolean),
          "actual hydration keeps all original SSR nodes",
        );
        assert.deepEqual(
          [
            mounted.trace.unmounted,
            clone.trace.unmounted,
            hydrated.trace.unmounted,
            expected.trace.unmounted,
          ],
          [[], [], [], []],
        );
        assert(
          mounted.nodes.every((node) => !clone.nodes.includes(node)),
          "fresh component clones share no root nodes",
        );
        if (row.setupCounter) assert.equal(native.calls, (index + 1) * 3);
      }
    }
    frame.completed++;
  }
} catch (error) {
  frame.failure =
    error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : String(error);
  throw error;
} finally {
  writeFileSync(outputPath, JSON.stringify(frame, null, 2) + "\n");
}
