import type { ConfigEnv, UserConfig, defineConfig } from "vite-plus";
import type { UserConfigExport, VizeOptions } from "../types.ts";
import type {
  CompilerConfig,
  FormatterConfig,
  LinterConfig,
  TypeCheckerConfig,
  VueOptions,
} from "../../../../cli/npm/vize/src/types/index.ts";

export type { VueOptions, VueOptionsEntry } from "../../../../cli/npm/vize/src/types/index.ts";

/** Inherit configuration additions from the consumer's Vite+ version. */
export type VitePlusConfig = Parameters<typeof defineConfig>[0];
export type VizeCompilerOptions = Omit<CompilerConfig, "compatibility"> &
  Omit<VizeOptions, "config">;
export interface VizeLintOptions extends LinterConfig {
  /** Also run the native typechecker before linting. @default false */
  typecheck?: boolean;
  /** Language of native lint diagnostics. @default "en" */
  locale?: "en" | "ja" | "zh";
  /** Detail shown with native lint diagnostics. @default "full" */
  helpLevel?: "full" | "short" | "none";
}
export interface VizePackOptions {
  /** Emit Vue and TypeScript declarations after the bundle succeeds. @default true */
  dts?: boolean;
  /** Override the native declaration output directory. Defaults to pack.outDir. */
  declarationDir?: string;
  /** Emit declaration maps pointing to authored sources. */
  declarationMap?: boolean;
  /** Enable compiler and bundle source maps. */
  sourcemap?: boolean;
  /** TypeScript project used for declaration generation. */
  tsconfig?: string;
}
type WithPack<T> = T extends (infer Item)[]
  ? WithPack<Item>[]
  : T & { vue?: VizePackOptions | false; vize?: never };
/**
 * Vite and Vite+ both accept a named plugin (including nested async options),
 * but their full Plugin hook types can come from different Vite installations.
 * Comparing those two recursive hook types makes TypeScript 5.9/6 crash.
 */
export type CompatiblePluginOption =
  | { name: string }
  | false
  | null
  | undefined
  | CompatiblePluginOption[]
  | Promise<CompatiblePluginOption>;
type WithCompatiblePlugins<T> = Omit<T, "plugins"> & {
  plugins?: CompatiblePluginOption[];
};
export interface VueIntegrationConfig {
  /** Shared native Vue policy. */
  vue?: VueOptions;
  compiler?: VizeCompilerOptions | false;
  typecheck?: TypeCheckerConfig | boolean;
  lint?: UserConfig["lint"] & { vue?: VizeLintOptions | boolean; vize?: never };
  fmt?: UserConfig["fmt"] & { vue?: FormatterConfig | boolean; vize?: never };
  pack?: WithPack<NonNullable<UserConfig["pack"]>>;
}
type WithVize<T> = T extends (...args: infer Args) => infer Result
  ? (...args: Args) => WithVize<Result>
  : T extends Promise<infer Result>
    ? Promise<WithVize<Result>>
    : Omit<WithCompatiblePlugins<T>, "lint" | "fmt" | "pack"> & VueIntegrationConfig;
export type VueConfig = WithVize<VitePlusConfig>;
export type VueConfigObject = Omit<WithCompatiblePlugins<UserConfig>, "lint" | "fmt" | "pack"> &
  VueIntegrationConfig;
export type VizeTask =
  | "editor:setup"
  | "check"
  | "typecheck"
  | "lint"
  | "lint:fix"
  | "fmt"
  | "fmt:check"
  | "pack"
  | "build"
  | "dev"
  | "preview"
  | "test";

export interface VizePlusOptions {
  /** Compiler plugin options; prefer the compiler config section. */
  plugin?: Omit<VizeOptions, "config"> | false;
  check?: boolean;
  lint?: boolean;
  fmt?: boolean;
  /** Disable overlapping Oxlint rules and exclude Vue from Oxfmt. @default true */
  conflicts?: boolean;
  /** Rename or disable generated tasks. Existing run.tasks take precedence. */
  tasks?: false | Partial<Record<VizeTask, string | false>>;
  /** Cache generated read-only checks using Vite+ file tracking. @default false */
  taskCache?: boolean;
}
export interface VizeTaskConfig {
  config?: UserConfigExport;
  options: VizePlusOptions;
  lintTypecheck?: boolean;
  lintLocale?: VizeLintOptions["locale"];
  lintHelpLevel?: VizeLintOptions["helpLevel"];
  lintIgnorePatterns?: string[];
  fmtIgnorePatterns?: string[];
  /** `vue.ignores` and `vue.formatter.ignorePatterns`, applied before native fmt sees an explicit path. */
  vueFmtIgnorePatterns?: string[];
}
export interface VizePlusConfigFactory {
  (env: ConfigEnv): Promise<ConfigWithVizeTasks>;
  /** Configure native Vue tooling without changing the existing Vite+ export. */
  withVue(vue: VueOptions): VizePlusConfigFactory;
}
export const sourceConfigKey = Symbol.for("@vizejs/vite-plugin/vite-plus/source");
export const taskConfigKey = Symbol.for("@vizejs/vite-plugin/vite-plus");
export type ConfigWithVizeTasks = UserConfig & { [taskConfigKey]?: VizeTaskConfig };
