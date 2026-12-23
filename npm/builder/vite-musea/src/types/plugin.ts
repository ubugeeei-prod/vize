import type { Ref } from "vue";
import type { MuseaGlobals, MuseaToolbarControl } from "../toolbar.js";
import type { CaptureConfig, CiConfig, ComparisonConfig, VrtOptions } from "./vrt.js";
import type { A11yOptions } from "./api.js";
import type { MuseaTokenPreviewConfig } from "../tokens/preview.js";
import type { MuseaExternalArtStatus, MuseaExternalArtStatusName } from "./art.js";

export type MuseaTagBadgeVariant = "neutral" | "info" | "success" | "warning" | "error";

export interface MuseaTagConfig {
  label?: string;
  variant?: MuseaTagBadgeVariant;
  /** CSS color used for the tag text and border. */
  color?: string;
  /** Keep service tags searchable while omitting them from cards and headers. */
  hidden?: boolean;
  /** Initial sidebar filter state. */
  defaultFilter?: "include" | "exclude" | "neutral";
}

export type MuseaExternalStatusValue = MuseaExternalArtStatusName | MuseaExternalArtStatus;

export interface MuseaGalleryMetadataConfig {
  tags?: Record<string, MuseaTagConfig>;
}

export interface MuseaPreviewContext {
  /** Replaced whenever a project toolbar value changes. Watch this ref directly. */
  globals: Readonly<Ref<MuseaGlobals>>;
}

export type MuseaVueVersion = 0.11 | 1 | 2 | "2.7" | 3 | 4 | "legacy";

/**
 * Theme color definitions for Musea gallery UI.
 * All properties are optional — unspecified colors inherit from the `base` built-in theme.
 */
export interface MuseaThemeColors {
  bgPrimary?: string;
  bgSecondary?: string;
  bgTertiary?: string;
  bgElevated?: string;
  accent?: string;
  accentHover?: string;
  accentContrast?: string;
  accentSubtle?: string;
  text?: string;
  textSecondary?: string;
  textMuted?: string;
  border?: string;
  borderSubtle?: string;
  success?: string;
  error?: string;
  info?: string;
  warning?: string;
  shadow?: string;
}

/**
 * Custom theme definition.
 */
export interface MuseaTheme {
  /** Unique name for this theme. */
  name: string;
  /** Built-in theme to inherit unspecified colors from. @default 'dark' */
  base?: "dark" | "light";
  /** Color overrides. */
  colors: MuseaThemeColors;
}

export interface MuseaVrtOptions extends VrtOptions {
  capture?: CaptureConfig;
  comparison?: ComparisonConfig;
  ci?: CiConfig;

  /**
   * axe-core options for `musea-vrt --a11y`.
   *
   * Only path: `musea({ vrt: { a11y: { excludeRules, includeRules, level } } })`.
   * The CLI passes this object to `MuseaA11yRunner`. `--a11y` still decides
   * whether audits run.
   */
  a11y?: A11yOptions;
}

/**
 * Musea plugin options.
 */
export interface MuseaOptions {
  /**
   * Glob patterns to include Art files.
   * @default ['**\/*.art.vue']
   */
  include?: string[];

  /**
   * Glob patterns to exclude.
   * @default ['node_modules/**', 'dist/**']
   */
  exclude?: string[];

  /** Project-level tag presentation and default sidebar filters. */
  tags?: Record<string, MuseaTagConfig>;

  /**
   * Per-Art statuses keyed by project-relative path, absolute path, or Art title.
   * A string value is resolved as a JSON file relative to the Vite root.
   */
  statuses?: string | Record<string, MuseaExternalStatusValue>;

  /**
   * Base path for Musea gallery UI.
   * @default '/__musea__'
   */
  basePath?: string;

  /**
   * Enable Storybook CSF output.
   * @default false
   */
  storybookCompat?: boolean;

  /**
   * Storybook output directory (when storybookCompat is true).
   * @default '.storybook/stories'
   */
  storybookOutDir?: string;

  /**
   * Enable inline <art> blocks in regular .vue SFC files.
   * When enabled, regular .vue files containing <art> blocks will be
   * included in the gallery. Reference the host by its normal SFC component name.
   * @default false
   */
  inlineArt?: boolean;

  /**
   * VRT (Visual Regression Testing) configuration.
   */
  vrt?: MuseaVrtOptions;

  /**
   * Path to a Style Dictionary tokens JSON file/directory or Tailwind CSS theme file.
   * Supports standard Style Dictionary format and Tailwind v4 `@theme` CSS variables.
   * @example 'src/tokens.json', 'src/tokens/', or 'src/styles/main.css'
   */
  tokensPath?: string;

  /**
   * Design token preview rules for the gallery.
   * Custom rules run before Musea's built-in previews.
   */
  tokenPreviews?: MuseaTokenPreviewConfig;

  /**
   * Project root that should be treated as the outer boundary for path resolution
   * (notably `tokensPath`). When set, sibling directories of the Vite root that
   * live under this project root are allowed.
   *
   * Frameworks like Nuxt set this to their project root so a Vite app rooted at
   * `app/` can still load tokens from `<project>/design/tokens`.
   *
   * Defaults to the Vite root when unset.
   */
  projectRoot?: string;

  /**
   * Gallery theme configuration.
   *
   * - `'dark'` / `'light'` — use a built-in theme (default: `'dark'`)
   * - `'system'` — follow the OS color-scheme preference
   * - `MuseaTheme` — single custom theme (replaces defaults)
   * - `MuseaTheme[]` — multiple custom themes (first is default, user can switch)
   */
  theme?: "dark" | "light" | "system" | MuseaTheme | MuseaTheme[];

  /**
   * CSS files to inject into component preview iframes.
   * Useful for loading global styles (custom properties, resets, fonts, etc.)
   * that components depend on.
   *
   * Project-relative and `./` paths resolve against the project root.
   * Bare specifiers (`normalize.css`, `@fontsource/inter/index.css`) are
   * left for Vite to resolve.
   * @example ['app/assets/styles/main.css', 'normalize.css']
   */
  previewCss?: string[];

  /**
   * Path to a module that exports a default setup function for preview iframes.
   * The function receives the Vue `App` instance and can install plugins
   * (e.g. vue-i18n, vue-router) before the component is mounted.
   *
   * Signature: `(app: App, context?: MuseaPreviewContext) => void | Promise<void>`
   * Context is provided only with nonempty toolbar controls; otherwise it is omitted.
   * Configured globals are available before mount and update in place.
   * Existing one-argument setup functions remain supported.
   *
   * Path is resolved relative to the project root.
   * @example 'musea.preview.ts'
   */
  previewSetup?: string;

  /** Global preview controls. Toggles require exactly two options. Vue 3 / 2.7 only. */
  toolbar?: MuseaToolbarControl[];

  /**
   * Host Vue version for preview runtime compatibility checks.
   * @default 3
   */
  vueVersion?: MuseaVueVersion;

  /**
   * Vue runtime compiler entry used by the static preview alias for bare `vue`.
   * Defaults to resolving `vue/dist/vue.esm-bundler.js`, or `vue/dist/vue.esm.js` for Vue 2,
   * from the Vite project root.
   *
   * Use this when a workspace needs a custom Vue build or a non-standard package
   * manager layout.
   */
  vueRuntimeCompiler?: string;
}
