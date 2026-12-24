# Contributing

Thanks for helping make Vize sharper. This project is still moving toward v1 alpha, so small, focused changes with clear verification are the easiest to review.

## Setup

Use the Node.js development runtime from `package.json#devEngines.runtime` and the Rust version from `rust-toolchain.toml`. The workspace declares a minimum supported Rust version (MSRV) of `1.100.0` in `Cargo.toml` (`[workspace.package].rust-version`); contributions must compile under that version.

Instruction-count and paired-memory measurements use the same `rust-toolchain.toml` compiler. A toolchain bump re-baselines their recorded compiler identity in the same PR, without loosening ceilings the compiler change does not explain (see [one Rust toolchain](../docs/davinci/decisions/2026-10-20-single-rust-toolchain.md)).

The Nix shell speeds up Rust builds on the same pinned compiler ([build accelerators](../docs/davinci/decisions/2026-11-25-rust-build-accelerators.md)). Cargo runs every `rustc` call through `tools/support/launchers/rustc.sh`, which:

- compiles workspace crates with rustc's parallel frontend (`VIZE_RUSTC_FRONTEND_JOBS`, default 8, the fastest measured count; the Rust CI jobs use 8 too). Dependencies and build-script probes compile as before, and object code is identical.
- hands the call to [kache](https://github.com/kunobi-ninja/kache) (`VIZE_KACHE`), which shares compiled crates across every worktree and target directory on the machine and clones them on copy-on-write filesystems instead of storing them again.

On Apple Silicon the shell also links development builds with [mold](https://github.com/rui314/mold) (`VIZE_MOLD`). Release builds keep Apple's linker.

Enter the shell with `VIZE_RUSTC_FRONTEND_JOBS=1`, `VIZE_KACHE=` or `VIZE_MOLD=` to turn one off, for example while measuring compile times. `kache stats` reports hits and the store size; `kache clean` frees space.

Development builds keep only file and line numbers as debug information, which more than halves the target directory. Set `CARGO_PROFILE_DEV_DEBUG=full` when a debugger has to show variables.

Install dependencies from the workspace root:

```sh
vp install --frozen-lockfile --prefer-offline
```

If `vp` is not available yet, install the package manager from `package.json` and use the workspace scripts through the local toolchain.

On Windows, Cargo checks out Git dependencies below `CARGO_HOME/git/checkouts`.
If a downstream checkout reports `path too long`, set a short, writable Cargo
home for the current PowerShell session:

```powershell
$env:CARGO_HOME = 'C:\c'
```

Then retry the original Cargo command. For a fetch-only check, use
`cargo fetch --locked` with an up-to-date lockfile, or `cargo fetch` if the
lockfile needs to be created or updated. This does not change global Git
settings or the Windows registry.

## Common Checks

Run the narrowest check that covers your change, then broaden when you touch shared behavior.

```sh
vp check <changed-files>
node --test tests/tooling/<test-file>.test.ts
cargo fmt --all -- --check
cargo test -p <crate>
```

Before opening a PR that changes shared tooling, release automation, native bindings, or compiler behavior, run the relevant workspace task from CI locally when practical.

The root build, test, and lint workflows are local by default and need no hosted credentials:

```sh
vp run --workspace-root build
vp run --workspace-root test
vp run --workspace-root lint
```

Inside the Nix development shell, `vp build`, `vp test`, and `vp lint` are shorthand for these
workspace tasks.

For one-command Linux CI parity, enter the dedicated Testbox shell. The default `nix develop` shell
intentionally omits Blacksmith and does not need its hosted artifact or credentials:

```sh
nix develop .#testbox
```

Then run the guarded lifecycle below. It clears any old box ID before warmup, skips remote tasks if
authentication, push, or warmup fails, and always attempts to stop a successfully warmed box even
when a task fails:

```sh
sh tools/ci/commands/run-testbox-checks.sh
```

For Blacksmith Testbox job changes, also validate the workflow shape with
`node --test tests/tooling/github-workflows.test.ts`.

## Lint Policy

`.cargo/clippy.toml` bans `std::string::String`, `std::collections::HashMap`/`HashSet`, `Rc`/`Arc`,
`ToString::to_string`, and `std::format!` across the workspace; the replacements live in
`vize_carton` (`String`, `FxHashMap`, `FxHashSet`, `cstr!`, `append!`, `appends!`). That policy is a
production invariant and is not relaxed for tests. CI enforces the workspace lint with
`cargo clippy --workspace -- -D warnings -D clippy::wildcard_imports` and the maestro test targets
with `cargo clippy -p vize_maestro --tests -- -D warnings`.

In test code, reach for the real replacement before an allow:

- `format!("…")` → `vize_carton::cstr!("…")`. In a function returning `Result<_, String>` the `?`
  operator performs the `CompactString` → `String` conversion for you; at a bare `return Err(…)`
  add `.into()`.
- `some_str.to_string()` → `some_str.to_owned()`.
- A `lsp_types` field you cannot retype: build the value with `cstr!` and `.into()` it at the
  boundary, or let inference name the type instead of writing `String` out.

### Workspace lint contract

`[workspace.lints]` in the root `Cargo.toml` is the shared contract every crate joins with
`[lints] workspace = true`. `node tools/ci/commands/check-workspace-lints.ts --check` runs in CI and keeps
the list of crates that have not joined yet from growing back.

- **Panic-free shipped code.** Library and binary targets must not abort on any input, so
  `unwrap`, `expect`, `panic!`, `unreachable!`, `todo!`, `unimplemented!`, `[]` indexing and
  slicing, and `&str[..]` slicing are denied. Express the invariant by construction (iterators,
  `match`/`let … else`, `get`, `split_at_checked`, `strip_prefix`, `char_indices`), propagate with
  `?`, or degrade gracefully (skip the node, keep the input unchanged, emit a diagnostic). Do not
  suppress these lints in shipped code. Test code is exempt through `.cargo/clippy.toml`.
- **Reasoned suppressions.** Use `#[expect(lint, reason = "…")]` instead of `#[allow]`: a stale
  expectation fails the build, and each one records why it exists. When a lint only fires under
  some `cfg`, gate the expectation with `cfg_attr`.
- **Skeleton `todo!()`.** Davinci level skeletons may leave bodies as `todo!()` inside a module
  that starts with `#![expect(clippy::todo, reason = "skeleton: #NNNN")]`, and only where no
  product path reaches them. `node tools/ci/commands/check-skeleton-todos.ts --check` compares the
  per-crate count with `tools/config/skeleton-todos.toml`; counts only go down (`--write` lowers
  the baseline after you fill a module).

### Snapshot assertions in test targets

`insta::assert_snapshot!` and `insta::assert_debug_snapshot!` expand through `std::format!` inside
the `insta` crate, so no call-site rewrite can avoid the disallowed macro. Those assertions are the
one sanctioned exception. Put `#[expect(clippy::disallowed_macros, reason = "…")]` on the
`#[cfg(test)] mod …` item that hosts the snapshot assertions — never at the crate root, never on the
lint globally, and never on a module that also contains production code — and point the reason
back to this section.
When the test module is inline inside an over-budget file, move it to an ordinary child module as
described in [Source Layout](#source-layout). `insta` keeps the recorded snapshots in the
`snapshots/` directory beside the file that holds the assertions, so move that directory with them.

## Source Layout

- **500 lines per file.** `node tools/ci/commands/source-file-lengths.ts --check` (`vp run source:lengths`)
  rejects new files over 500 lines and files that grow past it. Split by responsibility, not by
  size alone: do not scatter a feature across many tiny files a reader has to hop through.
- **Ordinary Rust module discovery.** Keep a module's unit tests in its own file as
  `#[cfg(test)] mod tests { … }` at the end. When the module plus its tests would exceed 500 lines,
  put the tests in `<module>/tests.rs` (or `<module>/tests/mod.rs` for several responsibilities):

  ```rust
  #[cfg(test)]
  mod tests;
  ```

  All modules, including tests, tools and vendor changes, use normal discovery. Path attributes
  and `cfg_attr` path overrides fail `source:lengths`; comments and historical fixture strings
  remain data. Share helpers through a common module or a dev-support dependency. Put standalone
  observers beside the implementation they compile. Preserve relative fixture references and move
  each assertion's snapshots with its source file.

- **Exact assertions in every test file.** `tools/commands/davinci/assertion-lint.rs` scans inline
  `#[cfg(test)]` modules and every file reached through a `cfg(test)` module declaration. Partial
  assertions that already existed in out-of-line test files are held by the generated per-file
  ratchet `docs/davinci/plan/assertion-ratchet.tsv`: counts only go down, so after replacing a
  `contains`/`starts_with` probe with an exact oracle, regenerate it with `--write-ratchet`.

## Language Processor Change Discipline

Vize follows compiler-project practice from rustc, TypeScript, TypeScript-Go, and Flow: classify the
change, add the smallest meaningful fixture, review generated output as a contract, then broaden to
parity, performance, or release gates when the touched surface needs it. See
[Language Engineering Practices](../docs/content/architecture/language-engineering-practices.md) for
the full matrix.

Use one of these change classes in PRs when applicable:

- Parser or AST
- Compiler and codegen
- Semantic analysis, lint, and cross-file analysis
- Virtual TypeScript and type checking
- Formatter and LSP
- Runtime packaging, release, or docs

For language-facing changes, include the fixture or snapshot diff that proves the behavior. For
snapshot refreshes, explain why the new output is correct and avoid broad baseline churn unless the
PR is specifically about that output family.

When a compiler mismatch starts from an external repro or a local project file, use the playground
Compiler Inspector to inspect the official Vue output, Vize output, Virtual TS, VIR, and cross-file
graph. Add the inspector permalink to the PR body, then land the minimized fixture or full snapshot
that turns the output into a reviewed contract. Local batches can be packaged with
`vize inspector <file-or-glob>`, and agent handoff can use `vize inspector --format agent`.

## Pull Requests

- Use Conventional Commits for commit messages and PR titles, such as `fix(vite-plugin): surface SFC compile errors`.
- Keep PRs focused on one behavioral change or one documentation/governance change.
- Include verification commands in the PR body.
- Do not refresh large snapshot baselines unless the PR is specifically about those outputs.
- Do not include secrets, registry tokens, private vulnerability details, or machine-local paths in reports, commits, or PRs.

## Releases

`.github/workflows/release.yml` publishes the next minor version to npm, crates.io, JSR, the VS Code Marketplace, Open VSX and GitHub Releases. It runs on its own after a green `Check` on main when fix, feat or perf commits have landed (at most once per 10 minutes, and again as soon as a running release finishes); `vp run release` dispatches it by hand. The version is stamped onto the release tag only, so main keeps the last released version and builds from source report `<version>-dev`. crates.io allows only about 20 new versions per crate per day, so when the rolling crate quota refuses a version the release defers crates.io alone: every other channel still publishes, the run summary and release notes say so, and a later release publishes the crates at its own version. npm trusted publishing cannot create a package, so publish a brand-new npm package once by hand (`npm publish --access public` from its built directory, at the current release version), configure trusted publishing for `release.yml` and the `npm` environment on npmjs.com, and add its directory to `RELEASE_JS_PACKAGES` in the workflow.

## Fix Requests

Use the fix report template for regressions, crashes, incorrect diagnostics, package installation problems, and release failures. Use the feature request template for new integrations, API changes, or workflow improvements.

Security reports should follow `SECURITY.md` instead of the public fix templates.

Prioritize reproducible reports from external users ahead of roadmap work. Carry
each report through a minimized regression fixture, a reviewed fix, successful
GitHub Actions checks, actual merge queue completion, and verified publication.
A merged PR alone does not complete a report; verify the published package or
release artifact against the reproduction before closing it.

Credit the reporter's reproduction or investigation with a `Co-authored-by`
trailer in the fix commit and preserve it in the squash commit. Verify the
reporter's public GitHub identity; use a publicly supplied email or the verified
`ID+LOGIN@users.noreply.github.com` address, never a guessed private email. Keep
report links and acknowledgements in the release notes. Add missing historical
credit in a new attribution change without rewriting published fixes or tags.

## Code of Conduct and Governance

By participating, you agree to abide by the [Contributor Covenant v2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct/).
The governance model and decision-making process are documented in [`GOVERNANCE.md`](./GOVERNANCE.md).
For help finding the right channel, see [`SUPPORT.md`](./SUPPORT.md).
