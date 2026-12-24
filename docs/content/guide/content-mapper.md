---
title: TypeScript Content Mapper
---

# TypeScript Content Mapper

**Vue source. Native type checking.** Pair Vize's Rust Content Mapper with
[tsrs](https://github.com/oxc-project/tsrs) or TypeScript 7.1 to check scripts and templates
as one project. Keep your `tsconfig`, imports, and authored `.vue` files.

This is the recommended way to type-check Vue files. Use TypeScript 7.1 or newer.
[tsrs](https://github.com/oxc-project/tsrs) can run the same `tsconfig`. For editor setup,
see the [VS Code integration](../integrations/vscode.md). Day-to-day lint and format stay in
[Static Analysis](./static-analysis.md).

Content Mappers are TypeScript's plugin surface for checking file types the compiler cannot parse
itself — the [TypeScript 7.1 API roadmap](https://github.com/microsoft/typescript-go/issues/4830)
identifies them as the TS Server plugin replacement needed by Vue. The initial API merged in
[microsoft/typescript-go#4712](https://github.com/microsoft/typescript-go/pull/4712).
That staging repository is now archived; native TypeScript development continues in
[microsoft/TypeScript](https://github.com/microsoft/TypeScript).
The [Content Mapper conformance workflow](https://github.com/ubugeeei-prod/vize/blob/main/.github/workflows/04-content-mapper-conformance.yml)
shows the exact checkout and build steps for the host described below.

Vize ships a conforming content mapper inside the `vize` npm package: a `tsgo` build with
content-mapper support spawns `vize content-mapper` and checks `.vue` files directly — hover,
go-to-definition, rename, completions, and diagnostics all map back to your authored SFC, with no
parallel `.vue.ts` project to materialize.

> [!NOTE]
> Content mappers run external programs. TypeScript 7.1 and later accept them with
> `tsc --runExternalCode`. [tsrs](https://github.com/oxc-project/tsrs) accepts the same
> flag and the same `contentMappers` entry. The conformance revision below qualifies one
> host build. It is not a requirement to install a private compiler before you type-check.

## Setup

Install `vize` and declare the mapper in your `tsconfig.json`:

```bash
vp install -D vize
```

```json
{
  "compilerOptions": {
    "module": "preserve",
    "strict": true
  },
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ],
  "include": ["src"]
}
```

Running external mapper processes requires explicit opt-in. TypeScript 7.1 and later:

```bash
tsc --runExternalCode --noEmit -p tsconfig.json
```

tsrs uses the same project and the same flag:

```bash
vp install -D tsrs
tsrs --runExternalCode --noEmit -p tsconfig.json
```

Bun 1.5 or newer runs it with its own checker. See the [Bun guide](./bun.md#type-checking-with-bun-check):

```bash
bun check --no-script --runExternalCode
```

Vize's conformance workflow builds the native compiler entrypoint, `tsc/cmd/tsc`, at the
revision specified below and invokes that binary as `tsgo`. That run qualifies one host
revision. Day-to-day checks use the TypeScript 7.1 or tsrs command above.

In VS Code, when a trusted workspace uses a content-mapper-enabled TypeScript host, the Vize
extension registers `.vue` support automatically. The same mapper then powers the editor.
Turn on `js/ts.contentMappers.enabled` when the editor asks for it.

### Project references (solution-style tsconfig)

Templates such as `create-vue` use a solution-style root: `tsconfig.json` lists no files and
references `tsconfig.app.json` and `tsconfig.node.json`. The `.vue` files belong to
`tsconfig.app.json`. Two rules apply in this layout:

- Declare `contentMappers` in each referenced project that includes `.vue` files. The option
  applies per project, and referenced projects do not inherit it from the root. A mapper declared
  only in the root maps no `.vue` files. Inheritance through `extends` does work, so a shared base
  config that those projects extend can declare it once.
- Check the referenced projects, not the root. A root with `"files": []` contains no files, so
  `tsc --runExternalCode --noEmit -p tsconfig.json` checks nothing and exits successfully.

In `tsconfig.app.json`:

```json
{
  "extends": "@vue/tsconfig/tsconfig.dom.json",
  "include": ["env.d.ts", "src/**/*", "src/**/*.vue"],
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ]
}
```

Then build every referenced project, or check the app project directly:

```bash
tsc -b --runExternalCode
tsc --runExternalCode --noEmit -p tsconfig.app.json
```

[`vize check`](./cli.md#check) needs no extra setup here: it selects the referenced project that
owns each `.vue` file.

## Coverage

Vue's types extend beyond the `<script>` block. Vize projects component contracts, template
expressions, and their source locations into the host's TypeScript program. These are concrete
regression areas you can evaluate in your app:

| Area                      | What Vize checks or preserves                                                       | Regression source                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component props           | Imported types, required props, generics, and contextual callback types             | [Props](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/props_binding.rs) · [Generics](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/quoted_generic_parameters.rs)                                                                                                                                                  |
| Slots, events, and models | Typed slot props, event callback arguments, and `v-model` prop contracts            | [Slots](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/generic_constructor_slots.rs) · [Events](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/template_callback_event_navigation.rs) · [Models](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/template_model_props.rs) |
| Script and template scope | Options API bindings, JavaScript `checkJs`, template refs, and real unused locals   | [Options API](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/options_api_diagnostics.rs) · [JavaScript](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/javascript_check_js.rs)                                                                                                                                      |
| Real project layouts      | Solution-style tsconfigs, imported prop types, aliases, and package references      | [Project references](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/solution_tsconfig_imported_props.rs) · [Aliases](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_cli/project_contracts/aliases.rs)                                                                                                                   |
| Library delivery          | Declaration output, declaration maps, and consumer navigation back to `.vue` source | [Build and declaration tests](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_build.rs)                                                                                                                                                                                                                                                                             |
| Editor answers            | Authored-source diagnostics, completion, hover, definitions, and rename             | [Native host LSP suite](https://github.com/ubugeeei-prod/vize/blob/main/crates/vize/tests/content_mapper_tsgo_lsp.rs) · [VS Code setup](../integrations/vscode.md)                                                                                                                                                                                                                                        |

These links identify the tested behavior, not complete Vue coverage or support in every host
version. The [conformance workflow](https://github.com/ubugeeei-prod/vize/actions/workflows/04-content-mapper-conformance.yml)
runs CLI, build, watch, incremental, and editor suites against the exact native TypeScript
host described under [Protocol](#protocol). tsrs shares the mapper configuration; its version,
default/`--fast` mode, and editor support need their own execution evidence.

See [Type Checking Beyond vue-tsc](./type-checking-beyond-vue-tsc.md) for source examples where
Vize catches an unresolved prop type, an unknown slot, or a wrongly typed native event handler.

### Published package acceptance

Vize **0.855.0** was installed from public npm in fresh Blacksmith Linux x64 projects. The same Vue fixture is checked clean, with two planted type errors, then repaired. Each host must report both errors at the authored line and column, with identical complete diagnostics; clean and repaired stages must succeed.

| Host configuration                                                                                       | Vue             | Successful stage checks |
| -------------------------------------------------------------------------------------------------------- | --------------- | ----------------------: |
| TypeScript `7.1.1-rc`; tsrs `7.1.0-rc.1`, default and `--fast`                                           | `3.6.0-beta.10` |                     9/9 |
| TypeScript `7.1.0-beta`; tsrs `0.20.1-ts7.1.0-beta` and `0.23.0-ts7.1.0-beta`, each default and `--fast` | `3.5.44`        |                   15/15 |

All 24 raw output packets also match public Vize **0.854.0**. Package locks pin the public native dependencies and their integrity hashes. This confirms these fixed release scenarios; the real-project coverage and performance observations below remain separate.

[RC Actions evidence](https://github.com/ubugeeei-prod/vize/actions/runs/47683720633) · [Beta Actions evidence](https://github.com/ubugeeei-prod/vize/actions/runs/47683700974) · [Exact versions and complete diagnostic packets](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/public-mapper-0855-acceptance.json)

### Performance on Blacksmith

The [benchmark page](../benchmarks.md) includes compilation, linting, formatting, type checking,
Vite builds and edits, and Nuxt builds. The
[real-corpus comparison](https://github.com/ubugeeei-prod/vize/actions/workflows/03-typecheck-compare.yml)
also runs tsrs with Vize and Vue mappers on pinned Misskey, n8n, Nuxt UI, and Reka UI sources.

For a mapper comparison, keep the same checker version, mode, dependencies, project scope, and
worker budget. Run both mappers on the same Blacksmith runner with alternating fresh-cache
invocations, and compare complete diagnostics before interpreting elapsed time. Measure CPU,
memory, mapper wait, and generated-output size alongside latency. `tsrs --fast` is a separate
setting in both arms. A comparison with vue-tsc measures a different checker engine as well as
a different Vue integration; name both when reporting it.

Current published type-check rows with different diagnostic results have no speedup ranking.
The [performance guide](./check-performance.md) shows how to inspect your own project's cost.

<!-- benchmark:native-checking:start -->

### Recorded checker comparison

Keep the Vize mapper fixed and compare checker configurations. All seven runs in every corpus produced the same normalized diagnostics: file, severity, line, column, code, and message.

These are pinned real-project source corpora with benchmark dependencies, including unresolved imports; they are not complete application installations. Each command uses its default worker policy on the same 32-vCPU VM. Every mode is shown, including `--fast`; this is not a worker-normalized comparison. Each round keeps checker order fixed and alternates mapper order. Application caches start empty; OS caches are not flushed.

Vize uses a source-built release-mode native addon through the npm JavaScript mapper launcher. This does not measure the published package's native CLI path.

| Corpus (SFCs)          | Checker + Vize mapper        | Wall p50 | Process-tree CPU p50 | Largest-process RSS p50 |
| ---------------------- | ---------------------------- | -------: | -------------------: | ----------------------: |
| misskey frontend (583) | TypeScript 7.1 beta (native) |  1191 ms |               9.75 s |                 883 MiB |
| misskey frontend (583) | tsrs 0.20 · default          |   439 ms |               2.26 s |                 507 MiB |
| misskey frontend (583) | tsrs 0.20 · --fast           |   280 ms |               2.97 s |                 581 MiB |
| misskey frontend (583) | tsrs 0.23 · --fast           |   278 ms |               2.90 s |                 574 MiB |
| n8n editor-ui (1113)   | TypeScript 7.1 beta (native) |  2786 ms |              23.85 s |                2071 MiB |
| n8n editor-ui (1113)   | tsrs 0.20 · default          |  1021 ms |               5.69 s |                1059 MiB |
| n8n editor-ui (1113)   | tsrs 0.20 · --fast           |   562 ms |               6.53 s |                1111 MiB |
| n8n editor-ui (1113)   | tsrs 0.23 · --fast           |   562 ms |               6.46 s |                1105 MiB |
| nuxt/ui src (187)      | TypeScript 7.1 beta (native) |   811 ms |               6.36 s |                 668 MiB |
| nuxt/ui src (187)      | tsrs 0.20 · default          |   304 ms |               1.39 s |                 358 MiB |
| nuxt/ui src (187)      | tsrs 0.20 · --fast           |   213 ms |               2.24 s |                 491 MiB |
| nuxt/ui src (187)      | tsrs 0.23 · --fast           |   213 ms |               2.28 s |                 487 MiB |
| reka-ui core (455)     | TypeScript 7.1 beta (native) |   668 ms |               5.16 s |                 540 MiB |
| reka-ui core (455)     | tsrs 0.20 · default          |   283 ms |               1.34 s |                 302 MiB |
| reka-ui core (455)     | tsrs 0.20 · --fast           |   195 ms |               1.91 s |                 409 MiB |
| reka-ui core (455)     | tsrs 0.23 · --fast           |   194 ms |               1.92 s |                 404 MiB |

Wall, CPU and RSS are separate medians of seven runs. RSS is the largest individual process high-water mark, not combined process-tree memory. Compare the CPU and memory cost of each latency setting too.

**144 planted error scenarios in real components.** TypeScript 7.1 and tsrs 0.20 `--fast` each reported every expected diagnostic exactly once at its authored position, with no collateral diagnostic changes. This is fixed-scenario coverage, not a percentage of Vue features. The planted check was not repeated for tsrs 0.23 or default mode.

| Corpus           | TypeScript + Vize | tsrs 0.20 --fast + Vize | Collateral changes |
| ---------------- | ----------------: | ----------------------: | -----------------: |
| misskey frontend |             35/35 |                   35/35 |                  0 |
| n8n editor-ui    |             36/36 |                   36/36 |                  0 |
| nuxt/ui src      |             36/36 |                   36/36 |                  0 |
| reka-ui core     |             37/37 |                   37/37 |                  0 |

Vue's mapper and vue-tsc were also run as references. Their diagnostics differ, so they receive no speed ranking here. Base and head use the same source: this A/A control does not demonstrate an optimization to Vize.

**2026-12-04** · `blacksmith-32vcpu-ubuntu-2404` · Node `v24.14.0` · Vize source [`9c51bffef517`](https://github.com/ubugeeei-prod/vize/commit/9c51bffef517f75d4cc92010781a633377960fc6)

TypeScript `7.1.0-beta` · tsrs `0.20.1-ts7.1.0-beta` / `0.23.0-ts7.1.0-beta` · Vue `3.5.44` · @vue/content-mapper `4.0.0-alpha.3`.

[Actions and original artifact](https://github.com/ubugeeei-prod/vize/actions/runs/47381314444) · [All 336 samples and source revisions](https://github.com/ubugeeei-prod/vize/tree/main/tools/benchmarks/results/native-vue-checking) · [Reproduce the corpus comparison](https://github.com/ubugeeei-prod/vize/blob/9c51bffef517f75d4cc92010781a633377960fc6/.github/workflows/03-typecheck-compare.yml)

<!-- benchmark:native-checking:end -->

## Options

A mapper entry accepts an `options` object:

```json
{
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"],
      "options": { "optionsApi": false }
    }
  ]
}
```

| Option       | Default | Purpose                                                    |
| ------------ | ------- | ---------------------------------------------------------- |
| `optionsApi` | `true`  | Resolve Vue Options API instance bindings inside templates |

Invalid options never fail the build: Vize reports them as option diagnostics positioned inside
your tsconfig (`vize1`–`vize3`) and continues with defaults. Vize also declares dependencies on
the project's `allowJs`, `checkJs` and `noUnusedLocals` compiler options. Plain JavaScript
`<script>` and `<script setup>` blocks stay unchecked unless `checkJs` is enabled or a block opts in
with a leading `// @ts-check`; unused-local reporting follows each project's own configuration.

With `allowJs` or `checkJs`, a JavaScript `<script>` that has a JSDoc tag such as `@type` or
`@param` is a JavaScript module to TypeScript, as in `vue-tsc`: JSDoc types apply to the script, to
the template and to files that import the component, and `// @ts-nocheck` turns its diagnostics off.
A script without a JSDoc tag, or a component inside `node_modules`, keeps its TypeScript module.

Vue checks belong in the selected tsconfig's top-level `vueCompilerOptions`:

```json
{
  "vueCompilerOptions": {
    "checkUnknownProps": true,
    "strictCssModules": true
  }
}
```

These options follow the existing tsconfig `extends` chain. `checkUnknownProps` defaults to
`strictTemplates` (otherwise `false`); an explicit `false` overrides that fallback.
`strictCssModules` defaults to `false`. Vize reports the configuration dependencies to the
TypeScript host so it can invalidate transformed files when an inherited setting changes.

## Unused locals and string template refs

Vize counts a matching static template ref as a runtime use of a `<script setup>` ref binding.
With `noUnusedLocals: true`, this component does not report TS6133:

```vue
<script setup lang="ts">
import { ref } from "vue";

const floatingElement = ref<HTMLElement | null>(null);
</script>

<template>
  <div ref="floatingElement">preview</div>
</template>
```

Vue's inline render function reads the setup binding to register the ref, and Vize models that
use. `vue-tsc` 3.3.14 reports `floatingElement` as unused for this example, so its unused-local
diagnostics can differ from Vize's even when both tools enable `noUnusedLocals`.

Changing the attribute to `ref="otherElement"` leaves `floatingElement` unused, and Vize reports
TS6133. Unrelated unused locals are still reported. A same-named template-local binding, such as
a `v-for` variable, does not make the setup binding used. This behavior applies to the Content
Mapper and `vize check`; see [the reported comparison](https://github.com/ubugeeei-prod/vize/issues/14146).

## Template Directives

`@ts-expect-error` works as usual inside `<script>` blocks, which pass through verbatim. Template
expressions can't carry TS comments, so Vize maps the Vue-standard HTML comment directives through
the protocol instead:

```vue
<template>
  <!-- @vue-expect-error -->
  {{ count.toFixed(true) }}

  <!-- @vue-ignore -->
  {{ untypedThirdPartyValue.field }}
</template>
```

- `<!-- @vue-expect-error -->` suppresses TypeScript diagnostics on the next template node and
  reports `vize4: Unused '@vue-expect-error' directive` when nothing was suppressed.
- `<!-- @vue-ignore -->` suppresses silently.

A directive applies to the next template node, whether that node follows the comment on the same
line or after whitespace. On an element, `@vue-expect-error` and `@vue-ignore` cover the opening
tag, not its children. Put the comment directly before an interpolation or another child node to
target that child. `@vue-skip` covers the entire target-node subtree.

Placed directly before an SFC block, a directive covers that block's opening tag, such as a repeated
`<style module="name">` or a `generic` attribute; `<!-- @vue-skip -->` covers the whole block.

## Protocol

Vize uses the current Content Mapper initialization contract without numbered `protocolVersion`
negotiation. It selects UTF-8 position encoding, maintains a per-project
`openProject`/`closeProject` lifecycle, and emits `.tsx` virtual output so both TypeScript and
embedded JSX parse correctly.

The host starts `bin/vize-content-mapper` from the `vize` package (`bin/vize-content-mapper.exe`
on Windows). It runs the `vize` executable from the installed `@vizejs/native-<platform>`
package, so the mapper answers without starting Node.js. If that package is missing, comes from
another release, or cannot be found on disk (Yarn Plug'n'Play, for example), the mapper starts
through `node bin/vize content-mapper` instead. Both paths send the same replies.

The conformance workflow builds the native compiler from `microsoft/TypeScript` at exact revision
`d6c4afddb2c55f4a9dea7b59293a99a8fdea1799`, the merged
[Content Mappers round 2 change](https://github.com/microsoft/TypeScript/pull/63936).
It runs the full CLI, build-mode and LSP suites through packed npm artifacts, including authored
Vue declaration-map emission and navigation from a separately packed consumer back to `.vue`
source. This qualifies that exact host; it does not establish support in every published package.

Diagnostic codes reported under the `vize` source:

| Code    | Meaning                               |
| ------- | ------------------------------------- |
| `vize1` | Mapper options value is not an object |
| `vize2` | Unknown mapper option                 |
| `vize3` | Mapper option has the wrong type      |
| `vize4` | Unused `@vue-expect-error` directive  |

## Limitations

- Requires a host with the Content Mapper API and explicit external-code opt-in. The archived
  staging repository is not the current development source.
- The declaration-map request
  [microsoft/typescript-go#4860](https://github.com/microsoft/typescript-go/issues/4860)
  was completed by the round 2 change above. Vize's exact-host tests cover declaration-map
  emission and packed-consumer navigation; other host revisions require their own qualification.
- TypeScript 7.1 or newer is the recommended host. tsrs can run the same mapper config.
  Confirm that your installed compiler and editor expose content mappers before you rely on
  them in CI. [`vize check`](./cli.md#check) remains available for the packaged checker.
