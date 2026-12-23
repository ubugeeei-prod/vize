---
title: Shared Configuration Reference
---

<span id="standalone-configuration-reference"></span>

# Shared Configuration Reference

Use `vue:` in the existing Vite configuration and `vueCompilerOptions` in the
TypeScript project. See [Configuration](./configuration.md) for a minimal setup.

## Config Files

The CLI and editor discover `vite.config.ts`, `.mts`, `.cts`, `.js`, `.mjs` and
`.cjs` in the nearest project. `package.json`, `tsconfig.json` and `jsconfig.json`
form project boundaries. Commands can select a Vite config with `--config`.
Dedicated `vize.config.*` files are no longer supported. A leftover dedicated
file beside a Vite configuration is an error, the same migration error as a
dedicated-only project.

Inside an opened editor workspace, a nested `package.json`, `tsconfig.json` or
`jsconfig.json` keeps its own TypeScript project and inherits the nearest
containing Vite policy, as `vize lint` run from the workspace root does. This
search stops at the workspace boundary. A nested Vite config takes precedence.
Lint entries keep the selected Vite policy's relative path base.

Vite-owned relative paths use the selected Vite `root`, which resolves from the
configuration directory. Explicit CLI inputs and `--tsconfig` use the command's
working directory. Direct plugin options and explicit editor feature switches
override the shared settings.

## TypeScript Config

```ts
// vite.config.ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({
  server: { port: 3000 },
}).withVue({
  compiler: {
    sourceMap: true,
    vapor: false,
    templateSyntax: "standard",
  },
  linter: { preset: "happy-path" },
  formatter: { printWidth: 100 },
  languageServer: { hover: true },
});
```

The `vue` section accepts `version`, `compiler`, `typeChecker`, `linter`,
`formatter`, `languageServer`, `globalTypes`, `files`, `ignores`, `basePath`,
`lib`, `vite`, `musea`, `experimentals`, `dialect`, `name` and `entries`. Use native option names. Unknown canonical
members are errors. See the [compiler reference](./compiler-configuration-reference.md)
for compilation modes and [rule options](../rules/options.md) for typed lint options.

## Vue Type Resolution

`vize check` and the language server resolve Vue types from the analyzed project.
Declare the intended Vue version there and keep `vue`, `@vue/compiler-sfc` and
framework integrations aligned. Vize's own build dependencies do not choose the
consumer's Vue version.

Keep ambient declarations, generated auto-import files, path aliases and Vue
`ComponentCustomProperties` declarations in the project's `tsconfig.json`.
Standard TypeScript `extends` (including package and array forms) and project
`references` retain their meaning.

```json
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": { "strict": true, "noEmit": true },
  "vueCompilerOptions": {
    "target": 3.5,
    "strictTemplates": true,
    "checkUnknownComponents": true
  },
  "include": ["src/**/*"]
}
```

Supported Vue options include `target`, `strictTemplates`, `checkUnknownProps`,
`checkUnknownComponents`, `checkUnknownEvents`, `checkUnknownDirectives`,
`strictVModel`, `strictCssModules`, `jsxSlots`, `inferComponentDollarEl`,
`inferComponentDollarRefs`, `inferTemplateDollarEl`, `inferTemplateDollarRefs`,
`inferTemplateDollarSlots`, `inferTemplateDollarAttrs`, `fallthroughAttributes`,
`checkRequiredFallthroughAttributes`, `resolveStyleImports`, `resolveStyleClassNames`
and `vapor`, plus the Vize option `checkSlotOutletProps`. This does not imply support for every `vue-tsc` option.

`target` accepts Vue 2.x through 2.7, Vue 3.x, Vue 4.x, `99` and `"auto"`. Automatic target
selection follows the installed project Vue package; explicit `vue.version` in
Vite takes precedence. Unsupported target values produce a configuration error.
TypeScript strictness remains in `compilerOptions`; explicit Vize typechecker
options override the corresponding project defaults.

### TypeScript project ownership and support limits

These options come from the TypeScript project that owns the source file, including inherited JSONC configuration, standard package/array `extends` and project `references`. `target: "auto"` resolves the project's installed Vue package; a missing or unsupported version produces a configuration error. Numeric Vue 2 targets below 2.7 select Vue 2, exactly 2.7 selects Vue 2.7, and Vue 3.x or `99` selects the modern Vue 3 family. An explicitly supplied `vue.version` in Vite, including `"3"`, takes precedence over `target`.

| Vue compiler option                                                                                                                                              | Supported behavior                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `target`                                                                                                                                                         | Select the project's Vue target as described above.                                                                         |
| `strictTemplates`                                                                                                                                                | Supply defaults for the supported strict template checks; explicit options remain authoritative.                            |
| `checkUnknownProps`, `checkUnknownComponents`, `checkUnknownEvents`, `checkUnknownDirectives`                                                                    | Configure the corresponding unknown template member checks.                                                                 |
| `checkSlotOutletProps` | Vize option, on by default: check the props a `<slot>` outlet passes against the slot the component declares. `false` keeps only the inference an undeclared slot needs, matching `vue-tsc` where it misses this check inside some generic components. |
| `strictVModel`, `strictCssModules`, `strictComponentAttrs`                                                                                                       | Configure the corresponding checks. `strictComponentAttrs` is explicit; `strictTemplates` does not enable it automatically. |
| `jsxSlots`                                                                                                                                                       | Configure JSX slot checking.                                                                                                |
| `inferComponentDollarEl`, `inferComponentDollarRefs`, `inferTemplateDollarEl`, `inferTemplateDollarRefs`, `inferTemplateDollarSlots`, `inferTemplateDollarAttrs` | Configure the corresponding component/template inference.                                                                   |
| `fallthroughAttributes`, `checkRequiredFallthroughAttributes`                                                                                                    | Configure fallthrough attribute handling and checks.                                                                        |
| `resolveStyleImports`, `resolveStyleClassNames`                                                                                                                  | Configure the supported style import/class resolution.                                                                      |
| `vapor`                                                                                                                                                          | Set the supported Vapor project option.                                                                                     |
| `plugins`                                                                                                                                                        | Recognize `vue-router/volar/sfc-typed-router`; arbitrary Vue language plugins are not loaded.                               |

`optionsWrapper` is unsupported. In Vue tooling it describes code prefix/suffix wrapping, not an Options API switch. Vize's existing Options API checking is controlled separately by `vue.typeChecker.optionsApi`. The mapping above is bounded support, not complete `vue-tsc` option parity.

### Component attributes under strict templates

Vize's `strictTemplates` keeps a compatibility allowance for every real native
HTML attribute on components. For example, `inert`, `title` and `href` can pass
on both an imported SFC and a library component, even when they are not declared
props. This differs from vue-tsc's standard strict component-attribute checking;
using both tools with only `strictTemplates` can produce different diagnostics.

To check declared props and Vue public component attributes without this HTML
allowance or implicit root-attribute inference, set both options explicitly:

```json
{
  "vueCompilerOptions": {
    "strictTemplates": true,
    "strictComponentAttrs": true,
    "fallthroughAttributes": false
  }
}
```

`strictComponentAttrs: true` removes the global HTML allowance. If
`fallthroughAttributes` is omitted, this option still infers attributes from an
SFC's root; explicitly setting it to `false` disables that inference. Setting it
to `true` retains the root surface the component actually forwards. Vue public
attributes (`key`, `ref`, `class`, `style`) and declared `ComponentCustomProps`
augmentations remain available. An explicit `checkUnknownProps: false` disables
unknown-prop checking, including this opt-in.

With the two explicit options above, the #14677 reproduction reports all six
undeclared attributes on `Foo` and `Panel`. Diagnostic suggestion codes and text
can still differ between TypeScript engines; this setting addresses which
attribute names are accepted, rather than promising whole-checker parity.


### Vue version mode

`vue.version` selects the Vue line the project is written for: `"4"`, `"3"` (the default), `"2.7"`, `"2"`, `"1"`, `"0.11"` or `"0.10"`. Vize does not read it from the installed package. [Vue version modes](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/vue-version-modes.md) lists what each product does with each mode.

Vue 4 has no release yet. Mode `"4"` currently behaves exactly as `"3"`; it does not predict Vue 4 changes.

### Options API and legacy Vue

`vue.typeChecker.optionsApi` resolves Vue 3 Options API template bindings from `data`, `computed`, `methods`, `inject`, `setup`, and `props` in ordinary `<script> export default { ... }` components. It is enabled by default in the standard build, matching `vue-tsc`. Script-setup components skip this path. Set `optionsApi: false` to disable it.

The npm packages include Vue 2.7 and Nuxt 2 compatibility. Select it with `vue.version`. `vue.typeChecker.legacyVue2` supplies the Nuxt 2 template globals. Keep the target Vue dependencies and ambient declarations in the owning package; choosing a Corsa executable does not select a Vue type version.

## Experimental Flat Entries

Use the target package's TypeScript project for monorepo checking. Scoped compiler
and Vue lint settings can use `vue.entries`:

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
export default defineConfig({
  root: "apps/web",
}).withVue({
  entries: [
    {
      files: ["src/trusted/**/*.vue"],
      compiler: { whitespace: "condense" },
      linter: { rules: { "vue/no-v-html": "off" } },
    },
  ],
});
```

Entries accept `basePath`, `files`, `ignores`, `compiler` and `linter`; other sections remain
project-wide. Do not move TypeScript project references into these entries.

## Shared settings without custom `extends`

There is no Vize-specific `extends`. Keep the recommended configuration as one direct chain:

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({
  server: { port: 3000 },
}).withVue({
  compiler: { sourceMap: true },
  linter: { preset: "essential" },
});
```

This does not change standard TypeScript `extends` or Vite config functions.

## Static Analysis Options

Set native Vue lint options in `vue.linter` and language-server options in
`vue.languageServer`. Vue rules use `vue.linter.rules`; Oxlint rules keep their
existing `lint.rules` location. See [Lint execution](./lint-execution.md) for
cross-file and type-aware checks and [Rule Options](../rules/options.md) for
complete option objects. Unknown rule option fields are rejected.

`vue.typeChecker.tsconfig` selects another TypeScript project. Use
`vue.typeChecker.corsaPath` only to select an installed checker executable, not
Vue types. `vue.typeChecker.servers` (`1`–`32`, default `1`) splits a
project across several checker programs, which can miss globals that a package
declares and report false errors.

## Musea Options

See [Musea shared configuration](#musea-shared-configuration). Presentation options
such as `previewCss`, `previewSetup`, `tokensPath`, `theme` and `storybookOutDir`
belong in the `musea()` plugin options.

## Musea shared configuration

Keep shared discovery, route and VRT settings in `vue.musea`. Direct `musea()`
options override corresponding shared values.

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
import { musea } from "@vizejs/vite-plugin-musea";

export default defineConfig({
  plugins: [musea({ storybookCompat: false })],
}).withVue({
  musea: {
    include: ["src/**/*.art.vue"],
    exclude: ["node_modules/**", "dist/**"],
    basePath: "/__musea__",
    inlineArt: false,
  },
});
```

`musea-vrt` reads shared `include`, `exclude` and `vrt` options from the same Vite
configuration. `vize musea new` creates an example story without creating a
dedicated configuration file.

## Migration recipes

Dedicated JSON/PKL configuration and custom `extends` are removed. Reuse ordinary imported JavaScript objects. These recipes preserve the supported settings when migrating existing projects.

### Dynamic Vite settings

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig(({ mode, isSsrBuild }) => ({
  build: {
    sourcemap: mode !== "production",
    ssr: isSsrBuild,
  },
})).withVue({
  compiler: {
    sourceMap: true,
    vapor: false,
    customRenderer: false,
    templateSyntax: "standard",
  },
  vite: {
    include: [/\.vue$/],
    exclude: [/node_modules/],
    scanPatterns: ["src/**/*.vue"],
    ignorePatterns: ["node_modules/**", "dist/**", ".git/**"],
  },
  linter: { enabled: true, preset: "happy-path" },
  typeChecker: { enabled: true, strict: true },
  formatter: { printWidth: 100, singleQuote: false },
  languageServer: { lint: true, typecheck: false, editor: false, formatting: false },
  musea: { include: ["src/**/*.art.vue"], basePath: "/__musea__" },
});
```

### Convert retired JSON and PKL settings

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  compiler: {
    sourceMap: true,
    vapor: false,
    customRenderer: false,
    templateSyntax: "standard",
  },
  vite: { scanPatterns: ["src/**/*.vue"] },
  linter: { preset: "happy-path" },
  typeChecker: { enabled: true, strict: true },
  languageServer: { lint: true, typecheck: false, editor: false, formatting: false },
  musea: { include: ["src/**/*.art.vue"], basePath: "/__musea__" },
});
```

### Separate package projects

`entries` scopes lint settings only. Keep package-specific checker and formatter options in each package’s Vite and TypeScript project. The two files below belong to separate package projects.

```ts
// apps/web/vite.config.ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  name: "web app",
  files: ["src/**/*.vue"],
  formatter: { printWidth: 100 },
  typeChecker: { tsconfig: "tsconfig.app.json" },
});
```

```ts
// packages/ui/vite.config.ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
export default defineConfig({}).withVue({
  name: "ui package",
  files: ["src/**/*.vue"],
  formatter: { printWidth: 100, singleQuote: true },
});
```

### Static analysis and checker processes

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  linter: {
    enabled: true,
    preset: "opinionated",
    rules: {
      "vue/require-v-for-key": "error",
      "vue/no-v-html": "warn",
    },
  },
  typeChecker: {
    enabled: true,
    strict: true,
    checkProps: true,
    checkEmits: true,
    checkTemplateBindings: true,
    // Vue 3 Options API template bindings; default-on (matches vue-tsc).
    optionsApi: true,
  },
});
```

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  typeChecker: { servers: 1 },
});
```

### Existing workflow settings

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  formatter: {
    printWidth: 100,
  },
  linter: {
    preset: "happy-path",
  },
  typeChecker: {
    enabled: true,
    strict: true,
    tsconfig: "tsconfig.json",
  },
  vite: {
    scanPatterns: ["src/**/*.vue"],
  },
});
```
