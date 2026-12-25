import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pinCompilerImport } from "./compiler-import-hook.ts";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { SfcCompileResultNapi } from "../../../../npm/native/index.js";
import type { V1Case } from "./support-matrix.ts";
import type { CompilerBackend } from "./compiler-five-case-plan.ts";

interface Element {
  innerHTML: string;
  querySelector(name: string): { click(): void } | null;
  remove(): void;
}
interface FixtureWindow extends Record<string, unknown> {
  document: {
    createElement(name: string): Element;
    body: { appendChild(element: Element): void };
  };
}
interface VueRuntime {
  createApp: (component: unknown) => { mount(element: Element): void; unmount(): void };
  createVaporApp?: (component: unknown) => { mount(element: Element): void; unmount(): void };
  nextTick(): Promise<void>;
}
interface ReferenceCompiler {
  parse(source: string, options: { filename: string }): { descriptor: unknown; errors: unknown[] };
  compileScript(descriptor: unknown, options: Record<string, unknown>): { content: string };
}
interface Position {
  line: number;
  column: number;
}
interface TraceApi {
  TraceMap: new (source: string) => unknown;
  generatedPositionFor(
    map: unknown,
    position: Position & { source: string },
  ): { line: number | null; column: number | null };
  originalPositionFor(
    map: unknown,
    position: Position,
  ): { source: string | null; line: number | null; column: number | null };
}

export interface RuntimePacket {
  mounted: string | null;
  clicked: string | null;
  unmounted: string | null;
  warnings: string[][];
  error: unknown;
}

export function authoredPosition(source: string, offset: number): Position {
  const lines = source.slice(0, offset).split("\n");
  return { line: lines.length, column: lines.at(-1)!.length };
}

export function authoredOffset(source: string, line: number, column: number): number {
  const lines = source.split("\n");
  assert.ok(line > 0 && line <= lines.length && column >= 0);
  return lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0) + column;
}

export function compilerDiagnostic(error: unknown, stacks?: string[]): unknown {
  if (!(error instanceof Error)) return error;
  if (error.stack) stacks?.push(error.stack);
  // Stack frames describe the adapter's filesystem, not authored diagnostics.
  // The raw process attempt is retained separately, including any stderr.
  return Object.fromEntries([
    ["name", error.name],
    ["message", error.message],
    ...Object.getOwnPropertyNames(error)
      .filter((key) => !["stack", "name", "message"].includes(key))
      .map((key) => [key, Reflect.get(error, key)]),
  ]);
}

export async function compilerRuntime(
  directory: string,
  modules: string,
  stacks: string[] = [],
  backend: CompilerBackend = "vdom",
) {
  const require = createRequire(path.join(directory, "package.json"));
  const version = (name: string) =>
    JSON.parse(readFileSync(require.resolve(`${name}/package.json`), "utf8")).version as string;
  const vapor = backend === "vapor";
  assert.equal(version("vue"), vapor ? "3.6.0-rc.19" : "3.5.42");
  assert.equal(version("@vue/compiler-sfc"), vapor ? "3.6.0-rc.19" : "3.5.35");
  if (vapor) assert.equal(version("@vue/compiler-vapor"), "3.6.0-rc.19");
  assert.equal(version("happy-dom"), "21.0.4");
  const compiler = require("@vue/compiler-sfc") as ReferenceCompiler;
  const trace = require("@jridgewell/trace-mapping") as TraceApi;
  const { Window } = require("happy-dom") as { Window: new () => FixtureWindow };
  const window = new Window();
  if (vapor && process.versions.bun) {
    // Happy DOM under Bun leaves these Window intrinsics uninitialized.
    // Use the constructors of this worker without replacing its DOM classes.
    for (const key of ["Array", "String"] as const) {
      if (window[key] === undefined) window[key] = globalThis[key];
      assert.equal(typeof window[key], "function");
    }
  }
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
  Object.defineProperty(globalThis, "window", {
    value: window,
    configurable: true,
    writable: true,
  });
  const runtimeFile = path.join(
    path.dirname(require.resolve("vue/package.json")),
    vapor ? "dist/vue.runtime-with-vapor.esm-browser.js" : "dist/vue.runtime.esm-browser.js",
  );
  const hook = pinCompilerImport("vue", runtimeFile, modules);
  const vue = (await import(pathToFileURL(runtimeFile).href)) as VueRuntime;
  const createApp = vapor ? vue.createVaporApp : vue.createApp;
  assert.equal(typeof createApp, "function", "the actual requested renderer must be exported");

  async function mount(code: string, output: string): Promise<RuntimePacket> {
    if (process.versions.bun) {
      // Bun caches directory entries on first import. Give every generated
      // module a fresh directory so later writes are visible to the loader.
      mkdirSync(output + ".d");
      output = path.join(output + ".d", path.basename(output));
    }
    writeFileSync(output, code);
    const warnings: string[][] = [];
    const packet: RuntimePacket = {
      mounted: null,
      clicked: null,
      unmounted: null,
      warnings,
      error: null,
    };
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String));
    };
    const container = window.document.createElement("div");
    window.document.body.appendChild(container);
    let app: ReturnType<VueRuntime["createApp"]> | undefined;
    try {
      const component = (await import(pathToFileURL(output).href)) as { default: unknown };
      app = createApp!(component.default);
      app.mount(container);
      await vue.nextTick();
      packet.mounted = container.innerHTML;
      const button = container.querySelector("button");
      assert.ok(button, "compiled component must mount its button");
      button.click();
      await vue.nextTick();
      packet.clicked = container.innerHTML;
      app.unmount();
      app = undefined;
      packet.unmounted = container.innerHTML;
    } catch (error) {
      packet.error = compilerDiagnostic(error, stacks);
    } finally {
      if (app) {
        try {
          app.unmount();
        } catch (error) {
          packet.error ??= compilerDiagnostic(error, stacks);
        }
      }
      console.warn = originalWarn;
      container.remove();
    }
    return packet;
  }

  function reference(source: string, filename: string, production: boolean) {
    const parsed = compiler.parse(source, { filename });
    if (parsed.errors.length)
      return {
        code: null,
        errors: parsed.errors.map((error) => compilerDiagnostic(error, stacks)),
      };
    try {
      return {
        code: compiler.compileScript(parsed.descriptor, {
          id: "v1-probe",
          inlineTemplate: true,
          isProd: production,
        }).content,
        errors: [],
      };
    } catch (error) {
      return { code: null, errors: [compilerDiagnostic(error, stacks)] };
    }
  }

  function sourceMap(source: string, filename: string, result: { code: string; map?: string }) {
    assert.equal(typeof result.map, "string", "every probe requests an authored module map");
    const map = JSON.parse(result.map!);
    assert.deepEqual(map.sources, [filename]);
    assert.deepEqual(map.sourcesContent, [source]);
    assert.equal(map.file, filename);
    const offset = source.indexOf("count = ref");
    assert.ok(offset >= 0);
    const authored = authoredPosition(source, offset);
    const decoded = new trace.TraceMap(result.map!);
    const generated = trace.generatedPositionFor(decoded, { source: filename, ...authored });
    assert.ok(
      generated.line !== null && generated.column !== null,
      "declaration must map into generated code",
    );
    const inverse = trace.originalPositionFor(decoded, {
      line: generated.line,
      column: generated.column,
    });
    assert.deepEqual(inverse, { source: filename, ...authored, name: null });
    const generatedLine = result.code.split("\n")[generated.line - 1]!;
    assert.equal(generatedLine.slice(generated.column, generated.column + 5), "count");
    return { authored, generated, inverse };
  }

  return {
    mount,
    reference,
    sourceMap,
    versions: {
      compiler: version("@vue/compiler-sfc"),
      vue: version("vue"),
      happyDom: version("happy-dom"),
      ...(vapor ? { compilerVapor: version("@vue/compiler-vapor") } : {}),
    },
    close: () => hook?.deregister(),
  };
}

export function assertCompilerErrors(
  source: string,
  kind: V1Case,
  result: SfcCompileResultNapi,
  backend: CompilerBackend = "vdom",
) {
  assert.deepEqual(result.warnings, []);
  if (kind !== "negative" && kind !== "malformed-edit") {
    assert.deepEqual(result.errors, []);
    assert.equal(result.errorDetails, undefined);
    return;
  }
  assert.equal(result.errors.length, 1);
  assert.equal(result.errorDetails?.length, 1);
  const detail = result.errorDetails![0]!;
  if (backend === "vapor") {
    // Vapor's existing public SFC contract is an aggregate error covering the
    // authored template content. Preserve its message/code/range verbatim.
    const reason =
      kind === "negative"
        ? "v-else/v-else-if has no adjacent v-if."
        : "Error parsing JavaScript expression: invalid expression";
    const message = `Vapor template compilation errors: ${JSON.stringify([reason])}`;
    assert.equal(detail.code, "VAPOR_TEMPLATE_ERROR");
    assert.equal(detail.message, message);
    assert.deepEqual(result.errors, [message]);
    const start = authoredOffset(source, detail.line!, detail.column!);
    const end = authoredOffset(source, detail.endLine!, detail.endColumn!);
    const template = source.indexOf("<template>") + "<template>".length;
    assert.ok(template >= "<template>".length);
    assert.equal(start, template);
    assert.equal(end, source.indexOf("</template>"));
    return;
  }
  assert.equal(detail.code, kind === "negative" ? "VElseNoAdjacentIf" : "InvalidExpression");
  const start = authoredOffset(source, detail.line!, detail.column!);
  const end = authoredOffset(source, detail.endLine!, detail.endColumn!);
  assert.equal(source.slice(start, end), kind === "negative" ? "v-else" : "count +");
}
