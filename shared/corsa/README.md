# vize_corsa

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_corsa` finds the native TypeScript checker that Vize starts, and describes what went wrong when it
cannot start one. The type checker, the linter and the language server share it, so all of them pick the
same program for a project.

## Key Entry Points

- `resolver::resolve_corsa_executable` for one checker, `resolver::resolve_batch_corsa_executable` for `vize check`
- `api_mode` for the protocol a checker speaks
- `profile` for the timings and counters of a run
- `error::CorsaError`

## Related Crates

- `vize_typechecker` starts the checker and reads its diagnostics
- `vize_linter` asks the same checker for the types that type-aware rules need

## License

MIT
