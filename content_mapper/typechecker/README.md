# vize_content_mapper_typechecker

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_content_mapper_typechecker` is the projection that Vize's content mapper sends to a TypeScript host for
type checking: the TypeScript of one Vue file, and the spans that lead each answer back to the authored text.

## Key Entry Points

- `generate_vue_content_mapper_transform` for one file with default options
- `generate_vue_content_mapper_transform_with_project_context` for a file of a configured project
- `ContentMapperProjectConfiguration` for the options that a `tsconfig.json` sets

## Related Crates

- `vize_typechecker_projector` applies the project's Vue options to the document
- `vize` runs the content mapper with `vize content-mapper`

## License

MIT
