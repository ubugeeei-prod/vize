# Vue version modes

Vize does not depend on one Vue version. A project selects the Vue line it is written for with
`vue.version`, and every product is expected to follow that mode. A Vue release used in a test is
the reference fixture for one mode, never a baseline for all of them.

This page records what each product does with each mode today. It is an audit, not a support claim.

- Audited source: `582a7e5119`, published as v0.928.0.
- "Run" cells come from the published npm CLI on macOS arm64. "Read" cells come from the source.

## What the words mean

- **Follows** — the mode changes the product's behavior as that Vue line requires, within the limits
  noted.
- **Partial** — some of the line's syntax is handled and the rest is read as Vue 3.
- **Ignored** — the mode is accepted, but the result is the same as mode `3`. Nothing warns.
- **Host** — Vize leaves `.vue` compilation to the project's own Vue compiler.
- **Rejected** — a clear error, no output.

## Products by mode

| Product                             | `3`     | `2.7`, `2`                  | `1`, `0.11`                 | `0.10`                      | `4`            | Evidence |
| ----------------------------------- | ------- | --------------------------- | --------------------------- | --------------------------- | -------------- | -------- |
| `vize build`, VDOM                  | Follows | Partial, Vue 3 runtime code | Partial, Vue 3 runtime code | Partial, Vue 3 runtime code | Rejected       | Run      |
| `vize build --ssr`                  | Follows | Partial, broken filters     | Partial, broken filters     | Partial, broken filters     | Rejected       | Run      |
| `vize build --vapor`                | Follows | Ignored                     | Ignored                     | Ignored                     | Rejected       | Run      |
| `@vizejs/native` SFC compile        | Follows | Rejected                    | Rejected                    | Rejected                    | Rejected       | Read     |
| `@vizejs/wasm` SFC compile and lint | Follows | Ignored                     | Ignored                     | Ignored                     | Ignored        | Read     |
| `vize lint`                         | Follows | Partial                     | Partial                     | Partial                     | Rejected       | Run      |
| `vize check`                        | Follows | Partial                     | Ignored                     | Ignored                     | Rejected       | Run      |
| Content Mapper                      | Follows | Partial, own selector       | Ignored                     | Ignored                     | Ignored        | Read     |
| Language server                     | Follows | Partial                     | Lint only                   | Lint only                   | Rejected       | Read     |
| `vize fmt`                          | Follows | Partial                     | Ignored                     | Ignored                     | Rejected       | Run      |
| `@vizejs/vite-plugin`               | Follows | Host                        | Host                        | Host                        | Rejected       | Read     |
| `@vizejs/nuxt`                      | Follows | Host                        | Host                        | Not selectable              | Not selectable | Read     |
| `@vizejs/unplugin`                  | Follows | Host                        | Host                        | Not selectable              | Rejected       | Read     |
| Musea                               | Follows | `2` only, see below         | Partial                     | Not selectable              | Ignored        | Read     |

## Details behind the table

- **Build.** Legacy modes lower part of the old template sugar and then emit code that imports the
  Vue 3 runtime. There is no Vue 2, 1 or 0.x runtime backend. The native add-on refuses these modes
  for that reason; the CLI does not.
- **Build, SSR.** A Vue 2 filter becomes a call to `_filter_name(...)` that the module never
  declares. The command still exits 0.
- **Lint.** Every pre-3 mode turns off the same rules about syntax removed in Vue 3. Modes `1` and
  `0.x` still read templates with the Vue 3 grammar, so `v-on="click: go(item)"` is a parse error.
- **Check.** Modes `2` and `2.7` handle filters, `slot-scope` and the Options API instance. Modes `1`
  and `0.x` report the same diagnostics as mode `3`.
- **Content Mapper.** TypeScript hosts pass only TypeScript configuration, so the mapper reads
  `vueCompilerOptions.target` and never sees `vue.version`. It accepts 2.x, 3.x, `99` and `"auto"`.
- **Format.** Only filters in modes `2` and `2.7` change formatting.
- **Musea.** Art modules use the runtime-compiled Vue 2 form only for `2`. The preview mounts `2.7`,
  `1` and `0.11` as Vue 2, but their art modules are generated for Vue 3.

## Behavior taken from an installed version instead of the mode

| Where                               | What it reads                    | Assessment                                                          |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| `vueCompilerOptions.target: "auto"` | Installed `vue` package          | Correct: the project asks for it. An explicit `vue.version` wins.   |
| Vite plugin, Vapor `createIf` form  | Installed `vue` package          | Needed: the call shape changed inside 3.6. Only recognizes major 3. |
| Nuxt module, Vapor guard            | Every installed `vue` copy       | Needed: Vapor cannot run before 3.6.                                |
| Nuxt module, default mode           | Installed Nuxt major             | A default only: Nuxt 2 selects `2`, anything else selects `3`.      |
| Musea, default mode                 | Names of the active Vite plugins | A default only: an explicit `vueVersion` wins.                      |

## Published artifacts and the `legacy` cargo feature

| Artifact                                                             | Built with `legacy` |
| -------------------------------------------------------------------- | ------------------- |
| npm: `vize`, `vize-tools`, `vize-lsp`, `vize-content-mapper`, add-on | Yes                 |
| GitHub archive: `vize`, `vize-tools`, `vize-lsp`                     | No                  |
| `@vizejs/wasm`                                                       | No                  |

Editors download the GitHub archive. On a Vue 2 filter fixture, the archive and npm executables gave
the same build and check results in every mode. The archive additionally warned that it has no legacy
Vue support when `vize check` ran in mode `2` or `2.7`.

## Combinations that cannot exist

- Vapor starts at Vue 3.6, so Vapor with `2.7` or older has no runtime to target.
- npm has no Vue 4 release, so mode `4` has no reference to compare against.
