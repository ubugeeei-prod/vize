---
title: Architecture
---

# Architecture Overview

This page explains how Vize's packages reach the Rust compiler and developer tools.
Use it to identify the part that owns a behavior before debugging an integration or contributing
a fix. For installing Vize in an app, start with [Getting Started](../getting-started.md).

Follow the [relationship map](#project-relationship-map) from your entry point—for example,
`@vizejs/vite-plugin`—to the crate responsible for the output. Then use the
[Source Guide](./source-guide.md) to find files and the [Crate Reference](./crates.md) to identify APIs.

The diagrams describe the existing product pipeline. The experimental level
pipeline lives separately under `next/`; its roadmap and migration gates are recorded in the
[level restructure decision](https://github.com/ubugeeei-prod/vize/blob/main/docs/next/decisions/2026-09-27-level-restructure%2Emd).
Internal architecture continues to change.

## Project Relationship Map

JavaScript integrations call the native bindings; compiler and developer-tool crates reuse
shared parsing and analysis infrastructure. Follow the arrows from the package you are working with.

```mermaid
graph TD
    App["Vue apps<br/>real projects"] --> Vite["@vizejs/vite-plugin"]
    App --> Nuxt["@vizejs/nuxt"]
    App --> Cli["vize CLI"]
    Editor["Editors"] --> Maestro["vize_language_server<br/>LSP"]
    Browser["Playground & docs"] --> Wasm["@vizejs/wasm"]
    MuseaUi["Musea gallery"] --> MuseaPkg["@vizejs/vite-plugin-musea"]
    Oxlint["Oxlint"] --> OxlintPkg["oxlint-plugin-vize"]

    Vite --> Vitrine["vize_ffi<br/>NAPI bridge"]
    Nuxt --> Vitrine
    Wasm --> Vitrine
    MuseaPkg --> Vitrine
    OxlintPkg --> Vitrine
    Cli --> Core["Rust workspace"]
    Vitrine --> Core

    Core --> Armature["vize_parser<br/>parser"]
    Armature --> Relief["vize_ast<br/>AST"]
    Relief --> Croquis["vize_semantic<br/>semantic sketch"]
    Croquis --> Atelier["Atelier compilers"]
    Atelier --> Dom["vize_compiler_vdom"]
    Atelier --> Vapor["vize_compiler_vapor"]
    Atelier --> Ssr["vize_compiler_ssr"]
    Atelier --> Sfc["vize_compiler_sfc"]

    Croquis --> Canon["vize_typechecker<br/>type checking"]
    Croquis --> Patina["vize_linter<br/>linting"]
    Relief --> Glyph["vize_formatter<br/>formatting"]
    Croquis --> Maestro
    Relief --> Musea["vize_gallery<br/>gallery core"]

    Oxc["OXC"] --> Croquis
    Corsa["corsa-bind"] --> Canon
    Corsa --> Maestro
    Lightning["Lightning CSS"] --> Sfc
```

This relationship map is about ownership and reuse, not every call edge. The important invariant is
that parser, AST, and semantic analysis stay shared, while the compiler backends and developer tools
remain replaceable workshops around that shared language model.

## Lanes

```mermaid
graph LR
    A[Source .vue] --> B[Armature<br/>Parser]
    B --> C[Relief<br/>AST]
    C --> D[Croquis<br/>Semantic Analysis]
    D --> E{Atelier}
    E --> F[VDOM Compiler]
    E --> G[Vapor Compiler]
    E --> H[SSR Compiler]
    F --> I[Output JS]
    G --> I
    H --> I
```

### Stage Details

1. **Source** — A `.vue` file containing `<template>`, `<script>`, and `<style>` blocks
2. **Armature** (Parser) — Tokenizes the raw source into a stream of tokens, then parses them into a structured AST. The tokenizer handles Vue-specific syntax: directives (`v-if`, `v-for`, `v-bind`), expression interpolation (`{{ }}`), and SFC block boundaries.
3. **Relief** (AST) — The intermediate representation. All downstream stages operate on this shared AST, eliminating redundant parsing.
4. **Croquis** (Semantic Analysis) — Resolves template expressions, tracks variable scopes, detects binding types (setup, data, props, inject), and validates expression correctness. Uses OXC for JavaScript/TypeScript AST parsing.
5. **Atelier** (Compilation) — Transforms the analyzed AST into JavaScript output. Three backends serve different targets:
   - **VDOM** (`vize_compiler_vdom`) — `createVNode`/`h` calls with patch flag optimization and static hoisting
   - **Vapor** (`vize_compiler_vapor`) — Fine-grained reactive code with direct DOM manipulation (no VDOM)
   - **SSR** (`vize_compiler_ssr`) — String concatenation with hydration markers
6. **Output** — Generated JavaScript code with source maps

## Tool Lanes

Beyond compilation, Vize provides additional tools that reuse the same parsing and analysis infrastructure:

```mermaid
graph TD
    A[Source .vue] --> B[Armature<br/>Parser]
    B --> C[Relief<br/>AST]
    C --> D[Croquis<br/>Analysis]
    D --> E[Atelier<br/>Compiler]
    C --> F[Patina<br/>Linter]
    C --> G[Glyph<br/>Formatter]
    D --> H[Canon<br/>Type Checker]
    C --> I[Musea<br/>Art & Docs Core]
    D --> J[Maestro<br/>LSP]
```

Sharing parsing and AST infrastructure reduces duplicated language handling. Compatibility still
needs fixture and integration tests for each compiler and tool surface.

For type checking, `vize_typechecker` adds one more step: it generates virtual TypeScript from Vue SFCs and asks Corsa project sessions from [`corsa-bind`](https://github.com/ubugeeei/corsa-bind) for native diagnostics, then maps those results back onto the original files.

The implementation workflow is documented in
[Language Engineering Practices](./language-engineering-practices.md), which maps parser,
compiler, analyzer, type-checker, formatter, LSP, and release changes to the fixture, snapshot,
parity, benchmark, and readiness evidence expected for review.

## Crate Responsibilities

| Layer         | Crate                  | Role                                                   |
| ------------- | ---------------------- | ------------------------------------------------------ |
| Foundation    | `vize_carton`          | Shared utilities, arena allocator, string interning    |
| AST           | `vize_ast`             | AST node definitions, error types, compiler options    |
| Parsing       | `vize_parser`          | Tokenizer + recursive descent parser                   |
| Analysis      | `vize_semantic`        | Semantic analysis, scope tracking, binding detection   |
| Compilation   | `vize_atelier_core`    | Shared transform lane, codegen utilities, source maps  |
| Compilation   | `vize_compiler_vdom`   | VDOM code generation                                   |
| Compilation   | `vize_compiler_vapor`  | Vapor mode code generation                             |
| Compilation   | `vize_compiler_sfc`    | SFC orchestration (script + template + style + HMR)    |
| Compilation   | `vize_compiler_ssr`    | Server-side rendering compilation                      |
| Bindings      | `vize_ffi`             | Node.js (NAPI) + WASM bindings                         |
| CLI           | `vize`                 | Command-line interface (clap + rayon)                  |
| Type Checking | `vize_typechecker`     | Native TypeScript and Vue diagnostics via `corsa-bind` |
| Linting       | `vize_linter`          | Vue.js linter with i18n (en/ja/zh)                     |
| Formatting    | `vize_formatter`       | Vue.js formatter (template + script + style)           |
| LSP           | `vize_language_server` | Language Server Protocol (tower-lsp)                   |
| Musea         | `vize_gallery`         | Art parsing, docs, palette, autogen, and VRT core      |
| TUI           | `vize_tui`             | Terminal UI framework (crossterm + taffy)              |

The gallery UI and dev-server integration for Musea live in the JavaScript package
`@vizejs/vite-plugin-musea`; the Rust crate focuses on the parsing and generation core.

## Naming Convention

The existing product crates are named after **art and sculpture terminology**, reflecting how each component shapes and transforms Vue code. This naming system is more than aesthetic — it encodes the role and relationships between crates. See [Philosophy](../philosophy.md) for the full rationale.

| Name         | Origin       | Art Analogy                                              | Technical Role                                                                 |
| ------------ | ------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Carton**   | /kɑːˈtɒn/    | Artist's portfolio case — stores and organizes tools     | Shared utilities — the foundational toolbox that every crate depends on        |
| **Relief**   | /rɪˈliːf/    | Sculptural technique that projects from a flat surface   | The AST — a structured surface that gives shape to raw source code             |
| **Armature** | /ˈɑːrmətʃər/ | Internal skeleton supporting a sculpture                 | The parser — the structural framework that supports the AST                    |
| **Croquis**  | /kʁɔ.ki/     | Quick gestural sketch capturing the essence of a subject | Semantic analysis — a quick sketch that captures the meaning of code           |
| **Atelier**  | /ˌætəlˈjeɪ/  | Artist's workshop where creation happens                 | Compiler workspaces — where code is transformed into its final form            |
| **Vitrine**  | /vɪˈtriːn/   | Glass display case in a museum                           | Bindings — a transparent layer that exposes the compiler to external consumers |
| **Canon**    | /ˈkænən/     | Standard of ideal proportions in classical sculpture     | Type checker — ensures code conforms to the standard of correctness            |
| **Patina**   | /ˈpætɪnə/    | Aged surface finish that indicates quality and care      | Linter — polishes code by identifying problems that affect quality             |
| **Glyph**    | /ɡlɪf/       | Carved symbol or letterform with precise proportions     | Formatter — shapes code into consistent, readable letterforms                  |
| **Maestro**  | /ˈmaɪstroʊ/  | Master conductor who orchestrates an ensemble            | LSP — orchestrates all language features into a unified editor experience      |
| **Musea**    | /mjuːˈziːə/  | Plural of museum — a space for exhibiting art            | Component gallery — a space for exhibiting and exploring components            |
| **Fresco**   | /ˈfrɛskoʊ/   | Painting technique applied to wet plaster walls          | TUI framework — painting interfaces onto the terminal surface                  |

### Why Art Terminology?

The analogy between software compilation and artistic creation is surprisingly deep:

- A **parser** (Armature) provides the internal skeleton — the structure that everything else builds upon, just as a sculptor's armature supports the clay
- **Semantic analysis** (Croquis) is like a quick sketch — it captures the essential meaning without committing to a final form
- The **compiler** (Atelier) is a workshop where raw material is transformed into a finished work
- The **AST** (Relief) is a projection — it gives three-dimensional structure to what was originally flat text
- **Bindings** (Vitrine) are a glass display case — they let you see and interact with the work inside without directly touching it
- The **linter** (Patina) examines the surface finish — finding imperfections that affect the overall quality
- The **formatter** (Glyph) ensures consistent proportions — like a typographer carving letterforms with precise spacing

This naming convention makes the crate hierarchy intuitive: when you see `vize_compiler_vdom`, you immediately understand it is a _workshop_ that produces _VDOM output_.

## External Dependencies

Vize integrates with the broader Rust ecosystem for specialized tasks:

| Dependency                                               | Purpose                                            | Used By                                                   |
| -------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------- |
| [OXC](https://oxc.rs/)                                   | JavaScript/TypeScript AST parsing                  | `vize_semantic`, `vize_atelier_core`                      |
| [Rayon](https://docs.rs/rayon)                           | Data-parallel multi-threading                      | `vize`, `vize_ffi`                                        |
| [bumpalo](https://docs.rs/bumpalo)                       | Arena allocation for AST nodes                     | `vize_carton`                                             |
| [LightningCSS](https://lightningcss.dev/)                | CSS parsing and transformation                     | `vize_compiler_sfc`                                       |
| [`corsa-bind`](https://github.com/ubugeeei/corsa-bind)   | Native TypeScript project sessions and diagnostics | `vize_typechecker`, `vize_language_server`, `vize_linter` |
| [tower-lsp](https://docs.rs/tower-lsp)                   | LSP server framework                               | `vize_language_server`                                    |
| [clap](https://docs.rs/clap)                             | CLI argument parsing                               | `vize`                                                    |
| [wasm-bindgen](https://rustwasm.github.io/wasm-bindgen/) | WASM-JavaScript interop                            | `vize_ffi`                                                |
| [napi-rs](https://napi.rs/)                              | Node.js native addon bindings                      | `vize_ffi`                                                |
