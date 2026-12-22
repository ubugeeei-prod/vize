import type { Plugin, TransformResult } from "vite";
import { createRequire } from "node:module";
import { classifyVitePluginRequest } from "@vizejs/native";

import {
  getCompileOptionsForRequest,
  getEnvironmentCache,
  isDevServerForRequest,
  isHmrEnabledForRequest,
  shouldExtractCssForRequest,
  syncCollectedCssForFile,
  type VizePluginState,
} from "./state.ts";
import type { VizeOptions } from "../types.ts";
import { compileFile } from "../compiler.ts";
import { generateOutput } from "../utils/index.ts";
import { DEFAULT_EXCLUDE_PATTERN, DEFAULT_INCLUDE_PATTERN } from "../utils/filter.ts";
import { scopeCssForPipeline } from "../utils/css.ts";
import { applyDefineReplacements } from "../transform.ts";
import { PLUGIN_VUE_COMPAT_VERSION } from "./plugin-vue-options.ts";
import { normalizeStyleVirtualId as normalizeVirtualStyleId } from "./style-request.ts";
import { prepareSfcSrcRequests } from "./src-requests.ts";
import { oxContentModuleToSfc } from "./markdown.ts";
import { findSfcJsxScript, lowerSfcJsx } from "./sfc-jsx.ts";

type FilterPatterns = string | RegExp | (string | RegExp)[];
type VueCompatTemplateCompilerOptions = {
  directiveTransforms: Record<string, unknown>;
  nodeTransforms: unknown[];
};

/**
 * The `vite:vue` shim a host framework probes for a Vue plugin.
 *
 * `api.include` / `api.exclude` report the patterns behind `state.filter`, and
 * assigning them rewrites the plugin's own options — the only window where that
 * is meaningful is before `configResolved` builds the filter, so a later write
 * throws rather than silently doing nothing (#3227). Upstream guards the same
 * way, keyed on its `options` hook instead.
 */
export function createVueCompatPlugin(state: VizePluginState, options: VizeOptions): Plugin {
  let compilerSfc: unknown = null;
  const templateOptions: { compilerOptions: VueCompatTemplateCompilerOptions } = {
    compilerOptions: {
      directiveTransforms: {},
      nodeTransforms: [],
    },
  };
  const loadCompilerSfc = () => {
    if (!compilerSfc) {
      try {
        const require = createRequire(import.meta.url);
        compilerSfc = require("@vue/compiler-sfc");
      } catch {
        compilerSfc = { parse: () => ({ descriptor: {}, errors: [] }) };
      }
    }
    return compilerSfc;
  };

  // Before `configResolved`, `state.mergedOptions` is still the raw options
  // object, so `state.initialized` — set at the end of that hook — is what
  // distinguishes a resolved filter from a configured one.
  const configured = () => (state.initialized ? state.mergedOptions : options);
  const assertUnresolved = (name: string) => {
    if (state.initialized) {
      throw new Error(`${name} cannot be updated after the filter is resolved`);
    }
  };

  return {
    name: "vite:vue",
    api: {
      get options() {
        return {
          compiler: loadCompilerSfc(),
          isProduction: state.isProduction ?? false,
          root: state.root ?? process.cwd(),
          template: templateOptions,
        };
      },
      get include() {
        return configured().include ?? DEFAULT_INCLUDE_PATTERN;
      },
      set include(value: FilterPatterns) {
        assertUnresolved("include");
        options.include = value;
      },
      get exclude() {
        return configured().exclude ?? DEFAULT_EXCLUDE_PATTERN;
      },
      set exclude(value: FilterPatterns) {
        assertUnresolved("exclude");
        options.exclude = value;
      },
      version: PLUGIN_VUE_COMPAT_VERSION,
    },
  };
}

export { normalizeVirtualStyleId };

/**
 * String pre-gate for {@link transformScopedPreprocessorCss} (#3427).
 *
 * The post-transform plugin's `transform` hook sees every module in the graph,
 * and without this every one of them crossed the NAPI boundary to be told it is
 * not a style query. The native `isVueStyleQuery` is
 * `query.contains("vue&type=style") || query.contains("vue=&type=style")`, both
 * of which contain `type=style`; the query is a substring of the id, and
 * `normalizeVirtualStyleId` preserves the query, so a normalized style id
 * implies `type=style` in the raw id.
 */
function mayBeVueStyleQuery(id: string): boolean {
  return id.includes("type=style");
}

export function transformScopedPreprocessorCss(code: string, id: string): string | null {
  if (!mayBeVueStyleQuery(id)) {
    return null;
  }
  const request = classifyVitePluginRequest(normalizeVirtualStyleId(id));
  if (
    !request.isVueStyleQuery ||
    !request.styleScoped ||
    !request.styleLang ||
    request.styleLang === "css"
  ) {
    return null;
  }

  return scopeCssForPipeline(code, request.styleScoped);
}

export function createStylePostTransformPlugin(): Plugin {
  return {
    name: "vize:style-post-transform",
    transform(code: string, id: string): TransformResult | null {
      const scoped = transformScopedPreprocessorCss(code, id);
      return scoped === null ? null : { code: scoped, map: null };
    },
  };
}

function stripQuery(id: string): string {
  const queryStart = id.search(/[?#]/);
  return queryStart === -1 ? id : id.slice(0, queryStart);
}

function isSfcLikeSource(code: string): boolean {
  return /^<(?:template|script|style)(?:\s|>|\/)/.test(code.trimStart());
}

function shouldPostTransformSfcLikeModule(state: VizePluginState, id: string): boolean {
  const filename = stripQuery(id);
  if (
    filename.endsWith(".vue") ||
    filename.endsWith(".vue.ts") ||
    filename.endsWith(".vue.tsx") ||
    filename.includes("node_modules")
  ) {
    return false;
  }
  if (filename.endsWith(".setup.ts")) {
    return true;
  }
  if (state.filter(filename) || state.filter(id)) {
    return true;
  }
  return /\.(?:md|markdown)$/i.test(filename);
}

// Post-transform plugin to handle virtual SFC content from other plugins.
export function createPostTransformPlugin(state: VizePluginState): Plugin {
  return {
    name: "vize:post-transform",
    enforce: "post",
    async transform(
      code: string,
      id: string,
      transformOptions?: { ssr?: boolean },
    ): Promise<TransformResult | null> {
      if (!shouldPostTransformSfcLikeModule(state, id)) return null;

      const source = isSfcLikeSource(code) ? code : oxContentModuleToSfc(code);
      if (source) {
        state.logger.log(`post-transform: compiling virtual SFC content from ${id}`);
        try {
          const isSsr = !!transformOptions?.ssr;
          const extractCss = shouldExtractCssForRequest(state, isSsr);
          await prepareSfcSrcRequests(
            state,
            (request, importer) => this.resolve(request, importer, { skipSelf: true }),
            id,
            source,
          );
          const compiled = compileFile(
            id,
            getEnvironmentCache(state, isSsr),
            getCompileOptionsForRequest(state, isSsr, id),
            source,
          );
          syncCollectedCssForFile({ ...state, extractCss }, id, compiled);

          let transformed = generateOutput(compiled, {
            isProduction: state.isProduction,
            isDev: isHmrEnabledForRequest(state, isSsr, this.environment),
            isDevServer: isDevServerForRequest(state, this.environment),
            ssr: isSsr,
            extractCss,
            filePath: id,
          });
          const jsxScript = findSfcJsxScript(source);
          if (jsxScript) {
            const emitted = { code: transformed, map: null };
            transformed = lowerSfcJsx(state, id, jsxScript, emitted, {
              ssr: isSsr,
              compiled,
              source,
            }).code;
          }
          const defines = transformOptions?.ssr ? state.serverViteDefine : state.clientViteDefine;
          if (Object.keys(defines).length > 0) {
            transformed = applyDefineReplacements(transformed, defines);
          }
          return {
            code: transformed,
            map: null,
          };
        } catch (e: unknown) {
          state.logger.error(`Virtual SFC compilation failed for ${id}:`, e);
        }
      }
      return null;
    },
  };
}
