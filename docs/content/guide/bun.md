---
title: Bun
description: Build, test, run and serve Vue apps on Bun with Vize, including Bun workspaces and the isolated linker.
---

# Bun

Vize runs on [Bun](https://bun.com) end to end: the `vize` CLI and the `@vizejs/native` compiler load under Bun, and `@vizejs/unplugin/bun` compiles `.vue`, `.jsx`/`.tsx` and `.tsrx` modules for `Bun.build`, for `bun test` and `bun run`, and for Bun's full-stack dev server.

> [!WARNING]
> `@vizejs/unplugin` is still experimental. `@vizejs/vite-plugin` remains the best-tested way to build a Vue app, and it runs on Bun too (see [Vite on Bun](#vite-on-bun)).

## Installation

```bash
bun add -d @vizejs/unplugin vize
bun add vue
```

`bunx vize` runs the CLI without a global install, for example `bunx vize check` or `bunx vize lint`.

## Bun.build

```typescript
// build.ts
import vize from "@vizejs/unplugin/bun";

const result = await Bun.build({
  entrypoints: ["src/main.ts"],
  outdir: "dist",
  target: "browser",
  sourcemap: "external",
  plugins: [vize()],
});

if (!result.success) throw new AggregateError(result.logs);
```

Run it with `bun run build.ts`. Every `<style>` block, scoped and CSS Modules included, is a stylesheet module for Bun's CSS bundler, which writes the CSS file. A `<style src>` block's module sits beside its file, so its relative `@import` and `url()` resolve from there. The plugin also sets Vue's compile-time feature flags (`__VUE_OPTIONS_API__`, `__VUE_PROD_DEVTOOLS__`, `__VUE_PROD_HYDRATION_MISMATCH_DETAILS__`) unless your `define` already sets them.

The plugin's `onLoad` and `onResolve` filters only match `.vue`, `.jsx`, `.tsx` and `.tsrx` modules and Vize's style requests, so every other import stays on Bun's native path.

## bun test and bun run

`bun test` and `bun run` load modules through Bun's runtime, not its bundler. Preload the Vize runtime plugin in `bunfig.toml`:

```toml
# bunfig.toml
# `bun run` and `bun <file>`
preload = ["@vizejs/unplugin/bun/preload"]

[test]
preload = ["@vizejs/unplugin/bun/preload"]
```

A test then imports SFCs like any other module:

```typescript
// Greeting.test.ts
import { expect, test } from "bun:test";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import Greeting from "./Greeting.vue";

test("renders the greeting", async () => {
  const html = await renderToString(createSSRApp(Greeting, { name: "Bun" }));
  expect(html).toContain("Hello, Bun!");
});
```

To mount components, register a DOM such as [happy-dom](https://github.com/capricorn86/happy-dom) in a preload that runs first, for example `preload = ["./happy-dom.ts", "@vizejs/unplugin/bun/preload"]`.

The runtime has no CSS bundler, so styles behave differently there:

- When a `document` exists (happy-dom, jsdom), each component's compiled CSS, scoped, CSS Modules and relative `<style src>` included, is appended to `document.head` as a `<style>` element when the module loads. CSS Module class names resolve through `$style` and `useCssModule()` as in a build.
- Without a `document` (server rendering, plain scripts), styles are compiled but not injected; class names and scope attributes are still rendered.
- A block that needs a CSS pipeline, such as `<style lang="scss">` or a CSS `@import`, cannot be injected at run time. The component still loads, with its class names, and without that CSS.

To pass options, write your own preload instead:

```typescript
// vize-preload.ts
import vize from "@vizejs/unplugin/bun";

Bun.plugin(vize({ vapor: true }));
```

`@vizejs/unplugin/bun` detects the runtime builder that `Bun.plugin` passes and compiles each module synchronously when it is imported, since Bun's runtime accepts no asynchronous `onResolve`.

## Full-stack dev server

Bun's dev server (`bun ./index.html`, or HTML imports in `Bun.serve`) bundles with the plugins listed under `[serve.static]`. Each entry must default-export a plugin object, so Vize ships one:

```toml
# bunfig.toml
[serve.static]
plugins = ["@vizejs/unplugin/bun/serve"]
```

```html
<!-- index.html -->
<div id="app"></div>
<script type="module" src="./src/main.ts"></script>
```

```typescript
// server.ts
import page from "./index.html";

Bun.serve({
  routes: { "/": page },
  development: true,
});
```

In development, compiled SFCs carry Vue HMR records: Bun re-evaluates the edited component through `import.meta.hot`, and Vue rerenders it in place when only its template changed, keeping component state, or reloads its instances when its script changed. Style edits update the page without a reload. Components without an SFC module, such as `.jsx`/`.tsx` and `.tsrx` modules, fall back to Bun's full page reload. Production bundles (`development: false`) carry no HMR code.

Bun's dev server cannot import CSS Modules (a default import of a `.module.css` stylesheet fails at run time), so in development a component with `<style module>` injects its compiled CSS as a `<style>` element instead; its blocks must then be plain CSS, without a preprocessor or `@import`. Production bundles keep CSS Modules in Bun's CSS output.

Use Bun 1.4 or later for the dev server. Bun 1.3 lists the Vue runtime among the changed modules of every SFC update and reloads the whole page.

Bun's dev server does not apply plugin `define` values, so Vue's esm-bundler build sets its own feature-flag defaults at startup and logs a development-only notice about them; production `Bun.build` output is not affected. As of Bun 1.3, `bun build` on the command line does not load `[serve.static]` plugins; use `Bun.build` in a script for production builds.

## Workspaces and the isolated linker

Vize resolves packages from Bun workspaces (`workspaces` in the root `package.json`) and from both Bun linkers:

- `hoisted` installs a shared `node_modules`, as npm does.
- `isolated` (`bun install --linker isolated`, the default for new Bun workspaces) keeps each package in `node_modules/.bun/<name>@<version>/node_modules/<name>`, links each workspace package's own dependencies, and links the store into `node_modules/.bun/node_modules`. Vize looks there as it looks in pnpm's `node_modules/.pnpm/node_modules`, so the Vite plugin, the language server and `vize check` find one Vue runtime and its types.

Vize detects Bun from `bun.lock`/`bun.lockb` or `"packageManager": "bun@…"`. `bunfig.toml` changes how Bun installs (linker, registries), so Vize treats it like a lockfile: the language server rereads the workspace when it changes, type-check caches include it, and Vite+ cached tasks list it as an input in Bun projects.

`vize init` does not wire the Bun plugin yet. In a Bun-native app without Vite or Nuxt, add `@vizejs/unplugin` and the `bunfig.toml` entries above by hand.

## Vite on Bun

`@vizejs/vite-plugin` works when Vite runs on Bun (`bunx --bun vite`), and `vize init --package-manager bun` writes Bun install commands. Vite+ tasks that Vize registers run on the runtime that evaluated the config: `bun` when Bun loaded it, `node` otherwise.
