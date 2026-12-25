# vize_compiler_vdom

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_compiler_vdom` compiles Vue templates for the DOM runtime.

## Highlights

- DOM-aware steps for directives such as `v-model`, `v-show`, `v-text`, `v-html`, and `v-on`
- Platform-specific namespace handling for HTML, SVG, and MathML
- Shared parser and transform lane from `vize_atelier_core`

## Key Entry Points

- `compile_template`
- `compile_template_with_options`
- `DomCompilerOptions`

## Related Crates

- `vize_atelier_core` provides shared steps and codegen
- `vize_compiler_sfc` uses this crate for standard template compilation

## License

MIT
