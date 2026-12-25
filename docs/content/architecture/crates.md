---
title: Crates
---

# Crate Reference

Use this reference to find the Rust crate that owns a compiler or tooling feature.
For example, SFC compilation starts with `vize_compiler_sfc`, while a formatter change starts with
`vize_formatter`. The [package mapping](#package-mapping) connects CLI commands and JavaScript packages
to their Rust implementation.

Each crate lives in a folder named after its role, such as `compiler/` or `linter/`. The experimental
level crates live under `next/` and are not listed here. If you used a crate before v1, find its
new name in [Names before v1](#names-before-v1). Before depending on a public Rust API, check its
[Rust crate support tier](../stability.md#rust-crate-support-tiers). To change an implementation,
continue to the [Source Guide](./source-guide.md).

## Foundation

| Crate                   | Role                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `vize_carton`           | Shared allocator, strings, hash collections, flags, profiler, and DOM/tag utilities       |
| `vize_i18n`             | Message catalogs of the tools and the lookup of the user's locale                         |
| `vize_ast`              | Shared Vue template AST, compiler errors, and compiler options                            |
| `vize_parser`           | Vue template tokenizer and parser                                                         |
| `vize_semantic`         | Semantic analysis, scope tracking, binding metadata, reactivity, and virtual TS helpers   |
| `vize_semantic_project` | Opt-in cross-file semantic analysis and project-wide diagnostics                          |
| `vize_incremental`      | Query database that keeps results between edits                                           |

## Compilation

| Crate                 | Role                                                          |
| --------------------- | ------------------------------------------------------------- |
| `vize_atelier_core`   | Shared transform lane and code generation infrastructure      |
| `vize_compiler_vdom`  | VDOM-oriented template compilation                            |
| `vize_compiler_vapor` | Vapor-mode template compilation                               |
| `vize_compiler_ssr`   | Server-side rendering template compilation                    |
| `vize_compiler_sfc`   | `.vue` parsing plus script, template, and style orchestration |
| `vize_compiler_jsx`   | Shared JSX/TSX parsing, lowering, and compiler integration    |

## Developer Tools

| Crate                  | Role                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| `vize_linter`          | Vue SFC linter and diagnostic formatting                           |
| `vize_linter_builtin_rules` | The rules that ship with the linter |
| `vize_linter_rule` | What a lint rule implements and reads |
| `vize_formatter`       | Vue SFC formatter                                                  |
| `vize_typechecker`     | Vue-aware type checking of files and whole projects                |
| `vize_language_server` | Language Server Protocol implementation                            |
| `vize_gallery`         | Musea art parsing, docs, palette generation, autogen, and VRT core |
| `vize_inspector`       | Local inspector payloads, graph/diff metadata, and profile reports |
| `vize_doctor`          | Whole-application health findings                                  |
| `vize_tui`             | Terminal UI primitives used by TUI-oriented experiments            |

### Type Checking

Type checking is split so that a tool can take only the part it needs.

| Crate                             | Role                                                                 |
| --------------------------------- | -------------------------------------------------------------------- |
| `vize_typechecker_config`         | Reads `tsconfig.json` and package routes                             |
| `vize_typechecker_resolver`       | Follows module specifiers through a project                          |
| `vize_typechecker_input`          | Lists the files that a project selects and imports                   |
| `vize_typechecker_generator`      | Generates TypeScript documents from Vue components                   |
| `vize_typechecker_projector`      | Turns one Vue file into the TypeScript that is checked               |
| `vize_corsa`                      | Finds and describes the native TypeScript checker                    |
| `vize_typechecker_client`         | Talks to one running native checker                                  |
| `vize_typechecker_session`        | Keeps a checker running for the language server and the check server |
| `vize_content_mapper_typechecker` | Generates what a TypeScript host reads through a content mapper      |
| `vize_content_mapper_server`      | Serves the content mapper protocol                                   |

## Distribution Layers

| Crate                 | Role                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| `vize`                | The `vize` and `vize-lsp` executables                                                                    |
| `vize_<area>_command` | One command each: `compiler` for `vize build`, `formatter`, `linter`, and `typechecker` for `vize check` |
| `vize_cli_shared`     | Configuration, output, and profiling shared by the commands                                              |
| `vize_ffi`            | Shared NAPI and WASM bindings for JS consumers                                                           |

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

| Package / Command           | Main Rust crate(s)                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `vize build`                | `vize_compiler_cli`, `vize_compiler_sfc`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr` |
| `vize fmt`                  | `vize_formatter_cli`, `vize_formatter`                                                                     |
| `vize lint`                 | `vize_linter_cli`, `vize_linter`                                                                           |
| `vize check`                | `vize_typechecker_cli`, `vize_typechecker`                                                                 |
| `vize inspector`            | `vize`, `vize_inspector`                                                                                       |
| `vize lsp`                  | `vize`, `vize_language_server`                                                                                 |
| `vize-content-mapper`       | `vize_content_mapper_server`, `vize_content_mapper_typechecker`                                                |
| `@vizejs/vite-plugin`       | `vize_ffi`, `vize_compiler_sfc`                                                                                |
| `@vizejs/native`            | `vize_ffi`                                                                                                     |
| `@vizejs/wasm`              | `vize_ffi`                                                                                                     |
| `@vizejs/vite-plugin-musea` | `vize_gallery`, `vize_ffi`                                                                                     |
| `@vizejs/musea-mcp-server`  | `vize_gallery`, `vize_ffi`                                                                                     |
| `oxlint-plugin-vize`        | `vize_linter`, `vize_ffi`                                                                                      |

## Names Before v1

Up to 0.935.0 the crates were published under other names. The old crates stay on crates.io, but new
versions are published only under the new names.

| Before v1            | From v1                  |
| -------------------- | ------------------------ |
| `vize_relief`        | `vize_ast`               |
| `vize_armature`      | `vize_parser`            |
| `vize_croquis`       | `vize_semantic`          |
| `vize_croquis_cf`    | `vize_semantic_project`  |
| `vize_atelier_dom`   | `vize_compiler_vdom`     |
| `vize_atelier_vapor` | `vize_compiler_vapor`    |
| `vize_atelier_ssr`   | `vize_compiler_ssr`      |
| `vize_atelier_sfc`   | `vize_compiler_sfc`      |
| `vize_atelier_jsx`   | `vize_compiler_jsx`      |
| `vize_patina`        | `vize_linter`            |
| `vize_glyph`         | `vize_formatter`         |
| `vize_canon`         | `vize_typechecker`       |
| `vize_maestro`       | `vize_language_server`   |
| `vize_musea`         | `vize_gallery`           |
| `vize_fresco`        | `vize_tui`               |
| `vize_l0`            | `vize_shared_lib`        |
| `vize_l0_derive`     | `vize_shared_lib_derive` |
| `vize_l1`            | `vize_ir_l1`             |
| `vize_l2`            | `vize_ir_l2`             |
| `vize_l3`            | `vize_ir_l3`             |
| `vize_l4`            | `vize_ir_l4`  |
| `vize_l1_to_l2`      | `vize_ir_l1_to_l2`       |
| `vize_l2_to_l3`      | `vize_ir_l2_to_l3`       |
