# vize_cli_shared

What more than one `vize` command needs and no single area owns.

- `config` loads the project's `vize.config` for the commands
- `render` prints diagnostics with their source excerpts, fixes and hints
- `lint_plan` resolves the ordered lint configuration; the inspector shows the same plan
- `profile_export` and `profile_support` write `--profile` results
- `start_worker_pool` starts the workers of a parallel command

A command lives with the area it serves (`compiler/entry/cli`, `linter/entry/cli`, `formatter/entry/cli`,
`typechecker/entry/cli`); `cli/vize` parses arguments and dispatches.
