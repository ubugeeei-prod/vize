# Production Readiness

Use this page to answer whether a named Vize product is ready for production use. The current
0.x packages support early production trials within their documented limits. A stable v1.0.0
candidate has not yet satisfied the complete qualification contract.
Vize is not yet a stable, production-ready toolchain for that declared v1 scope.

## v1 Release Scope and Decision

The active scope decision is [#13016](https://github.com/ubugeeei-prod/vize/issues/13016),
also recorded in the [alpha tracker](https://github.com/ubugeeei-prod/vize/issues/6239).
The [v1.0.0 quality tracker](https://github.com/ubugeeei-prod/vize/issues/14618) records
the current audit, delivery order, and acceptance criteria.

| Channel           | Products and release obligations                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| v1                | VDOM/Vapor compiler, Nuxt/Vite integrations, native linter and all owned rules, typechecker/Content Mapper, LSP and shipped editor extensions |
| Independent v0    | Glyph formatter and Musea                                                                                                                     |
| Early development | UI and Fresco                                                                                                                                 |
| v2 roadmap        | Additional frameworks, dialects, environments and adapters, including ESLint, Prettier and Babel integrations                                 |
| v3 roadmap        | Complete Davinci migration and product unification                                                                                            |

Independent channels do not block the v1 decision merely because they remain experimental.
A regression in shared code that affects a v1 product still blocks that product's qualification.
Naming a product in the v1 scope is an obligation to qualify it, not a promotion of its current tier.

The generated [supported matrix](./v1-supported-matrix.json) is the qualification inventory.
At source `e0489ebde616c1fc13ef11834c9c6424f6cbb42b` (2026-12-09 audit), it reports
`releaseReady: false`, six blocking gaps, and zero completed required host rows out of 420.
Content Mapper has 44 obligations, of which 12 are unbound and none is marked complete.
These counts describe missing joined qualification evidence; they do not mean every implemented
feature fails. Read the generated inventory again for any later candidate.

Stable release acceptance requires terminal Actions results and admitted positive, negative,
boundary, malformed-edit and repair receipts for one exact candidate, including its declared
hosts and packaged consumers. A passing ordinary PR/push Check, a closed issue, or a historical
alpha audit does not establish that acceptance. Publication additionally requires exact-version
artifact and registry visibility followed by fresh-consumer checks.

## Current Support Scope

These are the current 0.x support tiers; the v1 obligations above do not promote them.

| Scope                          | Status          | Notes                                                                                                                                                                                                                                    |
| ------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vize`                         | Alpha-supported | Suitable for early production trials when release notes and known limitations are reviewed.                                                                                                                                              |
| `@vizejs/native`               | Alpha-supported | Native package support depends on the release native smoke matrix and npm install smoke checks.                                                                                                                                          |
| `@vizejs/vite-plugin`          | Alpha-supported | Validate against the target app before rollout, especially for non-trivial Vue compiler behavior.                                                                                                                                        |
| Compatibility preview packages | Preview         | `@vizejs/unplugin`, `@vizejs/rspack-plugin`, `@vizejs/nuxt`, and `@vizejs/musea-nuxt` need host-framework validation before production use.                                                                                              |
| Experimental packages          | Experimental    | `oxlint-plugin-vize`, `@vizejs/vite-plugin-musea`, `@vizejs/musea-mcp-server`, `@vizejs/wasm`, `@vizejs/composable`, `@vizejs/ui` may change APIs, commands, output, or workflow shape during alpha.                                     |
| Workspace-only experiments     | Experimental    | `@vizejs/data`, `@vizejs/devtools`, `@vizejs/router`, and `@vizejs/state` are implemented in this repository but have not been published to npm. Their source examples require the workspace; they are not external install targets yet. |
| Incubating packages            | Incubating      | `@vizejs/fresco`, `@vizejs/fresco-native`, and editor extension packages are not part of the production-ready target yet.                                                                                                                |

## Planned Production-Ready Surfaces

These surfaces are on the roadmap as production-ready targets. They are **not yet
implemented** and must not be described as production-ready until they are built and
clear every required gate below for their scope:

| Surface                              | Target tier     | Status                                                                                          |
| ------------------------------------ | --------------- | ----------------------------------------------------------------------------------------------- |
| Zero-JavaScript prerenderer (Island) | Alpha-supported | Planned. Island-architecture prerendering that emits zero client JavaScript for static islands. |

Experimental opt-in surfaces tracked alongside this work (Vapor compiler mode, Vapor
mode Options API, and the standalone CDN build) are listed in the
[Vue Parity Matrix](./vue-parity-matrix.md) and may change APIs, output, or workflow
shape during alpha.

## Required Gates

A production-ready claim for any supported surface requires current evidence for all of these:

- `vp run --workspace-root check:ci`
- `vp run --workspace-root coverage`
- `vp run --workspace-root coverage:source`
- `vp run --workspace-root coverage:source:branch`
- `vp run --filter './tests' test:check:fixtures`
- `rust-script tools/commands/release/npm/smoke-release-install.rs --prepare-manifests --runtime-checks ...`
- `cargo fmt --all -- --check`
- `cargo clippy --workspace -- -D warnings`
- `cargo test --workspace`
- `vp exec pnpm audit --prod --audit-level moderate`
- `cargo audit --deny warnings`
- `security-audit` workflow status for npm and Rust dependency advisories
- `cargo semver-checks check-release --package <each publishable crate>`
- `pr-benchmark-budget` status for parser, compiler, lint, type-check, formatter, bundler, and
  CLI hot-path changes
- `.github/workflows/11-fuzz.yml` (`fuzz` workflow) status, seeded corpus health, and retained crash
  reproducers for parser, template, CSS, expression, and compiler-recovery surfaces
- release-artifact signatures and SBOMs land on the GitHub Release (see
  [supply-chain.md](./supply-chain.md))
- package build coverage for the surface being promoted
- package install smoke coverage for the surface being promoted
- supported Node.js compatibility coverage
- native host smoke coverage when native binaries are involved
- real-world fixture coverage for the supported Vue/compiler/typecheck behavior
- Vue parity matrix coverage for compiler, type checking, Vite, and runtime smoke behavior
- language-engineering change-class evidence for parser, compiler, analyzer, type-checker,
  formatter, LSP, packaging, and release changes
- release rollback instructions for npm, crates.io, GitHub Releases, docs, and editor channels

### Fresh-Project Setup Coverage

`--runtime-checks` also drives a project created **outside** the smoke's install tree, with its
own `node_modules` and no workspace links: it runs `vize init` from the packed CLI, asserts the
complete plan (files, scripts, dependencies, editor recommendation) and its idempotent re-run,
installs exactly the dependency plan the run printed, and then drives the generated `vize:check`
script through a clean, broken, and repaired program. It also asserts that a missing Corsa runtime
fails with the package name and the package-manager-specific install command rather than reporting
a clean project. The Rust Script smoke is backed by the `release-smoke-init-*` tooling tests so the
matrix shape stays covered without a JavaScript command entrypoint.

This smoke is one producer in the [supported matrix](./v1-supported-matrix.json).
The inventory also declares npm, pnpm, yarn, Bun and Vite+ project cells, including JavaScript
with `checkJs` and Nuxt shapes. Declaring a cell does not qualify it: the exact candidate still
needs the matching install, lint/typecheck, LSP/editor and repair receipts. Track remaining
setup obligations through [#3956](https://github.com/ubugeeei-prod/vize/issues/3956),
[#13011](https://github.com/ubugeeei-prod/vize/issues/13011), and the generated inventory.

## Current Audit Snapshot

Current candidate qualification is recorded in the generated matrix and v1.0.0 tracker above.

### Historical Alpha Audit (2026-05-18)

The following local observations are historical alpha evidence, not current-main or stable-v1
qualification results:

- `vp run --workspace-root check:ci` passes.
- `cargo fmt --all -- --check` passes.
- `cargo clippy --workspace -- -D warnings` passes.
- `cargo test --workspace` passes.
- `vp exec pnpm audit --prod --audit-level moderate` reports no known vulnerabilities.
- `cargo audit --deny warnings` reports no RustSec vulnerabilities.
- `vp run --workspace-root coverage` passes the compiler fixture budget at `625/625`.
- `cargo llvm-cov --workspace --summary-only` reports Rust source coverage at
  `71.18%` lines, `76.39%` functions, and `71.92%` regions, above the `70%`
  release gate.
- `cargo +nightly llvm-cov -p vize_carton -p vize_armature -p vize_atelier_core --branch`
  reports core Rust branch coverage at `44.34%`, above the `40%` release gate.
- `node tools/benchmarks/scripts/test-inventory.ts --json ...` reports `4,480` tracked cases across `607` files.

These historical results cannot establish a later candidate's production readiness. The formerly
missing alpha checks were tracked by these fix requests and have
have explicit gates in CI and release docs:

- [#492](https://github.com/ubugeeei-prod/vize/issues/492): source line and branch coverage gates, with function and region budgets included.
- [#493](https://github.com/ubugeeei-prod/vize/issues/493): fresh-install smoke coverage for runtime package tarballs across supported OS and Node targets. The scheduled/manual hosted matrix covers darwin-x64 (`macos-15-intel`), darwin-arm64 (`macos-15`), linux-x64-gnu (`ubuntu-24.04`), linux-arm64-gnu (`ubuntu-24.04-arm`), win32-x64-msvc (`windows-2025`), and win32-arm64-msvc (`windows-11-arm`) on Node 22 and Node 24 without running on every PR push. Release tags remain blocked by tarball install smoke before npm publish. The remaining declared targets (linux-x64-musl and linux-arm64-musl) are documented as hosted-runner gaps in [stability.md](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#runtime-support) and continue to receive build artifacts plus manual install smoke.
- [#494](https://github.com/ubugeeei-prod/vize/issues/494): public Vue compiler and language-tools parity matrix.

The public compatibility baseline is documented in
[Vue Parity Matrix](./vue-parity-matrix.md).

## Exit Criteria For Removing Public Warnings

Do not remove the public work-in-progress or experimental warnings until:

- the promoted support scope is named in this document and in the stability guide
- the [support policy](./support-policy.md) covers the surface, including deprecation windows
- every required gate above is green on the release commit
- skipped production-relevant fixtures are either re-enabled or documented as known unsupported behavior
- dependency audits are blocking, or every temporary ignore has an owner and review date
- release notes include breaking changes, known limitations, and migration steps
- a maintainer has linked the verification evidence from the release checklist

## How To Answer The Readiness Question

When asked whether Vize is production ready, name the product, version and support scope:

- The current stable-v1 decision is no-go while its required candidate evidence is incomplete.
- Independent preview, experimental and incubating channels keep their own support tiers.
- The alpha-supported packages may be used for early production trials when the required gates pass
  and the release notes match the adopter's risk tolerance.
- Official Vue tooling remains the compatibility baseline whenever Vize output disagrees with it
  unless Vize documentation explicitly says otherwise.
