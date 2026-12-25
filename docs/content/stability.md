---
title: Stability
description: Vize v1 alpha support tiers, compatibility promises, and experimental surfaces.
---

# Stability

Vize is moving toward a v1 alpha. The alpha contract is intentionally narrower than a stable v1
contract: it names the surfaces that should be usable by early adopters, while keeping room to
change internals and experimental integrations quickly. The full project is not yet a completely
production-ready toolchain; release decisions should use the
[production-readiness checklist](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/production-readiness%2Emd).
Deprecation windows, SemVer rules, and release-line support are spelled out in the
[support policy](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/support-policy%2Emd).

## Versioning Contract

Before v1 stable, any prerelease can include breaking changes. Vize still treats breaking changes as
release-note material, especially when they affect package entrypoints, CLI flags, config fields,
diagnostic codes, or generated output.

The v1 alpha line uses these rules:

| Surface                              | Alpha expectation                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| Published package names              | Should remain available or ship with migration notes                               |
| Documented CLI commands and flags    | Should avoid silent behavior changes                                               |
| Documented config fields             | Should keep names and value shapes stable unless release notes call out a change   |
| Diagnostic codes listed in docs      | Should remain recognizable so suppressions and fix reports stay useful             |
| Published Rust crate APIs            | Follow the per-crate tier and deprecation contract below                           |
| Unexported Rust crate internals      | May change without migration support before v1 stable                              |
| Generated code and virtual TS output | May change when needed for correctness, compatibility, performance, or diagnostics |

## Runtime Support

The default Node.js floor for public npm runtime packages is Node 22, including
`oxlint-plugin-vize`. The Oxlint plugin declares `^22 || >= 24` so Node 22 and Node 24 or newer are
allowed while Node 23 stays outside the tested compatibility matrix.

Native packages ship for macOS, Linux, and Windows on x64 and arm64:

| Platform                         | How it is verified                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| darwin-arm64, darwin-x64         | Fresh install on hosted runners, Node 22 and 24                                                                             |
| linux-x64-gnu, linux-arm64-gnu   | Fresh install on hosted runners, Node 22 and 24                                                                             |
| win32-x64-msvc, win32-arm64-msvc | Fresh install on hosted runners, Node 22 and 24                                                                             |
| linux-x64-musl                   | Packed fresh install, `vize init`, and clean/broken/repaired checks run in Alpine/Node 24 in weekly and manual Native Smoke |
| linux-arm64-musl                 | Built every release; install checked manually on Alpine ([#493](https://github.com/ubugeeei-prod/vize/issues/493))          |

Before any npm release, the packed tarballs are installed and must pass `vize --version`,
`vize check`, loading `@vizejs/native` through both `require` and `import`, and a `vite build` with
`@vizejs/vite-plugin`. The full fresh-install matrix also runs weekly.

### Linux glibc floor

Every Linux GNU artifact (the `@vizejs/native-linux-{x64,arm64}-gnu` bindings and the
`vize-{x86_64,aarch64}-unknown-linux-gnu` CLI archives the editor extensions download) needs
**glibc 2.17 or newer**. Release builds link against that floor with `cargo zigbuild`, and the
release fails if any built ELF file needs a newer glibc symbol version
(`.x/ci/commands/github/verify-glibc-symbols.ts`). Before tagging, the release candidate runs in
containers:

| Container         | glibc | What runs                                                                        |
| ----------------- | ----- | -------------------------------------------------------------------------------- |
| Amazon Linux 2023 | 2.34  | Packed install, `vize --version`, `check`, `lint`, `init`, `vite build`; the CLI |
| AlmaLinux 8       | 2.28  | Packed install, `vize --version`, `check`, `lint`, `init`, `vite build`; the CLI |
| CentOS 7          | 2.17  | The x64 binding loads and compiles an SFC; the CLI                               |

Official Node.js 22+ builds already require glibc 2.28, so wherever Node.js runs, the binding
loads: Debian 10+, Ubuntu 20.04+, RHEL/AlmaLinux/Rocky 8+, and Amazon Linux 2023.

**Vercel.** The build image and the Node.js function runtimes run on Amazon Linux 2023
(glibc 2.34), which is supported. Releases up to 0.777.0 needed glibc 2.35 and failed there with
``version `GLIBC_2.35' not found``; upgrade `vize` and `@vizejs/*` together. Use Node.js 22 or
newer (Project Settings → Node.js Version): package managers skip the native platform package on
older Node.js versions.

**musl.** Alpine and other musl systems use `@vizejs/native-linux-{x64,arm64}-musl`. A musl
binding cannot load in a glibc process, so it is not a fallback on glibc systems.

If the binding still fails to load, the error names the library and symbol version the binding
asked for, the glibc version the system has, and the floor above.

The minimum supported Rust version (MSRV) for the workspace is declared in `Cargo.toml` under
`[workspace.package].rust-version`. The development toolchain pinned by `rust-toolchain.toml`
may be the same version or newer. Before v1 stable the MSRV may move forward in any prerelease;
the move is called out in release notes when it changes. Downstream packagers should read
`rust-version` from a crate's `Cargo.toml` rather than infer it from the toolchain file.

## Release Channels

Every published package, crate, extension and release asset belongs to exactly one release
channel, one product and one owner. The channel names the product line an artifact ships with;
the support tiers below name how mature its current API is. All channels still release together
under one version number, so a shared version does not mean two channels share a maturity. Most npm
packages also record their channel in `metadata.vize.channel`. The table is generated from
`.x/support/release/product-channels.ts`.

This table also registers artifacts awaiting their first publication. An npm or JSR entry identifies its distribution channel; it does not mean the package is already available from that registry.

<!-- product-channels:start -->

| Channel           | Product                                      | Owner                              | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------- | -------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1 alpha          | Compiler (VDOM and Vapor)                    | `compiler/vize_atelier`            | npm: `vize`, `@vizejs/native`, `@vizejs/native-darwin-arm64`, `@vizejs/native-darwin-x64`, `@vizejs/native-linux-arm64-gnu`, `@vizejs/native-linux-arm64-musl`, `@vizejs/native-linux-x64-gnu`, `@vizejs/native-linux-x64-musl`, `@vizejs/native-win32-arm64-msvc`, `@vizejs/native-win32-x64-msvc`, `@vizejs/wasm`, `@vizejs/compile`, `@vizejs/locale-ja`, `@vizejs/locale-zh`; crates.io: `vize_carton`, `vize_ast`, `vize_parser`, `vize_semantic`, `vize_atelier_core`, `vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr`, `vize_compiler_sfc`; JSR: `@vizejs/vize`; GitHub Releases: `vize-<target>.tar.gz`, `vize-<target>.zip` |
| v1 alpha          | Vite integration                             | `integrations/@vizejs/vite-plugin` | npm: `@vizejs/vite-plugin`, `@vizejs/unplugin`; JSR: `@vizejs/vite-plugin`, `@vizejs/unplugin`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| v1 alpha          | Nuxt integration                             | `integrations/@vizejs/nuxt`        | npm: `@vizejs/nuxt`, `@vizejs/nuxt-lint-config`; JSR: `@vizejs/nuxt`, `@vizejs/nuxt-lint-config`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| v1 alpha          | Native linter                                | `linter/vize_linter`               | npm: `oxlint-plugin-vize`, `@vizejs/lint`; crates.io: `vize_linter`; JSR: `@vizejs/oxlint-plugin-vize`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| v1 alpha          | Typechecker and Content Mapper               | `typechecker/vize_typechecker`     | npm: `@vizejs/typecheck`, `@vizejs/content-mapper`; crates.io: `vize_content_mapper_typechecker`, `vize_corsa`, `vize_typechecker`, `vize_typechecker_client`, `vize_typechecker_config`, `vize_typechecker_generator`, `vize_typechecker_projector`, `vize_typechecker_resolver`, `vize_typechecker_session`                                                                                                                                                                                                                                                                                                                                         |
| v1 alpha          | LSP and editor extensions                    | `lsp/vize_language_server`         | npm: `@vizejs/lsp`, `@vizejs/typescript-vue-plugin`; crates.io: `vize_language_server`, `vize_incremental`; VS Code Marketplace: `vize`; Open VSX: `vize`; GitHub Releases: `vize.vsix`, `vize-<platform>.vsix`, `zed-vize-extension.tar.gz`, `nvim-vize-extension.tar.gz`, `vim-vize-extension.tar.gz`, `helix-vize-extension.tar.gz`, `emacs-vize-extension.tar.gz`                                                                                                                                                                                                                                                                                 |
| v1 alpha          | Plugin SDK                                   | `plugins/@vizejs/plugin-sdk`       | npm: `@vizejs/plugin-sdk`; JSR: `@vizejs/plugin-sdk`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| v1 alpha          | Glyph formatter                              | `formatter/vize_formatter`         | npm: `@vizejs/fmt`; crates.io: `vize_formatter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| v1 alpha          | Musea                                        | `musea/vize_gallery`               | npm: `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/musea-nuxt`; crates.io: `vize_gallery`; JSR: `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/musea-nuxt`; VS Code Marketplace: `vize-art`                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Early development | Application foundations                      | `library/runtime`                  | npm: `@vizejs/lib-button`, `@vizejs/lib-dialog`, `@vizejs/lib-events`, `@vizejs/lib-fetch`, `@vizejs/lib-query`, `@vizejs/lib-state`, `@vizejs/lib-validation`, `@vizejs/composable`, `@vizejs/data`, `@vizejs/router`, `@vizejs/state`, `@vizejs/devtools`; JSR: `@vizejs/composable`, `@vizejs/data`, `@vizejs/router`                                                                                                                                                                                                                                                                                                                              |
| Early development | Doctor and project analysis                  | `doctor/vize_doctor`               | npm: `@vizejs/doctor`, `@vizejs/curator`; crates.io: `vize_doctor`, `vize_semantic_project`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| v2 preview        | UI                                           | `ui/@vizejs/ui`                    | npm: `@vizejs/ui`; JSR: `@vizejs/ui`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| v2 preview        | Fresco                                       | `fresco/vize_tui`                  | npm: `@vizejs/fresco`, `@vizejs/fresco-native`, `@vizejs/create-fresco`, `@vizejs/tui`; crates.io: `vize_tui`; JSR: `@vizejs/fresco`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| v2 preview        | JSX and TSRX dialects                        | `compiler/vize_compiler_jsx`       | npm: `@vizejs/compile-jsx`, `@vizejs/compile-tsrx`; crates.io: `vize_compiler_jsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| v2 preview        | Builder, ESLint, Prettier and Volar adapters | `integrations/adapters`            | npm: `@vizejs/babel-plugin`, `@vizejs/rspack-plugin`, `@vizejs/turbopack-plugin`, `@vizejs/parcel-transformer`, `@vizejs/parcel-transformer-native`, `eslint-plugin-vize`, `prettier-plugin-vize`, `@vizejs/volar-plugin`; JSR: `@vizejs/babel-plugin`, `@vizejs/rspack-plugin`                                                                                                                                                                                                                                                                                                                                                                       |
| v2 preview        | Davinci levels                               | `davinci/levels`                   | crates.io: `vize_shared_lib`, `vize_shared_lib_derive`, `vize_ir_l1`, `vize_ir_l1_to_l2`, `vize_ir_l2`, `vize_ir_l2_to_l3`, `vize_ir_l3`, `vize_compiler_emitter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

<!-- product-channels:end -->

## Package Support Tiers

| Tier                          | Packages                                                                                                                                                                                           | Contract                                                                                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Alpha-supported               | `vize`, `@vizejs/native`, `@vizejs/vite-plugin`, `@vizejs/plugin-sdk`                                                                                                                              | Intended for early production trials with release-note-backed breaking changes.                                                                                                   |
| Alpha-supported               | `@vizejs/locale-ja`, `@vizejs/locale-zh`                                                                                                                                                           | Opt-in Japanese and Chinese message catalogs for `vize`, `@vizejs/native` and `@vizejs/wasm`; only English is built in. Message keys and texts follow the release they ship with. |
| Compatibility preview         | `@vizejs/unplugin`, `@vizejs/rspack-plugin`, `@vizejs/nuxt`, `@vizejs/nuxt-lint-config`, `@vizejs/musea-nuxt`                                                                                      | Expected to work for common host setups, but host-framework compatibility can move quickly.                                                                                       |
| Experimental                  | `oxlint-plugin-vize`, `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/wasm`                                                                                                      | Public packages, but APIs, commands, output, and workflow shape may change during alpha.                                                                                          |
| Experimental                  | `@vizejs/composable`, `@vizejs/ui`                                                                                                                                                                 | Public libraries, but API families and generated reference data may change during alpha.                                                                                          |
| Experimental (workspace only) | `@vizejs/lib-button`, `@vizejs/lib-dialog`, `@vizejs/lib-events`, `@vizejs/lib-fetch`, `@vizejs/lib-query`, `@vizejs/lib-state`, `@vizejs/lib-validation`                                          | Feature-sized Vue source archives; not yet published. Copy the source into the application to own and maintain it.                                                                |
| Experimental                  | `@vizejs/lint`, `@vizejs/fmt`, `@vizejs/typecheck`, `@vizejs/content-mapper`, `@vizejs/compile`, `@vizejs/compile-jsx`, `@vizejs/compile-tsrx`, `@vizejs/doctor`, `@vizejs/curator`, `@vizejs/lsp` | Focused entry points into the `vize` release; commands match `vize`, but package layout and dependencies may change during alpha.                                                 |
| Experimental                  | `@vizejs/create-fresco`                                                                                                                                                                            | npm project generator; templates, commands, and generated project shape may change during alpha.                                                                                  |
| Compatibility preview         | `@vizejs/babel-plugin`                                                                                                                                                                             | Vue JSX transforms for supported Babel 7/8 hosts; host compatibility may change during alpha.                                                                                     |
| Experimental                  | `@vizejs/parcel-transformer-native`                                                                                                                                                                | Native Parcel 3 SFC transforms; host ABI and package layout may change during alpha.                                                                                              |
| Experimental (workspace only) | `@vizejs/data`, `@vizejs/devtools`, `@vizejs/router`, `@vizejs/state`                                                                                                                              | Implemented in this repository but not yet published to npm. These packages cannot be installed from the registry.                                                                |
| Experimental (workspace only) | `@vizejs/typescript-vue-plugin`                                                                                                                                                                    | TypeScript server plugin staged into the VS Code extension; not yet published to npm.                                                                                             |
| Experimental (workspace only) | `@vizejs/volar-plugin`                                                                                                                                                                             | Volar language and TypeScript services using Vize native Vue projections; not yet published to npm.                                                                               |
| Experimental (workspace only) | `@vizejs/turbopack-plugin`                                                                                                                                                                         | Turbopack SFC integration for supported host setups; not yet published to npm.                                                                                                    |
| Experimental (workspace only) | `@vizejs/parcel-transformer`                                                                                                                                                                       | Parcel SFC integration for supported host setups; not yet published to npm.                                                                                                       |
| Experimental (workspace only) | `eslint-plugin-vize`                                                                                                                                                                               | Opt-in ESLint rules through Vize Patina; not yet published to npm.                                                                                                                |
| Experimental (workspace only) | `prettier-plugin-vize`                                                                                                                                                                             | Opt-in Prettier formatting through Vize Glyph; not yet published to npm.                                                                                                          |
| Incubating                    | `@vizejs/fresco`, `@vizejs/tui`, `@vizejs/fresco-native`, editor extension packages                                                                                                                | Useful for development and feedback, but not yet part of the v1 alpha production-ready target.                                                                                    |

## Rust Crate Support Tiers

This section is for Rust developers who depend on Vize crates from crates.io; Vue app developers
can skip it. This table is the canonical compatibility contract for crates.io consumers. It covers every crate
whose Cargo metadata permits publishing, including crates temporarily deferred by the release
publisher while their first crates.io release is prepared. Private modules and implementation
details are not compatibility surfaces.

<!-- rust-crate-support:start -->

| Crate                             | Tier                  | Intended audience                                             | Public entrypoint                                                        | Removal / deprecation                  |
| --------------------------------- | --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------- |
| `vize_carton`                     | Alpha-supported       | Vize compiler and library authors                             | `vize_carton::{Allocator, Box, FxHashMap}`                               | One minor with `#[deprecated]`         |
| `vize_ast`                        | Alpha-supported       | AST and compiler integration authors                          | `vize_ast::{RootNode, CompilerOptions}`                                  | One minor with `#[deprecated]`         |
| `vize_parser`                     | Alpha-supported       | Tools that parse Vue templates                                | `vize_parser::{parse, Parser, Tokenizer}`                                | One minor with `#[deprecated]`         |
| `vize_semantic`                   | Compatibility preview | Semantic and type-aware tooling authors                       | `vize_semantic::{Croquis, Drawer}`                                       | One minor with `#[deprecated]`         |
| `vize_semantic_project`  | Experimental          | Opt-in whole-project analysis experiments                     | `vize_semantic_project::CrossFileAnalyzer`                      | No minimum; note breaks when practical |
| `vize_shared_lib_derive`          | Experimental          | Davinci dump-format authors                                   | `vize_shared_lib_derive::Dump`                                           | No minimum; note breaks when practical |
| `vize_doctor`                     | Experimental          | Application health analyzer authors                           | `vize_doctor::{DoctorFinding, FindingEvidence}`                          | No minimum; note breaks when practical |
| `vize_ir_l3`                      | Experimental          | Davinci backend-scheduling authors                            | `vize_ir_l3::{dump::Page, op, verify}`                                   | No minimum; note breaks when practical |
| `vize_compiler_emitter`           | Experimental          | Opt-in native emission backend authors                        | `vize_compiler_emitter::{targets::dom::emit_file, module::assemble}`     | No minimum; note breaks when practical |
| `vize_atelier_core`               | Alpha-supported       | Custom Vue compiler backend authors                           | `vize_atelier_core::{transform, generate}`                               | One minor with `#[deprecated]`         |
| `vize_compiler_vdom`              | Alpha-supported       | VDOM compiler and bundler integrations                        | `vize_compiler_vdom::compile_template`                                   | One minor with `#[deprecated]`         |
| `vize_compiler_vapor`             | Experimental          | Opt-in Vapor compiler integrations                            | `vize_compiler_vapor::compile_vapor`                                     | No minimum; note breaks when practical |
| `vize_compiler_ssr`               | Compatibility preview | SSR and framework integration authors                         | `vize_compiler_ssr::compile_ssr`                                         | One minor with `#[deprecated]`         |
| `vize_compiler_sfc`               | Alpha-supported       | SFC tooling and bundler authors                               | `vize_compiler_sfc::{parse_sfc, compile_sfc}`                            | One minor with `#[deprecated]`         |
| `vize_compiler_jsx`               | Compatibility preview | JSX/TSX compiler and tooling authors                          | `vize_compiler_jsx::{compile_jsx, lower_source}`                         | One minor with `#[deprecated]`         |
| `vize_gallery`                    | Experimental          | Musea gallery and documentation tools                         | `vize_gallery::{parse_art, transform_to_csf}`                            | No minimum; note breaks when practical |
| `vize_tui`                        | Incubating            | TUI experiments                                               | `vize_tui::{RenderTree, LayoutEngine}`                                   | No minimum                             |
| `vize_typechecker`                | Compatibility preview | Type-checker and editor integrations                          | `vize_typechecker::{type_check_sfc, TypeChecker}`                        | One minor with `#[deprecated]`         |
| `vize_typechecker_generator`      | Compatibility preview | Tools that read the generated TypeScript                      | `vize_typechecker_generator::virtual_ts::generate_virtual_ts`            | One minor with `#[deprecated]`         |
| `vize_typechecker_projector`      | Compatibility preview | Tools that check one Vue file inside a project                | `vize_typechecker_projector::vue_codegen::generate_vue_virtual_ts`       | One minor with `#[deprecated]`         |
| `vize_typechecker_resolver`       | Compatibility preview | Tools that follow a project's module specifiers               | `vize_typechecker_resolver::{reachability, resolution}`                  | One minor with `#[deprecated]`         |
| `vize_typechecker_config`         | Compatibility preview | TypeScript project configuration tooling                      | `vize_typechecker_config::{CompilerOptionsSnapshot, SourceFilePolicy}`   | One minor with `#[deprecated]`         |
| `vize_typechecker_client`         | Compatibility preview | Tools that talk to a running native checker                   | `vize_typechecker_client::lsp_client::CorsaProjectClient`                | One minor with `#[deprecated]`         |
| `vize_typechecker_session`        | Compatibility preview | Editor and check-server integrations                          | `vize_typechecker_session::CorsaBridge`                                  | One minor with `#[deprecated]`         |
| `vize_content_mapper_typechecker` | Compatibility preview | TypeScript hosts that read Vue files through a content mapper | `vize_content_mapper_typechecker::generate_vue_content_mapper_transform` | One minor with `#[deprecated]`         |
| `vize_corsa`                      | Compatibility preview | Tools that start the native checker                           | `vize_corsa::{CorsaError, CorsaResult}`                                  | One minor with `#[deprecated]`         |
| `vize_linter`                     | Compatibility preview | Linter and Oxlint integrations                                | `vize_linter::{lint, Linter}`                                            | One minor with `#[deprecated]`         |
| `vize_incremental`                | Experimental          | Resident editor and watch-mode tooling authors                | `vize_incremental::{ResidentDatabase, ResidentDocuments}`                | No minimum; note breaks when practical |
| `vize_formatter`                  | Experimental          | Vue formatter integration authors                             | `vize_formatter::{format_sfc, FormatOptions}`                            | No minimum; note breaks when practical |
| `vize_language_server`            | Experimental          | Language server and editor integration authors                | `vize_language_server::{serve, MaestroServer}`                           | No minimum; note breaks when practical |
| `vize_ir_l1`                      | Experimental          | Lossless Vue-template tooling authors                         | `vize_ir_l1::{parse, SurfaceTree}`                                       | No minimum; note breaks when practical |
| `vize_ir_l1_to_l2`                | Experimental          | Vue lowering and compiler backend authors                     | `vize_ir_l1_to_l2::{lower, emit_dom}`                                    | No minimum; note breaks when practical |
| `vize_ir_l2`                      | Experimental          | Dialect-neutral compiler IR authors                           | `vize_ir_l2::{dump::Page, op, verify}`                                   | No minimum; note breaks when practical |
| `vize_shared_lib`                 | Experimental          | Davinci level and pass authors                                | `vize_shared_lib::{id::NodeId, side_table::SideTable}`                   | No minimum; note breaks when practical |
| `vize_ir_l2_to_l3`                | Experimental          | Impeto lowering and backend authors                           | `vize_ir_l2_to_l3::{lower, PartitionAnalysis}`                           | No minimum; note breaks when practical |

<!-- rust-crate-support:end -->

Each crate also records its tier in `package.metadata.vize.stability`. CI compares those Cargo
metadata values, this table, and the complete release-publisher crate set so adding, removing, or
reclassifying a publishable crate cannot silently change the contract.

### SemVer gate interpretation

`cargo-semver-checks` runs for the release publisher's crates that have resolvable registry
baselines. A crate waiting for its first publish, or blocked on one, joins that matrix once its
baseline is available. Until then, the metadata/table/release-list check still applies.

| Tier                                    | CI interpretation                                                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Alpha-supported / Compatibility preview | An API break must be fixed or follow the support policy's deprecation window and carry a conventional breaking marker. |
| Experimental                            | The gate catches accidental drift; an intentional break may use a breaking marker without a deprecation window.        |
| Incubating                              | The same detection applies, but the entire API or crate may be replaced or removed in any release.                     |

The breaking markers recognized by CI are a `!` in the conventional change title or a
`BREAKING CHANGE:` footer. Passing the gate with either marker does not waive the deprecation
window for alpha-supported or compatibility-preview crates.

## What Counts as Stable Enough for Alpha

A package or command can move into the alpha-supported tier when it has:

- documented install and usage paths
- CI coverage for package build, install, and supported Node runtime
- release smoke coverage for published entrypoints
- a clear owner for regressions and compatibility reports
- known unsupported behavior documented in the relevant guide

## What Is Not Promised Yet

The alpha does not promise full compatibility with every Vue compiler edge case, every package
manager layout, every editor capability, or every framework integration. When Vize disagrees with
official Vue tooling, treat the official output as the compatibility baseline unless a Vize guide
explicitly documents a different behavior. The release-blocking compiler, type-checking, runtime,
and Vite build surfaces are named in the
[Vue parity matrix](https://github.com/ubugeeei-prod/vize/blob/main/docs/release/vue-parity-matrix%2Emd).

For security handling, see the repository `SECURITY.md`. For contribution and fix workflow, see
`CONTRIBUTING.md`.
