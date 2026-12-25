import type { ResolvedVizeConfig, VizeOptions } from "../types.ts";
import { resolveExperimentalCompilerOptions } from "./experimentals.ts";
import { resolveCompatibilityOptions } from "./index-helpers.ts";

/** Host defaults, such as Nuxt's `vue.compilerOptions`, that every other source overrides. */
export type VizeCompilerDefaults = Pick<VizeOptions, "whitespace"> & { comments?: boolean };

export function mergeCompilerOptions(
  options: VizeOptions,
  sharedConfig: ResolvedVizeConfig | null,
  defaults: VizeCompilerDefaults = {},
): VizeOptions {
  const viteConfig = sharedConfig?.vite ?? {};
  const compilerConfig = sharedConfig?.compiler ?? {};
  const compatibility = resolveCompatibilityOptions(options, compilerConfig);
  const vueVersion = options.vueVersion ?? compatibility.vueVersion ?? 3;
  const mode =
    options.mode ??
    compilerConfig.mode ??
    (compatibility.scriptSetupInStandalone === true ? "function" : "module");
  const templateSyntax = options.templateSyntax ?? compilerConfig.templateSyntax ?? "standard";
  const propsDestructure =
    options.script?.propsDestructure ?? compilerConfig.script?.propsDestructure;

  return {
    ...options,
    ssr: options.ssr ?? compilerConfig.ssr ?? false,
    sourceMap: options.sourceMap ?? compilerConfig.sourceMap,
    ...(compilerConfig.script === undefined && options.script === undefined
      ? {}
      : {
          script: {
            ...compilerConfig.script,
            ...options.script,
            ...(propsDestructure === undefined ? {} : { propsDestructure }),
          },
        }),
    ...resolveExperimentalCompilerOptions(options, compilerConfig, sharedConfig?.experimentals),
    customRenderer: options.customRenderer ?? compilerConfig.customRenderer ?? false,
    customElements: options.customElements ?? compilerConfig.customElements,
    templateSyntax,
    whitespace: options.whitespace ?? compilerConfig.whitespace ?? defaults.whitespace,
    template: {
      ...options.template,
      compilerOptions: {
        cacheHandlers: compilerConfig.cacheHandlers,
        hoistStatic: compilerConfig.hoistStatic,
        prefixIdentifiers: compilerConfig.prefixIdentifiers,
        ...options.template?.compilerOptions,
        // An explicit `undefined` still admits the shared and host defaults.
        comments:
          options.template?.compilerOptions?.comments ??
          compilerConfig.comments ??
          defaults.comments,
      },
    },
    compatibility,
    vueVersion,
    mode,
    runtimeModuleName: options.runtimeModuleName ?? compilerConfig.runtimeModuleName ?? "vue",
    runtimeGlobalName: options.runtimeGlobalName ?? compilerConfig.runtimeGlobalName ?? "Vue",
    include: options.include ?? viteConfig.include,
    exclude: options.exclude ?? viteConfig.exclude,
    scanPatterns: options.scanPatterns ?? viteConfig.scanPatterns ?? sharedConfig?.files,
    precompileBatchSize: options.precompileBatchSize ?? viteConfig.precompileBatchSize,
    ignorePatterns: options.ignorePatterns ?? viteConfig.ignorePatterns ?? sharedConfig?.ignores,
  };
}
