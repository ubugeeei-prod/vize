/** rspack-chain helpers that route Vue SFC style blocks through Rsbuild's CSS rules. */

import type { ChainIdentifier, CSSModules, RspackChain } from "@rsbuild/core";

type ChainRule = RspackChain.Rule<RspackChain.Rule>;
type CssModulesAuto = NonNullable<CSSModules["auto"]>;

/** Style sub-requests emitted by the SFC loader always start with this query. */
export const VUE_STYLE_QUERY = /^\?vue&type=style&/;

const CSS_MODULES_FILE = /\.modules?\.[^.]+$/i;
const SCOPE_USE = "vize-scope";
const BUILTIN_CSS_TYPES = new Set(["css", "css/auto", "css/module", "css/global"]);

/** True for a `<style module>` sub-request, whatever rule matched it. */
export function isVueStyleModuleQuery(query: string | undefined): boolean {
  if (!query || !VUE_STYLE_QUERY.test(query)) return false;
  return new URLSearchParams(query.slice(1)).has("module");
}

/**
 * Wrap `output.cssModules.auto` so `<style module>` blocks become CSS Modules.
 * Other files keep the user's (or Rsbuild's default) rule; `false` is respected.
 */
export function vueCssModulesAuto(auto: CssModulesAuto | undefined): CssModulesAuto | undefined {
  if (auto === false) return auto;
  const fallback = auto ?? true;
  return (resourcePath, resourceQuery, resourceFragment) => {
    if (isVueStyleModuleQuery(resourceQuery)) return true;
    if (fallback === true) return CSS_MODULES_FILE.test(resourcePath);
    if (fallback instanceof RegExp) return fallback.test(resourcePath);
    return fallback(resourcePath, resourceQuery, resourceFragment);
  };
}

/** Is this oneOf branch a CSS pipeline a Vue style block can land in? */
function isStyleBranch(name: string, branch: ChainRule, CHAIN_ID: ChainIdentifier): boolean {
  if (/-(?:url|raw|text)$/.test(name) || name === CHAIN_ID.ONE_OF.CSS_URL) return false;
  if (branch.uses.has(CHAIN_ID.USE.CSS)) return true;
  const type = branch.get("type");
  return typeof type === "string" && BUILTIN_CSS_TYPES.has(type);
}

/**
 * Insert the scope loader into every CSS branch of every style rule (CSS,
 * Sass, Less, Stylus, ...). Resolve Vue selectors after preprocessors and
 * before the adjacent Lightning CSS transform. Regular stylesheets and
 * unscoped blocks pass through the scope loader unchanged.
 */
export function applyScopeLoader(
  chain: RspackChain,
  CHAIN_ID: ChainIdentifier,
  scopeLoader: string,
): number {
  let inserted = 0;
  for (const rule of chain.module.rules.values()) {
    for (const name of rule.oneOfs.order().order) {
      const branch = rule.oneOf(name);
      if (!isStyleBranch(name, branch, CHAIN_ID) || branch.uses.has(SCOPE_USE)) continue;
      // Loaders run right to left. Only cross the adjacent built-in loader:
      // it can merge a selector list into :is() while :deep() is still opaque.
      const uses = branch.uses.order().order;
      const cssIndex = uses.indexOf(CHAIN_ID.USE.CSS);
      const next = uses[cssIndex + 1];
      const lightning = next && branch.use(next).get("loader") === "builtin:lightningcss-loader";
      const scope = branch.use(SCOPE_USE).loader(scopeLoader);
      if (lightning) scope.after(next);
      else if (cssIndex >= 0) scope.after(CHAIN_ID.USE.CSS);
      else if (next) scope.before(next);

      if (cssIndex >= 0) {
        // Count scope only when it falls inside the original @import chain.
        branch.use(CHAIN_ID.USE.CSS).tap((options) => {
          const value = options as { importLoaders?: unknown } | undefined;
          return typeof value?.importLoaders === "number" &&
            value.importLoaders > (lightning ? 1 : 0)
            ? { ...value, importLoaders: value.importLoaders + 1 }
            : options;
        });
      }
      inserted++;
    }
  }
  return inserted;
}

/** Make `<style module>` blocks CSS Modules under Rspack's built-in CSS. */
export function applyBuiltinCssModules(chain: RspackChain, CHAIN_ID: ChainIdentifier): void {
  for (const rule of chain.module.rules.values()) {
    for (const name of rule.oneOfs.order().order) {
      const branch = rule.oneOf(name);
      const type = branch.get("type");
      // `css` is the exports-only branch Rsbuild uses when CSS is not emitted.
      if (type !== "css/auto" && type !== "css") continue;
      if (/-(?:url|raw|text|inline)$/.test(name) || name === CHAIN_ID.ONE_OF.CSS_INLINE) continue;
      branch
        .rule("vize-css-modules")
        .resourceQuery({ and: [VUE_STYLE_QUERY, /[?&]module(?:=|&|$)/] })
        .type("css/module");
    }
  }
}

type SwcOptions = {
  detectSyntax?: unknown;
  jsc?: { parser?: Record<string, unknown> } & Record<string, unknown>;
} & Record<string, unknown>;

/**
 * Rsbuild's SWC options (browserslist targets, polyfills, helpers, decorators)
 * with the TypeScript parser that compiled SFC output needs.
 */
export function typescriptSwcOptions(
  chain: RspackChain,
  CHAIN_ID: ChainIdentifier,
): Record<string, unknown> {
  const jsRule = chain.module.rules.has(CHAIN_ID.RULE.JS)
    ? chain.module.rule(CHAIN_ID.RULE.JS)
    : undefined;
  const main = jsRule?.oneOfs.has(CHAIN_ID.ONE_OF.JS_MAIN)
    ? jsRule.oneOf(CHAIN_ID.ONE_OF.JS_MAIN)
    : undefined;
  const base = main?.uses.has(CHAIN_ID.USE.SWC)
    ? (main.use(CHAIN_ID.USE.SWC).get("options") as SwcOptions | undefined)
    : undefined;
  const options: SwcOptions = base ? structuredClone(base) : {};
  // `detectSyntax: "auto"` would pick a parser from the `.vue` extension.
  delete options.detectSyntax;
  const jsc = options.jsc ?? {};
  options.jsc = {
    ...jsc,
    parser: { ...jsc.parser, syntax: "typescript", tsx: false },
  };
  return options;
}
