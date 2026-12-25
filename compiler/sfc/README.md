<h1 align="center">
  <img src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/assets/crates/vize_atelier_sfc.svg" alt="vize_compiler_sfc logo" width="120" height="120" /><br>
  vize_compiler_sfc
</h1>

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_compiler_sfc` parses and compiles Vue Single File Components.

Tools that only need descriptor parsing should depend on
[`vize_semantic`](https://docs.rs/vize_semantic) and use its `sfc` module instead.
The full compiler re-exports that parser API, so existing `vize_compiler_sfc`
imports remain compatible.

## Highlights

- `.vue` descriptor parsing (`<template>`, `<script>`, `<script setup>`, `<style>`, custom blocks)
- Script compilation and binding metadata extraction
- Template compilation through DOM or Vapor backends
- Scoped CSS and style transforms powered by Lightning CSS
- Serialized CSS AST parse/print helpers for parser-backed tooling

## Key Entry Points

- `parse_sfc`
- `compile_sfc`
- `compile_sfc_for_embedding` for bundlerless Rust hosts that execute the emitted module directly.
  JSX/TSX script blocks remain JSX in its output; lower them before execution, for example with `transform_tsx_to_automatic_js`
- `transform_typescript_to_js`, `transform_tsx_to_automatic_js`, and `is_plain_javascript`
- `assemble_sfc_component_output` for hosts that assemble compiler output themselves
- `compile_css`
- `parse_css_ast`
- `print_css_ast`
- `compile_style_block`
- `SfcParseOptions`
- `SfcCompileOptions`

## Related Crates

- `vize_semantic::sfc` provides the parser and descriptor types without compiler backends
- `vize_compiler_vdom` and `vize_compiler_vapor` compile template blocks
- `vize_semantic` and `vize_typechecker` consume emitted binding metadata and virtual TS
- `vize_ffi` exposes this pipeline to Node.js and WASM consumers

## License

MIT
