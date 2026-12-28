import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { rspack, type Stats } from "@rspack/core";
import { jsxStyleRequest } from "./shared/jsx-style.ts";
import { VizePlugin } from "./plugin/index.ts";
import { packageLoaderAliases } from "./test/helpers.ts";

const require = createRequire(import.meta.url);
const source = [
  'export default function App() { return <section class="app"><style scoped>{`.app { background-image: url("./icon.svg") }`}</style>app</section> }',
  'export function Extra() { return <div class="extra"><style scoped>{`.extra { color: blue }`}</style>extra</div> }',
].join("\n");

for (const native of [true, false]) {
  void test(`JSX scoped CSS uses ${native ? "native CSS" : "CssExtract"} and preserves maps`, async (t) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-jsx-css-")));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ sideEffects: false }));
    fs.writeFileSync(
      path.join(root, "entry.js"),
      'import App, { Extra } from "./App.jsx"; console.log(App, Extra);',
    );
    fs.writeFileSync(path.join(root, "App.jsx"), source);
    fs.writeFileSync(path.join(root, "icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const out = path.join(root, "dist");
    const compiler = rspack({
      context: root,
      entry: "./entry.js",
      mode: "production",
      devtool: "source-map",
      optimization: { minimize: false, concatenateModules: false },
      externals: { vue: "Vue" },
      experiments: { css: native },
      resolveLoader: { alias: packageLoaderAliases },
      output: {
        path: out,
        publicPath: "/",
        filename: "bundle.js",
        cssFilename: "styles.css",
        assetModuleFilename: "media/[name][ext]",
      },
      module: {
        rules: [
          {
            test: /\.[jt]sx$/,
            loader: "@vizejs/rspack-plugin/jsx-loader",
            options: { sourceMap: true },
          },
          { test: /\.svg$/, type: "asset/resource" },
          ...(!native
            ? [
                {
                  test: /\.css$/,
                  type: "javascript/auto",
                  use: [rspack.CssExtractRspackPlugin.loader, require.resolve("css-loader")],
                },
              ]
            : []),
        ],
      },
      plugins: [
        new VizePlugin({ css: { native } }),
        ...(!native ? [new rspack.CssExtractRspackPlugin({ filename: "styles.css" })] : []),
      ],
    });
    const stats = await new Promise<Stats>((resolve, reject) => {
      compiler.run((error, result) => {
        compiler.close((closeError) => {
          if (error || closeError) reject(error ?? closeError);
          else if (!result) reject(new Error("Rspack did not return stats"));
          else resolve(result);
        });
      });
    });
    assert.equal(stats.hasErrors(), false, stats.toString({ all: false, errors: true }));
    const read = (file: string) => fs.readFileSync(path.join(out, file), "utf8");
    const js = read("bundle.js");
    const css = read("styles.css");
    assert.doesNotMatch(js, /vize-style-|__vize_css__|background-image/);
    const selectors = [...css.matchAll(/\.(\w+)\[(data-v-[\da-f]+)\]\s*\{/g)];
    assert.deepEqual(
      selectors.map((match) => match[1]),
      ["app", "extra"],
    );
    for (const match of selectors) assert.ok(js.includes(match[2]));
    assert.match(css, /url\(["']?\/media\/icon\.svg/);
    assert.match(read("media/icon.svg"), /<svg/);

    const map = new TraceMap(read("bundle.js.map"));
    const marker = "function Extra()";
    const offset = js.indexOf(marker);
    assert.notEqual(offset, -1);
    const prefix = js.slice(0, offset);
    const original = originalPositionFor(map, {
      line: prefix.split("\n").length,
      column: offset - prefix.lastIndexOf("\n") - 1,
    });
    assert.equal(original.line, 2);
    assert.equal(original.column, "export ".length);
    assert.ok(map.sourcesContent?.includes(source));
  });
}

void test("JSX style requests require a matching CSS pipeline and preserve source transforms", () => {
  const css = { test: /\.css$/, use: ["css-loader"] };
  function request(rules: unknown[], resourcePath = "/components/App.jsx") {
    return jsxStyleRequest({
      resourcePath,
      _compiler: { options: { module: { rules } } },
      loaders: [{ request: "after" }, { request: "jsx??options" }, { request: "before" }],
      loaderIndex: 1,
      utils: { contextify: (_context: string, value: string) => value },
    } as unknown as Parameters<typeof jsxStyleRequest>[0]);
  }
  for (const rule of [
    { test: /./, sideEffects: true },
    { ...css, include: /styles/ },
    { ...css, exclude: /components/ },
    { ...css, resourceQuery: /raw/ },
    { test: /other/, rules: [css] },
    { oneOf: [{ test: /./, type: "asset/source" }, css] },
    { oneOf: [{ test: () => false }, css] },
  ])
    assert.equal(request([rule]), undefined);
  for (const file of ["a!b.tsx", "a#b.tsx", "a?b.tsx"]) {
    assert.equal(request([css], file), undefined);
  }
  assert.equal(
    request([{ test: /\.css$/, oneOf: [{ resourceQuery: /raw/ }, css] }]),
    "./App.jsx.css?vize-jsx-style!=!jsx??options!before!./App.jsx?vize-jsx-style",
  );
});
