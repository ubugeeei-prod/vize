// Execute untouched source-built SFC modules and independent Vue output in a pinned real runtime.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { asArray, asRecord, asString, at, readJson } from "../../../tools/support/json-value.ts";

interface Element {
  innerHTML: string;
  textContent: string | null;
  appendChild(element: Element): void;
  querySelector(selector: string): Element | null;
  click(): void;
  remove(): void;
}
interface WindowHost {
  document: { body: Element; createElement(tag: string): Element };
  [key: string]: unknown;
}
interface Runtime {
  createVaporApp(component: unknown): { mount(element: Element): void; unmount(): void };
  nextTick(): Promise<void>;
}
interface Compiler {
  parse(
    source: string,
    options: Record<string, unknown>,
  ): { descriptor: unknown; errors: unknown[] };
  compileScript(
    descriptor: unknown,
    options: Record<string, unknown>,
  ): { content: string; bindings: unknown };
  compileTemplate(options: Record<string, unknown>): { code: string; errors: unknown[] };
}

const [capturePath, fixtureRuntime, output, mode] = process.argv.slice(2);
assert.ok(capturePath && fixtureRuntime && output);
assert.ok(mode === "development" || mode === "production");
assert.equal(fs.existsSync(output), false, "every runtime process retains a fresh observation");
fs.mkdirSync(output, { recursive: true });
const require = createRequire(path.join(fixtureRuntime, "package.json"));
for (const [name, expected] of [
  ["vue", "3.6.0-rc.19"],
  ["@vue/compiler-sfc", "3.6.0-rc.19"],
  ["happy-dom", "21.0.4"],
])
  assert.equal(at(require(`${name}/package.json`) as unknown, "version"), expected);
const compilerValue: unknown = require("@vue/compiler-sfc");
for (const name of ["parse", "compileScript", "compileTemplate"])
  assert.equal(typeof at(compilerValue, name), "function");
const compiler = compilerValue as Compiler;
const Window = at(require("happy-dom") as unknown, "Window");
assert.equal(typeof Window, "function");
const window = new (Window as new () => WindowHost)();
for (const key of [
  "document",
  "navigator",
  "Node",
  "Element",
  "HTMLElement",
  "SVGElement",
  "Text",
  "Comment",
  "DocumentFragment",
  "Event",
  "MouseEvent",
  "CustomEvent",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
])
  Object.defineProperty(globalThis, key, {
    value: window[key],
    configurable: true,
    writable: true,
  });
Object.defineProperty(globalThis, "window", { value: window, configurable: true, writable: true });
const vueRoot = path.dirname(require.resolve("vue/package.json"));
const runtimePath = path.join(
  vueRoot,
  "dist",
  `vue.runtime-with-vapor.esm-browser${mode === "production" ? ".prod" : ""}.js`,
);
const runtimeBytes = fs.readFileSync(runtimePath);
// The exact browser bundle is copied unchanged to an explicit ESM filename for Node 24.
const runtimeModule = path.join(output, "vue-runtime.mjs");
fs.writeFileSync(runtimeModule, runtimeBytes);
assert.deepEqual(fs.readFileSync(runtimeModule), runtimeBytes);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "vue") return { url: pathToFileURL(runtimeModule).href, shortCircuit: true };
    return next(specifier, context);
  },
});
const runtimeValue: unknown = await import(pathToFileURL(runtimeModule).href);
assert.equal(typeof at(runtimeValue, "createVaporApp"), "function");
assert.equal(typeof at(runtimeValue, "nextTick"), "function");
const runtime = runtimeValue as Runtime;
const capture = asRecord(readJson(capturePath));
assert.equal(capture.kind, "source-rust-sfc-adapter");
const sourceHead = asString(capture.sourceHead);
assert.match(sourceHead, /^[a-f0-9]{40}$/u);
if (process.env.GITHUB_SHA) assert.equal(sourceHead, process.env.GITHUB_SHA);
const fixtureRoot = path.dirname(fixtureRuntime);
const inputs = asRecord(readJson(path.join(fixtureRoot, "inputs.json")));
const expected = asRecord(readJson(path.join(fixtureRoot, "modules.expected.json")));
const originals = asArray(inputs.fixtures).map((value) => asRecord(value));
const packets = asArray(capture.fixtures).map((value) => asRecord(value));
assert.equal(packets.length, 13);
assert.deepEqual(
  packets.map((row) => row.id),
  originals.map((row) => row.id),
);
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const observations: unknown[] = [];

async function mount(file: string, id: string, lane: string) {
  const module: unknown = await import(pathToFileURL(file).href);
  const component = at(module, "default");
  assert.ok(component);
  const warnings: string[] = [],
    consoleErrors: string[] = [],
    errors: string[] = [];
  const warn = console.warn,
    error = console.error;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  console.error = (...args: unknown[]) => consoleErrors.push(args.map(String).join(" "));
  const container = window.document.createElement("main");
  window.document.body.appendChild(container);
  const app = runtime.createVaporApp(component);
  let atMount = 0,
    afterClick = 0,
    mountedHtml = "",
    clickedHtml = "",
    buttonText: string | null = null;
  try {
    app.mount(container);
    await runtime.nextTick();
    atMount = warnings.length;
    mountedHtml = container.innerHTML;
    const button = container.querySelector("button");
    assert.ok(button, `${id}/${lane}: original button mounts`);
    buttonText = button.textContent;
    button.click();
    await runtime.nextTick();
    afterClick = warnings.length - atMount;
    clickedHtml = container.innerHTML;
  } catch (failure) {
    errors.push(String(failure));
  } finally {
    try {
      app.unmount();
    } catch (failure) {
      errors.push(String(failure));
    }
    console.warn = warn;
    console.error = error;
    container.remove();
  }
  const result = {
    id,
    lane,
    mode,
    atMount,
    afterClick,
    warnings,
    consoleErrors,
    errors,
    buttonText,
    mountedHtml,
    clickedHtml,
  };
  observations.push(result);
  fs.appendFileSync(path.join(output, "runtime-raw.jsonl"), JSON.stringify(result) + "\n");
  assert.deepEqual(errors, [], `${id}/${lane}: runtime errors`);
  assert.deepEqual(consoleErrors, [], `${id}/${lane}: console errors`);
  assert.deepEqual(warnings, [], `${id}/${lane}: complete Vue warnings`);
  assert.equal(buttonText, "go", `${id}/${lane}: authored visible text`);
}

for (let index = 0; index < packets.length; index++) {
  const packet = packets[index]!;
  const input = originals[index]!;
  const id = asString(packet.id),
    source = asString(packet.source),
    filename = asString(packet.filename);
  assert.equal(source, input.source);
  assert.equal(hash(source), input.sha256);
  assert.equal(packet.sha256, input.sha256);
  const directory = path.join(output, id);
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory, "original.vue.txt"), source);
  for (const prod of [false, true]) {
    const key = prod ? "prod" : "dev";
    const native = asString(packet[key]);
    assert.equal(native, at(expected, id, key), `${id}/${key}: whole original capture`);
    fs.writeFileSync(path.join(directory, `native-${key}.mjs`), native);
    const parsed = compiler.parse(source, { filename });
    assert.deepEqual(parsed.errors, []);
    const script = compiler.compileScript(parsed.descriptor, {
      id,
      inlineTemplate: prod,
      isProd: prod,
    });
    if (prod) fs.writeFileSync(path.join(directory, "vue-prod.mjs"), script.content);
    else {
      const template = compiler.compileTemplate({
        source: at(parsed.descriptor, "template", "content"),
        filename,
        id,
        vapor: true,
        compilerOptions: { bindingMetadata: script.bindings },
      });
      assert.deepEqual(template.errors, []);
      fs.writeFileSync(path.join(directory, "vue-script.mjs"), script.content);
      fs.writeFileSync(path.join(directory, "vue-template.mjs"), template.code);
      fs.writeFileSync(
        path.join(directory, "vue-dev.mjs"),
        'import script from "./vue-script.mjs";\nimport { render } from "./vue-template.mjs";\nexport default { ...script, render };\n',
      );
    }
  }
  for (const key of mode === "development" ? ["dev", "prod"] : ["prod"])
    for (const lane of ["native", "vue"])
      await mount(path.join(directory, `${lane}-${key}.mjs`), id, `${lane}-${key}`);
}
const malformed = asRecord(capture.malformed);
assert.equal(malformed.source, inputs.malformed);
assert.ok(asArray(malformed.errors).length > 0);
const broken = compiler.parse(asString(malformed.source), { filename: "broken.vue" });
assert.ok(broken.errors.length > 0, "the independent compiler reads the original malformed source");
const result = {
  scope:
    "Original source-built Rust SFC adapter modules mounted against the independently compiled reported Vue cohort; no NAPI, SSR, performance or whole-product credit.",
  sourceHead,
  mode,
  captureSha256: hash(fs.readFileSync(capturePath)),
  runtime: { version: "3.6.0-rc.19", bytes: runtimeBytes.length, sha256: hash(runtimeBytes) },
  lockSha256: hash(fs.readFileSync(path.join(fixtureRuntime, "package-lock.json"))),
  rows: observations,
  malformed: { native: malformed.errors, vue: broken.errors.map(String) },
};
fs.writeFileSync(path.join(output, "receipt.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify({ sourceHead, mode, captures: observations.length }));
