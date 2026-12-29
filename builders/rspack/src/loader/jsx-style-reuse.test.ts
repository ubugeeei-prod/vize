import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { VizeJsxLoaderOptions } from "../types/index.ts";

void test("a JSX style request reuses only matching scoped CSS from its compilation", async (t) => {
  const native = createRequire(import.meta.url)(
    "@vizejs/native",
  ) as typeof import("@vizejs/native");
  const compile = t.mock.method(native, "compileJsx");
  const { default: loader } = await import("./jsx-loader.ts");
  const source =
    "const App = () => <p><style scoped>{`p { color: red }`}</style>hello</p>; export default App;";
  const compilation = {};
  const dependencies: string[] = [];

  function load(
    style: boolean,
    {
      owner = compilation,
      filename = "/src/App.tsx",
      input = source,
      options = {} as VizeJsxLoaderOptions,
      css = true,
    } = {},
  ) {
    return new Promise<{ code: string; map?: string }>((resolve, reject) => {
      loader.call(
        {
          _compilation: owner,
          _compiler: {
            options: { module: { rules: css ? [{ test: /\.css$/, type: "css" }] : [] } },
          },
          resourcePath: filename,
          resourceQuery: style ? "?vize-jsx-style" : "",
          loaderIndex: 0,
          loaders: [{ request: "jsx-loader" }],
          utils: { contextify: (_root: string, request: string) => request },
          getOptions: () => options,
          addDependency: (file: string) => dependencies.push(file),
          emitWarning: reject,
          async: () => (error: Error | null, code: string, map?: string) =>
            error ? reject(error) : resolve({ code, map }),
        } as never,
        input,
      );
    });
  }

  const main = await load(false, { options: { sourceMap: true } });
  assert.match(main.code, /\?vize-jsx-style/);
  assert.ok(main.map);
  const style = await load(true, { options: { sourceMap: false } });
  assert.match(style.code, /p\[data-v-[\da-f]+\].*red/);
  assert.equal(style.map, undefined);
  assert.equal(compile.mock.callCount(), 1);
  assert.deepEqual(dependencies, ["/src/App.tsx", "/src/App.tsx"]);

  // A different compilation can start from a restored JavaScript module.
  assert.deepEqual(await load(true, { owner: {} }), style);
  assert.equal(compile.mock.callCount(), 2);
  const changed = await load(true, { input: source.replace("red", "tan") });
  assert.match(changed.code, /color: tan/);
  for (const options of [{ jsxMode: "vapor" }, { vapor: true }, { jsxCompat: "babel" }] as const) {
    const before = compile.mock.callCount();
    await load(true, { options });
    assert.equal(compile.mock.callCount(), before + 1);
  }
  const beforeOther = compile.mock.callCount();
  await load(true, { filename: "/src/Other.tsx" });
  assert.equal(compile.mock.callCount(), beforeOther + 1);

  const owner = {};
  const inline = await load(false, { owner, css: false });
  assert.match(inline.code, /__vize_css__/);
  const before = compile.mock.callCount();
  assert.deepEqual(await load(true, { owner }), style);
  assert.equal(compile.mock.callCount(), before + 1);
});
