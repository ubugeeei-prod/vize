// `.tsrx` modules through Rspack's dist TSRX loader compile with the native TSRX
// entry (#13140): the loaded module is the entry's output, the bundle renders,
// and a refused module fails the build with every diagnostic.
import { test } from "node:test";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { rspack } from "@rspack/core";
import { compileTsrx } from "@vizejs/native";
import "./test/setup.ts";
import { packageLoaderAliases, workspaceRoot } from "./test/helpers.ts";
import { assertOriginalTsrxPoint, mappedTsrxSource } from "../../shared/test/tsrx-map-oracle.ts";
import {
  assertTypeOnlyBundle,
  assertTypeOnlyModuleMaps,
  typeOnlyEntry,
  typeOnlyTsrxSource,
} from "../../shared/test/tsrx-type-only-oracle.ts";

const require = createRequire(import.meta.url);
const vueRuntime = require.resolve("vue");
const serverRenderer = require.resolve("vue/server-renderer");
const counter = fs.readFileSync(
  path.join(workspaceRoot, "tests", "_fixtures", "tsrx", "mount", "counter.tsrx"),
  "utf8",
);

function project(files: Record<string, string>): string {
  // Rspack reports resources by their real path (macOS links the tmpdir).
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rspack-tsrx-")));
  for (const [name, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, name), source);
  }
  return root;
}

function compile(root: string, sourceMap = false) {
  const compiler = rspack({
    mode: "development",
    devtool: sourceMap ? "source-map" : false,
    context: root,
    entry: { main: path.join(root, "entry.js") },
    output: {
      path: path.join(root, "dist"),
      filename: "bundle.mjs",
      module: true,
      library: { type: "module" },
      chunkFormat: "module",
    },
    experiments: { outputModule: true },
    externalsType: "module",
    externals: { vue: pathToFileURL(vueRuntime).href },
    infrastructureLogging: { level: "error" },
    resolveLoader: { alias: packageLoaderAliases },
    module: {
      rules: [
        {
          test: /\.tsrx$/,
          use: [
            {
              loader: "builtin:swc-loader",
              options: { jsc: { parser: { syntax: "typescript" } } },
            },
            { loader: "@vizejs/rspack-plugin/tsrx-loader" },
          ],
        },
      ],
    },
  });
  return new Promise<NonNullable<Parameters<Parameters<typeof compiler.run>[0]>[1]>>(
    (resolve, reject) => {
      compiler.run((error, stats) => {
        compiler.close((closeError) => {
          if (error || closeError || !stats) {
            reject(error ?? closeError ?? new Error("Rspack did not return stats"));
            return;
          }
          resolve(stats);
        });
      });
    },
  );
}

void test("rspack: SWC and final bundle retain original UTF-8/CRLF native TSRX positions", async (t) => {
  const root = project({
    "MapBadge.tsrx": mappedTsrxSource,
    "entry.js": 'export { MapBadge } from "./MapBadge.tsrx";\n',
  });
  try {
    const stats = await compile(root, true);
    t.assert.equal(stats.hasErrors(), false, JSON.stringify(stats.toJson({ errors: true }).errors));
    const code = fs.readFileSync(path.join(root, "dist/bundle.mjs"), "utf8");
    const map = fs.readFileSync(path.join(root, "dist/bundle.mjs.map"), "utf8");
    assertOriginalTsrxPoint(code, map, "rspack");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("rspack: a .tsrx module loads through the native entry and renders", async (t) => {
  const root = project({
    "Counter.tsrx": counter,
    "entry.js": 'export { Counter } from "./Counter.tsrx";\n',
  });
  try {
    const stats = await compile(root);
    t.assert.equal(stats.hasErrors(), false, JSON.stringify(stats.toJson({ errors: true }).errors));
    const file = path.join(root, "Counter.tsrx");
    const native = compileTsrx(counter, { filename: file, target: "dom" });
    t.assert.deepEqual(native.errors, []);
    const loaded = Array.from(stats.compilation.modules).find(
      (module) => "resource" in module && module.resource === file,
    );
    t.assert.ok(loaded, "the .tsrx module is part of the compilation");
    const { Counter } = (await import(
      pathToFileURL(path.join(root, "dist", "bundle.mjs")).href
    )) as { Counter: object };
    const { createSSRApp } = (await import(pathToFileURL(vueRuntime).href)) as typeof import("vue");
    const { renderToString } = (await import(pathToFileURL(serverRenderer).href)) as {
      renderToString: (app: unknown) => Promise<string>;
    };
    t.assert.equal(
      await renderToString(createSSRApp(Counter, { title: "clicks", step: 1 })),
      '<section><h1>CLICKS</h1><span class="label">clicks: 0</span><button>add</button><p class="none">none</p></section>',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("rspack: a refused .tsrx module fails the build with every diagnostic", async (t) => {
  const root = project({
    "App.tsrx": "export const app = () => <p>hi</p>;\n",
    "entry.js": 'export { app } from "./App.tsrx";\n',
  });
  try {
    const stats = await compile(root);
    const errors = stats.toJson({ all: false, errors: true }).errors ?? [];
    t.assert.equal(errors.length, 1);
    // Rspack indents the loader error's lines under its own frame.
    const message = errors[0]?.message ?? "";
    t.assert.match(message, /\[vize\] TSRX compilation failed in .*App\.tsrx:\n/);
    t.assert.match(
      message,
      /- .*App\.tsrx:1:26 \[unsupported\] OutsideComponent is not emitted for the DOM target yet\n/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("rspack: requested maps accept a type-only module before final tree shaking", async (t) => {
  const root = project({ "OnlyTypes.tsrx": typeOnlyTsrxSource, "entry.js": typeOnlyEntry });
  try {
    await assertTypeOnlyModuleMaps(compileTsrx, path.join(root, "OnlyTypes.tsrx"), "rspack");
    const stats = await compile(root, true);
    t.assert.equal(stats.hasErrors(), false, JSON.stringify(stats.toJson({ errors: true }).errors));
    const code = fs.readFileSync(path.join(root, "dist/bundle.mjs"), "utf8");
    const map = fs.readFileSync(path.join(root, "dist/bundle.mjs.map"), "utf8");
    await assertTypeOnlyBundle(root, code, map, "rspack", vueRuntime);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
