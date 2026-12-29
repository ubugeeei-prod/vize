/** Core SFC compilation logic. */

import { createHash } from "node:crypto";
import path from "node:path";
import { resolveVaporIndexedIf } from "@vizejs/builder-shared/vapor-runtime";
import * as native from "@vizejs/native";
import { enqueueSfc, isSingleEdit, type SfcCompilation } from "./sfc-queue.ts";
import { prependMappedJsxCode } from "../../../shared/source-map.ts";
import type {
  CompiledModule,
  JsxCompileResultNapi,
  SfcCompileOptionsNapi,
} from "../types/index.ts";
import {
  generateScopeId,
  collectTemplateAssetUrls,
  toCustomBlockInfo,
  toStyleBlockInfo,
} from "./utils.ts";

export { generateOutput, generateOutputWithMap } from "./output.ts";

const { compileSfc } = native;

const { compileJsx } = native as {
  compileJsx: (source: string, options?: Record<string, unknown>) => JsxCompileResultNapi;
};

/** `.jsx`/`.tsx` Vue components routed to the native JSX compiler. */
export function isJsxFile(filePath: string): boolean {
  return filePath.endsWith(".jsx") || filePath.endsWith(".tsx");
}

/**
 * Prepend a runtime `<style>` injection for plain CSS to a module's output.
 *
 * Mirrors the inline-CSS path the Vite/unplugin integrations use for plain SFC
 * `<style>` blocks: a guarded, idempotent `document.createElement("style")`
 * keyed by a stable id. The JSX compiler already scope-rewrites the CSS (the
 * `data-v-<hash>` attribute is baked into the selectors and the render output),
 * so the content is emitted verbatim (#1495, #1533).
 */
function prependInlineStyleInjection(output: string, css: string, styleKey: string): string {
  const cssCode = JSON.stringify(css);
  const cssId = JSON.stringify(`vize-style-${styleKey}`);
  return `
export const __vize_css__ = ${cssCode};
const __vize_css_id__ = ${cssId};
(function() {
  if (typeof document !== "undefined") {
    let style = document.getElementById(__vize_css_id__);
    if (!style) {
      style = document.createElement("style");
      style.id = __vize_css_id__;
      style.textContent = __vize_css__;
      document.head.appendChild(style);
    } else {
      style.textContent = __vize_css__;
    }
  }
})();
${output}`;
}

interface JsxModuleOptions {
  jsxMode?: "vdom" | "vapor";
  jsxCompat?: "native" | "babel";
  vapor?: boolean;
  sourceMap?: boolean;
}

/** Standalone JSX compilation keeps its inline style fallback. */
export function compileJsxModule(
  filePath: string,
  source: string,
  options: JsxModuleOptions = {},
): { code: string; map: string | null; warnings: string[] } {
  const result = compileJsxSource(filePath, source, options);
  if (result.errors.length > 0) {
    throw new Error(`[vize] Compilation failed for ${filePath}:\n${result.errors.join("\n")}`);
  }
  return emitJsxModule(result);
}

/** Compile the same source for the JavaScript module and its CSS sub-request. */
export function compileJsxSource(filePath: string, source: string, options: JsxModuleOptions) {
  const result = compileJsx(source, {
    filename: filePath,
    lang: filePath.endsWith(".tsx") ? "tsx" : "jsx",
    jsxMode: options.jsxMode,
    jsxCompat: options.jsxCompat,
    vapor: options.vapor ?? false,
    sourceMap: options.sourceMap ?? false,
  });

  const css = (result.scopedStyles ?? []).map((style) => style.css).join("\n");
  return { ...result, css };
}

/** The native JSX compiler has already scoped every block in source order. */
export function emitJsxModule(result: ReturnType<typeof compileJsxSource>, styleRequest?: string) {
  const { css } = result;
  let code = result.code;
  let map = result.map ?? null;
  if (css) {
    const styleKey = result.scopedStyles[0].scopeId.replace(/^data-v-/, "");
    ({ code, map } = prependMappedJsxCode(
      code,
      map,
      styleRequest
        ? `import ${JSON.stringify(styleRequest)};\n`
        : prependInlineStyleInjection("", css, styleKey),
    ));
  }

  return { code, map, warnings: result.warnings };
}

// Compilation Cache

interface CacheEntry {
  generation: number;
  contentHash: string;
  result: CompiledModule;
}

/** Content-hash keyed cache for watch mode. */
let currentCache = new Map<string, CacheEntry>();
let generation = 0;
let pendingByCompilation = new WeakMap<SfcCompilation, Map<string, Promise<CompiledModule>>>();

function computeContentHash(source: string): string {
  return createHash("sha256").update(source).digest("hex").slice(0, 16);
}

/** Clear the compilation cache. Exposed for testing. */
export function clearCompilationCache(): void {
  // In-flight loader requests must not repopulate a cleared cache.
  currentCache = new Map();
  pendingByCompilation = new WeakMap();
}

/** Keep equivalent loader configurations in the same order for both the cache and HMR. */
function resolveNativeOptions(
  compilerOptions: SfcCompileOptionsNapi | undefined,
  overrides: native.SfcCompileOptionsNapi,
): native.SfcCompileOptionsNapi {
  if (!compilerOptions) return overrides;
  const forwarded = Object.entries(compilerOptions)
    .filter(([key]) => !Object.hasOwn(overrides, key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { ...Object.fromEntries(forwarded), ...overrides };
}

interface CompileFileOptions {
  sourceMap?: boolean;
  ssr?: boolean;
  vapor?: boolean;
  compilerOptions?: SfcCompileOptionsNapi;
  isCustomElement?: boolean;
  rootContext?: string;
  isProduction?: boolean;
  /** @see VizeLoaderOptions.transformAssetUrls */
  transformAssetUrls?: boolean | Record<string, string[]>;
}

/** Public callers and single-file edits keep the synchronous path. */
export function compileFile(
  filePath: string,
  source: string,
  options: CompileFileOptions = {},
): CompiledModule {
  const file = prepareFile(filePath, source, options);
  if ("code" in file) return file;
  return finishFile(file, compileSfc(source, file.napiOptions));
}

/** Only loader misses from the same compilation can share a turn. */
export function compileLoaderFile(
  compilation: SfcCompilation | undefined,
  filePath: string,
  source: string,
  options: CompileFileOptions,
): CompiledModule | Promise<CompiledModule> {
  if (!compilation || isSingleEdit(compilation, filePath)) {
    return compileFile(filePath, source, options);
  }
  const file = prepareFile(filePath, source, options);
  if ("code" in file) return file;
  let pending = pendingByCompilation.get(compilation);
  if (!pending) {
    pending = new Map();
    pendingByCompilation.set(compilation, pending);
  }
  const key = file.contentHash + file.cacheKey;
  const existing = pending.get(key);
  if (existing) return existing;

  // Snapshot the only array in the native options before yielding to other loaders.
  if (file.napiOptions.customElements) {
    file.napiOptions.customElements = [...file.napiOptions.customElements];
  }
  const request = enqueueSfc(compilation, file)
    .then((result) => finishFile(file, result))
    .finally(() => {
      pending.delete(key);
    });
  pending.set(key, request);
  return request;
}

function prepareFile(filePath: string, source: string, options: CompileFileOptions) {
  const ssr = options.ssr ?? options.compilerOptions?.ssr ?? false;
  const vapor = options.vapor ?? options.compilerOptions?.vapor ?? false;
  const isCustomElement = options.isCustomElement ?? false;
  const isProd = options.isProduction ?? false;
  const transformAssetUrls = options.transformAssetUrls ?? true;
  const napiOptions = resolveNativeOptions(options.compilerOptions, {
    filename: filePath,
    sourceMap: options.sourceMap ?? options.compilerOptions?.sourceMap ?? true,
    ssr,
    vapor,
    // Production clients can close over setup bindings. SSR needs ssrRender.
    isProd,
    inlineTemplate: isProd && !ssr,
    isTs: options.compilerOptions?.isTs ?? /<script[^>]*\blang=["']ts["']/.test(source),
    // The production scope depends on the source. Derive it only on a miss
    // so each edit replaces the previous entry for this file and configuration.
    scopeId: undefined,
  });

  // A script block can opt into Vapor even with the default loader mode.
  // Resolve from the app before computing cache and HMR identity.
  if (
    !ssr &&
    napiOptions.vaporIndexedIf === undefined &&
    (vapor || source.includes("vapor")) &&
    resolveVaporIndexedIf(options.rootContext ?? path.dirname(filePath))
  ) {
    napiOptions.vaporIndexedIf = true;
  }

  // Include every forwarded native option and the adapter inputs that affect the result.
  const cacheKey = JSON.stringify([
    napiOptions,
    options.rootContext,
    isCustomElement,
    transformAssetUrls,
  ]);
  const contentHash = computeContentHash(source);
  const cached = currentCache.get(cacheKey);
  if (cached && cached.contentHash === contentHash) {
    return cached.result;
  }

  const scopeId = generateScopeId(filePath, options.rootContext, isProd, source);
  napiOptions.scopeId = `data-v-${scopeId}`;
  const templateAssetUrls = collectTemplateAssetUrls(source, transformAssetUrls);
  return {
    source,
    filePath,
    compilationCache: currentCache,
    generation: ++generation,
    scopeId,
    napiOptions,
    cacheKey,
    contentHash,
    isCustomElement,
    templateAssetUrls,
  };
}

function finishFile(
  file: Exclude<ReturnType<typeof prepareFile>, CompiledModule>,
  result: native.SfcCompileResultNapi,
): CompiledModule {
  const {
    scopeId,
    napiOptions,
    compilationCache,
    cacheKey,
    contentHash,
    isCustomElement,
    templateAssetUrls,
  } = file;
  const { ssr, vapor } = napiOptions;

  const compiled: CompiledModule = {
    code: result.code,
    ...(result.dependencies?.length ? { dependencies: result.dependencies } : {}),
    ...(result.typeProject ? { typeProject: result.typeProject } : {}),
    hmr: {
      source: contentHash,
      script: result.scriptHash,
      template: result.templateHash,
      options: computeContentHash(JSON.stringify(napiOptions)),
      canRerender: !vapor && !ssr && !isCustomElement && result.customBlocks.length === 0,
    },
    ...(result.map ? { map: result.map } : {}),
    css: result.css,
    errors: result.errors,
    ...(result.errorDetails ? { errorDetails: result.errorDetails } : {}),
    warnings: result.warnings,
    scopeId,
    hasScoped: result.hasScoped,
    styles: result.styles.map(toStyleBlockInfo),
    customBlocks: result.customBlocks.map(toCustomBlockInfo),
    isCustomElement,
    templateAssetUrls,
    macroArtifacts: result.macroArtifacts ?? [],
    moduleShape: result.moduleShape,
  };

  // Rspack tracks native inputs per module. An unchanged SFC hash cannot
  // validate an imported type, a tsconfig or a Pug include across builds.
  if (compiled.errors.length === 0 && !compiled.dependencies && !compiled.typeProject) {
    // A synchronous edit or another compilation can finish before a queued miss.
    const current = compilationCache.get(cacheKey);
    if (!current || current.generation < file.generation) {
      compilationCache.set(cacheKey, {
        generation: file.generation,
        contentHash,
        result: compiled,
      });
    }
  }

  return compiled;
}
