import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const [rootArgument, version] = process.argv.slice(2);
if (!rootArgument || !version) throw new Error("usage: node published-vite-ce-smoke.mjs FRESH_CONSUMER_ROOT EXACT_VERSION");
const root = path.resolve(rootArgument);
const require = createRequire(path.join(root, "package.json"));
const packagePath = path.join(root, "node_modules/@vizejs/vite-plugin/package.json");
const metadata = JSON.parse(await fs.readFile(packagePath, "utf8"));
assert.equal(metadata.version, version);
const { build } = await import(pathToFileURL(require.resolve("vite")).href);
const { default: vize } = await import(pathToFileURL(require.resolve("@vizejs/vite-plugin")).href);
const fixture = path.join(root, "node_modules/vize-qa-widget");
const sourceDir = path.join(root, "qa-14434");
await fs.mkdir(fixture, { recursive: true });
await fs.mkdir(sourceDir, { recursive: true });
await fs.writeFile(path.join(fixture, "package.json"), JSON.stringify({ name: "vize-qa-widget", private: true, version: "0.0.0", type: "module" }));
await fs.writeFile(path.join(fixture, "Widget.ce.vue"), "<template><button>click</button></template><style>button{color:red}</style>\n");
await fs.writeFile(path.join(sourceDir, "entry.ts"), 'export { default } from "vize-qa-widget/Widget.ce.vue";\n');
const outDir = path.join(sourceDir, "dist");
await build({
  root,
  configFile: false,
  plugins: [vize()],
  build: {
    outDir,
    emptyOutDir: false,
    minify: false,
    cssMinify: false,
    lib: { entry: path.join(sourceDir, "entry.ts"), name: "Widget", formats: ["es"], fileName: () => "widget.mjs" },
    rollupOptions: { external: ["vue"] },
  },
});
const { default: component } = await import(pathToFileURL(path.join(outDir, "widget.mjs")).href);
assert.ok(component && (typeof component === "object" || typeof component === "function"));
const styles = component.styles ?? null;
const observed = Array.isArray(styles) && styles.length === 1 && styles[0] === "button{color:red}"
  ? "fixed-green" : styles === null ? "known-red" : "unexpected";
const result = { version, regression: "#14434", styles, observed };
await fs.writeFile(path.join(sourceDir, "result.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result));
