---
title: Credits
description: People and community feedback that have shaped Vize.
---

# Credits

Vize is shaped by practical feedback from people using it against real applications, adjacent
tooling, and ecosystem experiments. To help with development or report a problem, start with the
[Contributing guide](./contributing.md).

In particular, thank you to:

- [Blacksmith](https://www.blacksmith.sh/) for sponsoring high-performance CI/CD runners and Testbox infrastructure, giving Vize the compute needed to run frequent benchmarks and compatibility checks across real projects.
- [Mates Inc.](https://eng.mates.education/) for allowing ubugeeei, its employee, to dedicate discretionary work time to OSS and for adopting Vize in the build for the company's engineering website.
- Anthropic, through [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss), for supporting Vize's ongoing open-source development.
- [OpenAI Codex for Open Source](https://openai.com/form/codex-for-oss/) for past support of Vize's open-source development. That support ended in September 2026.
- [dmnlk](https://github.com/dmnlk) for sustained code contributions and performance improvements, especially to Canon's type checker. As a Vize committer, dmnlk is entrusted with write access to the repository. Thank you for helping develop and maintain Vize.
- [かっこかり](https://github.com/kakkokari-gtyih) for continuously testing Vize's compiler and Vite Plugin on [Misskey](https://github.com/misskey-dev/misskey) — a Vue application with ~103k lines of Vue across 586 SFCs — and sending timely reports as the implementation changed ([report](https://github.com/ubugeeei-prod/vize/discussions/71)).
- [ushironoko](https://github.com/ushironoko) for fix reports from the compiler, linter, and CLI sides of the project, along with reference implementations for fixes and reproduction repositories for difficult cases.
- [dannote](https://github.com/dannote) for bringing Vize into the Elixir community through [Volt](https://hexdocs.pm/volt/readme.html), an Elixir-native frontend toolchain built on Vize, and for reporting missing pieces and sending PRs as Volt adopted Vize as a foundation.
- [umbrella22](https://github.com/umbrella22) for shaping the Rspack Plugin integration through real-project validation, reports about native CSS handling, compatibility feedback across Rspack 1.x and 2.x, and guidance on defaults that keep newer native CSS behavior usable without regressing older Rspack setups.
- [n13u](https://x.com/%5Fn13u%5F) and the `#frontend_phpcon_do` team for persistently reporting fix cases while building a Nuxt-based conference website with Vize, then carrying that validation all the way to production adoption ([report](https://x.com/%5Fn13u%5F/status/2061408599788892230?s=20), [write-up](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP)).
- [yamanoku](https://github.com/yamanoku) for accessibility-focused feedback around Vize and for using the project in the Vue Fes Japan speaker-site migration documented in the v-tokyo Meetup #25 LT notes ([write-up](https://scrapbox.io/yamanoku/%E3%81%A8%E3%81%82%E3%82%8B%E3%82%B5%E3%82%A4%E3%83%88%E3%81%8Ckingnize%E3%81%95%E3%82%8C%E3%82%8B%E3%81%BE%E3%81%A7%EF%BD%9ENuxt%E3%81%8B%E3%82%89vuerend_%26_Vize%E3%81%B8)).
- [sevenc-nanashi](https://github.com/sevenc-nanashi) for using the [VOICEVOX](https://github.com/VOICEVOX/voicevox) editor — an Electron-based Vue application with ~26k lines of Vue across 128 SFCs — as a real-world target for improving compiler precision and turning production-app gaps into concrete feedback ([report](https://github.com/ubugeeei-prod/vize/discussions/955)).
- [jvbianchi](https://github.com/jvbianchi) for supplying minimal Vue and Nuxt reproductions for imported generic slot payloads and contributing fixes and regression cases for the type checker and linter.
- [Q16solver](https://github.com/Q16solver) for moving a Nuxt monorepo's Vue tooling onto Vize — type checking with tsrs and the content mapper, library builds, and the Nuxt app build — and turning every gap against `vue-tsc` into a precise, minimal report covering generic and dynamic components, inline callback props, event maps, and declaration emit.
- [naitokosuke](https://github.com/naitokosuke) for reports spanning nearly the whole toolchain — compiler SSR and Vapor output, linter rules, Nuxt SSR and production builds, the language server, the VS Code extension, the content mapper, and Musea — and for fixes to the VS Code extension, the install guide, and the development shell.
- [FLPPPPPP](https://github.com/FLPPPPPP) for precise reports on Windows `oxlint-vize` and type-aware `vize lint`, imported `defineProps` / `defineEmits` types, and gaps between Vize rules and eslint-plugin-vue — accessibility roles, slot names, custom directives, bare-string allowlists, and a lint run that matched no files.
- [warflash](https://github.com/warflash) for a precise report where `defineProps<Props>()` resolved an imported `interface Props` instead of the local `type Props`.
- [wattanx](https://github.com/wattanx) for bringing Vize into their projects and reporting what they ran into: unstyled flashes in Nuxt SSR, Vite 7 support, Nuxt route typing, and component instance types in tests.
- [miyaoka](https://github.com/miyaoka) for bringing Vize into their projects and sending precise reports on type checking and the content mapper — Options API components, runtime props, pnpm workspace imports, and narrowing in nested `v-if` — and on linter rules.
- [Hal](https://github.com/Hal-Spidernight) for trialling Vize on a production Nuxt app and reporting gaps across `vize check`, the content mapper, `vize fmt`, linter rules, and `nuxt generate`.
- [naokihaba](https://github.com/naokihaba) for bringing Vize into their projects and reporting what they found, including `useTemplateRef` imported from `#imports` being typed `{}`.
- [nglmercer](https://github.com/nglmercer) for sustained code contributions across the toolchain — more than 40 merged pull requests for the type checker, JSX and TSRX, the linter, the Vite and Nuxt integrations, and CI — and for precise reports on the content mapper and `oxlint-vize`.

Thanks also to everyone who has mentioned, shared, tested, or amplified Vize in the community, and
to everyone connected to that work. Those signals make it easier to see where the toolchain is
useful, where it breaks, and what it should become next.

Vize is a personal project by ubugeeei, licensed under the MIT License and maintained as a
non-commercial OSS effort. It is not owned by any specific company, is intended to remain open, and
is not being built with a buyout in mind.
