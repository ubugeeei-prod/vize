# vize_incremental

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_incremental` is Vize's resident tier: long-lived processes such as the Maestro language
server and watch modes run the Davinci compiler stages as salsa queries, so an edit recomputes only
the blocks it touches.
