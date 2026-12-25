# vize_typechecker_config

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_typechecker_config` reads a project's own configuration for the type checker: the `tsconfig.json`
chain, its project references, the Vue compiler options, and the packages that an import reaches. It does
not start a checker.

## Key Entry Points

- `snapshot_tsconfig_compiler_options` for the compiler options that a config chain ends with
- `unresolved_extends` for the `extends` entries that name no file
- `TsconfigOwnershipCache` for the config that owns a source file
- `package_route::PackageRouteResolver` for the file behind a package import

## Related Crates

- `vize_typechecker` builds its generated project from these answers
- `vize_linter` uses the same answers for type-aware rules

## License

MIT
