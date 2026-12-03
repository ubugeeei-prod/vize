/** Observe returned VNodes before renderer normalization mutates their child arrays. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { Script } from "node:vm";
const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");
interface ObservedVNode {
  type: unknown;
  children: unknown;
  dynamicChildren: unknown;
}
const Vue = require("vue") as {
  version: string;
  Text: symbol;
  Fragment: symbol;
  isVNode(value: unknown): value is ObservedVNode;
};
assert.equal(Vue.version, "3.6.0-rc.10");
assert.equal(require("@babel/core/package.json").version, "7.29.0");
assert.equal(require("@vue/babel-plugin-jsx/package.json").version, "2.0.1");
const input = JSON.parse(fs.readFileSync(0, "utf8")) as {
  source: string;
  preamble: string;
  code: string;
};
const reference = transformSync(`const result = ${input.source};`, {
  configFile: false,
  babelrc: false,
  plugins: [[jsx.default ?? jsx, { optimize: false }]],
}).code;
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
      node: {
        source: { value: string };
        specifiers: { imported: unknown; local: unknown }[];
      };
      replaceWith(node: unknown): void;
    }) {
      assert.equal(path.node.source.value, "vue");
      const properties = path.node.specifiers.map((specifier) =>
        t.objectProperty(specifier.imported, specifier.local),
      );
      path.replaceWith(
        t.variableDeclaration("const", [
          t.variableDeclarator(t.objectPattern(properties), t.identifier("Vue")),
        ]),
      );
    },
  },
});
const linked = transformSync(reference, {
  configFile: false,
  babelrc: false,
  plugins: [linker],
}).code;
function project(value: unknown): unknown {
  if (value == null || typeof value !== "object") return { valueType: typeof value, value };
  if (Array.isArray(value)) return value.map(project);
  if (Vue.isVNode(value)) {
    const type =
      value.type === Vue.Text ? "Text" : value.type === Vue.Fragment ? "Fragment" : value.type;
    return { valueType: "vnode", type, children: project(value.children) };
  }
  throw Error("unexpected non-VNode object");
}
function receiver() {
  return {
    map(callback: (item: { name: string }) => ObservedVNode) {
      const node = callback({ name: "alpha" });
      const before = project(node);
      assert.equal(node.dynamicChildren, null, "the callback owns an untracked VNode");
      return before;
    },
  };
}
function execute(code: string): unknown {
  const evaluate = new Script(`(function (Vue, receiver) {\n${code}\n})`).runInThisContext() as (
    vue: typeof Vue,
    callbackReceiver: ReturnType<typeof receiver>,
  ) => unknown;
  return evaluate(Vue, receiver());
}
const expected = execute(`${linked}\nreturn result;`);
const actual = execute(`${input.preamble}\n${input.code}\nreturn render({}, []);`);
process.stdout.write(
  JSON.stringify({ source: input.source, reference, candidate: input.code, expected, actual }) +
    "\n",
);
assert.deepEqual(
  actual,
  expected,
  "returned VNode shape matches pinned Babel before normalization",
);
