/** JSX/TSX render modules and their already scoped CSS sub-requests. */

import type { LoaderContext } from "@rspack/core";
import { compileJsxSource, emitJsxModule } from "../shared/compiler.ts";
import { JSX_STYLE_QUERY, jsxStyleRequest } from "../shared/jsx-style.ts";
import { parseSourceMap } from "../shared/source-map.ts";
import { matchesPattern } from "../shared/utils.ts";
import { compilationError } from "./diagnostics.ts";
import type { VizeJsxLoaderOptions as VizeLoaderOptions } from "../types/index.ts";

/** Compile a Vue JSX or TSX module through the native JSX compiler. */
export default function vizeJsxLoader(
  this: LoaderContext<VizeLoaderOptions>,
  source: string,
): void {
  const callback = this.async();
  const options = this.getOptions();
  const resourcePath = this.resourcePath;

  this.addDependency(resourcePath);

  if (!shouldCompileFile(resourcePath, options)) {
    this.emitWarning(
      new Error(
        `[vize] File is filtered out by loader options include/exclude: ${resourcePath}. ` +
          `Passing through source unchanged.`,
      ),
    );
    callback(null, source);
    return;
  }

  try {
    // Explicit loader options take precedence over Rspack's devtool context.
    const isProduction = this.mode === "production" || process.env.NODE_ENV === "production";
    const sourceMap = options.sourceMap ?? this.sourceMap ?? !isProduction;

    const style = JSX_STYLE_QUERY.test(this.resourceQuery);
    const result = compileJsxSource(resourcePath, source, {
      jsxMode: options.jsxMode,
      jsxCompat: options.jsxCompat,
      vapor: options.vapor ?? false,
      sourceMap: !style && sourceMap,
    });

    if (result.errors.length > 0) {
      callback(compilationError(resourcePath, source, result));
      return;
    }
    if (style) {
      callback(null, result.css);
      return;
    }

    const { code, map, warnings } = emitJsxModule(
      result,
      result.css ? jsxStyleRequest(this) : undefined,
    );
    for (const warning of warnings) {
      this.emitWarning(new Error(`[vize] ${warning}`));
    }

    callback(null, code, parseSourceMap(map) ? map! : undefined);
  } catch (error) {
    callback(error as Error);
  }
}

function shouldCompileFile(file: string, options: VizeLoaderOptions): boolean {
  if (!matchesPattern(file, options.include, true)) {
    return false;
  }

  if (matchesPattern(file, options.exclude, false)) {
    return false;
  }

  return true;
}
