import type { BunPlugin } from "unplugin";
import { narrowBunFilters } from "./bun-filters.ts";
import { setupBunRuntime, type BunRuntimeBuilder } from "./bun-runtime.ts";
import { normalizeOptions, vizeUnplugin } from "./unplugin.ts";
import type { VizeUnpluginOptions } from "./types.ts";

/** `Bun.plugin` hands a runtime builder: no `config`, no bundler lifecycle. */
function isRuntimeBuilder(build: object): build is BunRuntimeBuilder {
  return !("config" in build);
}

/**
 * Bun plugin factory backed by the shared Vize unplugin implementation.
 *
 * Under `Bun.build` and Bun's dev server the plugin runs the shared bundler
 * hooks. Registered with `Bun.plugin` (for `bun run` and `bun test`), it
 * compiles each module synchronously at import time (see bun-runtime.ts).
 */
function vizeBunPlugin(options?: VizeUnpluginOptions): BunPlugin {
  const bundlerPlugin = vizeUnplugin.bun(options);
  return {
    ...bundlerPlugin,
    setup(build: object) {
      if (isRuntimeBuilder(build)) {
        setupBunRuntime(build, normalizeOptions(options));
        return;
      }
      return bundlerPlugin.setup(narrowBunFilters(build));
    },
  };
}

export default vizeBunPlugin;
