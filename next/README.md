# The next compiler (Davinci)

> **Experimental.** This is the base of Vize v2. It is not the compiler that Vize
> v1 runs by default, and its crates can change in any release.

This directory contains the level crates, the conversion crates between them and
the emitter of the next compiler. Davinci is its codename. The storage and source
model it builds on live in [`shared/shared_lib`](../shared/shared_lib).

Product crates may depend on `next/`. Normal and build dependencies from
`next/` and `shared/shared_lib/` back into product crates are forbidden;
dev-only differential oracles are permitted. GitHub Actions checks declarations,
including inactive optional dependencies, target-specific dependencies and
transitive workspace helpers.

The level restructure remains in progress. See the
[decision record](../docs/next/decisions/2026-09-27-level-restructure.md) and
[directory boundary](../docs/next/decisions/2026-09-30-davinci-directory.md).

The experimental MoonBit dialect and component guest runtimes have been removed.
Compiler, type checker, linter, formatter, language server, Story tooling and
editor integrations remain the implementation priorities. Historical phase-6
records describe retired experiments; see the [scope decision](../docs/next/decisions/2026-10-17-vue-toolchain-scope.md).
