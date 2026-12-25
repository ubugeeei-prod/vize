# vize_typechecker_session

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_typechecker_session` keeps one native TypeScript checker running and sends it the documents that an
editor changes. `vize check` runs without this crate.

## Key Entry Points

- `CorsaBridge` for the diagnostics, hovers, completions and locations of an open project
- `TypeCheckService` for checking single components one after another
- `CorsaServer` for the socket that `vize check-server` listens on (Unix)

## Related Crates

- `vize_typechecker_client` talks to the checker process
- `vize_typechecker` generates the project that the session sends
- `vize_language_server` uses this crate for its type-aware features

## License

MIT
