# Pinned OXC semantic source

Copied from official OXC commit `87e38f3270b00341695e02e8aaf681e9e985e4a3`
(tag `crates_v0.160.0`, oxc_semantic 0.160.0):
https://github.com/oxc-project/oxc/tree/87e38f3270b00341695e02e8aaf681e9e985e4a3/crates/oxc_semantic

The source-only import (`src`, the `examples/semantic.rs` that the crate docs
include, the root LICENSE and `.rustfmt.toml`) is a separate commit. Reproduce it
with:

`vp node tools/support/dependencies/upstream-oxc-semantic.ts VERIFIED_OXC_CLONE`

and move the fork to a newer revision with:

`vp node tools/support/dependencies/rebase-oxc-fork.ts OXC_CLONE oxc_semantic FROM TO`

The standalone manifest keeps the package name `oxc_semantic` and version, and is
unpublished. The `[patch."https://github.com/oxc-project/oxc"]` entries of the root,
fuzz and graph workspaces route both Vize crates and the transitive OXC Git crates
(`oxc_codegen`, `oxc_transformer`, `oxc_traverse` and the formatter fork's
optional dependency) to this one copy, so
`Scoping` keeps a single identity. Every other OXC crate stays at the pinned
revision. Upstream tests are not imported; they pass against the fork when copied
in (`cargo test -p oxc_semantic --all-features`). The crate-level Clippy policy
and `.rustfmt.toml` preserve upstream style.

Vize keeps exactly two changes. Both remove per-build allocations that OXC 0.142
did not make and that Vize's ambient-project allocation gate counts.

## Reserve in the existing `Scoping`

Upstream `src/builder.rs:346` (`SemanticBuilder::build`) replaces the `Scoping`
that `SemanticBuilder::new` built (`src/builder.rs:151`) with
`Scoping::with_capacity(..)` (`src/scoping.rs:139`), which also creates the arena
with an eager first chunk sized from the counts (upstream commit `ec4090d043`). Every build
therefore allocates a second self-cell and an arena chunk before it adds a
symbol. The fork restores the 0.142 call, `self.scoping.reserve(..)`, on the
`Scoping` that already exists, and removes the now unused `with_capacity`. The
arena again gets its first chunk on first use.

## Rare tables behind one arena pointer

Upstream 0.160 adds `label_names`, `label_depths` and `has_unresolved_labels`
(`src/scoping.rs:367-369`, upstream commits `750033a381` and `2b3c2ee413`) to `ScopingInner`, which
grew from 144 to 200 bytes; every `Scoping` allocates its self-cell on the heap,
so each one carries the extra 56 bytes. The fork moves those fields, together with
`symbol_redeclarations` (`src/scoping.rs:357`), into a `RareTables` struct that is
created in the scoping arena on the first label or redeclaration:
`rare: Option<ArenaBox<'cell, RareTables<'cell>>>`. `ScopingInner` is 120 bytes,
below its 0.142 size. Redeclarations move with the labels because a label-only box
leaves `ScopingInner` at 152 bytes, still above 0.142; as an arena map they also
stop using the global heap. Readers treat a missing table as empty, which keeps
every public `Scoping` method and its results unchanged.
