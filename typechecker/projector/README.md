# vize_typechecker_projector

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_typechecker_projector` turns one Vue file into the TypeScript that a checker reads, with the options,
style modules, typed routes and imported prop types of its project applied. It does not know which files a
project has, and it does not start a checker.

## Key Entry Points

- `vue_codegen::generate_vue_virtual_ts` for the document of one component
- `diagnostics::Diagnostic` for a finding on the authored file

## Related Crates

- `vize_typechecker_generator` writes the TypeScript of the template and the script
- `vize_typechecker` builds a whole project from these documents
- `vize_content_mapper_typechecker` gives the same documents to a TypeScript host

## License

MIT
