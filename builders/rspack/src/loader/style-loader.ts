/** Style Loader — extracts a style block by index from .vue source. Chain: [scope-loader] ← (preprocessor) ← [vizeStyleLoader] */

import type { LoaderContext } from "@rspack/core";
import { styleMap, type StyleMap } from "./style-map.ts";
import { transformViteCssVarsForPipeline } from "@vizejs/native";
import fs from "node:fs/promises";
import path from "node:path";
import { extractStyleBlocks } from "../shared/utils.ts";
import { escapeStyleEnd } from "../shared/style-src.ts";
import type { VizeStyleLoaderOptions } from "../types/index.ts";

/** Extract the requested style block from its owning Vue SFC. */
export default function vizeStyleLoader(
  this: LoaderContext<VizeStyleLoaderOptions>,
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
  const type = params.get("type");
  if (type !== "style") {
    callback(null, source, inputMap);
    return;
  }

  // Resolve Vue expressions before a preprocessor or CSS minimizer parses them.
  const styleCss = (css: string) => {
    const id = params.get("vars") ?? params.get("scoped");
    return id && css.includes("v-bind(")
      ? transformViteCssVarsForPipeline(
          css,
          `data-v-${id}`,
          params.has("prod") ? resourcePath : undefined,
        )
      : css;
  };

  const emit = (css: string, index?: number, file = resourcePath) => {
    const code = styleCss(params.has("src") && css.includes("v-bind(") ? escapeStyleEnd(css) : css);
    const external = file !== resourcePath;
    const map = this.sourceMap
      ? styleMap(
          file,
          external ? css : source,
          external ? undefined : inputMap,
          code,
          index,
          params.get("lang") !== "css" ? this._module : undefined,
        )
      : undefined;
    callback(null, code, map);
  };

  // A `<style src>` request's resource is the src file itself.
  if (params.has("src")) {
    emit(source);
    return;
  }

  const index = parseInt(params.get("index") || "0", 10);

  this.addDependency(resourcePath);

  const styles = extractStyleBlocks(source);
  const style = styles[index];

  if (!style) {
    // A removed block can still be rebuilt through the previous watch graph
    // while Rspack updates its importing SFC. Empty CSS lets HMR remove it.
    if (!this.hot) {
      this.emitError(
        new Error(`[vize] Style block at index ${index} not found in ${resourcePath}`),
      );
    }
    callback(null, "");
    return;
  }

  // Handle <style src="..."> external files
  if (style.src) {
    const resolvedStylePath = path.resolve(path.dirname(resourcePath), style.src);
    this.addDependency(resolvedStylePath);

    fs.readFile(resolvedStylePath, "utf-8")
      .then(
        (externalCss) => emit(externalCss, undefined, resolvedStylePath),
        () => {
          this.emitWarning(
            new Error(
              `[vize] <style src> target not found: ${style.src} (resolved: ${resolvedStylePath}) in ${resourcePath}`,
            ),
          );
          callback(null, "");
        },
      )
      .catch(callback);
    return;
  }

  emit(style.content, index);
}
