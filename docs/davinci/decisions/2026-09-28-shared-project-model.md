# Shared project model, first path slice (#6874)

## Audit

- CLI `check` loads `vize.config.*` in `runner/direct.rs`, chooses an explicit
  `--tsconfig` or `typeChecker.tsconfig`, and then resolves the invocation
  project in `runner/invocation.rs`. It separately interprets the config file's
  directory for runtime and global-component paths.
- LSP `ServerState::load_workspace_config` and `load_lsp_config` each load the
  config and derive the checker settings. `workspace_folders.rs` also loads a
  linter context per folder. These are distinct callers of the Carton loader;
  a single parsed configuration shared across all product entry points is not
  implemented yet.
- LSP `state/corsa.rs` and `state/batch_cache.rs` each independently turned a
  relative `typeChecker.tsconfig` into a path below the workspace root. The
  CLI had a third path calculation relative to the config file. The Corsa
  session cache also searches for a nearest `tsconfig.json` per source; CLI
  `tsconfig_inputs` resolves reference graphs and file ownership separately.
- LSP primary-root selection (`rootUri` then first workspace folder) and
  deepest-folder lint policy are in `workspace_folders.rs`; CLI project-root
  and nearest-tsconfig selection are in `runner/resolve.rs`. They have distinct
  inputs and remain distinct in this slice.

## Decision

`vize_l0::config::ProjectModel` is a small owned snapshot of root, config
source path, and configured tsconfig path. It resolves relative config paths
against the config file's directory, then the invocation/workspace root when
there is no source. An explicit CLI tsconfig is relative to the invocation
root and wins. CLI `check` and the LSP Corsa and batch-checker initializers
now use this model for the same path rule. The model does no source scan, owns
no TypeScript session, and introduces no new pipeline stage or serialization.

This is a foundation slice, not completion of #6874. A subsequent slice must
move config loading, workspace-folder selection, effective tsconfig ownership
and invalidation behind one project model without changing existing product
output. Keep the model request/folder scoped; do not add per-node queries,
per-node refcounting, or whole-workspace resident state. Actions must verify
the CLI and LSP matrix before any claim of parity or issue closure.

## Effective tsconfig ownership slice

The applied LSP checker snapshot now owns the `ProjectModel` created during
configuration admission. Corsa startup, the batch checker, referenced-project
routing, and module-link capture clone that same immutable model instead of
reconstructing a tsconfig path from separately stored checker settings and
config origin. The checker settings, request timeout, and project identity are
published under one lock, so a concurrent reload cannot combine values from
different configuration generations.

This removes the LSP's duplicate effective-tsconfig ownership without changing
CLI selection or adding workspace-resident compiler state. #6874 remains open:
CLI and editor configuration loading, workspace-folder selection, and their
full invalidation lifecycle still have separate entry points. Exact-head
Actions remain the acceptance gate for this slice.

## Fresh configuration discovery slice (2026-12-03)

`ProjectModel` owns the ancestor walk used by CLI project selection and the
Canon check-server session cache. The walk retains authored path spelling,
observes the filesystem on every call, and stops at an optional inclusive ownership boundary.
It adds no cache, source scan, observation allocation, or resident workspace state.

The callers keep their established selection policies: CLI discovery prefers
`tsconfig.json` to `jsconfig.json` in the same directory, lets a nearer JavaScript
project win over an ancestor TypeScript project, and retains an existing invalid
configuration path for the later diagnostic. Session identity selects only an
actual `tsconfig.json` file and falls back to the root shell path even when absent.
The shared walk does not reinterpret these policies or resolve symlinks.

The CLI constructor and modern Maestro admission also use one configured-path
resolver. Maestro passes its already-borrowed configuration base, preserving the
explicit owner-key override and the existing four conventional candidates and
their observations. It does not copy another root/source or resolve the parent
twice. The constructor retains its original allocation order.

Independent reference policies from `712dea29a3fae961a309eb45db7a58c673815d32`
check live creation, deletion, rename, invalid path kinds, ownership ceilings,
symlink retargeting, dangling-link repair, and non-UTF-8 path spellings. The
command reference combines its two original loops; it is not a byte-frozen
source record. Existing
CLI and editor-session fixtures stay in place. This is a discovery-owner slice;
LSP directory-marker workspace selection and the full invalidation lifecycle
still have their current owners, so #6874 remains open. Exact-head Actions and
controlled performance observations are required before integration.
