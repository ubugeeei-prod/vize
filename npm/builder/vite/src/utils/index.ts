import { generateSfcScopeId } from "@vizejs/native";
import path from "node:path";
import type { CompiledModule, StyleBlockInfo } from "../types.ts";
import { type HmrUpdateType, generateHmrCode } from "../hmr.ts";
import { assembleComponentOutput } from "./component-output.ts";
import type { SourceMapV3 } from "./source-map.ts";
import { customBlockModuleCode, insertBeforeSfcMainDefaultExport } from "../custom-blocks.ts";
import { createStyleVirtualId } from "../plugin/style-request.ts";

// Re-export CSS utilities for backward compatibility
export { resolveCssImports, type CssAliasRule } from "./css.ts";
export { createFilter } from "./filter.ts";

/** Known CSS preprocessor languages that must be delegated to Vite */
const PREPROCESSOR_LANGS = new Set(["scss", "sass", "less", "stylus", "styl"]);

/** Check if a style block requires Vite's preprocessor pipeline */
function needsPreprocessor(block: StyleBlockInfo): boolean {
  return block.lang !== null && PREPROCESSOR_LANGS.has(block.lang);
}

/** Check if a style block uses CSS Modules */
function isCssModule(block: StyleBlockInfo): boolean {
  return block.module !== false;
}

function needsCssPipeline(block: StyleBlockInfo): boolean {
  return block.content.includes("@apply");
}

/** A production build names modules from the root, so they match across checkouts. */
function rootRelativePath(
  file: string,
  root: string | undefined,
  isProduction: boolean,
): string | null {
  if (!isProduction || !root) return null;
  const relativePath = path.relative(root, file);
  if (
    !relativePath ||
    relativePath === ".." ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    return null;
  }
  return `/${relativePath.split(path.sep).join("/")}`;
}

function createStyleImportUrl(
  filePath: string,
  params: URLSearchParams,
  root: string | undefined,
  isProduction: boolean,
  block: StyleBlockInfo,
): string {
  const owner = rootRelativePath(filePath, root, isProduction);
  if (owner) params.set("vize-root-relative", "");
  const styleFilePath = owner ?? filePath;
  if (!block.src) {
    return createStyleVirtualId(`${styleFilePath}?${params.toString()}`);
  }
  // A `<style src>` block's module is the src file itself, as in
  // @vitejs/plugin-vue, so Vite resolves its relative `@import`, `@use` and
  // `url()` from its own directory. `vize-file` names the owning SFC; the
  // trailing `lang.<ext>` lets Vite tell a CSS Module from a plain stylesheet.
  // Nuxt CSS discovery excludes dots in the query, as for createStyleVirtualId.
  params.set("vize-file", styleFilePath);
  const src = (owner && rootRelativePath(block.src, root, isProduction)) || block.src;
  const lang = `${isCssModule(block) ? "module." : ""}${block.lang ?? "css"}`;
  return `${src}?${params.toString().replaceAll(".", "%2E")}&lang.${lang}`;
}

/**
 * Check if any style blocks in the compiled module require delegation to
 * Vite's CSS pipeline (preprocessor, CSS Modules, or PostCSS transforms).
 */
export function hasDelegatedStyles(compiled: CompiledModule): boolean {
  if (!compiled.styles) return false;
  return compiled.styles.some((s) => needsPreprocessor(s) || isCssModule(s) || needsCssPipeline(s));
}

/**
 * Template-only HMR swaps in `updated.render`, so the render function must be
 * standalone rather than the closure an inline-template `setup` returns.
 * Script setup attaches it as `render: _sfc_render` in the component literal,
 * or as the hoisted `__vaporRender` alias of a Vapor component; other shapes
 * assign `_sfc_main.render = _sfc_render` (or `= render`).
 */
const STANDALONE_RENDER =
  /(?:^|\n)(?:(?:_sfc_main|__sfc__)\.render\s*=\s*(?:_sfc_render|render)\b|\s+render:\s*(?:_sfc_render|__vaporRender\w*)\b)/m;

function supportsTemplateOnlyHmr(output: string): boolean {
  return STANDALONE_RENDER.test(output);
}

/**
 * Prepend a runtime `<style>` injection for plain CSS to a module's output.
 *
 * A guarded `document.createElement('style')` keyed by a stable id makes the
 * fallback injection idempotent. `styleKey` seeds the element id. SFCs with
 * block metadata use Vite style imports; this remains for metadata-free SFCs
 * and JSX `<style scoped>` CSS (#1495, #1533).
 */
export function prependInlineStyleInjection(output: string, css: string, styleKey: string): string {
  const cssCode = JSON.stringify(css);
  const cssId = JSON.stringify(`vize-style-${styleKey}`);
  return `
export const __vize_css__ = ${cssCode};
const __vize_css_id__ = ${cssId};
(function() {
  if (typeof document !== 'undefined') {
    let style = document.getElementById(__vize_css_id__);
    if (!style) {
      style = document.createElement('style');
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

function insertAfterStaticImports(output: string, imports: string): string {
  let insertAt = 0;
  for (const match of output.matchAll(/^import\b[^\n]*(?:\r?\n|$)/gm)) {
    insertAt = (match.index ?? 0) + match[0].length;
  }

  if (insertAt === 0) {
    return `${imports}\n${output}`;
  }

  return `${output.slice(0, insertAt)}${imports}\n${output.slice(insertAt)}`;
}

export function generateScopeId(
  filename: string,
  root?: string,
  isProduction = false,
  source?: string,
): string {
  return generateSfcScopeId(filename, root, isProduction, source);
}

export interface GenerateOutputOptions {
  isProduction: boolean;
  /** Whether the request is eligible for HMR. */
  isDev: boolean;
  /** Whether the component is served by a development server. */
  isDevServer?: boolean;
  ssr?: boolean;
  hmrUpdateType?: HmrUpdateType;
  extractCss?: boolean;
  /**
   * Absolute path of the source .vue file.
   * Required for generating virtual style imports for SFC style blocks.
   */
  filePath?: string;
  /** Project root used to stabilize production style module identities. */
  root?: string;
  /**
   * `@vitejs/plugin-vue` custom-element mode attaches CSS strings to
   * `_sfc_main.styles` instead of injecting or extracting ordinary component CSS.
   */
  customElement?: boolean;
}

/**
 * Whether the SFC's `<style>` blocks are handed to Vite as virtual imports.
 *
 * Every SFC style block goes through Vite's CSS pipeline. SSR imports retain
 * the dependency edges used by frameworks to discover styles in module order;
 * omitting plain CSS there can change the cascade after hydration. The user's
 * CSS transformer and targets also apply during development and tests.
 * `compiled.css` remains a fallback for callers without block metadata.
 */
function usesStyleImports(compiled: CompiledModule, options: GenerateOutputOptions): boolean {
  return !!options.filePath && !!compiled.styles?.length;
}

/**
 * Whether `generateOutput` will embed `compiled.css` in the module.
 *
 * The only consumer of `compiled.css` is the inline `<style>` injection, so this
 * is also the only case in which resolving the CSS's `@import`s affects the
 * output. Callers that would otherwise resolve `compiled.css` eagerly consult
 * this first, which keeps the condition in one place instead of duplicating
 * `generateOutput`'s branch structure at the call site.
 *
 * That guard matters because resolving `@import`s reads and inlines files and
 * crosses the native boundary with the whole stylesheet. A production client
 * build and an SSR build hand `<style>` blocks to Vite as virtual imports, so
 * in both cases the resolved text was previously built
 * and discarded, once per styled SFC on every build (270 discarded calls on the
 * 300-file bench corpus).
 */
export function embedsInlineCss(compiled: CompiledModule, options: GenerateOutputOptions): boolean {
  return (
    !usesStyleImports(compiled, options) &&
    !options.customElement &&
    !options.ssr &&
    !!compiled.css &&
    !(options.isProduction && !!options.extractCss)
  );
}

export function generateOutput(compiled: CompiledModule, options: GenerateOutputOptions): string {
  return generateOutputWithMap(compiled, options).code;
}

/**
 * `generateOutput` plus the source map that describes the module it returns.
 *
 * The compiler's map (`compiled.map`) describes `compiled.code`; every rewrite
 * below goes through {@link MappedModule}, which realigns the map to the lines
 * it inserts, so the returned map describes the returned code (#3399). `map` is
 * `null` when the compiler produced none.
 */
export function generateOutputWithMap(
  compiled: CompiledModule,
  options: GenerateOutputOptions,
): { code: string; map: SourceMapV3 | null } {
  const { customElement, isProduction, isDev, ssr, hmrUpdateType, extractCss, filePath, root } =
    options;

  const { emitted, exportsDefault, exportsSfcMain, standaloneRender } =
    assembleComponentOutput(compiled);

  // Determine whether to use style imports or inline CSS injection.
  // Import styles through Vite in every mode, including SSR dependency discovery.
  const useStyleImports = usesStyleImports(compiled, options);

  if (useStyleImports) {
    // --- Delegated style handling ---
    // Emit virtual style imports for all blocks so Vite handles them uniformly.
    // One list in block order: a stylesheet's place in the cascade is its
    // import's place in the module, CSS Module or not.
    const styleImports: string[] = [];
    let hasCssModule = false;
    const customElementStyleBindings: string[] = [];

    for (const block of compiled.styles!) {
      const lang = block.lang ?? "css";
      const params = new URLSearchParams();
      params.set("vue", "");
      params.set("type", "style");
      params.set("index", String(block.index));
      if (block.scoped) params.set("scoped", `data-v-${compiled.scopeId}`);
      params.set("lang", lang);

      if (block.external) {
        // An external `<style src>` stays an import of that module.
        if (customElement) {
          throw new Error(
            `<style src="${block.src}"> resolved to an external module, so it cannot be inlined into a custom element`,
          );
        }
        styleImports.push(`import ${JSON.stringify(block.src)};`);
      } else if (customElement) {
        if (isCssModule(block)) {
          throw new Error("<style module> is not supported in custom element mode");
        }
        params.set("inline", "");
        const bindingName = `_style_${block.index}`;
        const importUrl = createStyleImportUrl(filePath, params, root, isProduction, block);
        styleImports.push(`import ${bindingName} from ${JSON.stringify(importUrl)};`);
        customElementStyleBindings.push(bindingName);
      } else if (isCssModule(block)) {
        // CSS Modules: import as a named binding
        const bindingName = typeof block.module === "string" ? block.module : "$style";
        params.set("module", typeof block.module === "string" ? block.module : "");
        const importUrl = createStyleImportUrl(filePath, params, root, isProduction, block);
        styleImports.push(`import ${bindingName} from ${JSON.stringify(importUrl)};`);
        hasCssModule = true;
      } else {
        // Side-effect import: Vite will inject the CSS
        const importUrl = createStyleImportUrl(filePath, params, root, isProduction, block);
        styleImports.push(`import ${JSON.stringify(importUrl)};`);
      }
    }

    // Keep component/user imports before the SFC's own styles. This matches
    // plugin-vue's cascade order, so parent classes passed to child roots can
    // override child component defaults.
    const allImports = styleImports.join("\n");
    if (allImports) {
      emitted.edit(insertAfterStaticImports(emitted.code, allImports));
    }

    // Style bindings are appended to the exported `_sfc_main`: they run after
    // the module body, before any importer reads the export, so the emitted
    // code is never parsed again to locate `export default` (#11526).
    if (exportsSfcMain && customElementStyleBindings.length > 0) {
      emitted.edit(
        `${emitted.code}\n_sfc_main.styles = [${customElementStyleBindings.join(", ")}];`,
      );
    } else if (exportsSfcMain && hasCssModule) {
      // Extract binding names from the CSS module imports
      const moduleBindings: { name: string; bindingName: string }[] = [];
      for (const block of compiled.styles!) {
        if (isCssModule(block)) {
          const bindingName = typeof block.module === "string" ? block.module : "$style";
          moduleBindings.push({ name: bindingName, bindingName });
        }
      }

      // Add computed properties to the component for CSS module bindings
      // This makes `$style` available in templates via `useCssModule()`
      const cssModuleSetup = moduleBindings
        .map(
          (m) =>
            `_sfc_main.__cssModules = _sfc_main.__cssModules || {};\n_sfc_main.__cssModules[${JSON.stringify(m.name)}] = ${m.bindingName};`,
        )
        .join("\n");
      emitted.edit(`${emitted.code}\n${cssModuleSetup}`);
    }
  } else if (!ssr && compiled.css && !(isProduction && extractCss)) {
    // --- Fallback for callers without per-block style metadata ---
    emitted.edit(prependInlineStyleInjection(emitted.code, compiled.css, compiled.scopeId));
  }

  // Custom-block imports call `_sfc_main` before it is exported, so a user
  // plugin's `export default (component) => { ... }` runs on the first eval.
  if (filePath && exportsSfcMain && compiled.customBlocks?.length) {
    emitted.edit(
      insertBeforeSfcMainDefaultExport(
        emitted.code,
        customBlockModuleCode(filePath, compiled.customBlocks),
      ),
    );
  }

  // Vue devtools and component inspectors use the SFC's source filename.
  // Vue unwraps class components to __vccOpts when it creates a vnode.
  if (filePath && exportsSfcMain && options.isDevServer && !isProduction) {
    emitted.edit(
      `${emitted.code}\n_sfc_main.__file = ${JSON.stringify(filePath)};\n` +
        `if (typeof _sfc_main === "function" && _sfc_main.__vccOpts) {\n` +
        `  _sfc_main.__vccOpts.__file = _sfc_main.__file;\n}`,
    );
  }

  // Add HMR support in development (skip in production)
  if (!isProduction && isDev && exportsDefault) {
    const effectiveHmrUpdateType =
      hmrUpdateType === "template-only" &&
      !standaloneRender &&
      !supportsTemplateOnlyHmr(emitted.code)
        ? "full-reload"
        : (hmrUpdateType ?? "full-reload");
    const hmr = generateHmrCode(compiled.scopeId, effectiveHmrUpdateType, compiled.code);
    emitted.edit(`${emitted.code}${hmr}`);
  }

  return { code: emitted.code, map: emitted.map };
}

/**
 * Legacy generateOutput signature for backward compatibility.
 */
export function generateOutputLegacy(
  compiled: CompiledModule,
  isProduction: boolean,
  isDev: boolean,
): string {
  return generateOutput(compiled, { isProduction, isDev });
}
