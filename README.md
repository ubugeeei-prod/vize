<p align="center">
  <img src="./assets/readme-screenshot.png" alt="Vize" width="600" />
</p>

<p align="center">
  <strong>High-Performance Vue.js Toolchain</strong>
</p>

<p align="center">
  <em>/viːz/: Named after Vizier + Visor + Advisor, a wise tool that sees through your code.</em>
</p>

<p align="center">
  <a href="https://vizejs.dev"><strong>Documentation</strong></a> ・
  <a href="https://vizejs.dev/play/"><strong>Playground</strong></a> ・
  <a href="https://github.com/sponsors/ubugeeei"><strong>Sponsor</strong></a>
</p>

> [!WARNING]
> Vize v1 is in **alpha**. It is not completely production-ready yet: expect breaking changes
> and some behavior that differs from Vue. Review the
> [stability guide](https://vizejs.dev/stability),
> [production-readiness checklist](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/production-readiness.md),
> and [support policy](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/support-policy.md)
> before adopting it.

## What Is Vize?

Vize is a native toolchain for Vue. One shared parser powers compilation, linting,
type-checking, formatting, and editor tooling, so the Vue workflow runs on the same core instead of
a patchwork of disconnected tools.

It plugs into the tools you already use: `@vizejs/vite-plugin` for Vite, `@vizejs/nuxt` for Nuxt,
the `vize` package for project scripts, `oxlint-plugin-vize` for Oxlint, and
`@vizejs/vite-plugin-musea` for the component gallery.

| Your workflow | What Vize brings                                                                              | Start here                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Compile       | Vue SFC compilation for Vite, with Nuxt integration                                           | [Vite](https://vizejs.dev/guide/vite-plugin) · [Nuxt](https://vizejs.dev/integrations/nuxt) |
| Check types   | Script and template checks through `tsrs` or TypeScript 7.1, using Vize's Content Mapper      | [Type checking](https://vizejs.dev/guide/type-checking)                                     |
| Lint          | Vue, accessibility, SSR, and ecosystem rules; CLI and Oxlint integration                      | [Static analysis](https://vizejs.dev/guide/static-analysis)                                 |
| Format        | Vue blocks, JavaScript, TypeScript, JSX, TSX, TSRX, JSON, and JSONC                           | [Formatting](https://vizejs.dev/guide/formatter)                                            |
| Edit          | Diagnostics, completion, navigation, rename, and formatting through LSP and editor extensions | [Language server](https://vizejs.dev/guide/language-server)                                 |

Adopt each tool independently. [Benchmarks](https://vizejs.dev/benchmarks) show the measured
workloads and conditions; the [support status](https://vizejs.dev/stability) describes current scope.

<!-- benchmark:readme:start -->

## Benchmarks

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/public/benchmarks/overview-en-dark.svg" />
  <img src="./docs/public/benchmarks/overview-en-light.svg" alt="Vize vs. existing tools" width="720" />
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/public/benchmarks/typecheck-en-dark.svg" />
  <img src="./docs/public/benchmarks/typecheck-en-light.svg" alt="Type check · 15,000 SFCs" width="720" />
</picture>

Generated Vue components on a 32-core Linux machine: medians of 5 runs, built from [8465548a486a](https://github.com/ubugeeei-prod/vize/commit/8465548a486ad6fdee1bf53b596616346b893600) on 2026-12-24. Compile, lint and format use one thread each. With each tool's parallel mode on all 32 cores, from the existing tool to Vize: SFC compile 4.89s → 383.3ms, Lint 20.85s → 417.7ms, Format 159.07s → 1.21s (Prettier has no parallel mode).

Your project will differ. The lint rule sets are similar, not equal, and vue-tsc runs the JavaScript version of TypeScript while the other checkers are native.

Slower in this run: Vite dev: server start, Vite dev: component edit, hot-update hooks, Vite dev: shared type edit, hot-update hooks.

[Full benchmarks](https://vizejs.dev/benchmarks): every row, dev-server edits, public npm results on Linux/macOS/Windows, and how to reproduce them.

<!-- benchmark:readme:end -->

**Published CLI, measured again:** 0.846.0 uses **17.5–31.4% less CPU** than 0.845.0 in seven scoped-CSS single-SFC builds on Blacksmith. Three independent runs, one CPU, identical output, and fresh processes with a warm filesystem; lint/format controls and all increases remain reported. [Absolute timings, memory, conditions and raw evidence](https://vizejs.dev/guide/standalone-cli-performance).

<!-- benchmark:public-directory-readme:start -->

**Published CLI lint, 0.854.0:** one SFC with eight type imports among 10,000 padding siblings uses **21.5–22.6% less CPU** than 0.853.0 on Blacksmith. Full diagnostics and emitted JavaScript match; small-directory, inline and build controls retain increases. [CPU/wall/RSS, all twelve cases and raw evidence](https://vizejs.dev/guide/standalone-cli-directory-performance).

<!-- benchmark:public-directory-readme:end -->

<!-- benchmark:directory-costs-readme:start -->

**Linux type-world CPU:** resolving eight type imports among 10,000 padding siblings uses **95.9% less CPU** in paired Blacksmith source builds with identical complete worlds and props. Small-directory, dense-probe and full-CLI controls retain increases. [Absolute timings, all controls and raw evidence](https://vizejs.dev/architecture/performance#type-imports-in-large-linux-directories).

<!-- benchmark:directory-costs-readme:end -->

## Usage

Vize is a toolchain you add to a Vue app. It does not scaffold the app itself. Pick the shortest
path that matches your project; the [docs](https://vizejs.dev/getting-started) have the rest.

### Drop-in

On a Vue 3 + Vite app, replace `@vitejs/plugin-vue` with `@vizejs/vite-plugin`. Your SFCs stay as
they are.

```bash
npm i -D @vizejs/vite-plugin
```

```ts
// vite.config.ts
import { defineConfig } from "vite";
import vize from "@vizejs/vite-plugin";

export default defineConfig({
  plugins: [vize()],
});
```

Then use the same `dev` / `build` scripts as before. This swaps SFC compilation only. Lint, format,
and type-check stay on your current tools until you add them. The claim is Vue 3 SFCs in Vite — see
[Drop-in Scope](https://vizejs.dev/guide/vite-plugin#drop-in-scope).

Nuxt apps should use `@vizejs/nuxt` instead of wiring the Vite plugin by hand.

### Type checking

**With TypeScript 7.1 or newer, use the Content Mapper.** TypeScript checks your project itself.
Vize supplies the types of Vue scripts and templates, and errors point at the line in your `.vue`
file.

```bash
npm i -D vize typescript
```

```json
{
  "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]
}
```

```bash
npx tsc --runExternalCode --noEmit -p tsconfig.json
```

The same config works with [tsrs](https://github.com/oxc-project/tsrs):

```bash
npm i -D tsrs
npx tsrs --runExternalCode --noEmit -p tsconfig.json
```

It also works with `bun check` in Bun 1.5 or newer, without installing TypeScript:

```bash
bun check --no-script --runExternalCode
```

**With TypeScript below 7.1, use `vize check`.** It stays supported:

```bash
npx vize check
```

Imported props, generic components, typed slots, events, `v-model`, template refs, and
Options API bindings are covered by dedicated regression suites. See the
[coverage map](https://vizejs.dev/guide/content-mapper#coverage) for the feature boundaries
and tests, and [beyond vue-tsc](https://vizejs.dev/guide/type-checking-beyond-vue-tsc) for
examples of more precise diagnostics.

Details are in the [type checking guide](https://vizejs.dev/guide/type-checking) and the
[Bun guide](https://vizejs.dev/guide/bun).

<!-- benchmark:native-checking:start -->

Type checking the same 15,000 generated Vue SFCs with strict templates. Median of 5 runs on blacksmith-32vcpu-ubuntu-2404, recorded 2026-12-24:

| Command / mapper          | Elapsed p50 | Diagnostics |
| ------------------------- | ----------- | ----------- |
| tsc 7 + Vize mapper       | 2.55s       | 0           |
| bun check + Vize mapper   | 3.13s       | 0           |
| tsrs + Vize mapper        | 1.77s       | 0           |
| tsrs --fast + Vize mapper | 1.73s       | 0           |
| vize check                | 8.07s       | 0           |
| tsc 7 + Vue mapper        | 65.94s      | 0           |
| bun check + Vue mapper    | 55.08s      | 0           |
| tsrs + Vue mapper         | 58.53s      | 0           |
| tsrs --fast + Vue mapper  | 55.44s      | 0           |
| Golar                     | 47.71s      | 0           |
| verter                    | 178.92s     | 0           |
| vue-tsc                   | 261.99s     | 0           |

Every row reports the same 0 diagnostics with the same exit status, so the timings compare the same checked work. Every row must detect planted script and template errors before timing. Commands retain their recorded worker policies. vue-tsc exhausts Node's default heap on this corpus, so every Node process in the type-check job ran with `NODE_OPTIONS=--max-old-space-size=65536`; native checkers are unaffected.

[All worker settings, CPU, memory and conditions](https://vizejs.dev/benchmarks) · [Exact source and dependency locks](https://github.com/ubugeeei-prod/vize/tree/8465548a486ad6fdee1bf53b596616346b893600/tools/benchmarks) · [Actions](https://github.com/ubugeeei-prod/vize/actions/runs/51506495382).

<!-- benchmark:native-checking:end -->

**Published mapper, 0.855.0:** 24/24 clean, planted-error and repaired checks pass across the recorded TypeScript and tsrs beta/RC configurations, including default and `--fast` modes. Full diagnostics match 0.854.0. [Exact versions and public-package evidence](https://vizejs.dev/guide/content-mapper#published-package-acceptance).

### New setup

Create a Vue + Vite or Nuxt app first, then let `vize init` wire the toolchain.

Vue + Vite:

```bash
npm create vue@latest my-app
cd my-app
npx vize init
```

Nuxt:

```bash
npm create nuxt@latest my-app
cd my-app
npx vize init
```

`init` can add the Vite plugin or Nuxt module, Oxlint, `vize fmt`, `vize check`, and a VS Code
recommendation. If you already have [Vite+](https://viteplus.dev/guide/install), run
`vpx vize init` instead.

### Migration

For an existing Vite, Vite+, or Nuxt project, preview the plan, then apply it:

```bash
npx vize init --dry-run
npx vize init
```

`init` is idempotent and lets you choose surfaces. Existing `vize.config.*` is left as-is. A second
run adds no duplicate plugin, script, or dependency. The first run may still add `vize:*` scripts
and update a plain `vite.config.*` or `nuxt.config.*`.

Non-interactive:

```bash
npx vize init --yes --lint --bundler --fmt --typecheck --editor
```

If you only want the compiler, use the drop-in swap above. Custom `vue({ ... })` options and unusual
Vite configs are not rewritten automatically. See [Project Setup](https://vizejs.dev/guide/init).

Fix requests and PRs are very welcome, and we are looking for reasonably large Vue projects to use as
test beds.

### Supported versions

There is no plan to end support for any version of Vue or TypeScript.

- **TypeScript below 7.1** stays supported through `vize check`. From 7.1 on, we recommend the
  Content Mapper.
- **Vue below 3** stays supported. Set `vue.version` to the line your project uses, from `0.10` to
  `4`. [Vue version modes](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/vue-version-modes.md)
  lists what each tool does with each line today.

## Credits

This project draws inspiration from [Volar.js](https://github.com/volarjs/volar.js),
[vuejs/language-tools](https://github.com/vuejs/language-tools),
[eslint-plugin-vue](https://github.com/vuejs/eslint-plugin-vue),
[eslint-plugin-vuejs-accessibility](https://github.com/vue-a11y/eslint-plugin-vuejs-accessibility),
[Lightning CSS](https://github.com/parcel-bundler/lightningcss),
[Storybook](https://github.com/storybookjs/storybook), and
[OXC](https://github.com/oxc-project/oxc).

### Sponsors and supporters

- **[Blacksmith](https://www.blacksmith.sh/)**<br />
  Sponsoring high-performance CI/CD runners and Testbox infrastructure for frequent benchmarks and
  real-project compatibility checks.

- **[Mates Inc.](https://eng.mates.education/)**<br />
  Allowing ubugeeei, its employee, to dedicate discretionary work time to OSS, and adopting Vize in
  the build for the company's engineering website.

- **Anthropic**, through [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss)<br />
  Supporting Vize's ongoing open-source development.

- **[OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/)**<br />
  Past support of Vize's open-source development. That support ended in September 2026.

### Contributors and early adopters

- **[dmnlk](https://github.com/dmnlk)**<br />
  Sustained code contributions and performance improvements, especially to Canon's type checker. As
  a Vize committer, dmnlk is entrusted with write access to the repository. Thank you for helping
  develop and maintain Vize.

- **[かっこかり](https://github.com/kakkokari-gtyih)**<br />
  Continuously testing Vize's compiler and Vite Plugin on
  [Misskey](https://github.com/misskey-dev/misskey) (~103k lines of Vue across 586 SFCs), with
  timely reports as the implementation changed
  ([report](https://github.com/ubugeeei-prod/vize/discussions/71)).

- **[ushironoko](https://github.com/ushironoko)**<br />
  Compiler, linter, and CLI fix reports, reference implementations, and reproduction repositories.

- **[dannote](https://github.com/dannote)**<br />
  Bringing Vize into the Elixir community through [Volt](https://hexdocs.pm/volt/readme.html), an
  Elixir-native frontend toolchain built on Vize, and reporting missing pieces and sending PRs as
  Volt adopted Vize as a foundation.

- **[n13u](https://x.com/%5Fn13u%5F)** and `#frontend_phpcon_do`<br />
  Persistently reporting fix cases while building a Nuxt-based conference website with Vize, then
  carrying that validation all the way to production adoption
  ([report](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20),
  [write-up](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)).

- **[yamanoku](https://github.com/yamanoku)**<br />
  Accessibility-focused feedback around Vize, and using the project in the Vue Fes Japan
  speaker-site migration documented in the v-tokyo Meetup #25 LT notes
  ([write-up](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)).

- **[sevenc-nanashi](https://github.com/sevenc-nanashi)**<br />
  Using the [VOICEVOX](https://github.com/VOICEVOX/voicevox) editor (~26k lines of Vue across 128
  SFCs) as a real-world target for improving compiler precision
  ([report](https://github.com/ubugeeei-prod/vize/discussions/955)).

- **[Q16solver](https://github.com/Q16solver)**<br />
  Moving a Nuxt monorepo's Vue tooling onto Vize (type checking with tsrs and the content mapper,
  library builds, and the Nuxt app build) and turning every gap against `vue-tsc` into a precise,
  minimal report covering generic and dynamic components, inline callback props, event maps, and
  declaration emit.

- **[naitokosuke](https://github.com/naitokosuke)**<br />
  Reports spanning nearly the whole toolchain (compiler SSR and Vapor output, linter rules, Nuxt
  builds, the language server, the VS Code extension, the content mapper, and Musea), and fixes to
  the VS Code extension, the install guide, and the development shell.

- **[FLPPPPPP](https://github.com/FLPPPPPP)**<br />
  Windows `oxlint-vize` and type-aware `vize lint` reports, and precise gaps between Vize rules and
  eslint-plugin-vue.

- **[warflash](https://github.com/warflash)**<br />
  A precise report where `defineProps<Props>()` resolved an imported `interface Props` instead of
  the local `type Props`.

- **[wattanx](https://github.com/wattanx)**<br />
  Bringing Vize into their projects and reporting what they ran into: unstyled flashes in Nuxt SSR,
  Vite 7 support, Nuxt route typing, and component instance types in tests.

- **[miyaoka](https://github.com/miyaoka)**<br />
  Bringing Vize into their projects and sending precise reports on type checking and the content
  mapper — Options API components, runtime props, pnpm workspace imports, and narrowing in nested
  `v-if` — and on linter rules.

- **[Hal](https://github.com/Hal-Spidernight)**<br />
  Trialling Vize on a production Nuxt app and reporting gaps across `vize check`, the content
  mapper, `vize fmt`, linter rules, and `nuxt generate`.

- **[naokihaba](https://github.com/naokihaba)**<br />
  Bringing Vize into their projects and reporting what they found, including `useTemplateRef`
  imported from `#imports` being typed `{}`.

- **[nglmercer](https://github.com/nglmercer)**<br />
  Sustained code contributions across the toolchain, with more than 40 merged pull requests for the
  type checker, JSX and TSRX, the linter, the Vite and Nuxt integrations, and CI. Also precise
  reports on the content mapper and `oxlint-vize`.

Thank you also to everyone who has mentioned, shared, tested, or amplified Vize across the community.

Vize is a personal project by ubugeeei, licensed under the MIT License and maintained as a
non-commercial OSS effort. It is not owned by any specific company, is intended to remain open, and
is not being built with a buyout in mind.

## License

[MIT](./LICENSE)
