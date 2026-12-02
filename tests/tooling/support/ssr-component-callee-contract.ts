/** Independent Vue SSR callee contracts; no Vize compiler is invoked here. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

assert.notEqual(
  process.env.NODE_ENV,
  "production",
  "the pinned SSR warning contract uses development",
);
const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const Vue = require("vue/dist/vue.cjs.js") as typeof import("vue");
const fromVue = createRequire(require.resolve("vue/package.json"));
const SSR = fromVue(
  "@vue/server-renderer/dist/server-renderer.cjs.js",
) as typeof import("vue/server-renderer");
const { transformSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const versions = {
  babel: require("@babel/core/package.json").version as string,
  jsx: require("@vue/babel-plugin-jsx/package.json").version as string,
  vue: Vue.version,
  ssr: fromVue("@vue/server-renderer/package.json").version as string,
};
assert.deepEqual(versions, {
  babel: "7.29.0",
  jsx: "2.0.1",
  vue: "3.6.0-rc.10",
  ssr: "3.6.0-rc.10",
});
export const ssrCalleeInputs = [
  {
    id: "direct-function",
    kind: "function",
    markup: '<registry.Current is={read("is")} id={read("id")}/>',
  },
  {
    id: "direct-registered-string",
    kind: "string",
    markup: '<registry.Current is={read("is")} id={read("id")}/>',
  },
  {
    id: "framework-second-binding",
    kind: "framework",
    markup: '<component is={read("is")} is={choose()} id={read("id")}/>',
  },
  {
    id: "direct-in-vnode-slot-fallback",
    kind: "function",
    markup: '<Outer><registry.Current is={read("is")} id={read("id")}/></Outer>',
  },
] as const;
interface Factory {
  variableDeclaration(kind: string, declarations: unknown[]): unknown;
  variableDeclarator(pattern: unknown, value: unknown): unknown;
  objectPattern(properties: unknown[]): unknown;
  objectProperty(key: unknown, value: unknown): unknown;
  identifier(name: string): unknown;
}
const linker = ({ types: t }: { types: Factory }) => ({
  visitor: {
    ImportDeclaration(nodePath: {
      node: { source: { value: string }; specifiers: { imported: unknown; local: unknown }[] };
      replaceWith(value: unknown): void;
    }) {
      const source = nodePath.node.source.value;
      assert.ok(
        source === "vue" || source === "vue/server-renderer" || source === "@vue/server-renderer",
      );
      nodePath.replaceWith(
        t.variableDeclaration("const", [
          t.variableDeclarator(
            t.objectPattern(
              nodePath.node.specifiers.map((specifier) =>
                t.objectProperty(specifier.imported, specifier.local),
              ),
            ),
            t.identifier(source === "vue" ? "Vue" : "SSR"),
          ),
        ]),
      );
    },
  },
});
async function trace(code: string, kind: string, candidate: boolean) {
  const events: unknown[] = [];
  const warnings: string[] = [];
  const read = (name: string) => {
    events.push(["prop", name]);
    return `${name}:value`;
  };
  const Functional = Object.assign(
    (props: Readonly<Record<string, unknown>>) => {
      events.push(["function", props.is, props.id]);
      return Vue.h("b", { id: props.id }, String(props.is ?? "missing"));
    },
    { props: ["is", "id"] },
  );
  const Registered = Vue.defineComponent({
    props: ["is", "id"],
    setup(props) {
      return () => {
        events.push(["registered", props.is, props.id]);
        return Vue.h("i", { id: props.id }, String(props.is ?? "missing"));
      };
    },
  });
  const registry = {
    get Current() {
      events.push(["tag", this === registry]);
      return kind === "string" ? "Widget" : Functional;
    },
  };
  const choose = () => {
    events.push(["selector"]);
    return "Widget";
  };
  const Outer = Vue.defineComponent({
    setup(_, { slots }) {
      return () => Vue.h("article", null, slots.default?.());
    },
  });
  const linked = transformSync(code, { configFile: false, babelrc: false, plugins: [linker] })
    .code as string;
  const evaluate = new Script(
    `(function(Vue,SSR,registry,read,choose){\n${linked}\nreturn ${candidate ? "ssrRender" : "App"};\n})`,
  ).runInThisContext() as (
    vue: typeof Vue,
    renderer: typeof SSR,
    types: typeof registry,
    getter: typeof read,
    selector: typeof choose,
  ) => (...args: unknown[]) => unknown;
  const render = evaluate(Vue, SSR, registry, read, choose);
  const app = candidate
    ? Vue.createSSRApp({ ssrRender: render })
    : Vue.createSSRApp({ render: () => render() as ReturnType<typeof Vue.createVNode> });
  app.component("Widget", Registered);
  app.component("Outer", Outer);
  app.config.warnHandler = (message) => warnings.push(message);
  const html = await SSR.renderToString(app);
  return { html, events, warnings };
}
export async function captureSsrCalleeReference() {
  const cases = [];
  for (const input of ssrCalleeInputs) {
    const source =
      input.kind === "framework"
        ? 'const App = () => Vue.createVNode(Vue.resolveDynamicComponent(choose()), {is: read("is"), id: read("id")});'
        : `const App = () => ${input.markup};`;
    const reference = transformSync(source, {
      configFile: false,
      babelrc: false,
      plugins: [[jsx.default ?? jsx, { optimize: false }]],
    }).code as string;
    cases.push({
      ...input,
      source,
      reference,
      expected: await trace(reference, input.kind, false),
    });
  }
  const entries = {
    "vue/dist/vue.cjs.js": require.resolve("vue/dist/vue.cjs.js"),
    "@vue/server-renderer/dist/server-renderer.cjs.js": fromVue.resolve(
      "@vue/server-renderer/dist/server-renderer.cjs.js",
    ),
  };
  return {
    versions,
    runtime: "development CJS; Babel direct values and Vue public framework-selection API",
    entries: Object.fromEntries(
      Object.entries(entries).map(([entry, file]) => [entry, digest(fs.readFileSync(file))]),
    ),
    cases,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputs = JSON.parse(fs.readFileSync(0, "utf8")) as {
    id: string;
    code: string;
    preamble: string;
  }[];
  const frozen = JSON.parse(
    fs.readFileSync(
      new URL(
        "../../_fixtures/differential/jsx/ssr-component-callee-reference-20261203.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as Awaited<ReturnType<typeof captureSsrCalleeReference>>;
  assert.deepEqual(await captureSsrCalleeReference(), frozen);
  const failures: string[] = [];
  for (const input of inputs) {
    const original = frozen.cases.find((row) => row.id === input.id);
    assert.ok(original);
    try {
      const actual = await trace(`${input.preamble}\n${input.code}`, original.kind, true);
      process.stdout.write(
        JSON.stringify({ id: input.id, expected: original.expected, actual }) + "\n",
      );
      assert.deepEqual(actual, original.expected, input.id);
    } catch (error) {
      failures.push(`${input.id}: ${String(error)}`);
    }
  }
  assert.deepEqual(
    inputs.map(({ id }) => id),
    ssrCalleeInputs.map(({ id }) => id),
  );
  assert.deepEqual(failures, []);
}
