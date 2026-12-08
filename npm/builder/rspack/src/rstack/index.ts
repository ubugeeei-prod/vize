/**
 * `vize()` — a shared Rstack CLI configuration that adds `pluginVize` to the
 * selected `rstack.config.ts` tools. Pass it to `define.extends()`.
 */

import type { RsbuildPlugin } from "@rsbuild/core";
import { pluginVize, type PluginVizeOptions } from "../rsbuild/index.ts";

/** Rstack CLI tools whose Rsbuild pipeline compiles Vue files. */
export type VizeRstackTarget = "app" | "lib" | "doc";

/** Options accepted by the Rstack CLI shared configuration. */
export interface VizeRstackOptions extends PluginVizeOptions {
  /**
   * Tools that receive `pluginVize`. Only list tools the project defines: a
   * shared `app` layer makes `rs test` inherit the app configuration, as
   * Rstack CLI prefers `define.app()` over `define.lib()`. `rs test` inherits
   * the plugin from `app` or `lib` without a separate entry.
   * @default ["app"]
   */
  targets?: readonly VizeRstackTarget[];
}

type Plugins = { plugins: RsbuildPlugin[] };

/** The `RstackConfig` layers produced for `define.extends()`. */
export interface VizeRstackConfig {
  app?: Plugins;
  lib?: Plugins;
  doc?: { builderConfig: Plugins };
}

const TARGETS: readonly VizeRstackTarget[] = ["app", "lib", "doc"];

/** Compile Vue SFCs in the Rstack CLI tools listed by `targets`. */
export function vize(options: VizeRstackOptions = {}): VizeRstackConfig {
  const { targets = ["app"], ...plugin } = options;
  if (targets.length === 0) throw new Error("[vize] vize() needs at least one Rstack target.");
  const config: VizeRstackConfig = {};
  for (const target of targets) {
    if (!TARGETS.includes(target)) {
      throw new Error(`[vize] Unknown Rstack target "${String(target)}"; use app, lib or doc.`);
    }
    // Each tool merges its layers on its own, so every layer gets its own plugin.
    const plugins = { plugins: [pluginVize(plugin)] };
    if (target === "doc") config.doc = { builderConfig: plugins };
    else config[target] = plugins;
  }
  return config;
}
