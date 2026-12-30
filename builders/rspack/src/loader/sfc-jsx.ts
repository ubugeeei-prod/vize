import { sources, type LoaderContext } from "@rspack/core";
import { compileJsx, parseSfc, type SfcErrorDetailNapi } from "@vizejs/native";
import { authoredJsxErrors, findSfcJsxScript, lowerSfcJsx } from "@vizejs/builder-shared/sfc-jsx";
import jsTokens from "js-tokens";
import { emitJsxModule } from "../shared/compiler.ts";
import type { generateOutputWithMap } from "../shared/output.ts";
import { parseSourceMap } from "../shared/source-map.ts";
import type { CompiledModule, VizeSfcLoaderOptions } from "../types/index.ts";
import { compilationError, type ExternalBlocks } from "./diagnostics.ts";

/** Check the authored script before assembly and lower JSX on the assembled module. */
export function prepareSfcJsx(
  loader: LoaderContext<VizeSfcLoaderOptions>,
  compiled: CompiledModule,
  context: {
    source: string;
    ssr: boolean;
    vapor: boolean;
    owner: string;
    external: ExternalBlocks;
  },
) {
  const { source, ssr, vapor, owner, external } = context;
  const script = findSfcJsxScript(source, parseSfc);
  if (!script) return;
  const filePath = loader.resourcePath;
  // Invalid JSX can prevent the SFC compiler from describing its exports.
  // Report the script error before assembly requires that module shape.
  if (!compiled.moduleShape) {
    const details = authoredJsxErrors(
      filePath,
      source,
      parseSfc,
      (code) =>
        compileJsx(code, { filename: filePath, lang: script.lang, vapor: !ssr && vapor })
          .errorDetails,
    );
    if (details.length) fail(details);
  }
  return (emitted: ReturnType<typeof generateOutputWithMap>) => {
    const lowered = lowerSfcJsx(
      { filePath, source, script, compiled, emitted, ssr, settings: { vapor } },
      {
        tokenize: jsTokens,
        parseSfc,
        // An SSR SFC consumes VNodes from its JSX expressions. The native
        // standalone SSR mode would instead compile a server render function.
        compile(code, { ssr, ...options }) {
          const result = compileJsx(code, { filename: filePath, ...options });
          if (result.errors.length)
            return { errors: result.errors, errorDetails: result.errorDetails };
          if (ssr) return { code: result.code, map: result.map ?? null, warnings: result.warnings };
          const css = (result.scopedStyles ?? []).map((style) => style.css).join("\n");
          return emitJsxModule({ ...result, css });
        },
        fail,
      },
    );
    for (const warning of lowered.warnings) loader.emitWarning(new Error(`[vize] ${warning}`));
    const outer = parseSourceMap(lowered.map);
    const map =
      emitted.map && outer?.sources.length === 1
        ? new sources.SourceMapSource(
            lowered.code,
            // The native JSX map names its input module.tsx or module.jsx.
            outer.sources[0],
            JSON.stringify(outer),
            emitted.code,
            JSON.stringify(emitted.map),
            true,
          ).map({ columns: true })
        : null;
    return { code: lowered.code, map };
  };

  function fail(details: SfcErrorDetailNapi[] | string): never {
    const failure =
      typeof details === "string"
        ? { errors: [details] }
        : { errors: details.map(({ message }) => message), errorDetails: details };
    throw compilationError(filePath, owner, failure, source, external);
  }
}
