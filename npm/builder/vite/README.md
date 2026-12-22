# @vizejs/vite-plugin

High-performance native Vite plugin for Vue SFC compilation powered by [Vize](https://github.com/ubugeeei-prod/vize).

## Features

- **Native Performance**: Uses Rust-based compiler via Node.js native bindings (NAPI)
- **Pre-compilation**: All `.vue` files are compiled at server startup for instant module resolution
- **Virtual Modules**: Compiled code is served from memory as virtual modules
- **HMR Support**: Hot Module Replacement with automatic re-compilation on file changes
- **Vapor Mode**: Optional support for Vue Vapor mode compilation

## Installation

Install `vp` once from the [Vite+ install guide](https://viteplus.dev/guide/install), then add the packages:

```bash
vp install -D @vizejs/vite-plugin
```

Add `vize` as a direct dependency only if your project imports shared config helpers from `"vize"` (see [Shared Config](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/guide/vite-plugin.md#shared-config)).

## Usage

### Vite+

Install the `vite-plus` version your project uses, then configure the whole toolchain:

```ts
// vite.config.ts
import { defineConfig } from "vite-plus";
import { vize } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({
  server: { port: 3000 },
  plugins: [
    vize({
      vue: {
        compiler: { sourceMap: true },
        linter: { preset: "essential" },
        formatter: { singleQuote: true },
      },
    }),
  ],
  run: {
    tasks: {
      check: { command: "vize-vp-task check", cache: false },
      lint: { command: "vize-vp-task lint", cache: false },
      fmt: { command: "vize-vp-task fmt", cache: false },
    },
  },
});
```

With Vite+ 1.5 or later, literal tasks are read without bundling or evaluating
the config. Native lint runs alongside Oxlint; overlapping rules and Vue
formatting ownership are configured automatically. The Vite+ guide lists the
complete literal task table, including typecheck, build, pack, and editor setup.

Keep shared native settings in the plugin's `vue` option. Import ordinary
JavaScript objects to reuse settings; custom config `extends` is no longer supported.
Use the plugin's `pack` option for native declarations, declaration maps, and
compiler maps. `vitePlusConfig()` returns the same integration as an object to
spread into `defineConfig`.
The `defineConfig(vpConfig).withVue(vueConfig)` wrapper, standalone `withVue`,
and `withVize` names remain available for dynamic configuration and older Vite+
versions, but they require config evaluation before task lookup.

Vite+ remains a user-selected optional peer (0.2.3 or later); configuration types
come from that peer. Ordinary Vite users do not need to install it. Built-in
`vp check/lint/fmt` keep their Vite+ behavior; combined checks use `vp run`.

Run `vp run editor:setup` to recommend Vize alongside the Vite Plus extension
pack while preserving existing workspace settings and Oxc's non-Vue formatter.

See the [Vite+ guide](../../../docs/content/guide/vite-plus.md) and
[editor setup](../../../docs/content/guide/vite-plus-editor.md) for configuration,
task naming, native editor config, and tool ownership.

## Vite

```ts
// vite.config.ts
import { defineConfig } from "vite";
import vize from "@vizejs/vite-plugin";

export default defineConfig({
  plugins: [
    vize({
      // options
    }),
  ],
});
```

### TypeScript

Add `@vizejs/vite-plugin` to `compilerOptions.types` so TypeScript can resolve direct `.vue`
imports without a project-local `env.d.ts` shim:

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@vizejs/vite-plugin"]
  }
}
```

This does not require adding `vize` as a direct project dependency.

For Vite Plus projects, keep `vite-plus/client` and append `@vizejs/vite-plugin`:

```json
{
  "compilerOptions": {
    "types": ["vite-plus/client", "@vizejs/vite-plugin"]
  }
}
```

### Shared config

Put native Vue options in `vue:` in the existing Vite configuration. The CLI,
plugin and editor read the same project settings:

```ts
// vite.config.ts
import { defineConfig } from "vite";
import vize from "@vizejs/vite-plugin";

export default defineConfig({
  plugins: [vize()],
  vue: {
    compiler: { sourceMap: true },
    vite: { scanPatterns: ["src/**/*.vue"] },
    linter: { preset: "essential" },
  },
});
```

Keep TypeScript options in `tsconfig.json`, including `vueCompilerOptions`:

```json
{
  "compilerOptions": { "strict": true, "noEmit": true },
  "vueCompilerOptions": { "strictTemplates": true },
  "include": ["src/**/*"]
}
```

Standard TypeScript `extends` and `references` remain supported. The CLI and
language server use the selected project's Vite configuration and TypeScript
project, including nested packages in a workspace. Explicit plugin options and
editor feature switches retain their documented precedence.

Dedicated `vize.config.*` files and top-level `vize:` settings are retired. Move
native settings to `vue:` and TypeScript settings to `tsconfig.json`. A leftover
dedicated file beside a Vite configuration is an error, the same migration error
as a dedicated-only project. See the [configuration guide](../../../docs/content/guide/configuration.md).

### Nuxt

Use the framework module so Nuxt keeps control of its own Vue configuration:

```bash
vp install -D @vizejs/nuxt
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["@vizejs/nuxt"],
});
```

The module installs the compiler integration and handles the existing Nuxt Vue
plugin. See the [Nuxt integration guide](../../../docs/content/integrations/nuxt.md)
for module options and project setup.

## Options

```ts
interface VizeNativeOptions {
  /**
   * Vue major version for the host project.
   * Set to 0.11, 1, 2, or "legacy" to let the existing compiler plugin/loader handle SFCs.
   * @default 3
   */
  vueVersion?: 0.11 | 1 | 2 | 3 | 4 | "legacy";

  /**
   * Files to include in compilation
   * @default /\.vue$/
   */
  include?: string | RegExp | (string | RegExp)[];

  /**
   * Files to exclude from compilation
   * @default /node_modules/
   */
  exclude?: string | RegExp | (string | RegExp)[];

  /**
   * Force production mode
   * @default auto-detected from Vite config
   */
  isProduction?: boolean;

  /**
   * Enable SSR mode
   * @default false
   */
  ssr?: boolean;

  /**
   * Enable source map generation. The emitted map's `sources` names the
   * authored `.vue` file, not the virtual `.vue.ts` module.
   * @default true in development, false in production unless `build.sourcemap` is set
   */
  sourceMap?: boolean;

  /**
   * Enable Vapor mode compilation
   * @default false
   */
  vapor?: boolean;

  /**
   * Root directory to scan for .vue files
   * @default Vite's root
   */
  root?: string;

  /**
   * Opt-in startup pre-compilation: glob patterns compiled at build start.
   * Unset by default: components are compiled when the module graph imports them.
   */
  scanPatterns?: string[];

  /**
   * Glob patterns to ignore during pre-compilation
   * @default ['node_modules/**', 'dist/**', '.git/**']
   */
  ignorePatterns?: string[];
}
```

### Legacy Vue / Nuxt 2 compatibility

Vize's native SFC compiler targets Vue 3 runtime output. In Vue 0.11, Vue 1, Vue 2,
and Nuxt 2 projects, keep the existing host compiler in charge and set:

```ts
vize({ vueVersion: 2 });
```

Use `0.11`, `1`, `2`, or `"legacy"` for the same host-compiler compatibility mode. This makes the
plugin non-invasive: it does not intercept `.vue` requests, does not expose the Vue 3 `vite:vue`
compatibility API, and does not inject Vue 3 bundler feature flags.

## How It Works

### Compilation Follows the Module Graph

Each environment compiles the `.vue` files its module graph imports, and no others:

1. The plugin records every `.vue` file an environment resolves
2. When the first of them is requested, it compiles that file together with the other resolved files in one native, multi-threaded batch (up to `precompileBatchSize` files)
3. The requests for the other files find their compiled JavaScript and CSS in an in-memory cache

A component nothing imports is never compiled, an environment that imports no component (a worker, Nuxt's Nitro pass) compiles nothing, and the dev server starts without compiling.

### Pre-compilation at Startup (opt-in)

With `scanPatterns` set, the plugin also compiles every matching file in batches when the dev server starts or a build begins, in every environment, before anything is requested.

### Virtual Module Resolution

When Vite requests a `.vue` file:

1. The plugin intercepts the module resolution
2. Returns the compiled code from cache, or compiles it with the other pending files
3. CSS is injected inline with deduplication support

### HMR (Hot Module Replacement)

When a `.vue` file changes:

1. The plugin detects the change via `handleHotUpdate`
2. Re-compiles only the changed file
3. Updates the cache
4. Vite handles the rest of the HMR flow

## Performance

Vize's native compiler is significantly faster than the official Vue compiler:

| Benchmark (15,000 SFCs) | @vue/compiler-sfc | Vize  | Speedup   |
| ----------------------- | ----------------- | ----- | --------- |
| Single-threaded         | 9.35s             | 3.47s | **2.7x**  |
| Multi-threaded          | 4.08s             | 353ms | **11.6x** |

## Comparison with vite-plugin-vize

| Feature         | vite-plugin-vize | vite-plugin-vize      |
| --------------- | ---------------- | --------------------- |
| Compiler        | WASM             | Native (NAPI)         |
| Pre-compilation | No               | Yes                   |
| Module Loading  | Transform        | Virtual Module (Load) |
| Performance     | Fast             | Fastest               |
| Platform        | Any              | Node.js only          |

Use `vite-plugin-vize` (WASM-based) when you need:

- Browser compatibility (e.g., StackBlitz, WebContainers)
- Platform-independent deployment

Use `vite-plugin-vize` when you need:

- Maximum performance
- Server-side only (standard Node.js environment)

## Requirements

- Node.js 18+
- Vite 5.0+ / 6.0+ / 7.0+
- Vue 3.x

## License

MIT

Framework integrations can pass an inherited whitespace default as the second
argument to `vize(options, { whitespace: "preserve" })`. Project compiler settings
and matching `entries[].compiler` override that default; explicit plugin and
nested template compiler options retain their existing precedence.
