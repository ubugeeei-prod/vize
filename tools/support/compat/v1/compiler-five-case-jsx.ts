import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pinCompilerImport } from "./compiler-import-hook.ts";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

import type {
  JsxCompileOptionsNapi,
  JsxCompileResultNapi,
  SfcCompileOptionsNapi,
  SfcCompileResultNapi,
} from "../../../../npm/native/index.js";
import type { SourceMapV3 } from "../../../../npm/builder/shared/source-map.ts";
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
      mergedOptions: { jsxMode: "vdom" | "vapor"; jsxCompat: "native"; vapor: boolean };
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
    options: { ssr: boolean; compiledCode: string },
  ): { code: string; map: SourceMapV3 | null };
}
interface CompiledSfc extends Record<string, unknown> {
  code: string;
  map?: string;
  scopeId: string;
  hasScoped: boolean;
}
interface AssemblyOptions {
  isProduction: boolean;
  isDev: false;
  ssr: false;
  extractCss: false;
  customElement: false;
  filePath: string;
}
interface SfcCompiler {
  compileFile(
    file: string,
    cache: Map<string, CompiledSfc>,
    options: Record<string, unknown>,
    source: string,
  ): CompiledSfc;
}
interface SfcAssembler {
  generateOutputWithMap(
    compiled: CompiledSfc,
    options: AssemblyOptions,
  ): { code: string; map: SourceMapV3 | null };
}
export interface SfcNativeCall {
  source: string;
  options: SfcCompileOptionsNapi | null;
  result: SfcCompileResultNapi | null;
  failure: unknown;
}
export interface JsxNativeCall {
  source: string;
  options: JsxCompileOptionsNapi | null;
  result: JsxCompileResultNapi | null;
  failure: unknown;
}
export interface JsxConsumerPacket {
  nativeSfcCalls: SfcNativeCall[];
  compiledModule: CompiledSfc | null;
  assemblyOptions: AssemblyOptions | null;
  assembledModule: { code: string; map: SourceMapV3 | null } | null;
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
    nativeSfcCalls: [],
    compiledModule: null,
    assemblyOptions: null,
    assembledModule: null,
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
  vapor: boolean,
  modules: string,
) {
  const require = createRequire(path.join(runtimeDirectory, "package.json"));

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
  const transform = vapor
    ? (
        require("vue-jsx-vapor/api") as {
          transformVueJsxVapor: (
            code: string,
            id: string,
            options: object,
            map: boolean,
          ) => { code: string; map: string };
        }
      ).transformVueJsxVapor
    : null;
  const vaporHook = vapor
    ? pinCompilerImport(
        "/vue-jsx-vapor/vapor",
        path.join(path.dirname(require.resolve("@vue-jsx-vapor/runtime")), "vapor.js"),
        modules,
      )
    : null;
  const versions = vapor
    ? { vueJsxVapor: version("vue-jsx-vapor") }
    : {
        babel: version("@babel/core"),
        vueJsx: version("@vue/babel-plugin-jsx"),
        syntaxTypescript: version("@babel/plugin-syntax-typescript"),
      };
  assert.deepEqual(
    versions,
    vapor
      ? { vueJsxVapor: "3.2.26" }
      : { babel: "7.29.0", vueJsx: "2.0.1", syntaxTypescript: "7.28.6" },
  );
  const original = native.compileJsx;
  const originalSfc = native.compileSfc;
  let active: JsxNativeCall[] | null = null;
  let activeSfc: SfcNativeCall[] | null = null;
  const captureSfc = (source: string, options?: SfcCompileOptionsNapi): SfcCompileResultNapi => {
    const call: SfcNativeCall = {
      source,
      options: structuredClone(options ?? null),
      result: null,
      failure: null,
    };
    try {
      const result = originalSfc(source, options);
      call.result = structuredClone(result);
      return result;
    } catch (error) {
      call.failure = compilerDiagnostic(error, stacks);
      throw error;
    } finally {
      activeSfc?.push(call);
    }
  };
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
  assert.ok(Reflect.set(native, "compileSfc", captureSfc));
  const hook = pinCompilerImport(
    "@vizejs/native",
    path.join(nativeDirectory, "index.js"),
    path.join(root, "npm/builder/vite/src"),
  );
  const product = (await import(
    pathToFileURL(path.join(root, "npm/builder/vite/src/plugin/sfc-jsx.ts")).href
  )) as SfcJsxConsumer;
  const compiler = (await import(
    pathToFileURL(path.join(root, "npm/builder/vite/src/compiler.ts")).href
  )) as SfcCompiler;
  const assembler = (await import(
    pathToFileURL(path.join(root, "npm/builder/vite/src/utils/index.ts")).href
  )) as SfcAssembler;

  function lowerNative(
    packet: JsxConsumerPacket,
    filename: string,
    sourceKind: VdomSourceKind,
    source: string,
    production: boolean,
  ): void {
    const messages = packet.nativeMessages;
    const log =
      (level: string) =>
      (...args: unknown[]) => {
        messages.push({ level, args: structuredClone(args) });
      };
    active = packet.nativeCalls;
    activeSfc = packet.nativeSfcCalls;
    try {
      const compiled = compiler.compileFile(
        filename,
        new Map(),
        {
          sourceMap: true,
          templateSourceMap: true,
          inlineTemplate: true,
          isProd: production,
          ...(vapor ? { vapor: true } : {}),
        },
        source,
      );
      packet.compiledModule = structuredClone(compiled);
      const assemblyOptions: AssemblyOptions = {
        isProduction: production,
        isDev: false,
        ssr: false,
        extractCss: false,
        customElement: false,
        filePath: filename,
      };
      packet.assemblyOptions = structuredClone(assemblyOptions);
      const assembled = assembler.generateOutputWithMap(compiled, assemblyOptions);
      packet.assembledModule = structuredClone(assembled);
      packet.nativeModule = product.lowerSfcJsx(
        {
          mergedOptions: { jsxMode: vapor ? "vapor" : "vdom", jsxCompat: "native", vapor },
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
        assembled,
        { ssr: false, compiledCode: compiled.code },
      );
    } catch (error) {
      packet.nativeFailure = compilerDiagnostic(error, stacks);
    } finally {
      active = null;
      activeSfc = null;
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
      if (transform) {
        const result = transform(
          code,
          sourceFilename + "?vapor=true",
          process.versions.bun ? { compiler: { runtimeModuleName: "vue-jsx-vapor/vapor" } } : {},
          true,
        );
        assert.ok(result.code && result.map);
        packet.referenceModule = { code: result.code, map: JSON.parse(result.map) };
        return;
      }
      const babel = require("@babel/core") as BabelApi;
      const vueJsx = require("@vue/babel-plugin-jsx");
      const tsSyntax = require("@babel/plugin-syntax-typescript");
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
      hook?.deregister();
      vaporHook?.deregister();
      assert.ok(Reflect.set(native, "compileJsx", original));
      assert.ok(Reflect.set(native, "compileSfc", originalSfc));
    },
  };
}
