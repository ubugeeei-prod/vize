<h1 align="center">
  <img src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/assets/crates/vize_maestro.svg" alt="vize_language_server logo" width="120" height="120" /><br>
  vize_language_server
</h1>

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_language_server` is the Language Server Protocol implementation for Vize.

## Highlights

- StdIO and TCP language server entry points
- Virtual code generation for Vue SFCs
- IDE services for diagnostics, completion, hover, navigation, rename, and symbols

## Key Entry Points

- `serve`
- `serve_tcp`
- `MaestroServer`
- `IdeContext`
- `VirtualCodeGenerator`
- `VirtualDocuments`

## Related Crates

- `vize_linter` powers lint diagnostics
- `vize_typechecker` powers type-aware editor features
- `vize_formatter` powers formatting when enabled

## License

MIT
