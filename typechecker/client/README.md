# vize_typechecker_client

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_typechecker_client` talks to one running native TypeScript checker. It starts the process, opens a
project, sends document changes, reads diagnostics and editor answers, and stops the process cleanly.

## Key Entry Points

- `lsp_client::CorsaProjectClient` for the requests on one project
- `lsp_client::snapshot_source` for the exact text that the checker holds
- `session_cache` for the project copies that a later run can use again
- `DiagnosingConfiguration` for the config that a diagnostic answer belongs to

## Related Crates

- `vize_corsa` finds the native TypeScript checker
- `vize_typechecker` checks a whole project through this client
- `vize_typechecker_session` keeps a client running for an editor

## License

MIT
