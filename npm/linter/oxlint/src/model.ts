import type {
  OxlintHtmlOptions,
  OxlintHtmlOutcome,
  OxlintTsrxOptions,
  OxlintTsrxSelection,
} from "@vizejs/native";
import type { VOnEventHyphenationOptions } from "./v-on-event-options.js";
import type { AttributeHyphenationOptions } from "./attribute-options.js";
import type { PropNameCasingOptions } from "./prop-name-options.js";

export interface PatinaPosition {
  line: number;
  column: number;
  offset: number;
}

export interface PatinaLocation {
  start: PatinaPosition;
  end: PatinaPosition;
}

export interface PatinaDiagnostic {
  rule: string;
  severity: "error" | "warning";
  message: string;
  location: PatinaLocation;
  help: string | null;
  /** Present only when the native caller requests includeFixes. */
  fix?: NativeLintFix | null;
}

export interface NativeLintFix {
  message: string;
  edits: { start: number; end: number; newText: string }[];
}

export interface PatinaLintResult {
  filename: string;
  errorCount: number;
  warningCount: number;
  diagnostics: PatinaDiagnostic[];
}

export interface PatinaRuleMeta {
  name: string;
  description: string;
  category: string;
  fixable: boolean;
  defaultSeverity: "error" | "warning";
  presets: PatinaPreset[];
  /** Whether the rule can report on a plain `.js` or `.ts` module. Older bindings leave it out. */
  plainScripts?: boolean;
}

/** Existing native parser geometry. Every offset and column is a UTF-8 byte count. */
export interface NativeSfcLocation {
  start: number;
  end: number;
  tagStart: number;
  tagEnd: number;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface NativeSfcBlock {
  content: string;
  loc: NativeSfcLocation;
}

export interface NativeSfcDescriptor {
  source: string;
  template: NativeSfcBlock | null;
  script: (NativeSfcBlock & { setup: boolean }) | null;
  scriptSetup: (NativeSfcBlock & { setup: boolean }) | null;
  styles: NativeSfcBlock[];
  customBlocks: (NativeSfcBlock & { type: string })[];
}

export interface PatinaBinding {
  parseSfc(source: string): NativeSfcDescriptor;
  lintOxlintHtml?: (options: OxlintHtmlOptions) => OxlintHtmlOutcome;
  selectOxlintTsrx?: (options: OxlintTsrxOptions) => OxlintTsrxSelection;
  lintPatinaSfc(
    source: string,
    options?: {
      filename?: string;
      locale?: string;
      helpLevel?: HelpLevel;
      preset?: PatinaPreset;
      enabledRules?: string[];
      includeFixes?: boolean;
      typeAware?: boolean;
      corsaPath?: string;
      componentNameInTemplateCasing?: ComponentNameInTemplateCasingOption;
      customEventNameCasing?: CustomEventNameCasingOption;
      noMutatingProps?: NoMutatingPropsOption;
      defineMacrosOrder?: DefineMacrosOrderOption;
      sfcElementOrder?: SfcElementOrderOption;
      htmlSelfClosing?: HtmlSelfClosingOption;
      vOnEventHyphenation?: HyphenationStyle;
      attributeHyphenation?: HyphenationStyle;
      attributeHyphenationIgnore?: string[];
      attributeHyphenationIgnoreTags?: string[];
      /** Full CLI-compatible per-rule option map. */
      ruleOptionsJson?: string;
      /** Read imported type sources once per process, for a process that is one lint run. */
      runScopedTypeSources?: boolean;
    },
  ): PatinaLintResult;
  getPatinaRules(): PatinaRuleMeta[];
}

export type HelpLevel = "none" | "short" | "full";
export type PatinaPreset =
  | "general-recommended"
  | "essential"
  | "ecosystem"
  | "incremental"
  | "opinionated"
  | "nuxt";

export interface PatinaSettings {
  locale?: string;
  helpLevel?: HelpLevel;
  preset?: PatinaPreset;
  typeAware?: boolean;
  corsaPath?: string;
  /** Rules to evaluate together. Oxlint's own rules still control reporting. */
  rules?: readonly string[] | Record<string, unknown>;
  /** `linter.tailwind`: the Tailwind CSS entry and class helper names. */
  tailwind?: TailwindSettings;
}

export interface TailwindSettings {
  entry?: string | Record<string, string>;
  callees?: string[];
}

export interface PatinaRuleOptions {
  componentNameInTemplateCasing?: ComponentNameInTemplateCasingOption;
  customEventNameCasing?: CustomEventNameCasingOption;
  noMutatingProps?: NoMutatingPropsOption;
  defineMacrosOrder?: DefineMacrosOrderOption;
  sfcElementOrder?: SfcElementOrderOption;
  htmlSelfClosing?: HtmlSelfClosingOption;
  vOnEventHyphenation?: HyphenationStyle;
  attributeHyphenation?: HyphenationStyle;
  attributeHyphenationIgnore?: string[];
  attributeHyphenationIgnoreTags?: string[];
  /** Full CLI-compatible per-rule option map. */
  ruleOptions?: VizeRuleOptions;
}

export interface VizeRuleOptions {
  "vue/prop-name-casing"?: PropNameCasingOptions;
  "script/consistent-type-imports"?: {
    prefer?: "type-imports" | "no-type-imports";
    fixStyle?: "separate-type-imports" | "inline-type-imports";
    disallowTypeAnnotations?: boolean;
    emitDecoratorMetadata?: boolean;
  };
  "script/define-props-destructuring"?: {
    destructure?: "only-when-assigned" | "always" | "never";
  };
  "html/no-empty-palpable-content"?: { contentDirectives?: string[] };
  "type/strict-boolean-expressions"?: {
    allowString?: boolean;
    allowNumber?: boolean;
    allowNullableObject?: boolean;
    allowNullableBoolean?: boolean;
    allowNullableString?: boolean;
    allowNullableNumber?: boolean;
    allowNullableEnum?: boolean;
    allowAny?: boolean;
  };
  "script/no-restricted-globals"?: {
    globals?: Array<{ name: string; message?: string }>;
  };
  "script/no-restricted-members"?: {
    members?: Array<{ object: string; property: string; message?: string }>;
  };
  "vue/component-name-in-template-casing"?: {
    casing?: ComponentNameInTemplateCasingOption;
    registeredComponentsOnly?: boolean;
    globals?: string[];
    ignores?: string[];
  };
  "script/custom-event-name-casing"?: { casing?: CustomEventNameCasingOption };
  "vue/no-mutating-props"?: NoMutatingPropsOption;
  "vue/warn-custom-directive"?: { ignore?: string[] };
  "vue/no-bare-strings-in-template"?: {
    allowlist?: string[];
    attributes?: Record<string, string[]>;
    directives?: string[];
  };
  "a11y/anchor-has-content"?: { accessibleChildren?: string[] };
  "a11y/label-has-for"?: { controlComponents?: string[] };
  "vue/enforce-style-attribute"?: { allow?: Array<"plain" | "scoped" | "module"> };
  "vue/no-restricted-syntax"?: {
    selectors?: Array<string | { selector: string; message?: string }>;
  };
  "vue/no-restricted-html-elements"?: string | RestrictedHtmlElementEntry[];
  "vue/no-restricted-static-attribute"?: string | RestrictedStaticAttributeEntry[];
  "vue/no-restricted-v-on"?: string | RestrictedVOnEntry[];
  "vue/quote-props"?: "as-needed";
  "vue/sort-keys"?: {
    order?: "asc" | "desc";
    caseSensitive?: boolean;
    natural?: boolean;
  };
  "vue/require-component-registration"?: { globals?: string[] };
  "vue/no-undefined-refs"?: { globals?: string[] };
  "vue/sfc-element-order"?: SfcElementOrderOption;
  "vue/html-self-closing"?: HtmlSelfClosingOption;
  "vue/html-quotes"?: HtmlQuotesConfig;
  "vue/component-definition-name-casing"?: "PascalCase" | "kebab-case";
  "vue/mustache-interpolation-spacing"?: MustacheInterpolationSpacingStyle;
  "vue/next-tick-style"?: NextTickStyle;
  "vue/v-on-event-hyphenation"?: HyphenationStyle | VOnEventHyphenationOptions;
  "vue/v-bind-style"?: VBindStyleConfig;
  "vue/v-on-style"?: VOnStyle;
  "vue/v-slot-style"?: VSlotStyle;
  "vue/attribute-hyphenation"?: HyphenationStyle | AttributeHyphenationOptions;
  "vue/valid-v-on"?: { modifiers?: string[] };
  "vue/valid-v-slot"?: { allowModifiers?: boolean };
  "musea/prefer-design-tokens"?: {
    tokens?: Array<{ path: string; value: string; tier?: string }>;
  };
  "vue/block-lang"?: import("./block-limit-options.js").BlockLangRuleOptions;
  "max-lines"?: import("./block-limit-options.js").MaxLinesRuleOptions;
  "vue/max-lines-per-block"?: import("./block-limit-options.js").MaxLinesPerBlockRuleOptions;
  "ecosystem/tailwind-no-restricted-classes"?: {
    restrict?: { pattern: string; message?: string }[];
  };
  "ecosystem/tailwind-no-unknown-classes"?: { ignore?: string[] };
  "ecosystem/tailwind-enforce-consistent-line-wrapping"?: {
    printWidth?: number;
    classesPerLine?: number;
  };
  /** `settings.vize.tailwind`, carried with the rule options. */
  tailwind?: TailwindSettings;
}

export interface LineColumn {
  line: number;
  column: number;
}

export type ComponentNameInTemplateCasingOption = "PascalCase" | "kebab-case";
export type CustomEventNameCasingOption = "lowercase" | "camelCase" | "kebab-case";
export interface NoMutatingPropsOption {
  shallowOnly?: boolean;
}
export interface DefineMacrosOrderOption {
  order?: string[];
}
export type SfcElementOrderGroup = string | string[];
export interface SfcElementOrderOption {
  order?: SfcElementOrderGroup[];
}
export type HtmlSelfClosingStyle = "always" | "never" | "any";
export interface HtmlSelfClosingOption {
  html?: {
    void?: HtmlSelfClosingStyle;
    normal?: HtmlSelfClosingStyle;
    component?: HtmlSelfClosingStyle;
  };
  svg?: HtmlSelfClosingStyle;
  math?: HtmlSelfClosingStyle;
}

export type HtmlQuoteStyle = "double" | "single";
export type HtmlQuotesConfig = HtmlQuoteStyle | { style?: HtmlQuoteStyle; avoidEscape?: boolean };
export type MustacheInterpolationSpacingStyle = "always" | "never";
export type NextTickStyle = "promise" | "callback";
export type HyphenationStyle = "always" | "never";
export type VBindStyle = "shorthand" | "longform";
export interface VBindStyleOptions {
  sameNameShorthand?: "always" | "never" | "ignore";
}
/** The style, or eslint-plugin-vue's `[style, options]` tuple. */
export type VBindStyleConfig = VBindStyle | [VBindStyle] | [VBindStyle, VBindStyleOptions];
export type RestrictedHtmlElementEntry = string | { element: string | string[]; message?: string };
export type RestrictedVOnEntry =
  | string
  | { argument: string; modifiers?: string[]; element?: string; message?: string };
export type VOnStyle = "shorthand" | "longform";
export type VSlotUniformStyle = "shorthand" | "longform";
export type VSlotStyleValue = VSlotUniformStyle | "v-slot";
export type VSlotStyle =
  | VSlotUniformStyle
  | {
      atComponent?: VSlotStyleValue;
      default?: VSlotStyleValue;
      named?: VSlotUniformStyle;
    };

export type SfcBlockKind = "template" | "script" | "script-setup" | "style" | "custom";

export interface SfcBlock {
  kind: SfcBlockKind;
  name: string;
  content: string;
  contentStart: LineColumn;
  contentEnd: LineColumn;
}

export interface SingleScriptMap {
  block: SfcBlock;
  /**
   * SFC position of the extracted program's first character. Oxlint hands JS
   * plugins the block body without the newline that follows the open tag, so
   * this is not always `block.contentStart`.
   */
  scriptStart: LineColumn;
}

export type RestrictedStaticAttributeEntry =
  | string
  | { key: string; value?: string | true; element?: string; message?: string };
