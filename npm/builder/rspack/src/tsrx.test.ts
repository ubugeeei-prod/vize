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
import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import "./test/setup.ts";
import { packageLoaderAliases, workspaceRoot } from "./test/helpers.ts";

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

function compile(root: string, devtool: false | "source-map" = false) {
  const compiler = rspack({
    mode: "development",
    devtool,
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

void test("rspack: standard devtool composes authored TSRX maps through SWC and the bundle", async (t) => {
  const source = [
    'const sentinel = "🌸";',
    "export function Panel({ label: text = 'snow', ...attrs }: { label?: string }) @{",
    "  const upper = text.toUpperCase();",
    '  <section class="panel-marker" {...attrs}>{text}</section>',
    "}",
    "export { sentinel };",
    "",
  ].join("\r\n");
  const root = project({
    "Panel.tsrx": source,
    "entry.js": 'export { Panel, sentinel } from "./Panel.tsrx";\n',
  });
  try {
    const stats = await compile(root, "source-map");
    t.assert.equal(stats.hasErrors(), false, JSON.stringify(stats.toJson({ errors: true }).errors));
    const code = fs.readFileSync(path.join(root, "dist", "bundle.mjs"), "utf8");
    const map = fs.readFileSync(path.join(root, "dist", "bundle.mjs.map"), "utf8");
    const trace = new TraceMap(map);
    t.assert.ok(trace.sourcesContent?.includes(source));
    const at = (offset: number) => {
      t.assert.ok(offset >= 0);
      const prefix = code.slice(0, offset);
      return originalPositionFor(trace, {
        line: prefix.split("\n").length,
        column: offset - prefix.lastIndexOf("\n") - 1,
      });
    };
    const host = at(code.indexOf("sentinel ="));
    t.assert.ok(host.source?.endsWith("Panel.tsrx"));
    t.assert.equal(host.line, 1);
    t.assert.equal(host.column, source.indexOf("sentinel"));
    const setup = at(code.indexOf("__props.label.toUpperCase"));
    t.assert.ok(setup.source?.endsWith("Panel.tsrx"));
    t.assert.equal(setup.line, 3);
    t.assert.equal(setup.column, "  const upper = ".length);
    for (const synthetic of ["inheritAttrs:", "default:"]) {
      t.assert.equal(at(code.indexOf(synthetic)).source, null, synthetic);
    }
    // The final source map also keeps unproven markup rewrites unmapped.
    t.assert.equal(at(code.lastIndexOf("__props.label")).source, null);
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
