<h1 align="center">
  <img src="https://raw.githubusercontent.com/ubugeeei-prod/vize/main/assets/crates/vize_atelier_ssr.svg" alt="vize_compiler_ssr logo" width="120" height="120" /><br>
  vize_compiler_ssr
</h1>

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_compiler_ssr` compiles Vue templates for server-side rendering output.

## Highlights

- SSR-specific step configuration
- String-oriented code generation with SSR helpers
- Shared Relief AST and Atelier Core lane

## Key Entry Points

- `compile_ssr`
- `compile_ssr_with_options`
- `SsrCompilerOptions`
- `SsrCodegenResult`

## Related Crates

- `vize_atelier_core` provides shared parsing and lane infrastructure
- `vize_compiler_sfc` can route template blocks through SSR compilation paths
- `@vizejs/vite-plugin` and Nuxt integration rely on this backend for SSR builds

## License

MIT
