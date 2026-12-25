---
title: Crates
---

# Crate Reference

Use this reference to find the Rust crate that owns a compiler or tooling feature.
For example, SFC compilation starts with `vize_compiler_sfc`, while a formatter change starts with
`vize_formatter`. The [package mapping](#package-mapping) connects CLI commands and JavaScript packages
to their Rust implementation.

These tables describe the product crates, which live in folders named after their role such as
`compiler/` and `linter/`; experimental level crates live under `next/`. Before depending on a public Rust API, check its
[Rust crate support tier](../stability.md#rust-crate-support-tiers). To change an implementation,
continue to the [Source Guide](./source-guide.md).

## Foundation

| Crate             | Role                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `vize_carton`     | Shared allocator, strings, hash collections, flags, profiler, i18n, and DOM/tag utilities |
| `vize_ast`     | Shared Vue template AST, compiler errors, and compiler options                            |
| `vize_parser`   | Vue template tokenizer and parser                                                         |
| `vize_semantic`    | Semantic analysis, scope tracking, binding metadata, reactivity, and virtual TS helpers   |
| `vize_semantic_project` | Opt-in cross-file semantic analysis and project-wide diagnostics                          |

## Compilation

| Crate                | Role                                                          |
| -------------------- | ------------------------------------------------------------- |
| `vize_atelier_core`  | Shared transform lane and code generation infrastructure      |
| `vize_compiler_vdom`   | VDOM-oriented template compilation                            |
| `vize_compiler_vapor` | Vapor-mode template compilation                               |
| `vize_compiler_ssr`   | Server-side rendering template compilation                    |
| `vize_compiler_sfc`   | `.vue` parsing plus script, template, and style orchestration |
| `vize_compiler_jsx`   | Shared JSX/TSX parsing, lowering, and compiler integration    |

## Developer Tools

| Crate          | Role                                                               |
| -------------- | ------------------------------------------------------------------ |
| `vize_linter`  | Vue SFC linter and diagnostic formatting                           |
| `vize_formatter`   | Vue SFC formatter                                                  |
| `vize_typechecker`   | Vue-aware type checking and virtual TypeScript generation          |
| `vize_language_server` | Language Server Protocol implementation                            |
| `vize_gallery`   | Musea art parsing, docs, palette generation, autogen, and VRT core |
| `vize_inspector` | Local inspector payloads, graph/diff metadata, and profile reports |
| `vize_tui`  | Terminal UI primitives used by TUI-oriented experiments            |

## Distribution Layers

| Crate          | Role                                           |
| -------------- | ---------------------------------------------- |
| `vize_ffi` | Shared NAPI and WASM bindings for JS consumers |
| `vize`         | Rust-native CLI plus crate re-exports for docs |

## Notes

- `vize_gallery` is the Rust core for Musea art tooling. The gallery UI and dev-server workflow are
  provided by `@vizejs/vite-plugin-musea`.
- `vize_inspector` is not published. It owns local developer artifacts such as inspector payloads,
  agent reports, cross-file graph metadata, and CLI profile report rendering. The low-level
  profiler remains in `vize_carton` because shared crates instrument their own hot paths.
- `vize_ffi` is the bridge from Rust to JS. Packages such as `@vizejs/native` and
  `@vizejs/wasm` publish its bindings.
- `vize` is the full Rust CLI crate in the workspace. For v1 alpha, its public binary channel is
  GitHub Releases or Nix, while the npm `vize` package is the supported package-script entry point.

## Package Mapping

| Package / Command           | Main Rust crate(s)                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `vize build`                | `vize`, `vize_compiler_sfc`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr` |
| `vize fmt`                  | `vize`, `vize_formatter`                                                                     |
| `vize lint`                 | `vize`, `vize_linter`                                                                    |
| `vize check`                | `vize`, `vize_typechecker`                                                                     |
| `vize inspector`            | `vize`, `vize_inspector`                                                                   |
| `vize lsp`                  | `vize`, `vize_language_server`                                                                   |
| `@vizejs/vite-plugin`       | `vize_ffi`, `vize_compiler_sfc`                                                       |
| `@vizejs/native`            | `vize_ffi`                                                                           |
| `@vizejs/wasm`              | `vize_ffi`                                                                           |
| `@vizejs/vite-plugin-musea` | `vize_gallery`, `vize_ffi`                                                             |
| `@vizejs/musea-mcp-server`  | `vize_gallery`, `vize_ffi`                                                             |
| `oxlint-plugin-vize`        | `vize_linter`, `vize_ffi`                                                            |
