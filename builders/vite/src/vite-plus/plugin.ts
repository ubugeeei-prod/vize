import type { PluginOption, UserConfig } from "vite-plus";
import type {
  FormatterConfig,
  TypeCheckerConfig,
} from "../../../../cli/npm/vize/src/types/index.ts";
import type {
  VizeCompilerOptions,
  VizeLintOptions,
  VizePackOptions,
  VizeTaskConfig,
  VueConfigObject,
  VueOptions,
} from "./types.ts";
import { taskConfigKey } from "./types.ts";
import { normalizeConfig } from "./config.ts";
import { configureTools } from "./conflicts.ts";
import { configurePack } from "./pack.ts";

/** Integration settings carried by the Vite+ plugin instead of the outer config. */
export interface VitePlusPluginOptions {
  /** Shared native Vue policy: compile, typeCheck, lint, fmt, languageServer and entries. */
  vue?: VueOptions;
  /** Vite+ compiler plugin controls; `false` keeps another Vue compiler. */
  compiler?: VizeCompilerOptions | false;
  /** Native check task controls; `false` disables the task. */
  typecheck?: TypeCheckerConfig | boolean;
  /** Native lint task options; the root `lint` block stays the Oxlint config. */
  lint?: VizeLintOptions | boolean;
  /** Native Vue formatter task options; `false` returns Vue formatting to Oxfmt. */
  fmt?: FormatterConfig | boolean;
  /** Native declaration options applied to every root `pack` entry. */
  pack?: VizePackOptions | false;
  /** Disable overlapping Oxlint rules and exclude Vue from Oxfmt. @default true */
  conflicts?: boolean;
}

/** Marks the plugin that carries Vite+ task settings for `vize-vp-task`. */
export const pluginOptionsKey = Symbol.for("@vizejs/vite-plugin/vite-plus/plugin");

type RootConfig = Pick<UserConfig, "lint" | "fmt" | "pack"> & {
  vue?: unknown;
  [taskConfigKey]?: unknown;
};
type ConfigPlugin = {
  name: string;
  [pluginOptionsKey]: VitePlusPluginOptions;
  config(config: RootConfig): Promise<void>;
};

/** Compose the plugin's settings with the root Vite+ lint, fmt and pack blocks. */
export function pluginSource(
  root: RootConfig | undefined,
  options: VitePlusPluginOptions,
): VueConfigObject {
  const lint = root?.lint as VueConfigObject["lint"];
  const fmt = root?.fmt as VueConfigObject["fmt"];
  const pack = root?.pack as VueConfigObject["pack"];
  return {
    ...(options.vue === undefined ? {} : { vue: options.vue }),
    ...(options.compiler === undefined ? {} : { compiler: options.compiler }),
    ...(options.typecheck === undefined ? {} : { typecheck: options.typecheck }),
    lint: options.lint === undefined ? lint : { ...lint, vue: options.lint },
    fmt: options.fmt === undefined ? fmt : { ...fmt, vue: options.fmt },
    pack:
      options.pack === undefined || pack === undefined
        ? pack
        : Array.isArray(pack)
          ? pack.map((entry) => ({ ...entry, vue: options.pack }))
          : { ...pack, vue: options.pack },
  };
}

/** Task settings for a config whose `plugins` carry the Vite+ integration. */
export function pluginTaskConfig(root: RootConfig, options: VitePlusPluginOptions): VizeTaskConfig {
  return normalizeConfig(pluginSource(root, options), integration(options)).metadata;
}

/**
 * Configure the native Vue toolchain from Vite+'s `plugins` array.
 *
 * Keep the outer `defineConfig` from `vite-plus`. The plugin adjusts the root
 * `lint`, `fmt` and `pack` blocks while Vite+ resolves the config, and
 * `vize-vp-task` reads the same options from the plugin.
 */
export function vize(options: VitePlusPluginOptions = {}): PluginOption[] {
  const { metadata, compiler, plugin } = normalizeConfig(
    pluginSource(undefined, options),
    integration(options),
  );
  const resolvingMetadata = process.env["VP_RESOLVING_CONFIG_METADATA"] === "1";
  const configPlugin: ConfigPlugin = {
    name: "vite-plugin-vize:vite-plus",
    [pluginOptionsKey]: options,
    async config(config) {
      if (config[taskConfigKey] !== undefined) {
        throw new Error(
          "Configure Vize once: use the vize() plugin or vitePlusConfig()/defineConfig() from @vizejs/vite-plugin/vite-plus, not both.",
        );
      }
      if (config.vue !== undefined) {
        throw new Error("With the vize() plugin, move root vue: settings into vize({ vue: ... }).");
      }
      const source = pluginSource(config, options);
      const resolved = normalizeConfig(source, integration(options));
      const tools = configureTools(resolved.vp, resolved.metadata.options, !resolvingMetadata);
      // Vite merges returned arrays by concatenation; assign the composed
      // blocks so ignore patterns and plugin lists stay unique.
      if (tools.lint !== undefined) config.lint = tools.lint;
      if (tools.fmt !== undefined) config.fmt = tools.fmt;
      if (source.pack !== undefined)
        config.pack = await configurePack(source.pack, resolved.compiler, resolved.metadata);
    },
  };
  if (compiler === false || resolvingMetadata) return [configPlugin as PluginOption];
  const compilerPlugin = import("../plugin/index.ts").then(
    ({ vize: createCompiler }) =>
      // The optional Vite+ peer may expose a different Vite type instance.
      createCompiler({
        ...plugin,
        configMode: false,
        config: metadata.config,
      }) as unknown as PluginOption,
  );
  return [configPlugin as PluginOption, compilerPlugin];
}

function integration(options: VitePlusPluginOptions) {
  return options.conflicts === undefined ? {} : { conflicts: options.conflicts };
}

/** Find the single Vize plugin in a loaded (unresolved) Vite+ config. */
export async function findPluginOptions(
  plugins: unknown,
): Promise<VitePlusPluginOptions | undefined> {
  const found: VitePlusPluginOptions[] = [];
  async function visit(option: unknown): Promise<void> {
    const value = await option;
    if (Array.isArray(value)) {
      for (const item of value) await visit(item);
    } else if (typeof value === "object" && value !== null && pluginOptionsKey in value) {
      found.push((value as ConfigPlugin)[pluginOptionsKey]);
    }
  }
  await visit(plugins);
  if (found.length > 1) throw new Error("Add the vize() plugin to Vite+ plugins only once.");
  return found[0];
}
