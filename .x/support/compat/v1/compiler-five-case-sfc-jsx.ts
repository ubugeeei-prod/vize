import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { SourceMapV3 } from "../../../../npm/builder/shared/source-map.ts";

// This module loads the candidate source dynamically, just as the independent
// compiler/runtime APIs are loaded. Describe the consumed boundary here;
// the builder's own project checks its complete implementation after SDK generation.
export interface SfcJsxConsumer {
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
    options: {
      ssr: boolean;
      compiled: Pick<CompiledSfc, "code" | "scopeId" | "hasScoped">;
      source: string;
    },
  ): { code: string; map: SourceMapV3 | null };
}
export interface CompiledSfc extends Record<string, unknown> {
  code: string;
  map?: string;
  scopeId: string;
  hasScoped: boolean;
}
export interface AssemblyOptions {
  isProduction: boolean;
  isDev: false;
  ssr: false;
  extractCss: false;
  customElement: false;
  filePath: string;
}
export interface SfcCompiler {
  compileFile(
    file: string,
    cache: Map<string, CompiledSfc>,
    options: Record<string, unknown>,
    source: string,
  ): CompiledSfc;
}
export interface SfcAssembler {
  generateOutputWithMap(
    compiled: CompiledSfc,
    options: AssemblyOptions,
  ): { code: string; map: SourceMapV3 | null };
}

export interface SfcJsxPacket {
  compiledModule: CompiledSfc | null;
  assemblyOptions: AssemblyOptions | null;
  assembledModule: { code: string; map: SourceMapV3 | null } | null;
  nativeModule: { code: string; map: SourceMapV3 | null } | null;
}

/** Where the plugin reports a JSX failure, read from its source so an edit above it is not a change. */
export function sfcJsxFailureSite(root: string) {
  const sourceURL = path.join(root, "npm/builder/vite/src/plugin/sfc-jsx.ts");
  const sites = readFileSync(sourceURL, "utf8")
    .split(/\r?\n/u)
    .flatMap((text, index) => {
      const prefix = /^( *throw new )VizeSfcCompileError\($/u.exec(text)?.[1];
      return prefix === undefined ? [] : [{ line: index + 1, column: prefix.length + 1 }];
    });
  assert.equal(sites.length, 1, "one JSX failure site");
  return { sourceURL, ...sites[0]! };
}

/**
 * Compile, assemble and lower one JSX SFC the way the Vite plugin does.
 *
 * The plugin's own tests run this against its real functions, so a changed
 * signature fails there and not first in the qualification.
 */
export function lowerSfcJsxLikePlugin(
  {
    product,
    compiler,
    assembler,
  }: { product: SfcJsxConsumer; compiler: SfcCompiler; assembler: SfcAssembler },
  packet: SfcJsxPacket,
  input: {
    filename: string;
    lang: "jsx" | "tsx";
    source: string;
    production: boolean;
    vapor: boolean;
    log: (level: string) => (...args: unknown[]) => void;
  },
): void {
  const { filename, lang, source, production, vapor, log } = input;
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
    { lang, line: 1 },
    assembled,
    { ssr: false, compiled, source },
  );
}
