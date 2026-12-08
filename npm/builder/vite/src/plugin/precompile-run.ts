/**
 * The pre-compilation pass.
 *
 * Scans the configured patterns, diffs them against the previous in-process
 * run, restores whatever the persistent cache can prove is still valid, and
 * batch-compiles the rest. Extracted from `state.ts` so the state module stays
 * a state module.
 */

import fs from "node:fs";
import { glob } from "tinyglobby";

import { formatCompileErrorMessage } from "../compiler.ts";
import { buildCompileBatchOptions, type CompileBatchOptions } from "../compile-options.ts";
import {
  chunkPrecompileFiles,
  diffPrecompileFiles,
  isPrecompileSfcPath,
  type PrecompileFileMetadata,
} from "./precompile.ts";
import {
  createDisabledPrecompileCache,
  hashPrecompileSource,
  openPrecompileCache,
  type PrecompileCache,
} from "./precompile-cache.ts";
import {
  getCompileOptionsForRequest,
  getEnvironmentCache,
  syncCollectedCssForFile,
  type VizePluginState,
} from "./state.ts";
import { compileScopedBatch } from "./precompile-scopes.ts";
import { isPluginVueCustomElement } from "./plugin-vue-options.ts";
import type { HostResolve } from "../../../shared/sfc-src.ts";
import { prepareSfcSrcRequests } from "./src-requests.ts";
import type { PrecompileInputOwner } from "./precompile-owner.ts";
import { watchTypeProject } from "./type-project-watches.ts";
import { statSourceFile } from "./filesystem-epoch.ts";

/** Known SFC diagnostics from speculative startup compilation, without I/O failures. */
export class PrecompileDiagnosticsError extends Error {
  override name = "PrecompileDiagnosticsError";
}

/**
 * The options the pre-compile batch actually compiles with.
 *
 * Also the input to the cache key, so the two can never drift: a new option
 * that reaches the native compiler reaches the key with it.
 */
function resolvePrecompileBatchOptions(state: VizePluginState, ssr: boolean): CompileBatchOptions {
  return getCompileOptionsForRequest(state, ssr);
}

function openCacheForRun(
  state: VizePluginState,
  batchOptions: CompileBatchOptions,
): PrecompileCache {
  if (!state.root) {
    return createDisabledPrecompileCache();
  }
  return openPrecompileCache({
    root: state.root,
    compileOptions: {
      options: buildCompileBatchOptions(batchOptions),
      scopes: state.compilerScopeIdentity,
      // Bump when the emitted module identity changes independently of the
      // compiler options. Otherwise a warm checkout could restore absolute-path
      // scope IDs written by an older plugin for byte-identical source.
      scopeId: "project-relative-source-v1",
    },
    onDiagnostic: (message, error) =>
      error === undefined ? state.logger.warn(message) : state.logger.warn(message, error),
  });
}

/**
 * Pre-compile all Vue files matching scan patterns.
 */
export async function compileAll(
  state: VizePluginState,
  owners: readonly PrecompileInputOwner[] = [],
  resolve?: HostResolve,
  addWatchFile?: (path: string) => void,
  ssr = false,
): Promise<void> {
  const startTime = performance.now();
  const files = await glob(state.scanPatterns!, {
    cwd: state.root,
    ignore: state.ignorePatterns,
    absolute: true,
    followSymbolicLinks: false,
  });
  const sfcFiles = files.filter(isPrecompileSfcPath);

  // Another environment of this build may already have looked at these files.
  const epoch = state.filesystemEpoch;
  const currentMetadata = new Map<string, PrecompileFileMetadata>();
  for (const file of sfcFiles) {
    try {
      currentMetadata.set(file, epoch ? epoch.sourceMetadata(file) : statSourceFile(file));
    } catch (e) {
      state.logger.error(`Failed to stat ${file}:`, e);
    }
  }

  const targetCache = getEnvironmentCache(state, ssr);
  const targetMetadata = ssr
    ? (state.ssrPrecompileMetadata ??= new Map())
    : state.precompileMetadata;
  const { changedFiles: changed, deletedFiles } = diffPrecompileFiles(
    sfcFiles,
    currentMetadata,
    targetMetadata,
  );
  // A newly active companion must not be hidden by unchanged in-memory metadata.
  // Re-read its candidates before either in-memory or persistent cache reuse.
  const changedFiles = owners.length > 0 ? sfcFiles : changed;
  const cachedFileCount = sfcFiles.length - changedFiles.length;

  for (const file of deletedFiles) {
    state.cache.delete(file);
    state.ssrCache.delete(file);
    if (state.extractCss) {
      state.collectedCss.delete(file);
    }
    state.precompileMetadata.delete(file);
    state.ssrPrecompileMetadata?.delete(file);
    state.pendingHmrUpdateTypes.delete(file);
  }

  state.logger.info(
    `Pre-compiling ${sfcFiles.length} Vue files... (${changedFiles.length} changed, ${cachedFileCount} cached, ${deletedFiles.length} removed)`,
  );

  if (changedFiles.length === 0) {
    const elapsed = (performance.now() - startTime).toFixed(2);
    state.logger.info(`Pre-compilation complete: cache reused (${elapsed}ms)`);
    return;
  }

  for (const file of changedFiles) {
    if (state.extractCss) {
      state.collectedCss.delete(file);
    }
    state.pendingHmrUpdateTypes.delete(file);
  }

  const batchOptions = resolvePrecompileBatchOptions(state, ssr);
  const cache = openCacheForRun(state, batchOptions);
  // A disabled cache must not pay for hashing it will never consult.
  const cacheEnabled = cache.file !== null;

  let successCount = 0;
  let restoredCount = 0;
  let failedCount = 0;
  let hasReadFailure = false;
  let nativeTimeMs = 0;
  const precompileFailures: string[] = [];
  const chunks = chunkPrecompileFiles(changedFiles, state.precompileBatchSize, {
    metadata: currentMetadata,
  });

  for (const chunk of chunks) {
    const fileContents: { path: string; source: string }[] = [];
    const sourceHashes = new Map<string, string>();
    for (const file of chunk) {
      let source: string;
      try {
        source = epoch ? epoch.readSource(file) : fs.readFileSync(file, "utf-8");
      } catch (e) {
        failedCount++;
        hasReadFailure = true;
        state.cache.delete(file);
        state.ssrCache.delete(file);
        state.collectedCss.delete(file);
        state.precompileMetadata.delete(file);
        state.ssrPrecompileMetadata?.delete(file);
        cache.delete(file);
        precompileFailures.push(`[vize] Failed to read ${file}: ${formatUnknownError(e)}`);
        state.logger.error(`Failed to read ${file}:`, e);
        continue;
      }

      if (owners.some((ownsInput) => ownsInput(file, source))) {
        // Ownership is source-wide, not environment-specific. A companion that
        // claims an input must invalidate stale client and SSR results even
        // when this scan is compiling only one environment.
        state.cache.delete(file);
        state.ssrCache.delete(file);
        state.collectedCss.delete(file);
        state.precompileMetadata.delete(file);
        state.ssrPrecompileMetadata?.delete(file);
        cache.delete(file);
        continue;
      }

      // The hash is taken from the bytes just read, so a cache hit means the
      // stored output was produced from exactly this source text.
      const sourceHash = cacheEnabled ? hashPrecompileSource(source) : undefined;
      const stored = sourceHash === undefined ? undefined : cache.get(file, sourceHash);
      if (stored) {
        const restored = { ...stored, source };
        targetCache.set(file, restored);
        const metadata = currentMetadata.get(file);
        if (metadata) {
          targetMetadata.set(file, metadata);
        }
        syncCollectedCssForFile(
          {
            ...state,
            extractCss: state.extractCss && !isPluginVueCustomElement(state.mergedOptions, file),
          },
          file,
          restored,
        );
        restoredCount++;
        continue;
      }

      if (sourceHash !== undefined) {
        sourceHashes.set(file, sourceHash);
      }
      fileContents.push({ path: file, source });
    }

    if (fileContents.length === 0) {
      continue;
    }

    if (resolve) {
      for (const file of fileContents) {
        await prepareSfcSrcRequests(state, resolve, file.path, file.source);
      }
    }
    const result = compileScopedBatch(fileContents, state, ssr);

    const chunkFailedCount = result.results.filter(
      (fileResult) => fileResult.errors.length > 0,
    ).length;
    failedCount += chunkFailedCount;
    successCount += result.results.length - chunkFailedCount;
    nativeTimeMs += result.timeMs;

    // Collect CSS for production extraction.
    // Skip files with delegated styles (preprocessor/CSS Modules) -- those go through
    // Vite's CSS pipeline and are extracted by Vite itself.
    for (const fileResult of result.results) {
      const metadata = currentMetadata.get(fileResult.path);

      if (fileResult.errors.length > 0) {
        state.cache.delete(fileResult.path);
        state.ssrCache.delete(fileResult.path);
        state.collectedCss.delete(fileResult.path);
        state.precompileMetadata.delete(fileResult.path);
        state.ssrPrecompileMetadata?.delete(fileResult.path);
        epoch?.forgetSource(fileResult.path);
        cache.delete(fileResult.path);
        precompileFailures.push(
          formatCompileErrorMessage(fileResult.path, fileResult.errors, fileResult.errorDetails),
        );
        continue;
      }

      if (!watchTypeProject(targetCache, fileResult.typeProject, addWatchFile)) {
        // The TypeScript project changed while the batch compiled, as Nuxt's
        // `.nuxt` tsconfigs do while the dev server starts (#12871). Keep no
        // result: the module compiles on request against the current project.
        targetCache.delete(fileResult.path);
        targetMetadata.delete(fileResult.path);
        state.collectedCss.delete(fileResult.path);
        cache.delete(fileResult.path);
        continue;
      }
      if (metadata) {
        targetMetadata.set(fileResult.path, metadata);
      }

      const compiled = targetCache.get(fileResult.path);
      const sourceHash = sourceHashes.get(fileResult.path);
      if (fileResult.warnings.length > 0) {
        // The disk entry does not carry diagnostics. Recompile warned sources
        // on every cold run so their warnings remain visible to the user.
        cache.delete(fileResult.path);
      } else if (compiled && sourceHash !== undefined) {
        cache.set(fileResult.path, sourceHash, compiled);
      }

      syncCollectedCssForFile(
        {
          ...state,
          extractCss:
            state.extractCss && !isPluginVueCustomElement(state.mergedOptions, fileResult.path),
        },
        fileResult.path,
        compiled,
      );
    }
  }

  // Files that vanished from the scan must not accumulate in the manifest.
  cache.retain(new Set(sfcFiles));
  cache.flush();

  const elapsed = (performance.now() - startTime).toFixed(2);
  const batchLabel = chunks.length === 1 ? "batch" : "batches";
  state.logger.info(
    `Pre-compilation complete: ${successCount} recompiled, ${restoredCount} restored from disk, ${cachedFileCount} reused, ${failedCount} failed (${elapsed}ms, native ${batchLabel}: ${nativeTimeMs.toFixed(2)}ms)`,
  );

  if (failedCount > 0) {
    const details = precompileFailures.length > 0 ? `\n\n${precompileFailures.join("\n\n")}` : "";
    const message = `[vize] Pre-compilation failed for ${failedCount} file(s).${details}`;
    if (hasReadFailure) throw new Error(message);
    throw new PrecompileDiagnosticsError(message);
  }
}

function formatUnknownError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
