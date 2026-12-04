# Reused scratch-only helpers

All changes here are confined to this uncommitted scratch driver. Physical byte
checks precede the dirty/untracked-status refusal, so a substituted physical
parent is refused directly as well as by Git metadata. The original protocol and
the reviewed Rust observer bytes remain unchanged.

- `commands.mjs` reuses `/tmp/vize-template-key-aa525-forensics-driver-20261205/tools/benchmarks/observers/template_key_counters/commands.mjs`, original SHA256 `33f93b811866ff1e81e5830a17b3ca88bb1a97a7654d218ce15a21781c23f48c`. Only the local hash import is renamed.
- `physical-custody.py` reuses the `sha`, `git`, `root_tree_args`, `blob`, and `tracked_receipt` core from Options driver `72c7f157ac5645ab5a97abe4ce9d9da04bf7a095`, `tools/benchmarks/observations/options-original-program/observe.py`, original full-file SHA256 `e68670a0c613b2f9d82ed3b041eca0a1eea2414be2648551742026815ec8f0ad`. Adaptations resolve the actual Git root and require it for full receipts; use full-tree paths; reject physical parent symlink substitution; record typed regular/symlink/gitlink entries and selected expected absence; and add a capture-only CLI. No observer measurement code is reused or invoked.
