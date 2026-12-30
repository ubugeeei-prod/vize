/** Keep Vite configuration, diagnostics, logging and map composition in the adapter. */
import { parseSfc } from "@vizejs/native";
import {
  findSfcJsxScript as find,
  lowerSfcJsx as lower,
  type SfcJsxScript,
} from "@vizejs/builder-shared/sfc-jsx";
import jsTokens from "js-tokens";
import { compileJsxModule, VizeSfcCompileError } from "../compiler.ts";
import { composeSourceMaps, parseSourceMap, type SourceMapV3 } from "../utils/source-map.ts";
import type { CompiledModule } from "../types.ts";
import type { VizePluginState } from "./state.ts";

export type { SfcJsxScript };

export function findSfcJsxScript(source: string): SfcJsxScript | null {
  return find(source, parseSfc);
}

/**
 * Lower the JSX in an assembled SFC module, keeping its map pointed at the
 * `.vue` file. JSX diagnostics fail the compile like SFC diagnostics do.
 */
export function lowerSfcJsx(
  state: Pick<VizePluginState, "fileCompilerOptions" | "mergedOptions" | "logger">,
  filePath: string,
  script: SfcJsxScript,
  emitted: { code: string; map: SourceMapV3 | null },
  {
    ssr,
    logWarnings = true,
    compiled,
    source,
  }: {
    ssr: boolean;
    logWarnings?: boolean;
    compiled: Pick<CompiledModule, "code" | "scopeId" | "hasScoped">;
    /** The SFC as its author wrote it, where an error is shown. */
    source: string;
  },
): { code: string; map: SourceMapV3 | null } {
  const settings = state.fileCompilerOptions?.(filePath) ?? state.mergedOptions;
  const lowered = lower(
    { filePath, script, emitted, compiled, source, ssr, settings },
    {
      tokenize: jsTokens,
      parseSfc,
      compile(code, options) {
        try {
          return compileJsxModule(filePath, code, options);
        } catch (error) {
          if (!(error instanceof VizeSfcCompileError)) throw error;
          return { errors: error.diagnostics, errorDetails: error.details };
        }
      },
      fail(details) {
        if (typeof details === "string") throw new VizeSfcCompileError(filePath, [details]);
        throw new VizeSfcCompileError(
          filePath,
          details.map(({ message }) => message),
          { details, source },
        );
      },
    },
  );
  if (logWarnings) {
    for (const warning of lowered.warnings) state.logger.warn(`Warning in ${filePath}: ${warning}`);
  }
  const loweredMap = parseSourceMap(lowered.map);
  return {
    code: lowered.code,
    map: emitted.map && loweredMap ? composeSourceMaps(loweredMap, emitted.map) : null,
  };
}
