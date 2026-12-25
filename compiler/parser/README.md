<h1 align="center">
  <img src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/assets/crates/vize_armature.svg" alt="vize_parser logo" width="120" height="120" /><br>
  vize_parser
</h1>

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_parser` tokenizes and parses Vue template syntax into the `vize_ast` AST.

## Highlights

- Vue-aware HTML tokenizer with directive and interpolation support
- Parser entry points shared by the compiler, linter, formatter, and language server
- Parser options re-exported from `vize_ast`

## Key Entry Points

- `parse`
- `parse_with_options`
- `Parser`
- `tokenizer`

## Related Crates

- `vize_ast` defines the AST and parser options
- `vize_semantic` consumes the parsed tree for semantic analysis
- `vize_atelier_core` and `vize_atelier_*` build on the parser output

## License

MIT
