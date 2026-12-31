/** Scope Loader — applies scoped CSS transformation after preprocessors, before css-loader. No-op for non-scoped blocks. */

import type { LoaderContext } from "@rspack/core";
import { commentMap, preprocessorMap, styleMap, type StyleMap } from "./style-map.ts";
import * as native from "@vizejs/native";
import { stripCssCommentsForScoped } from "../shared/utils.ts";

const { compileCss } = native;

/** Options for the scoped-CSS loader; scope metadata comes from the request query. */
export interface VizeScopeLoaderOptions {
  // no options needed — scope metadata is extracted from the query string
}

/** Apply the native scoped-CSS transform to a scoped style sub-request. */
export default function vizeScopeLoader(
  this: LoaderContext<VizeScopeLoaderOptions>,
  source: string,
  inputMap?: StyleMap,
): void {
  const callback = this.async();
  const { resourceQuery, resourcePath } = this;

  if (!resourceQuery) {
    callback(null, source, inputMap);
    return;
  }

  const params = new URLSearchParams(resourceQuery.slice(1));
  const scoped = params.get("scoped");

  const upstream = this.sourceMap ? preprocessorMap(this, source, inputMap) : inputMap;

  // Not scoped — pass through
  if (!scoped) {
    callback(null, source, upstream);
    return;
  }

  const fullScopeId = `data-v-${scoped}`;
  const sanitizedCss = stripCssCommentsForScoped(source);

  const result = compileCss(sanitizedCss, {
    filename: resourcePath,
    scoped: true,
    scopeId: fullScopeId,
  });

  for (const error of result.errors) {
    // On a parse error compileCss returns the scoped input. Let the immediately
    // following parser apply its own errorRecovery policy to that same CSS.
    const next = this.loaders?.[this.loaderIndex - 1];
    if (next?.path === "builtin:lightningcss-loader" && error.startsWith("CSS parse error:")) {
      continue;
    }
    this.emitError(new Error(`[vize] ${error}`));
  }
  for (const warning of result.warnings) {
    this.emitWarning(new Error(`[vize] ${warning}`));
  }

  // A preprocessor may already have mapped the input to multiple source files.
  // Reuse only the spans that survived comment removal and scoped CSS printing.
  const sanitizedMap = this.sourceMap
    ? commentMap(resourcePath, source, upstream, sanitizedCss)
    : undefined;
  const map = sanitizedMap
    ? styleMap(resourcePath, sanitizedCss, sanitizedMap, result.code)
    : undefined;
  callback(null, result.code, map);
}
