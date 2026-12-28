/** Vize Rspack Plugin — injects Vue feature flags, auto-clones style rules, dev logging. */

import type { Compiler, RuleSetRule } from "@rspack/core";
import type { VizeRspackPluginOptions } from "../types/index.ts";
import { JSX_STYLE_QUERY } from "../shared/jsx-style.ts";
import { matchesPattern } from "../shared/utils.ts";
import { getLegacyNativeCssState, resolveNativeCss } from "../shared/nativeCss.ts";
import { applyRuleCloning } from "./ruleCloning.ts";
import { applyNativeCssMode } from "./loaderOptions.ts";

/** Configure Vue feature flags and the Rspack rules used by the Vize loaders. */
export class VizePlugin {
  static readonly name = "VizePlugin";

  private options: VizeRspackPluginOptions;

  constructor(options: VizeRspackPluginOptions = {}) {
    this.options = options;
  }

  apply(compiler: Compiler): void {
    const logger = compiler.getInfrastructureLogger(VizePlugin.name);
    const isProduction = this.options.isProduction ?? compiler.options.mode === "production";

    const legacyOptions = [
      "include",
      "exclude",
      "isProduction",
      "ssr",
      "sourceMap",
      "vapor",
      "jsxMode",
      "jsxCompat",
      "root",
      "compilerOptions",
    ] as const;
    const configuredLegacyOptions = legacyOptions.filter((key) => this.options[key] !== undefined);
    if (configuredLegacyOptions.length > 0) {
      logger.warn(
        `Deprecated VizePlugin options: ${configuredLegacyOptions.join(", ")}. ` +
          "Compilation options belong in loader options; file filters belong in module.rules. " +
          "Legacy plugin behavior is unchanged: compilation options are not forwarded. See MIGRATION.md.",
      );
    }

    if (this.options.debug && this.options.vapor && !isProduction) {
      logger.debug(
        "Legacy plugin vapor is set; configure vapor on the loader to select compilation mode.",
      );
    }

    const legacyNativeCssState = getLegacyNativeCssState(compiler.options);
    const rspackVersion = (compiler.webpack as unknown as { rspackVersion?: string })
      ?.rspackVersion;
    const isCssNativeEnabled = resolveNativeCss(
      this.options.css?.native,
      compiler.options,
      rspackVersion,
    );

    if (this.options.css?.native && legacyNativeCssState === "disabled") {
      logger.warn(
        "`css.native: true` is set but `experiments.css` is not enabled in rspack config.",
      );
    }

    const rules = compiler.options.module?.rules;
    const autoRules = this.options.autoRules ?? true;
    if (rules) {
      applyNativeCssMode(rules as (RuleSetRule | "...")[], isCssNativeEnabled, autoRules);
    }

    // 1. Auto-inject style sub-request rules
    if (autoRules) {
      const rules = compiler.options.module?.rules;
      if (rules) {
        const result = applyRuleCloning(rules as (RuleSetRule | "...")[], isCssNativeEnabled);
        // Keep CSS from used JSX components even under package sideEffects: false.
        rules.push({
          resourceQuery: JSX_STYLE_QUERY,
          sideEffects: true,
          ...(isCssNativeEnabled ? { test: /\.[jt]sx\.css$/, type: "css/auto" } : {}),
        });
        if (result.applied && this.options.debug) {
          logger.debug(
            `Auto-injected ${result.clonedCount} style rule(s) for Vue SFC sub-requests.`,
          );
        }
        for (const w of result.warnings) {
          logger.warn(w);
        }
      }
    }

    // 2. Auto-inject TypeScript post-processing for .vue files
    const autoTs = this.options.typescript ?? true;
    if (autoTs) {
      const rules = compiler.options.module?.rules;
      if (rules) {
        const alreadyHasPostRule = rules.some((r) => {
          if (r === "..." || typeof r !== "object" || r === null) return false;
          const rule = r as RuleSetRule;
          if (rule.enforce !== "post") return false;
          const t = rule.test;
          if (t instanceof RegExp) return t.test("App.vue");
          if (typeof t === "string") return t.includes(".vue");
          return false;
        });
        if (!alreadyHasPostRule) {
          rules.push({
            test: /\.vue$/,
            resourceQuery: { not: [/type=/] },
            enforce: "post" as const,
            loader: "builtin:swc-loader",
            options: {
              jsc: {
                parser: {
                  syntax: "typescript",
                },
              },
            },
            type: "javascript/auto",
          });
          if (this.options.debug) {
            logger.debug("Auto-injected TypeScript post-processing rule for .vue files.");
          }
        }
      }
    }

    // 3. Inject Vue feature flags (skip already-defined)
    const { DefinePlugin } = compiler.webpack;
    const existingDefines = new Set<string>();
    for (const plugin of compiler.options.plugins ?? []) {
      const defs = (plugin as unknown as { definitions?: Record<string, unknown> })?.definitions;
      if (defs) {
        for (const key of Object.keys(defs)) {
          existingDefines.add(key);
        }
      }
    }

    const vueDefines: Record<string, string> = {};
    if (!existingDefines.has("__VUE_OPTIONS_API__")) {
      vueDefines["__VUE_OPTIONS_API__"] = JSON.stringify(true);
    }
    if (!existingDefines.has("__VUE_PROD_DEVTOOLS__")) {
      vueDefines["__VUE_PROD_DEVTOOLS__"] = JSON.stringify(!isProduction);
    }
    if (!existingDefines.has("__VUE_PROD_HYDRATION_MISMATCH_DETAILS__")) {
      vueDefines["__VUE_PROD_HYDRATION_MISMATCH_DETAILS__"] = JSON.stringify(!isProduction);
    }

    if (Object.keys(vueDefines).length > 0) {
      new DefinePlugin(vueDefines).apply(compiler);
    }

    // 4. Dev mode file-change logging
    if (this.options.debug && !isProduction) {
      compiler.hooks.watchRun.tap(VizePlugin.name, (comp) => {
        const changed = comp.modifiedFiles;
        const removed = comp.removedFiles;

        if (changed) {
          for (const file of changed) {
            if (file.endsWith(".vue") && this.shouldHandleFile(file)) {
              logger.debug(`Vue file changed: ${file}`);
            }
          }
        }

        if (removed) {
          for (const file of removed) {
            if (file.endsWith(".vue") && this.shouldHandleFile(file)) {
              logger.debug(`Vue file removed: ${file}`);
            }
          }
        }
      });
    }
  }

  private shouldHandleFile(file: string): boolean {
    if (!matchesPattern(file, this.options.include, true)) {
      return false;
    }

    if (matchesPattern(file, this.options.exclude, false)) {
      return false;
    }

    return true;
  }
}
