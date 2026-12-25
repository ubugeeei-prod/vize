# vize_ast

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_ast` defines the shared AST, compiler errors, and compiler options used throughout the
Vize workspace.

## Highlights

- Vue template AST node definitions
- Parser, transform, and codegen options
- Shared compiler error types
- Arena-friendly data structures and serde support

## Main Modules

- `ast`
- `errors`
- `options`

## Related Crates

- `vize_parser` builds this AST
- `vize_atelier_*`, `vize_linter`, and `vize_formatter` operate on the shared syntax model
- `vize_ffi` serializes data derived from these types for JS consumers

## License

MIT
