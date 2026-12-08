import fs from "node:fs";
import path from "node:path";
import { classifyVitePluginRequest, parseSfc } from "@vizejs/native";
import { compileFile } from "../compiler.ts";
import { getCompileOptionsForRequest, getEnvironmentCache, type VizePluginState } from "./state.ts";
import { shouldLoadCompiledVueSfcPath } from "./load-sfc.ts";
import type { CompiledModule, StyleBlockInfo } from "../sfc-types.ts";
import { scopeCssForPipeline, transformCssVarsForPipeline } from "../utils/css.ts";
import { blockSourceMap, type SourceMapV3 } from "../utils/source-map.ts";

export { normalizeStyleVirtualId } from "./style-request.ts";

/** The owning SFC, including Vite's filesystem and root-relative request forms. */
export function getStyleSourcePath(
  state: VizePluginState,
  request: ReturnType<typeof classifyVitePluginRequest>,
  ssr: boolean,
): string {
  const isRootRelative =
    !!request.querySuffix &&
    new URLSearchParams(request.querySuffix.slice(1)).has("vize-root-relative");
  const source = classifyVitePluginRequest(request.path);
  let file =
    source.vizeVirtualPath ?? source.normalizedFsId ?? source.normalizedVuePath ?? request.path;
  if (file.startsWith("/") && (isRootRelative || !fs.existsSync(file))) {
    const projectPath = path.resolve(state.root, file.slice(1));
    if (
      fs.existsSync(projectPath) ||
      getEnvironmentCache(state, ssr).has(projectPath) ||
      state.cache.has(projectPath) ||
      state.ssrCache.has(projectPath)
    ) {
      file = projectPath;
    }
  }
  return file;
}

/** Nuxt can load an emitted CSS entry before loading its owning SFC. */
export function getCompiledStyleSource(state: VizePluginState, realPath: string, ssr: boolean) {
  const cache = getEnvironmentCache(state, ssr);
  const compiled = cache.get(realPath) ?? state.cache.get(realPath) ?? state.ssrCache.get(realPath);
  if (compiled || !shouldLoadCompiledVueSfcPath(state, realPath) || !fs.existsSync(realPath)) {
    return compiled;
  }
  return compileFile(realPath, cache, getCompileOptionsForRequest(state, ssr, realPath));
}

export interface VirtualStyleOptions {
  scopeId: string;
  scoped: string | null;
  lang: string | null;
  trim?: boolean;
  productionFilename?: string;
}

/** The scope plain CSS is given here; a preprocessor's output is scoped after Vite ran it. */
function loadScope(block: StyleBlockInfo, options: VirtualStyleOptions): string | null {
  return options.scoped && block.scoped && (!options.lang || options.lang === "css")
    ? options.scoped
    : null;
}

export function getVirtualStyleContent(
  block: StyleBlockInfo,
  options: VirtualStyleOptions,
): string {
  // Virtual style blocks retain source whitespace; apply the plugin-vue
  // trim option before handing their contents to Vite's CSS pipeline.
  let styleContent = options.trim === false ? block.content : block.content.trim();

  // Keep delegated plain CSS scoped while preserving PostCSS-only syntax
  // such as `@apply` for the downstream CSS pipeline.
  const scope = loadScope(block, options);
  if (scope) styleContent = scopeCssForPipeline(styleContent, scope);

  return transformCssVarsForPipeline(styleContent, options.scopeId, options.productionFilename);
}

/** UTF-16 index of a UTF-8 byte offset. */
function utf16Offset(source: string, byteOffset: number): number {
  if (Buffer.byteLength(source) === source.length) return byteOffset;
  return Buffer.from(source).subarray(0, byteOffset).toString().length;
}

/**
 * Whether the dev server builds CSS source maps: `css.devSourcemap`, which
 * newer Vite resolves into `dev.sourcemap.css`.
 */
function servesStyleMaps(server: VizePluginState["server"]): boolean {
  const config = server?.config as
    | { css?: { devSourcemap?: boolean }; dev?: { sourcemap?: boolean | { css?: boolean } } }
    | undefined;
  const dev = config?.dev?.sourcemap;
  return (
    config?.css?.devSourcemap === true || dev === true || (typeof dev === "object" && !!dev.css)
  );
}

/**
 * The map from the style module `code` to its `<style>` block in the SFC.
 *
 * The module's id names no file on disk. Without a map from `load`, the map a
 * preprocessor writes ends at that id and Vite reports a source it cannot
 * read; with one, the style traces to the `.vue` file, as with
 * @vitejs/plugin-vue.
 */
export function getVirtualStyleSourceMap(
  state: Pick<VizePluginState, "server">,
  realPath: string,
  compiled: CompiledModule,
  block: StyleBlockInfo,
  code: string,
  options: VirtualStyleOptions,
): SourceMapV3 | null {
  // Vite keeps a style's map only where it was asked for CSS source maps.
  if (!servesStyleMaps(state.server)) return null;
  // A `<style src>` module is the file itself. Scoped plain CSS was rewritten
  // across lines, so it keeps the map Vite derives from the served text.
  if (block.src || loadScope(block, options)) return null;

  let source = compiled.source;
  try {
    source ??= fs.readFileSync(realPath, "utf8");
    const authored = parseSfc(source, { filename: realPath }).styles[block.index];
    // The compiled module may predate the text on disk.
    if (authored?.content !== block.content) return null;
    const content = block.content;
    const trimmed = options.trim === false ? content : content.trim();
    const lead = options.trim === false ? 0 : content.length - content.trimStart().length;
    return blockSourceMap(
      realPath,
      source,
      utf16Offset(source, authored.loc.start) + lead,
      trimmed,
      code,
    );
  } catch {
    return null;
  }
}
