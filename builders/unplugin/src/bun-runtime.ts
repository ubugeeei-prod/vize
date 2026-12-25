// Bun runtime plugin: compiles `.vue`, `.jsx`/`.tsx` and `.tsrx` modules as
// `bun run` and `bun test` import them (`Bun.plugin`, bunfig.toml `preload`).
//
// Bun's runtime plugin API has no bundler pipeline: no CSS loader for style
// modules, no `build.config`, and no asynchronous `onResolve`. Each module
// therefore compiles in one synchronous `onLoad`, styles are injected into
// `document.head` when a DOM exists (happy-dom, jsdom) and are otherwise inert,
// and `src` module requests resolve with `Bun.resolveSync`.
import { readFileSync } from "node:fs";
import path from "node:path";
import * as native from "@vizejs/native";
import {
  isRelativeSfcSrc,
  listSfcSrcRequests,
  type SfcSrcResolution,
} from "../../shared/sfc-src.ts";
import { compileTsrxModule, type CompileTsrxFn } from "../../shared/tsrx.ts";
import { compileJsxModule, compileVueModule } from "./compiler.ts";
import { createFilter } from "./filter.ts";
import { isJsxFile, isVueFile } from "./request.ts";
import { generateOutput } from "./style.ts";
import { assertInjectableCss } from "./style-dependencies.ts";
import { createTsrxFilter, isTsrxFile } from "./tsrx.ts";
import type {
  CachedCompiledModule,
  CompiledModule,
  NormalizedVizeUnpluginOptions,
} from "./types.ts";

const { compileTsrx } = native as unknown as { compileTsrx: CompileTsrxFn };

/** Every module the runtime plugin may compile; `include`/`exclude` narrow it. */
export const BUN_RUNTIME_FILTER = /\.(?:vue|[jt]sx|tsrx)$/;

/** The loaders this plugin hands back to Bun's transpiler. */
export type BunRuntimeLoader = "js" | "jsx" | "ts" | "tsx";

/** What one `onLoad` call returns to Bun. */
export interface BunRuntimeModule {
  contents: string;
  loader: BunRuntimeLoader;
}

/** The subset of Bun's runtime plugin builder this plugin uses. */
export interface BunRuntimeBuilder {
  onLoad(
    options: { filter: RegExp; namespace?: string },
    callback: (args: { path: string }) => BunRuntimeModule | undefined,
  ): unknown;
}

type ResolveSync = (request: string, from: string) => string;

function bunResolveSync(): ResolveSync | undefined {
  const bun = (globalThis as { Bun?: { resolveSync?: ResolveSync } }).Bun;
  return bun?.resolveSync?.bind(bun);
}

/** Resolve an SFC's `src` module requests the way the importing module would. */
function resolveSrcRequestsSync(
  importer: string,
  source: string,
): Map<string, SfcSrcResolution> | undefined {
  const requests = listSfcSrcRequests(native.parseSfc, importer, source).filter(
    (request) => !isRelativeSfcSrc(request),
  );
  const resolve = requests.length > 0 ? bunResolveSync() : undefined;
  if (!resolve) return undefined;
  const resolutions = new Map<string, SfcSrcResolution>();
  for (const request of new Set(requests)) {
    try {
      resolutions.set(request, { file: resolve(request, path.dirname(importer)) });
    } catch {
      // Left unresolved: the compiler reports the missing `src` with its tag.
    }
  }
  return resolutions;
}

/**
 * The runtime has no CSS pipeline, so a block that needs one (a preprocessor
 * language, a CSS `@import`) cannot be injected. The component still loads,
 * with its class names and CSS Module mappings, and none of its CSS.
 */
function injectableStyles(compiled: CompiledModule, filePath: string): CompiledModule {
  try {
    assertInjectableCss(compiled.styles, filePath);
    return compiled;
  } catch {
    return { ...compiled, css: undefined, styles: compiled.styles.filter((style) => style.src) };
  }
}

/** Compile one module for the runtime, or `undefined` when the filters leave it to Bun. */
export function createBunRuntimeCompiler(
  options: NormalizedVizeUnpluginOptions,
): (filePath: string) => BunRuntimeModule | undefined {
  const filter = createFilter(options.include, options.exclude);
  const tsrxFilter = createTsrxFilter(options.exclude);
  const cache = new Map<string, CachedCompiledModule>();

  return (filePath) => {
    if (options.hostCompiler) return undefined;
    if (isTsrxFile(filePath)) {
      if (!tsrxFilter(filePath)) return undefined;
      const source = readFileSync(filePath, "utf8");
      const { code } = compileTsrxModule(compileTsrx, filePath, source, {
        ssr: options.ssr,
        vapor: options.vapor,
      });
      return { contents: code, loader: "ts" };
    }
    if (!filter(filePath)) return undefined;
    if (isJsxFile(filePath)) {
      const source = readFileSync(filePath, "utf8");
      const { code } = compileJsxModule(filePath, source, options, { hostCss: "none" });
      return { contents: code, loader: filePath.endsWith(".tsx") ? "ts" : "js" };
    }
    if (!isVueFile(filePath)) return undefined;
    const source = readFileSync(filePath, "utf8");
    const { compiled } = compileVueModule(
      filePath,
      source,
      options,
      cache,
      resolveSrcRequestsSync(filePath, source),
    );
    const contents = generateOutput(injectableStyles(compiled, filePath), {
      hostCss: "none",
      filePath,
    });
    // The compiled module keeps the authored `<script lang="ts">`; Bun strips it.
    return { contents, loader: "ts" };
  };
}

/** Register the runtime compiler on a `Bun.plugin` builder. */
export function setupBunRuntime(
  build: BunRuntimeBuilder,
  options: NormalizedVizeUnpluginOptions,
): void {
  if (options.hostCompiler) return;
  const compile = createBunRuntimeCompiler(options);
  build.onLoad(
    { filter: BUN_RUNTIME_FILTER },
    (args) => compile(args.path) ?? uncompiledModule(args.path),
  );
}

/**
 * A runtime `onLoad` must return a module: Bun rejects `undefined` instead of
 * falling back. A module the filters leave out loads as Bun would load it
 * without the plugin: JSX through Bun's transpiler, any other file as its path.
 */
export function uncompiledModule(filePath: string): BunRuntimeModule {
  if (isJsxFile(filePath)) {
    return {
      contents: readFileSync(filePath, "utf8"),
      loader: filePath.endsWith(".tsx") ? "tsx" : "jsx",
    };
  }
  return { contents: `export default ${JSON.stringify(filePath)};`, loader: "js" };
}
