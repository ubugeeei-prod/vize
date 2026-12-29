/**
 * `pluginVize` — an Rsbuild plugin that compiles Vue SFCs with Vize. Rslib,
 * Rstest and Rspress accept Rsbuild plugins, so it covers the Rstack family.
 */

import { JSX_STYLE_QUERY } from "../shared/jsx-style.ts";
import { createRequire } from "node:module";
import type { RsbuildPlugin, Rspack } from "@rsbuild/core";
import type {
  VizeJsxLoaderOptions,
  VizeSfcLoaderOptions,
  VizeTsrxLoaderOptions,
} from "../types/index.ts";
import {
  VUE_STYLE_QUERY,
  applyBuiltinCssModules,
  applyScopeLoader,
  typescriptSwcOptions,
  vueCssModulesAuto,
} from "./chain.ts";

/** Name under which Rsbuild registers this plugin. */
export const PLUGIN_VIZE_NAME = "rsbuild:vize";
const PLUGIN_VUE_NAME = "rsbuild:vue";

/** Options accepted by `pluginVize`. */
export interface PluginVizeOptions {
  /** Files compiled as Vue SFCs. @default /\.vue$/ */
  test?: Rspack.RuleSetCondition;
  /**
   * SFC loader options. Set native compiler options such as `whitespace`,
   * `propsDestructure` and `customElements` under `loaderOptions.compilerOptions`.
   * CSS routing is managed by the plugin. `ssr` defaults to `true` for
   * `output.target: "node"` environments, as with `@rsbuild/plugin-vue`.
   * @default {}
   */
  loaderOptions?: Omit<VizeSfcLoaderOptions, "css" | "inlineMatchResource">;
  /**
   * Compile `.jsx`/`.tsx` modules as Vue JSX with the native JSX loader
   * instead of Rsbuild's SWC JSX transform. @default false
   */
  jsx?: boolean | (VizeJsxLoaderOptions & { test?: Rspack.RuleSetCondition });
  /** Compile `.tsrx` modules with the native TSRX loader. @default false */
  tsrx?: boolean | VizeTsrxLoaderOptions;
}

const require = createRequire(import.meta.url);

/** Absolute loader paths, so applications need not resolve the loaders themselves. */
function resolveLoader(name: string): string {
  return require.resolve(`@vizejs/rspack-plugin/${name}`);
}

function loaderSubOptions<T>(value: boolean | T | undefined): T | undefined {
  if (!value) return undefined;
  return value === true ? ({} as T) : value;
}

/** Compile Vue SFCs (and optionally Vue JSX / TSRX) in Rsbuild-based tools. */
export function pluginVize(options: PluginVizeOptions = {}): RsbuildPlugin {
  return {
    name: PLUGIN_VIZE_NAME,
    setup(api) {
      if (api.isPluginExists(PLUGIN_VUE_NAME)) {
        throw new Error(
          `[vize] pluginVize() and @rsbuild/plugin-vue both compile .vue files. ` +
            `Remove pluginVue() from the plugins list to use Vize.`,
        );
      }
      const major = Number.parseInt(api.context.version, 10);
      if (Number.isFinite(major) && major < 2) {
        throw new Error(`[vize] pluginVize() requires @rsbuild/core >= 2.0.`);
      }
      const isRstest = api.context.callerName === "rstest";
      const test = options.test ?? /\.vue$/;
      const jsx = loaderSubOptions(options.jsx);
      const tsrx = loaderSubOptions(options.tsrx);

      api.modifyEnvironmentConfig((config, { mergeEnvironmentConfig }) => {
        // Defaults first, so values from the user's `source.define` win.
        const merged = mergeEnvironmentConfig(
          {
            source: {
              define: {
                __VUE_OPTIONS_API__: true,
                __VUE_PROD_DEVTOOLS__: false,
                __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
              },
            },
          },
          config,
        );
        merged.output.cssModules.auto = vueCssModulesAuto(merged.output.cssModules.auto);
        return merged;
      });

      api.modifyBundlerChain((chain, { CHAIN_ID, environment, target, isDev }) => {
        const { config } = environment;
        chain.resolve.extensions.add(".vue");
        if (tsrx) chain.resolve.extensions.add(".tsrx");

        // SFC style blocks request `App.vue.<lang>`; let `lang="postcss"` reach
        // the CSS rule as it would with @rsbuild/plugin-vue.
        if (chain.module.rules.has(CHAIN_ID.RULE.CSS)) {
          chain.module.rule(CHAIN_ID.RULE.CSS).test(/\.(?:css|postcss|pcss)$/);
        }

        const userLoaderOptions = options.loaderOptions ?? {};
        const sfcOptions: VizeSfcLoaderOptions = {
          ssr: target === "node" && !isRstest,
          hotReload: isDev && Boolean(config.dev.hmr) && target === "web" && !isRstest,
          ...userLoaderOptions,
          css: { native: Boolean(config.css) },
          inlineMatchResource: true,
        };
        chain.module
          .rule(CHAIN_ID.RULE.VUE)
          .test(test)
          .with({ type: { not: "text" } })
          .use(CHAIN_ID.USE.VUE)
          .loader(resolveLoader("loader"))
          .options(sfcOptions);
        chain.module
          .rule("vue-text")
          .after(CHAIN_ID.RULE.VUE)
          .test(test)
          .with({ type: "text" })
          .type("asset/source");

        // Extract each style block before Rsbuild's CSS/Sass/Less rules see it.
        chain.module
          .rule("vize-style")
          .enforce("pre")
          .resourceQuery(VUE_STYLE_QUERY)
          .use("vize-style")
          .loader(resolveLoader("style-loader"));

        if (jsx) {
          chain.module.rule("vize-jsx-style").resourceQuery(JSX_STYLE_QUERY).sideEffects(true);
          const { test: jsxTest = /\.[jt]sx$/, ...jsxOptions } = jsx;
          chain.module
            .rule("vize-jsx")
            .test(jsxTest)
            .exclude.add(/[\\/]node_modules[\\/]/)
            .end()
            .use("vize-jsx")
            .loader(resolveLoader("jsx-loader"))
            .options(jsxOptions);
        }
        if (tsrx) {
          chain.module
            .rule("vize-tsrx")
            .test(/\.tsrx$/)
            .type("javascript/auto")
            .use("vize-tsrx")
            .loader(resolveLoader("tsrx-loader"))
            .options({ ssr: target === "node" && !isRstest, ...tsrx });
        }
      });

      // After every plugin has declared its CSS rules (Sass, Less, Stylus, ...).
      api.modifyBundlerChain({
        order: "post",
        handler: (chain, { CHAIN_ID, environment }) => {
          const scopeLoader = resolveLoader("scope-loader");
          applyScopeLoader(chain, CHAIN_ID, scopeLoader);
          if (environment.config.css) applyBuiltinCssModules(chain, CHAIN_ID);

          // Compiled SFC, TSX and TSRX output keeps TypeScript syntax; strip it
          // with Rsbuild's own SWC options so browserslist targets apply.
          const swcOptions = typescriptSwcOptions(chain, CHAIN_ID);
          chain.module
            .rule("vize-typescript")
            .test(test)
            .with({ type: { not: "text" } })
            .resourceQuery({ not: [/type=/] })
            .enforce("post")
            .type("javascript/auto")
            .use(CHAIN_ID.USE.SWC)
            .loader("builtin:swc-loader")
            .options(swcOptions);
          if (tsrx) {
            chain.module
              .rule("vize-tsrx")
              .use(CHAIN_ID.USE.SWC)
              .before("vize-tsrx")
              .loader("builtin:swc-loader")
              .options(swcOptions);
          }
        },
      });
    },
  };
}
