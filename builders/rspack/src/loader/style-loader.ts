/** Style Loader — extracts a style block by index from .vue source. Chain: [scope-loader] ← (preprocessor) ← [vizeStyleLoader] */

import type { LoaderContext } from "@rspack/core";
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
): void {
  const callback = this.async();
  const { resourceQuery, resourcePath } = this;

  if (!resourceQuery) {
    callback(null, source);
    return;
  }

  const params = new URLSearchParams(resourceQuery.slice(1));
  const type = params.get("type");
  if (type === "style" && params.has("src") && source.includes("v-bind(")) {
    source = escapeStyleEnd(source);
  }

  if (type !== "style") {
    callback(null, source);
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

  // A `<style src>` request's resource is the src file itself.
  if (params.has("src")) {
    callback(null, styleCss(source));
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
      .then((externalCss) => {
        callback(null, styleCss(externalCss));
      })
      .catch(() => {
        this.emitWarning(
          new Error(
            `[vize] <style src> target not found: ${style.src} (resolved: ${resolvedStylePath}) in ${resourcePath}`,
          ),
        );
        callback(null, "");
      });
    return;
  }

  callback(null, styleCss(style.content));
}
