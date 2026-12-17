import type { LintRule, PluginData } from "./v2-rule.js";

export type * from "./v2-rule.js";
export { defineFragment, defineRule, facts, records } from "./v2-rule.js";

/** Experimental integrated plugin API generation. */
export declare const PLUGIN_API_VERSION: 2;
/** Registered symbol that hosts read from every `vue.plugins` entry. */
export declare const PLUGIN_ENTRY: unique symbol;

/** Contract of one boolean directive modifier. */
export interface PluginDirectiveModifier {
  /** Defaults to `true`. A required modifier cannot declare a default. */
  optional?: boolean;
  /** Defaults to `false`. */
  default?: boolean;
}

/** Contribution recorder passed to `setup`. */
export interface PluginSetupApi {
  readonly lint: {
    /**
     * Register one `defineRule` rule. `options` override its option defaults
     * key by key and become part of the plan. Defaults to the rule's defaults.
     */
    rule<O>(
      rule: LintRule<any, any, O, any, any>,
      options?: { readonly [Key in keyof O]?: O[Key] },
    ): void;
  };
  readonly sfc: {
    /**
     * Declared only: no product admits custom-block ownership yet.
     * `lang` defaults to every language of the block.
     */
    block(type: string, contract?: { lang?: string }): void;
  };
  readonly vue: {
    /**
     * Lint and the language server check modifier contracts and `vize build`
     * compiles their defaults; the plan loads once the type checker implements
     * directives too. Modifiers default to none.
     */
    directive(
      name: string,
      contract?: { modifiers?: Readonly<Record<string, PluginDirectiveModifier>> },
    ): void;
  };
}

/** A declared, inspectable permission. JavaScript callbacks remain trusted code. */
export type PluginPermission =
  | { kind: "env"; keys: readonly string[] }
  | { kind: "fs.read"; paths: readonly string[] };

/** Authored definition of an experimental v2 plugin. */
export interface VizePluginDefinition<Options extends PluginData> {
  apiVersion: 2;
  stability: "experimental";
  /** Package-style name; it namespaces every contribution. */
  name: string;
  version: string;
  /** Every field defaults to every supported value. */
  supports?: {
    vue?: readonly ("2" | "3")[];
    outputs?: readonly ("vdom" | "vapor" | "ssr")[];
    runtimes?: readonly ("node" | "bun")[];
  };
  /** Defaults to `[]`. */
  permissions?: readonly PluginPermission[];
  /** Every configuration or ambient value the callbacks read outside their batch. Defaults to `[]`. */
  cacheInputs?: readonly { name: string; value: string }[];
  /** Plugin names this plugin must run before. Defaults to `[]`. */
  before?: readonly string[];
  /** Plugin names this plugin must run after. Defaults to `[]`. */
  after?: readonly string[];
  setup(api: PluginSetupApi, options: Options): void;
}

/** A resolved `vue.plugins` entry. Its manifest is lowered data only. */
export interface VizePluginEntry {
  readonly name: string;
  readonly version: string;
  readonly [PLUGIN_ENTRY]: {
    readonly apiVersion: 2;
    readonly manifest: Readonly<Record<string, PluginData>>;
    readonly callbacks: readonly Readonly<Record<string, (...args: never[]) => unknown>>[];
  };
}

/** Define an experimental v2 plugin factory; its options default to `{}`. */
export declare function defineVizePlugin<Options extends PluginData = Record<string, never>>(
  definition: VizePluginDefinition<Options>,
): (options?: Options) => VizePluginEntry;
