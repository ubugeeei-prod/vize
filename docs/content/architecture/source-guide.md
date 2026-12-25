---
title: Source Guide
---

# Source Guide

Use this guide to locate the implementation and tests for a Vize change.
Start with the [Architecture Overview](./overview.md) if you need to understand the package and
crate relationships, then choose a row in the [crate entry points](#crate-entry-points) or
[JavaScript package entry points](#javascript-package-entry-points).

For example, a wrong template diagnostic starts in `vize_semantic` or `vize_linter`; a missing
editor response starts in `vize_language_server`. After finding the owner, follow the
[change workflow](#change-workflow) to add a focused reproduction and choose validation.

## Repository Shape

Vize keeps most product behavior in the Rust workspace, with JavaScript packages acting as
distribution and integration layers.

| Path                     | What lives there                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `compiler/`              | Parser, semantic analysis, SFC, VDOM, Vapor, SSR and JSX compilers; `next/` holds the experimental level crates |
| `typechecker/`           | Type checker, Volar plugin and TypeScript plugin                                                                |
| `linter/`                | Linter, its plugin SDK, and the ESLint, Oxlint and Nuxt packages                                                |
| `formatter/`             | Formatter and the Prettier package                                                                              |
| `language_server/`       | Language server and the editor extensions                                                                       |
| `gallery/`               | Musea component gallery and its packages                                                                        |
| `inspector/`             | Inspector, doctor and devtools                                                                                  |
| `tui/`                   | Fresco terminal UI                                                                                              |
| `ui/`                    | Vue UI and Compose libraries                                                                                    |
| `builders/`              | Vite, Nuxt, Rspack, unplugin and other build tool plugins                                                       |
| `cli/`                   | The `vize` command and its npm package                                                                          |
| `ffi/`                   | Native and WebAssembly bindings                                                                                 |
| `shared/`                | Storage, strings, incremental engine and i18n used by the other folders                                         |
| `docs/`                  | User documentation, architecture notes, release notes, and the docs site theme                                  |
| `tests/`                 | Cross-package fixtures, real-world projects, tooling tests, and snapshot governance                             |
| `.x/benchmarks/scripts/` | Performance comparison scripts and PR benchmark budget enforcement                                              |
| `.x/`                    | Repository automation that is not part of the shipped product                                                   |

When a change crosses directories, the owner is usually the layer that creates the user-visible
behavior. For example, a compiler output change belongs in `compiler/`, even when the repro comes from
an npm package test.

## Language Pipeline

Most source changes follow the same data flow:

```mermaid
graph LR
    Source[".vue source"] --> Armature["vize_parser<br/>tokenize and parse"]
    Armature --> Relief["vize_ast<br/>AST and options"]
    Relief --> Croquis["vize_semantic<br/>semantic analysis"]
    Croquis --> Atelier["atelier crates<br/>compile output"]
    Croquis --> Tools["linter / type checker / language server<br/>tool features"]
    Atelier --> Vitrine["vize_ffi<br/>NAPI and WASM"]
    Vitrine --> Packages["npm packages"]
```

The shared rule is simple: parse once, keep the syntax model common, then let each product surface
add only the behavior it owns.

## Crate Entry Points

| Change area                    | Start here                                | Then check                                                         |
| ------------------------------ | ----------------------------------------- | ------------------------------------------------------------------ |
| Template parsing               | `compiler/template/parser/src/lib.rs`              | parser fixtures and expected AST snapshots                         |
| AST shape and compiler options | `compiler/template/ast/src/lib.rs`                 | downstream compiler, lint, and formatter callers                   |
| Template semantics             | `semantic/core/src/lib.rs`            | scope, binding, reactivity, and virtual TypeScript helpers         |
| Shared compiler behavior       | `compiler/legacy/atelier_core/src/lib.rs` | backend-specific atelier crates                                    |
| Client template output         | `compiler/template/vdom/src/lib.rs`                | generated code snapshots and runtime fixture tests                 |
| Vapor output                   | `compiler/template/vapor/src/lib.rs`               | Vapor-specific rules and real-world fixture output                 |
| SSR output                     | `compiler/template/ssr/src/lib.rs`                 | SSR snapshots, escaping, and hydration behavior                    |
| SFC orchestration              | `compiler/sfc/src/lib.rs`                 | script, template, style, HMR, and source-map paths                 |
| Lint rules                     | `linter/core/src/lib.rs`                | rule snapshots and localized diagnostics                           |
| Type checking                  | `typechecker/core/src/lib.rs`      | generated virtual TS and `corsa-bind` diagnostics                  |
| LSP behavior                   | `language_tools/server/src/lib.rs`        | server handlers, virtual documents, and editor smoke tests         |
| Formatting                     | `formatter/core/src/lib.rs`          | golden formatting snapshots                                        |
| Native and WASM bindings       | `ffi/core/src/lib.rs`                      | npm package wrappers and generated type declarations               |
| CLI behavior                   | `cli/vize/src/main.rs`                    | command modules, snapshots, and build/check/lint integration tests |

Prefer following the public crate entry point first. Many crates have compact `lib.rs` modules that
re-export the internal modules a contributor is expected to touch.

## JavaScript Package Entry Points

| Package                     | Source entry                                                         | Rust boundary                                 |
| --------------------------- | -------------------------------------------------------------------- | --------------------------------------------- |
| `@vizejs/vite-plugin`       | `builders/vite/src/index.ts`                                         | `@vizejs/native` through `vize_ffi`           |
| `@vizejs/nuxt`              | `builders/nuxt/src/index.ts`                                         | Vite plugin options and component integration |
| `@vizejs/wasm`              | generated package around `vize_ffi` WASM exports                     | `ffi/core/src/wasm`                            |
| `@vizejs/vite-plugin-musea` | `gallery/adapters/vite-plugin/src/index.ts` and related package code | `vize_gallery` APIs exposed through bindings  |
| `oxlint-plugin-vize`        | `linter/adapters/oxlint/src/index.ts`                                | `vize_linter` diagnostics through bindings    |

Use package tests for integration wiring, but keep language semantics in Rust tests. The package
layer should mostly prove that options, virtual modules, HMR, and native calls are connected.

## Change Workflow

1. Find the owning crate or package from the tables above.
2. Add the smallest fixture or snapshot that proves the behavior.
3. Run the narrow command for that owner.
4. Broaden to package, real-world, browser, benchmark, or GitHub Actions checks when the change
   crosses a public surface.

For language-facing work, follow the evidence matrix in
[Language Engineering Practices](./language-engineering-practices.md). For crate responsibilities
and package mapping, use the [Crate Reference](./crates.md).

## Source Length

Aim to keep handwritten source files at 500 lines or less. The repository still has historical
exceptions, so the first guard is incremental: a pull request should not add a new over-limit file,
push an under-limit file past the limit, or grow an existing over-limit file.

Run the inventory locally with:

```sh
vp run --workspace-root source:lengths
```

The `test:scripts` GitHub Actions job runs the same Rust Script tool in check mode against the pull
request base commit. Generated files, snapshots, fixtures, lockfiles, vendor output, coverage output,
and build directories are excluded from the source inventory. When an existing exception needs work,
keep related behavior together so it remains easy to follow. If splitting is necessary, use clear
responsibility boundaries and avoid separating closely related code just to create smaller files.

## Tooling Scripts

Repository automation should use TypeScript (`.ts`). Put commands under `.x/commands/`
and shared support code under `.x/support/`, grouped by use case.

Existing Rust Script (`.rs`) and Node (`.mjs`) scripts remain in the repository; the migration
is not complete. Write new automation in TypeScript. When migrating an existing script,
preserve its public task name, arguments, output, and caller compatibility.

Root tasks centralize command invocation in `.x/config/vite-plus/task-commands.ts`.
Existing Rust Script commands still use the `rustTool` helper; retain those invocations until
the corresponding scripts are migrated. Consumers should use stable task names rather than
inline commands.

Use TypeScript for small tasks such as argument parsing, JSON or text transforms, inventories,
and pass/fail checks. Scripts using npm libraries, GitHub Action SDKs, or Node-only APIs can
use the same language. Check callers when migrating a script imported by other JavaScript
or a `node --test` suite.

Before migrating a large or exploratory script, make its existing output and behavior
verifiable. Do not change behavior merely to change languages, or replace CI automation
without validating it.

## Reading Generated Output

Compiler and tool changes are reviewed through generated artifacts. Treat these outputs as the
contract:

- Template compiler snapshots show emitted JavaScript and optimization shape.
- Lint snapshots show diagnostic ranges, messages, and rule metadata.
- Type-check snapshots show virtual TypeScript and mapped diagnostics.
- Formatter snapshots show the exact output users will see.
- Real-world fixture snapshots show whether broad applications still build and run.

If output changes only because of paths, timings, ordering, hashes, or host-specific data, normalize
the source before updating snapshots.

## When In Doubt

Small source changes should leave a clear trail: owning crate, fixture, snapshot, verification
command, and any broader CI lane that matters. If a change feels like it belongs to multiple crates,
start at the earliest shared representation and keep later layers as thin adapters.
