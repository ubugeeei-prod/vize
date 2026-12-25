# vize_typechecker_generator

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_typechecker_generator` writes the TypeScript document that stands for a Vue file during type
checking, and the map from that document back to the authored text. It does not start a checker.

## Key Entry Points

- `virtual_ts::generate_virtual_ts` for a single-file component
- `sfc_typecheck::type_check_sfc` for the diagnostics that need no TypeScript checker
- `SfcSourceMap`, `CompositeSourceMap` and `ImportSourceMap` for positions in the authored text

## Related Crates

- `vize_typechecker` checks these documents with the native TypeScript checker
- `vize_linter` reads the same documents for type-aware rules
- `vize_compiler_sfc` provides the component descriptor and its bindings

## License

MIT
