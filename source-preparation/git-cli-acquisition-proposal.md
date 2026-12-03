# Static acquisition transport proposal — source review only

Historical proposal retained before implementation. The later source-only
implementation is described in build-preflight-notes.md; it remains unexecuted.

Run46999262386, exact sourceb5d195dc, Q-C job143887072576 failed in the first
`cargo metadata` command before projection, compilation or product execution.
Authenticated artifact15668238108 ZIP SHA
`0ec595f34ac28f548e55f77cc58f5759d69f6cecfe491b5471ec8455a92e3625`
retains exit101, empty stdout and1106-byte stderr SHA
`b2d56b198f4cf9ef89be2615c360c3b528cf436dcdce6094fcc3ca785f571a41`.
The owning OXC URL/commit is unchanged; Git acquisition returned HTTP403.
The nested “revision not found” is caused by that failed fetch and establishes
no absence of the pinned revision. All original failed buffers remain retained.

The current frozen build environment excludes ambient Cargo configuration and
does not select a Git transport. Cargo documents the default as its built-in Git
library and the explicit `CARGO_NET_GIT_FETCH_WITH_CLI=true` setting as selecting
the Git executable for dependency/index fetches. It also documents this as useful
for authentication arrangements unsupported by its built-in library. This is a
documented acquisition option, not evidence it will fix this specific403.
[Cargo configuration reference](https://doc.rust-lang.org/cargo/reference/config.html#netgit-fetch-with-cli)

Proposed separately reviewable correction:

- Add the single literal `CARGO_NET_GIT_FETCH_WITH_CLI: "true"` to the closed
  BUILD/METADATA environment for every one of the twelve recipes, before any
  fetch attempt. Preserve exact Cargo argv, source URL/commit, locks, feature
  graphs, Rust flags/profile, System allocator, binary targets and budgets.
- Record `/usr/bin/git` version and physical SHA256 as an untimed build-tool
  receipt. PATH already limits command lookup to `/usr/bin:/bin`; refuse an
  unexpected executable. Keep the raw Cargo intent/completion environment and
  full metadata projection checks mandatory before accepting any ELF.
- Keep validation/performance guest environments unchanged. No conditional
  transport fallback, added retries, proxy/credential workaround, alternate
  revision or success from a cached mismatched owner is permitted. Failure of
  the explicit transport remains fatal with its first raw stderr retained.
- Re-freeze manifest/tool/source identities and review the concrete diff before
  any new authorized run. The historical failed run remains FAILED.

No implementation, Git fetch, Cargo run, product build, dispatch or performance
measurement is authorized or performed by this proposal. Existing other lanes
continue. There is no claim that an untested transport resolves the403.
