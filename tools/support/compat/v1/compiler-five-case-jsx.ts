import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

import type { JsxCompileOptionsNapi, JsxCompileResultNapi } from "../../../../npm/native/index.js";
import { parseSourceMap, type SourceMapV3 } from "../../../../npm/builder/shared/source-map.ts";
import type { VdomSourceKind } from "./compiler-five-case-plan.ts";
import { compilerDiagnostic } from "./compiler-five-case-runtime.ts";

interface BabelApi {
  transformSync(
    code: string,
    options: Record<string, unknown>,
  ): { code: string | null; map: unknown } | null;
}
// This module loads the candidate source dynamically, just as the independent
// compiler/runtime APIs are loaded. Describe the consumed boundary here;
// the builder's own project checks its complete implementation after SDK generation.
interface SfcJsxConsumer {
  lowerSfcJsx(
    state: {
      mergedOptions: { jsxMode: "vdom"; jsxCompat: "native"; vapor: false };
      logger: {
        info(...args: unknown[]): void;
        warn(...args: unknown[]): void;
        warnOnce(...args: unknown[]): void;
        error(...args: unknown[]): void;
        clearScreen(): void;
        hasWarned: boolean;
        hasErrorLogged(): boolean;
      };
    },
    file: string,
    script: { lang: "jsx" | "tsx"; line: number },
    emitted: { code: string; map: SourceMapV3 | null },
    options: { ssr: boolean },
  ): { code: string; map: SourceMapV3 | null };
}
export interface JsxNativeCall {
  source: string;
  options: JsxCompileOptionsNapi | null;
  result: JsxCompileResultNapi | null;
  failure: unknown;
}
export interface JsxConsumerPacket {
  nativeCalls: JsxNativeCall[];
  nativeModule: { code: string; map: SourceMapV3 | null } | null;
  nativeFailure: unknown;
  nativeMessages: Array<{ level: string; args: unknown[] }>;
  nativeProbe: unknown;
  referenceModule: { code: string; map: unknown } | null;
  referenceFailure: unknown;
}

export function emptyJsxConsumerPacket(): JsxConsumerPacket {
  return {
    nativeCalls: [],
    nativeModule: null,
    nativeFailure: null,
    nativeMessages: [],
    nativeProbe: null,
    referenceModule: null,
    referenceFailure: null,
  };
}

export async function compilerJsxConsumer(
  root: string,
  nativeDirectory: string,
  native: typeof import("../../../../npm/native/index.js"),
  runtimeDirectory: string,
  stacks: string[],
) {
  const require = createRequire(path.join(runtimeDirectory, "package.json"));
  const babel = require("@babel/core") as BabelApi;
  const vueJsx = require("@vue/babel-plugin-jsx");
  const tsSyntax = require("@babel/plugin-syntax-typescript");
  const version = (name: string) => {
    let directory = path.dirname(require.resolve(name));
    for (;;) {
      const file = path.join(directory, "package.json");
      try {
        const value: { name?: string; version?: string } = JSON.parse(readFileSync(file, "utf8"));
        if (value.name === name) {
          assert.equal(typeof value.version, "string");
          return value.version!;
        }
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      const parent = path.dirname(directory);
      assert.notEqual(parent, directory, `installed package identity: ${name}`);
      directory = parent;
    }
  };
  const versions = {
    babel: version("@babel/core"),
    vueJsx: version("@vue/babel-plugin-jsx"),
    syntaxTypescript: version("@babel/plugin-syntax-typescript"),
  };
  assert.deepEqual(versions, { babel: "7.29.0", vueJsx: "2.0.1", syntaxTypescript: "7.28.6" });
  const original = native.compileJsx;
  let active: JsxNativeCall[] | null = null;
  const capture = (source: string, options?: JsxCompileOptionsNapi): JsxCompileResultNapi => {
    const call: JsxNativeCall = {
      source,
      options: structuredClone(options ?? null),
      result: null,
      failure: null,
    };
    try {
      const result = original(source, options);
      call.result = structuredClone(result);
      return result;
    } catch (error) {
      call.failure = compilerDiagnostic(error, stacks);
      throw error;
    } finally {
      active?.push(call);
    }
  };
  assert.ok(Reflect.set(native, "compileJsx", capture));
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return specifier === "@vizejs/native"
        ? { url: pathToFileURL(path.join(nativeDirectory, "index.js")).href, shortCircuit: true }
        : next(specifier, context);
    },
  });
  const product = (await import(
    pathToFileURL(path.join(root, "npm/builder/vite/src/plugin/sfc-jsx.ts")).href
  )) as SfcJsxConsumer;

  function lowerNative(
    packet: JsxConsumerPacket,
    filename: string,
    sourceKind: VdomSourceKind,
    code: string,
    map: string | undefined,
  ): void {
    const messages = packet.nativeMessages;
    const log =
      (level: string) =>
      (...args: unknown[]) => {
        messages.push({ level, args: structuredClone(args) });
      };
    active = packet.nativeCalls;
    try {
      packet.nativeModule = product.lowerSfcJsx(
        {
          mergedOptions: { jsxMode: "vdom", jsxCompat: "native", vapor: false },
          logger: {
            info: log("info"),
            warn: log("warn"),
            warnOnce: log("warnOnce"),
            error: log("error"),
            clearScreen() {},
            hasWarned: false,
            hasErrorLogged: () => false,
          },
        },
        filename,
        { lang: sourceKind === "sfc-tsx" ? "tsx" : "jsx", line: 1 },
        { code, map: parseSourceMap(map) },
        { ssr: false },
      );
    } catch (error) {
      packet.nativeFailure = compilerDiagnostic(error, stacks);
    } finally {
      active = null;
    }
  }

  function lowerReference(
    packet: JsxConsumerPacket,
    filename: string,
    sourceKind: VdomSourceKind,
    code: string,
  ): void {
    try {
      const lang = sourceKind === "sfc-tsx" ? "tsx" : "jsx";
      const sourceFilename = `${filename}.${lang}`;
      const plugins: unknown[] = [];
      if (lang === "tsx") plugins.push([tsSyntax.default ?? tsSyntax, { isTSX: true }]);
      plugins.push([vueJsx.default ?? vueJsx, {}]);
      const result = babel.transformSync(code, {
        filename: sourceFilename,
        sourceFileName: sourceFilename,
        configFile: false,
        babelrc: false,
        sourceMaps: true,
        plugins,
      });
      assert.ok(result && typeof result.code === "string" && result.map);
      packet.referenceModule = { code: result.code, map: result.map };
    } catch (error) {
      packet.referenceFailure = compilerDiagnostic(error, stacks);
    }
  }
  return {
    versions,
    lowerNative,
    lowerReference,
    close() {
      hook.deregister();
      assert.ok(Reflect.set(native, "compileJsx", original));
    },
  };
}
