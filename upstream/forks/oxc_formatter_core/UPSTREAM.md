# Pinned OXC formatter core source

The source and MIT license were copied unchanged from official OXC commit
`fc702c1fa9f0412d06ec6908b58cd395b826cf7f` (oxc_formatter_core 0.60.0):
https://github.com/oxc-project/oxc/tree/fc702c1fa9f0412d06ec6908b58cd395b826cf7f/crates/oxc_formatter_core

The source-only import is a separate commit. Reproduce it with:

`node tools/support/dependencies/upstream-oxc-formatter.ts VERIFIED_OXC_CLONE oxc_formatter_core`

Upstream does not publish `oxc_formatter_core` to crates.io. The standalone
manifest gives this unofficial copy the package name `vize_oxc_formatter_core`
and retains the Rust library name `oxc_formatter_core`, so the Vize formatter
fork, `vize_glyph` and `vize_maestro` can be published. The source has no
behavior change. Every supporting OXC crate retains the original revision and
shared allocator/span identity. The adjacent LICENSE retains the complete
original MIT notice, and the local rustfmt configuration preserves upstream
style.
