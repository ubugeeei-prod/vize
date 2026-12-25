<h1 align="center">
  <img src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/assets/crates/vize.svg" alt="vize logo" width="120" height="120" /><br>
  vize
</h1>

`vize` is the Rust-native entry point for the Vize workspace.

It provides:

- the `vize` CLI binary (`build`, `fmt`, `lint`, `check`, `ready`, `upgrade`, `musea`, `lsp`, `ide`)
- a facade crate that re-exports the workspace crates for unified Rust docs

## Install

For v1 alpha, the Rust CLI is distributed as GitHub release binaries and through the Nix entry
point. This crate is not published through crates.io yet.

```bash
nix run github:ubugeeei-prod/vize#vize -- --help
```

## CLI

```bash
vize build src/**/*.vue
vize fmt --check src
vize lint --preset opinionated src
vize check --profile src
vize ready src
vize lsp
```

`vize` defaults to `build` when no subcommand is provided.
`vize ready` runs `fmt --write`, `lint`, `check`, and `build` in order.
`vize upgrade` updates the npm package through Vite+ by default; use `--source cargo` only for
explicit local Cargo installs.

## Re-exported Crates

- `vize_carton` as `vize::carton`
- `vize_ast` as `vize::relief`
- `vize_parser` as `vize::armature`
- `vize_atelier_core` as `vize::atelier_core`
- `vize_compiler_vdom` as `vize::atelier_dom`
- `vize_compiler_vapor` as `vize::atelier_vapor`
- `vize_compiler_sfc` as `vize::atelier_sfc`
- `vize_linter` as `vize::patina`
- `vize_typechecker` as `vize::canon`
- `vize_gallery` as `vize::musea`
- `vize_language_server` as `vize::maestro`
- `vize_formatter` as `vize::glyph` when the `glyph` feature is enabled

## Related Crates

- `vize_compiler_sfc` powers the build pipeline.
- `vize_linter`, `vize_formatter`, and `vize_typechecker` power lint, format, and typecheck.
- `vize_language_server` powers `vize lsp`.

## License

MIT
