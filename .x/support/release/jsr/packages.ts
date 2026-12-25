export interface JsrPackageDescriptor {
  /** Checkout directory of the npm package. */
  readonly directory: string;
  /** JSR package name. Scoped npm packages keep the same public name. */
  readonly jsrName: `@vizejs/${string}`;
  /** Published npm package re-exported by the JSR source facade. */
  readonly npmName: string;
  /** Whether the npm root entry point has a default export. */
  readonly hasDefault?: boolean;
}

/**
 * npm-only launchers and source archives. Source archives are acquired by the
 * source distribution CLI and have no executable root entry for a JSR facade.
 */
export const npmOnlyReleasePackageDirectories = ["tui/create"] as const;

/**
 * JavaScript packages shipped by the release workflow and mirrored on JSR.
 * Keep this in RELEASE_JS_PACKAGES order after its explicit npm-only entries
 * are removed: this is a release contract, not a best-effort registry selection.
 */
export const jsrPackages = [
  { directory: "cli/npm/vize", jsrName: "@vizejs/vize", npmName: "vize" },
  {
    directory: "builders/vite",
    jsrName: "@vizejs/vite-plugin",
    npmName: "@vizejs/vite-plugin",
    hasDefault: true,
  },
  {
    directory: "linter/adapters/oxlint",
    jsrName: "@vizejs/oxlint-plugin-vize",
    npmName: "oxlint-plugin-vize",
    hasDefault: true,
  },
  {
    directory: "builders/unplugin",
    jsrName: "@vizejs/unplugin",
    npmName: "@vizejs/unplugin",
    hasDefault: true,
  },
  { directory: "tui/fresco", jsrName: "@vizejs/fresco", npmName: "@vizejs/fresco" },
  {
    directory: "gallery/mcp",
    jsrName: "@vizejs/musea-mcp-server",
    npmName: "@vizejs/musea-mcp-server",
    hasDefault: true,
  },
  {
    directory: "gallery/adapters/vite-plugin",
    jsrName: "@vizejs/vite-plugin-musea",
    npmName: "@vizejs/vite-plugin-musea",
    hasDefault: true,
  },
  {
    directory: "builders/rspack",
    jsrName: "@vizejs/rspack-plugin",
    npmName: "@vizejs/rspack-plugin",
  },
  {
    directory: "gallery/adapters/nuxt",
    jsrName: "@vizejs/musea-nuxt",
    npmName: "@vizejs/musea-nuxt",
  },
  {
    directory: "linter/adapters/nuxt-lint-config",
    jsrName: "@vizejs/nuxt-lint-config",
    npmName: "@vizejs/nuxt-lint-config",
  },
  {
    directory: "builders/nuxt",
    jsrName: "@vizejs/nuxt",
    npmName: "@vizejs/nuxt",
    hasDefault: true,
  },
  {
    directory: "ui/compose/core",
    jsrName: "@vizejs/composable",
    npmName: "@vizejs/composable",
  },
  {
    directory: "ui/compose/router",
    jsrName: "@vizejs/router",
    npmName: "@vizejs/router",
  },
  { directory: "ui/compose/data", jsrName: "@vizejs/data", npmName: "@vizejs/data" },
  { directory: "ui/ui", jsrName: "@vizejs/ui", npmName: "@vizejs/ui" },
  {
    directory: "linter/plugin-sdk",
    jsrName: "@vizejs/plugin-sdk",
    npmName: "@vizejs/plugin-sdk",
  },
  {
    directory: "builders/babel",
    jsrName: "@vizejs/babel-plugin",
    npmName: "@vizejs/babel-plugin",
    hasDefault: true,
  },
] as const satisfies readonly JsrPackageDescriptor[];

export function jsrPackageDirectory(packageName: string): string {
  const [, name] = packageName.split("/", 2);
  if (!name || !/^[a-z0-9-]+$/u.test(name)) throw new Error(`Invalid JSR package ${packageName}`);
  return name;
}
