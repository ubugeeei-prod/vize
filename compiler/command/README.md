# vize_compiler_command

The `vize build` command: its arguments, the run over a project's sources and its output.

This crate compiles without a type checker. `run` receives the function that answers `--declaration`;
`cli/vize` passes the check command's. `type_projects` selects the TypeScript project whose types a
component's props may import; the native bindings share it.
