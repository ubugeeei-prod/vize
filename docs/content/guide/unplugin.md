---
title: Experimental Bundler Integrations
---

# Experimental Bundler Integrations

> [!WARNING]
> `@vizejs/unplugin` and `@vizejs/rspack-plugin` are still unstable.
> `@vizejs/vite-plugin` remains the recommended and best-tested bundler integration today.

Vize provides an experimental [unplugin](https://unplugin.unjs.io/) package for `rollup`, `webpack`, `esbuild`, and `Bun`, plus a dedicated `Rspack` package:

- `@vizejs/unplugin` — `rollup` / `webpack` / `esbuild` / `Bun`
- `@vizejs/rspack-plugin` — `Rspack`, plus `pluginVize` for Rsbuild, Rslib, Rstest and Rspress

Rspack intentionally does **not** go through the shared unplugin path.
Its loader chain, `experiments.css`, and HMR behavior need Rspack-specific handling.

## Installation

Install `vp` once from the [Vite+ install guide](https://viteplus.dev/guide/install), then add the packages:

```bash
vp install @vizejs/unplugin
```

For Rspack:

```bash
vp install -D @vizejs/rspack-plugin @rspack/core
```

## rollup

```javascript
// rollup.config.mjs
import vize from "@vizejs/unplugin/rollup";

export default {
  plugins: [vize()],
};
```

## webpack

```javascript
// webpack.config.mjs
import Vize from "@vizejs/unplugin/webpack";

export default {
  plugins: [Vize()],
};
```

## esbuild

```javascript
// build.mjs
import { build } from "esbuild";
import vize from "@vizejs/unplugin/esbuild";

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  plugins: [vize()],
});
```

## Bun

```typescript
// build.ts
import vize from "@vizejs/unplugin/bun";

const result = await Bun.build({
  entrypoints: ["src/main.ts"],
  outdir: "dist",
  plugins: [vize()],
});

if (!result.success) throw new AggregateError(result.logs);
```

The same package covers `bun test` and `bun run` (`preload = ["@vizejs/unplugin/bun/preload"]` in `bunfig.toml`) and Bun's full-stack dev server (`[serve.static] plugins = ["@vizejs/unplugin/bun/serve"]`). See [Bun](./bun.md) for each setup, style handling at run time, HMR, and Bun's isolated linker.

## Rspack

Use the dedicated `@vizejs/rspack-plugin` package instead of `@vizejs/unplugin`:

```javascript
// rspack.config.mjs
import { VizePlugin } from "@vizejs/rspack-plugin";

export default {
  experiments: {
    css: true,
  },
  module: {
    rules: [
      {
        test: /\.vue$/,
        loader: "@vizejs/rspack-plugin/loader",
      },
    ],
  },
  plugins: [new VizePlugin()],
};
```

See the package README for the full Rspack configuration surface.

## Rsbuild, Rslib, Rstest and Rspress

`@vizejs/rspack-plugin/rsbuild` exports `pluginVize`, an Rsbuild plugin.
Rslib, Rstest and Rspress accept Rsbuild plugins, so one plugin covers the whole Rstack family.
It replaces `@rsbuild/plugin-vue`; do not register both.

```bash
vp install -D @vizejs/rspack-plugin @rsbuild/core
```

```typescript
// rsbuild.config.ts
import { defineConfig } from "@rsbuild/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  plugins: [pluginVize()],
});
```

Style blocks go through Rsbuild's own CSS pipeline, so `output.injectStyles`, `output.cssModules`, PostCSS, Lightning CSS and plugins such as `@rsbuild/plugin-sass` or `@rsbuild/plugin-less` apply to `<style>` blocks as they do to `.css` files.
`<style scoped>` and `<style module>` work in both the default CSS pipeline and Rsbuild's built-in CSS (`css: true`).

Use the same plugin in the other Rstack tools:

```typescript
// rslib.config.ts — a Vue component library
import { defineConfig } from "@rslib/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  lib: [{ format: "esm" }],
  output: { target: "web" },
  plugins: [pluginVize()],
});
```

```typescript
// rstest.config.ts — import .vue components in tests
import { defineConfig } from "@rstest/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  plugins: [pluginVize()],
  testEnvironment: "happy-dom",
});
```

```typescript
// rspress.config.ts
import { defineConfig } from "@rspress/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  builderConfig: { plugins: [pluginVize()] },
});
```

Environments with `output.target: "node"` compile SFCs for SSR, as `@rsbuild/plugin-vue` does; Rstest always compiles for the client.
Set `output.target: "web"` in Rslib when the library runs in browsers.
Rspress renders its pages with React: `pluginVize` compiles the `.vue` modules a page imports, and mounting them is up to your components.

### Rstack CLI

With the [Rstack CLI](https://rstack.rs/guide/configuration) (`rs`), extend the
shared configuration from `@vizejs/rspack-plugin/rstack` in `rstack.config.ts`.
`targets` lists the tools that compile Vue (`app`, `lib`, `doc`; default
`["app"]`). `rs test` inherits the plugin from `define.app()` or `define.lib()`.

```typescript
// rstack.config.ts
import { define } from "rstack";
import { vize } from "@vizejs/rspack-plugin/rstack";

define.extends([vize()]);

define.app({});
define.test({ testEnvironment: "happy-dom" });
```

List only the tools the project defines: Rstack CLI prefers `define.app()` when
`rs test` inherits a configuration, so a library uses
`vize({ targets: ["lib"] })`. The other options are those of `pluginVize`.
`rs lint` and `rs fmt` do not handle Vue SFCs through Vize; run `vize lint`,
`vize fmt` and `vize check` from package scripts alongside `rs check`.

## Caveats

- Vite is still the recommended integration if you need the most complete and best-tested behavior.
- CSS Modules and style preprocessors outside Vite depend on the host bundler's CSS pipeline and are more likely to change.
- Scoped preprocessor styles (`<style scoped lang="scss|sass|less|stylus">`) are compiled before they are scoped, as in Vue. Webpack uses your own `.scss`/`.less`/`.styl` rules (for example `sass-loader` followed by `css-loader`). Rollup, Rolldown and esbuild have no shared preprocessor pipeline, so Vize runs the project's installed `sass` (or `sass-embedded`), `less` or `stylus` itself.
- `.tsrx` modules are compiled through the same TSRX compiler as `vize build` unless `exclude` matches them, and their TypeScript is stripped as for `.vue` files. A refused module fails the build with every diagnostic; SSR, Vapor and source maps are refused for now. In Rspack, route `.tsrx` files to `@vizejs/rspack-plugin/tsrx-loader` and strip its TypeScript output with a `builtin:swc-loader` rule, as for `.vue` files.
- If your bundler inlines the Vue runtime instead of externalizing it, make sure the usual Vue compile-time feature flags are configured for that bundler.
- Treat these integrations as experimental and validate them against your own application before rollout.
