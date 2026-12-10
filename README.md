<p align="center">
  <img src="./assets/readme-screenshot.png" alt="Vize" width="600" />
</p>

<p align="center">
  <strong>High-Performance Vue.js Toolchain in Rust</strong>
</p>

<p align="center">
  <em>/viːz/: Named after Vizier + Visor + Advisor, a wise tool that sees through your code.</em>
</p>

<p align="center">
  <a href="https://vizejs.dev"><strong>Documentation</strong></a> ・
  <a href="https://vizejs.dev/play/"><strong>Playground</strong></a> ・
  <a href="https://github.com/sponsors/ubugeeei"><strong>Sponsor</strong></a>
</p>

<p align="center">
  <strong>Real World Testing — Wanted</strong>
</p>

<p align="center">
  <video src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/docs/public/blog/vize-real-world-testing.mp4" controls muted width="600"></video>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/docs/public/blog/vize-real-world-testing.mp4"><strong>▶ Watch the Real World Testing PV</strong></a>
</p>

> [!WARNING]
> Vize is experimental and in its **Real World Testing** phase — not a completely
> production-ready toolchain yet. Breaking changes and behavior that diverges from Vue are
> expected. Review the [stability guide](https://vizejs.dev/stability),
> [production-readiness checklist](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/production-readiness.md),
> and [support policy](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/support-policy.md)
> before adopting it.

## What Is Vize?

Vize is a Rust-native toolchain for Vue. One shared parser powers compilation, linting,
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

SFC compile (15,000 files): **4.8× faster** on one thread each, **16.3× faster** on all 32 cores; Lint (15,000 files): **15.3× faster** on one thread each, **57.3× faster** on all 32 cores; Format (15,000 files): **35.4× faster** on one thread each, **130.2× faster** on all 32 cores; Vite build (5,000 files): **2.1× faster**. Type check (15,000 files) with `tsrs --fast` + Vize Content Mapper: **139.8× faster** than vue-tsc and **42.5× faster** than the same `tsrs --fast` with `@vue/content-mapper`. Synthetic Linux workloads, source build at [f69a5d5a14e2](https://github.com/ubugeeei-prod/vize/commit/f69a5d5a14e232e424ed53f7dfe470403a3ccbda) (2026-12-07). Compiler, lint and format compare one thread each and each tool's parallel mode (Prettier has none). Lint compares ESLint Vue recommended (API) with Vize ecosystem (CLI); rule sets and startup boundaries differ. Build rows retain the recorded configuration; Vite precompiles one full batch.

Slower in this run: Vite dev: server start, Vite dev: component edit, hot-update hooks, Vite dev: shared type edit, hot-update hooks.

[Full benchmarks](https://vizejs.dev/benchmarks): every row, dev-server edits, public npm results on Linux/macOS/Windows, and reproducible methodology. Type-check speedup ratios are withheld when diagnostics differ; results depend on the workload.

<!-- benchmark:readme:end -->

**Published Rust CLI, measured again:** 0.846.0 uses **17.5–31.4% less CPU** than 0.845.0 in seven scoped-CSS single-SFC builds on Blacksmith. Three independent runs, one CPU, identical output, and fresh processes with a warm filesystem; lint/format controls and all increases remain reported. [Absolute timings, memory, conditions and raw evidence](https://vizejs.dev/guide/standalone-cli-performance).

<!-- benchmark:public-directory-readme:start -->

**Published Rust lint, 0.854.0:** one SFC with eight type imports among 10,000 padding siblings uses **21.5–22.6% less CPU** than 0.853.0 on Blacksmith. Full diagnostics and emitted JavaScript match; small-directory, inline and build controls retain increases. [CPU/wall/RSS, all twelve cases and raw evidence](https://vizejs.dev/guide/standalone-cli-directory-performance).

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

Bring Vue to native type checking with [tsrs](https://github.com/oxc-project/tsrs) and Vize's
Content Mapper. The checker handles TypeScript; Vize supplies Vue's script and template types
and maps diagnostics back to the original `.vue` file.

```bash
npm i -D vize tsrs
```

```json
{
  "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]
}
```

```bash
npx tsrs --runExternalCode --noEmit -p tsconfig.json
```

Imported props, generic components, typed slots, events, `v-model`, template refs, and
Options API bindings are covered by dedicated regression suites. See the
[coverage map](https://vizejs.dev/guide/content-mapper#coverage) for the feature boundaries
and tests, and [beyond vue-tsc](https://vizejs.dev/guide/type-checking-beyond-vue-tsc) for
examples of more precise diagnostics.

The same config works with TypeScript 7.1 or newer:

```bash
npm i -D typescript@beta
npx tsc --runExternalCode --noEmit -p tsconfig.json
```

`typescript@beta` is the 7.1 beta, the first release that includes content mappers.
After 7.1 is stable, install `typescript` at 7.1 or newer and keep the same command.
On Node.js 22.15–22.21.0 and 24.0–24.9, the beta's `tsc` starts the compiler without your
environment variables, so the mapper cannot start and TypeScript reports `TS18070`. Use
Node.js 22.21.1, 24.10 or newer, or install `typescript@next` instead.
Details are in the [type checking guide](https://vizejs.dev/guide/type-checking).

<!-- benchmark:native-checking:start -->

With `tsrs --fast`, Vize's Content Mapper checks **15,000 generated Vue SFCs** with strict templates in **1.86s**: **139.8× faster than vue-tsc** and **42.5× faster than the same `tsrs --fast` with `@vue/content-mapper`**. Median of 5 measured runs on blacksmith-32vcpu-ubuntu-2404, recorded 2026-12-07:

| Command / mapper                      | Elapsed p50 | Diagnostics |
| ------------------------------------- | ----------- | ----------- |
| **tsrs --fast + Vize Content Mapper** | **1.86s**   | 0           |
| tsrs + Vize Content Mapper            | 1.83s       | 0           |
| tsgo + Vize Content Mapper            | 2.52s       | 0           |
| vize check                            | 7.26s       | 0           |
| tsrs --fast + @vue/content-mapper     | 78.90s      | 0           |
| tsrs + @vue/content-mapper            | 81.01s      | 0           |
| tsgo + @vue/content-mapper            | 87.21s      | 0           |
| Golar                                 | 48.13s      | 0           |
| verter                                | 183.24s     | 0           |
| vue-tsc                               | 259.76s     | 0           |

Every row reports the same 0 diagnostics with the same exit status, so the timings compare the same checked work. Every row must detect planted script and template errors before timing. Commands retain their recorded worker policies. vue-tsc exhausts Node's default heap on this corpus, so every Node process in the type-check job ran with `NODE_OPTIONS=--max-old-space-size=65536`; native checkers are unaffected.

[All worker settings, CPU, memory and conditions](https://vizejs.dev/benchmarks) · [Exact source and dependency locks](https://github.com/ubugeeei-prod/vize/tree/f69a5d5a14e232e424ed53f7dfe470403a3ccbda/tools/benchmarks) · [Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47804899213).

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

Vize is in its Real World Testing phase: fix requests and PRs are very welcome, and we are looking for
reasonably large Vue projects to use as test beds.

## Credits

This project draws inspiration from [Volar.js](https://github.com/volarjs/volar.js),
[vuejs/language-tools](https://github.com/vuejs/language-tools),
[eslint-plugin-vue](https://github.com/vuejs/eslint-plugin-vue),
[eslint-plugin-vuejs-accessibility](https://github.com/vue-a11y/eslint-plugin-vuejs-accessibility),
[Lightning CSS](https://github.com/parcel-bundler/lightningcss),
[Storybook](https://github.com/storybookjs/storybook), and
[OXC](https://github.com/oxc-project/oxc).

Special thanks to:

- [Blacksmith](https://www.blacksmith.sh/) for sponsoring high-performance CI/CD runners and
  Testbox infrastructure for frequent benchmarks and real-project compatibility checks.
- [Mates Inc.](https://eng.mates.education/) for allowing ubugeeei, its employee, to dedicate
  discretionary work time to OSS and for adopting Vize in the build for the company's engineering
  website.
- Anthropic, through [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss),
  for supporting Vize's ongoing open-source development.
- [OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/) for past support of
  Vize's open-source development. That support ended in September 2026.
- [dmnlk](https://github.com/dmnlk) for sustained code contributions and performance improvements,
  especially to Canon's type checker. As a Vize committer, dmnlk is entrusted with write access to
  the repository. Thank you for helping develop and maintain Vize.
- [かっこかり](https://github.com/kakkokari-gtyih) for continuously testing Vize's compiler and
  Vite Plugin on [Misskey](https://github.com/misskey-dev/misskey) (~103k lines of Vue across 586
  SFCs), with timely reports as the implementation changed
  ([report](https://github.com/ubugeeei-prod/vize/discussions/71)).
- [ushironoko](https://github.com/ushironoko) for compiler, linter, and CLI fix reports,
  reference implementations, and reproduction repositories.
- [dannote](https://github.com/dannote) for bringing Vize into the Elixir community through
  [Volt](https://hexdocs.pm/volt/readme.html), an Elixir-native frontend toolchain built on Vize,
  and for reporting missing pieces and sending PRs as Volt adopted Vize as a foundation.
- [n13u](https://x.com/%5Fn13u%5F) and `#frontend_phpcon_do` for persistently reporting fix cases while
  building a Nuxt-based conference website with Vize, then carrying that validation all the way to
  production adoption
  ([report](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20),
  [write-up](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)).
- yamanoku for accessibility-focused feedback around Vize and for using the project in the Vue Fes
  Japan speaker-site migration documented in the v-tokyo Meetup #25 LT notes
  ([write-up](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)).
- [sevenc-nanashi](https://github.com/sevenc-nanashi) for using the
  [VOICEVOX](https://github.com/VOICEVOX/voicevox) editor (~26k lines of Vue across 128 SFCs) as a
  real-world target for improving compiler precision
  ([report](https://github.com/ubugeeei-prod/vize/discussions/955)).
- [Q16solver](https://github.com/Q16solver) for moving a Nuxt monorepo's Vue tooling onto Vize
  (type checking with tsrs and the content mapper, library builds, and the Nuxt app build) and
  turning every gap against `vue-tsc` into a precise, minimal report covering generic and dynamic
  components, inline callback props, event maps, and declaration emit.
- [naitokosuke](https://github.com/naitokosuke) for reports spanning nearly the whole toolchain
  (compiler SSR and Vapor output, linter rules, Nuxt builds, the language server, the VS Code
  extension, the content mapper, and Musea) and for fixes to the VS Code extension, the install
  guide, and the development shell.
- [FLPPPPPP](https://github.com/FLPPPPPP) for Windows `oxlint-vize` and type-aware `vize lint`
  reports, and for precise gaps between Vize rules and eslint-plugin-vue.
- [warflash](https://github.com/warflash) for a precise report where `defineProps<Props>()`
  resolved an imported `interface Props` instead of the local `type Props`.
- [wattanx](https://github.com/wattanx) for bringing Vize into their projects and reporting what they
  ran into: unstyled flashes in Nuxt SSR, Vite 7 support, Nuxt route typing, and component instance
  types in tests.
- [miyaoka](https://github.com/miyaoka) for bringing Vize into their projects and sending precise
  reports on type checking and the content mapper — Options API components, runtime props, pnpm
  workspace imports, and narrowing in nested `v-if` — and on linter rules.
- [Hal](https://github.com/Hal-Spidernight) for trialling Vize on a production Nuxt app and
  reporting gaps across `vize check`, the content mapper, `vize fmt`, linter rules, and
  `nuxt generate`.
- [naokihaba](https://github.com/naokihaba) for bringing Vize into their projects and reporting what
  they found, including `useTemplateRef` imported from `#imports` being typed `{}`.
- Everyone who has mentioned, shared, tested, or amplified Vize across the community.

Vize is a personal project by ubugeeei, licensed under the MIT License and maintained as a
non-commercial OSS effort. It is not owned by any specific company, is intended to remain open, and
is not being built with a buyout in mind.

## License

[MIT](./LICENSE)
