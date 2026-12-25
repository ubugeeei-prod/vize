<h1 align="center">
  <img src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/assets/crates/vize_canon.svg" alt="vize_typechecker logo" width="120" height="120" /><br>
  vize_typechecker
</h1>

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_typechecker` provides Vue-aware type checking and virtual TypeScript generation.

## Highlights

- Template-aware SFC diagnostics via `type_check_sfc`
- Virtual TypeScript generation and source maps
- Native batch checking backed by Corsa when the `native` feature is enabled
- Shared types for editor intelligence and type-aware services

## Key Entry Points

- `type_check_sfc`
- `TypeChecker`
- `TypeContext`
- `BatchTypeChecker` with the `native` feature
- `SourceMap`
- `generate_virtual_ts` with the `native` feature

## Related Crates

- `vize_typechecker_generator` writes the TypeScript document of a Vue file
- `vize_typechecker_projector` applies the project's options to that document
- `vize_typechecker_config` reads the project's own configuration
- `vize_typechecker_client` talks to the native TypeScript checker
- `vize_typechecker_session` keeps a checker running for editors
- `vize_corsa` finds the native TypeScript checker
- `vize_compiler_sfc` provides the SFC descriptor and binding metadata
- `vize_language_server` uses Canon for type-aware editor features
- `vize` exposes Canon through `vize check`

## License

MIT
