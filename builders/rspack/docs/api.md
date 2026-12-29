# API reference

[Package overview](../README.md) · [Manual rules](./manual-rules.md)

### VizePlugin

`new VizePlugin()` enables automatic style-rule cloning and TypeScript stripping.
The supported integration options are:

| Option       | Default              | Effect                                         |
| ------------ | -------------------- | ---------------------------------------------- |
| `css.native` | Detected from Rspack | Select Native CSS or a JS loader pipeline      |
| `autoRules`  | `true`               | Clone style rules for SFC sub-requests         |
| `typescript` | `true`               | Inject SWC to strip types from main SFC output |
| `debug`      | `false`              | Emit Vize infrastructure debug messages        |

Enable both Vize debug output and Rspack's logger to display debug messages:

```javascript
{
  infrastructureLogging: { level: "verbose", debug: /VizePlugin/ },
  plugins: [new VizePlugin({ debug: true })],
}
```

Warnings and errors do not depend on `debug`. Deprecated plugin fields remain
accepted with migration warnings; their previous behavior is retained.

### pluginVize (Rsbuild)

`pluginVize(options?)` from `@vizejs/rspack-plugin/rsbuild` is an Rsbuild
plugin (`rsbuild:vize`). Use it in `plugins` for Rsbuild, Rslib and Rstest, and
in `builderConfig.plugins` for Rspress. It throws when `@rsbuild/plugin-vue` is
also registered.

| Option          | Default    | Effect                                                                    |
| --------------- | ---------- | ------------------------------------------------------------------------- |
| `test`          | `/\.vue$/` | Files compiled as Vue SFCs                                                |
| `loaderOptions` | `{}`       | [SFC loader](#sfc-loader) options, except `css` and `inlineMatchResource` |
| `jsx`           | `false`    | Compile `.jsx`/`.tsx` with the [JSX loader](#jsx-loader); takes `test`    |
| `tsrx`          | `false`    | Compile `.tsrx` modules with the TSRX loader                              |

What the plugin configures:

- `.vue` rule with the SFC loader, a `.vue` `?raw`/`with { type: "text" }`
  source rule, and `.vue` in `resolve.extensions`.
- SFC loader `inlineMatchResource: true`: style blocks are requested as
  `App.vue.<lang>?vue&type=style&...!=!./App.vue?vue&type=style&...`, so
  Rsbuild's CSS, Sass, Less and Stylus rules (and `lang="postcss"`) handle them.
- An `enforce: "pre"` rule that extracts each style block, and the scope loader
  in every CSS branch so `<style scoped>` works after preprocessors.
- `output.cssModules.auto` extended so `<style module>` blocks are CSS Modules
  (an explicit `auto: false` is kept); with built-in CSS (`css: true`) they get
  `type: "css/module"`.
- A `.vue` `enforce: "post"` `builtin:swc-loader` rule using Rsbuild's SWC
  options with the TypeScript parser.
- `source.define` defaults for `__VUE_OPTIONS_API__` (`true`),
  `__VUE_PROD_DEVTOOLS__` and `__VUE_PROD_HYDRATION_MISMATCH_DETAILS__`
  (`false`); values in your own `source.define` win.
- `ssr: true` for `output.target: "node"` environments (not under Rstest), and
  hot reload only for web development builds with `dev.hmr` enabled. Both can
  be overridden through `loaderOptions`.

Rsbuild passes [template compiler options](#template-compiler-options) through
`loaderOptions.compilerOptions`. For example, an application that registers
`<x-button>` as a web component can use the following plugin configuration.

```typescript
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

pluginVize({
  loaderOptions: {
    compilerOptions: { customElements: ["x-button"] },
  },
});
```

### SFC loader

`@vizejs/rspack-plugin/loader` accepts `VizeSfcLoaderOptions`:

```typescript
import type { VizeSfcLoaderOptions } from "@vizejs/rspack-plugin";

const options = {
  ssr: false,
  vapor: false,
  customElement: /\.ce\.vue$/,
  hotReload: true,
  transformAssetUrls: true,
  compilerOptions: { templateSyntax: "standard", customElements: ["x-button"] },
} satisfies VizeSfcLoaderOptions;
```

| Option                | Behavior                                                                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `ssr`                 | Server compilation; defaults to false; disables client HMR                                                                         |
| `vapor`               | Default SFC compilation mode; defaults to false                                                                                    |
| `sourceMap`           | Forwards available native maps through output assembly; falls back to `compilerOptions.sourceMap`, then Rspack's loader context    |
| `isProduction`        | Override SFC production output; otherwise use loader mode / NODE_ENV                                                               |
| `root`                | Base for scope IDs and development file paths; relative values resolve against Rspack context                                      |
| `compilerOptions`     | Additional native compiler options                                                                                                 |
| `css.native`          | Explicit mode for a manually routed SFC chain (`autoRules: false`); otherwise must match the plugin mode                           |
| `customElement`       | Custom element selection; defaults to matching .ce.vue                                                                             |
| `hotReload`           | Enables client HMR injection in development; false disables it                                                                     |
| `transformAssetUrls`  | Rewrites supported static template asset URLs; defaults to true                                                                    |
| `inlineMatchResource` | Requests style blocks as `App.vue.<lang>` match resources for the bundler's own CSS rules; defaults to false (set by `pluginVize`) |

Production builds drop development-only prop metadata and inline eligible
`<script setup>` renders on the client. SSR keeps a separate `ssrRender`.
The SFC loader's `isProduction` override also controls CSS variable names.

Set `ssr`, `vapor`, and `sourceMap` at loader top level. Their nested
`compilerOptions` counterparts remain as deprecated fallbacks. Explicit top-level
values, including `false`, take precedence. Without an explicit source-map option
or loader context value, maps default to enabled in development and disabled in
production. `filename` and `scopeId` are derived internally.

The SFC loader resolves package and alias requests in `<script src>` and
`<template src>` through Rspack. Relative paths are read next to the SFC.
The resolved files are tracked as build dependencies. Relative ES module
imports in an external script and static asset URLs in an external template
resolve from the block's own directory.

The SFC loader passes native source maps to Rspack after accounting for generated
imports, export rewrites, component metadata, and template asset replacements.
External blocks map back to their source files. Rspack's `devtool` controls
final bundle map emission. By default the native compiler maps script code only,
so a template-only SFC can return no map.

To trace generated render code back to the template, enable
`compilerOptions.templateSourceMap` on the SFC loader or in Rsbuild's
`loaderOptions`. The native compiler performs an extra template pass for these
mappings. This option defaults to `false` and has no effect when source maps
are disabled.

```typescript
pluginVize({
  loaderOptions: {
    sourceMap: true,
    compilerOptions: { templateSourceMap: true },
  },
});
```

CSS Modules support Rspack native CSS and `css-loader` with either default or
named exports. Class maps are attached to the component's `$style` or the name
specified by `<style module="name">`.

Legacy loader `include` / `exclude` filters remain available. A filtered file
passes through unchanged with a warning; this is not a Vue 2 fallback. Prefer
Rspack rule conditions so excluded files never reach this loader.
The SFC and JSX loaders report a single build failure with the compiler's
individual diagnostics. Locations and code frames refer to the authored source
when available, including external templates with source maps disabled.

#### Template compiler options

Set these fields in the SFC loader's `compilerOptions`. Rsbuild accepts the
same fields under `pluginVize({ loaderOptions: { compilerOptions } })`.

The following options use the native compiler defaults when omitted.

- `whitespace` accepts `"condense"` (default), `"preserve"`, `"vue2-line-breaks"`
  or `"vue2-preserve"`. The last two apply Vue 2 whitespace rules during migration.
- `propsDestructure` accepts `true` (reactive by default), `false` (plain
  bindings) or `"error"` (reject destructuring from `defineProps`).
- `templateComments` controls whether the render function retains template comments.
- `templateHoistStatic` controls hoisting of eligible static expressions.
- `templateCacheHandlers` controls caching of eligible event handlers.

The following fields customize generated elements and runtime imports.

| Field               | Type       | Effect                                                                                                                                              |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `customElements`    | `string[]` | Matching template tags compile directly to elements. The default list is empty.                                                                     |
| `customRenderer`    | `boolean`  | Enables custom renderer tag handling. For example, `<scene>` becomes a native element. Defaults to `false`.                                         |
| `runtimeModuleName` | `string`   | Selects the module that provides generated Vue helpers. Defaults to `"vue"`. Authored imports and SSR renderer imports keep their original sources. |

For Vapor SFCs the compiler selects the indexed `createIf` calling convention
when the project's Vue version is 3.6.0-rc.20 or later. Older or unresolved
versions keep callback branches. If a bundler alias or external runtime differs
from the Vue package resolved from `root`, set `compilerOptions.vaporIndexedIf`
to `true` for indexed branches or `false` for callbacks. This applies to both
`vapor: true` and `<script setup vapor>`.

The singular loader option `customElement` selects which SFCs are built as
custom elements, including how their styles are packaged. The plural
`compilerOptions.customElements` controls tags used inside templates.

#### JSX inside an SFC

The SFC loader compiles `<script lang="jsx">` and `<script setup lang="tsx">`
before TypeScript post-processing. Both script forms accept either language.
This also works with the default Rsbuild SFC rule. Server renders use VNodes.
The separate JSX rule below applies to standalone modules. When the native
compiler cannot verify the runtime imports of an SFC with JSX, a hot update
reloads the component and resets its local state, including on template edits.

### JSX loader

`@vizejs/rspack-plugin/jsx-loader` accepts `VizeJsxLoaderOptions`:
`jsxMode`, `jsxCompat`, `vapor`, `sourceMap`, and the legacy file filters.
Configure these on the JSX rule. `jsxCompat: "babel"` selects native compiler
compatibility semantics; it does not install a Babel loader.

JSX and TSX `<style scoped>` blocks use Rspack's CSS pipeline. The compiler
scopes selectors once, and the host handles extraction, URLs and CSS loading.
With CSS disabled and no CSS rule, the loader retains inline style injection.
The standalone `compileJsxModule` helper also keeps its inline output.

The existing `VizeLoaderOptions` type remains exported for compatibility.

#### TypeScript

`@vizejs/native compileSfc` preserves TypeScript syntax in its output (same behavior as `@vue/compiler-sfc`). By default, `VizePlugin` injects a `.vue` `enforce: "post"` rule using Rspack's built-in `builtin:swc-loader` to strip those type annotations for main SFC requests.

- **Default behavior**: No extra config is required. `new VizePlugin()` automatically injects the SWC post-processing rule.
- **Opt out**: Set `new VizePlugin({ typescript: false })` if you want to manage `.vue` TypeScript stripping yourself.
- **Custom loader**: When opting out, use `esbuild-loader`, `builtin:swc-loader`, or any other TS transpiler as your own `enforce: "post"` rule for `.vue` files (excluding `type=style` requests).

<details>
<summary>Advanced: builtin:swc-loader</summary>

```javascript
// rspack.config.mjs
import { defineConfig } from "@rspack/cli";
import { VizePlugin } from "@vizejs/rspack-plugin";

export default defineConfig({
  module: {
    rules: [
      {
        test: /\.vue$/,
        loader: "@vizejs/rspack-plugin/loader",
      },
      {
        test: /\.vue$/,
        resourceQuery: { not: [/type=/] },
        enforce: "post",
        loader: "builtin:swc-loader",
        options: {
          jsc: {
            parser: {
              syntax: "typescript",
            },
          },
        },
        type: "javascript/auto",
      },
    ],
  },
  plugins: [
    new VizePlugin({
      typescript: false,
    }),
  ],
});
```

</details>

<details>
<summary>Advanced: esbuild-loader</summary>

```javascript
// rspack.config.mjs
import { defineConfig } from "@rspack/cli";
import { VizePlugin } from "@vizejs/rspack-plugin";

export default defineConfig({
  module: {
    rules: [
      {
        test: /\.vue$/,
        loader: "@vizejs/rspack-plugin/loader",
      },
      {
        test: /\.vue$/,
        resourceQuery: { not: [/type=/] },
        enforce: "post",
        loader: "esbuild-loader",
        options: {
          loader: "ts",
          target: "es2020",
        },
        type: "javascript/auto",
      },
    ],
  },
  plugins: [
    new VizePlugin({
      typescript: false,
    }),
  ],
});
```

> Requires `esbuild-loader` and `esbuild` to be installed in your project.

</details>

The `isTs` option is auto-detected from `<script lang="ts">` and passed to the native compiler for correct parsing.

#### `transformAssetUrls`

Static asset URLs in template element attributes (e.g. `<img src="./logo.png">`) are automatically rewritten into JavaScript `import` bindings so that Rspack can process them through its asset pipeline.

| Value                      | Behaviour                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `true` (default)           | Apply built-in transforms: `img[src]`, `video[src,poster]`, `source[src]`, `image[xlink:href,href]`, `use[xlink:href,href]` |
| `false`                    | Disable the feature entirely — URL strings are left as-is                                                                   |
| `Record<string, string[]>` | Custom element/attribute mapping that **replaces** the built-in defaults                                                    |

Only relative (`./`, `../`), alias (`@/`), and tilde (`~/`, `~pkg`) URLs are transformed. External (`https://…`), protocol-relative (`//…`), and data URIs are left unchanged.

```js
// Custom mapping example
{
  loader: "@vizejs/rspack-plugin/loader",
  options: {
    transformAssetUrls: {
      "my-image": ["data-src"],
      img: ["src"],
    },
  },
}
```

> **Known limitations**
>
> - URL rewriting operates via string replacement on the compiled JS output, not on AST nodes. If a `<script>` block contains an identical string literal it will also be replaced (extremely unlikely in practice).
> - URLs with hash fragments (e.g. `./icons.svg#home`) are split: the base path becomes the `import` specifier and the fragment is concatenated at runtime.

### VizeStyleLoader

Vue `v-bind()` expressions are rewritten before preprocessing in scoped, global
and CSS Module blocks. For `<style src>`, the SFC loader also tracks the file
to discover bindings used by setup. The stylesheet remains a separate resource
so its imports and URLs resolve from its own directory.

```typescript
// In rspack.config.js
{
  loader: "@vizejs/rspack-plugin/style-loader",
  options: {
    native: boolean;        // Rspack native CSS mode. Default: true on Rspack 2.x, false on 1.x (1.x also needs experiments: { css: true })
  };
}
```

### VizeScopeLoader

Applies native scoped CSS transformation using `@vizejs/native compileCss`. Runs **after** preprocessors (SCSS/Less/Stylus → CSS) and **before** css-loader or Rspack native CSS handling. For native CSS, Rspack 1.x needs `experiments.css`, while Rspack 2.x enables it by default.

```typescript
// In rspack.config.js
{
  loader: "@vizejs/rspack-plugin/scope-loader",
  // No options — scope metadata is extracted from the query string (?scoped=xxxxx)
}
```

The scope-loader is automatically injected by `VizePlugin` when `autoRules: true` (default). Only needed in manual `oneOf` configurations.
