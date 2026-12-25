<!-- GENERATED FILE - do not edit by hand.
     Regenerate: node .x/support/compat/next/consumer-migration-surfaces.ts --write
     Verify:     node .x/support/compat/next/consumer-migration-surfaces.ts --check
     Totals:     node .x/support/compat/next/consumer-migration-surfaces.ts --summary
     Generator:  .x/support/compat/next/consumer-migration-surfaces.ts -->

# Consumer migration surfaces

This inventory records where the user-facing consumers that must eventually
sit on L0–L4 still name stage crates, legacy AST/parser/Croquis
crates, or raw OXC crates directly on current `origin/main`. It is an
observational guard for planning only. It does not change rollout state.

## Resolution method

- Rust comments and string literals are stripped before matching; Cargo
  comments are stripped while dependency keys remain visible.
- Matches are lexical crate/surface names, not type-resolved imports. A row
  means "this file directly names this surface", not necessarily that every
  mention is a runtime dependency edge.
- Stage names are split into preferred physical names and compatibility
  code-name aliases so L0–L4 migration work is measurable without changing
  rollout state.
- Carton is legacy host/compatibility infrastructure, not a level alias; its
  references remain visible separately and receive no native-stage credit.
- `source/manifest` includes production Rust files plus crate manifests.
  `test/dev` includes crate `tests`, `benches`, `tests.rs`,
  `*_tests.rs`, and Rust sites after the first `#[cfg(test)]` in a file.
- Content-mapper files under Canon are reported separately from the broader
  typechecker row so that protocol work can move in smaller PRs.

## Surface legend

| surface                   | group | matched name classes                                                                                                                               |
| ------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| L0                        | stage | preferred: `vize_shared_lib`                                                                                                                       |
| Carton host/compatibility | old   | legacy: `vize_carton`                                                                                                                              |
| L1                        | stage | preferred: `vize_ir_l1`<br>compat/code-name: `vize_sinopia`                                                                                        |
| L2                        | stage | preferred: `vize_ir_l2`<br>compat/code-name: `vize_disegno`                                                                                        |
| L1->L2                    | stage | preferred: `vize_ir_l1_to_l2`<br>compat/code-name: `vize_ricalco`                                                                                  |
| L2->L3                    | stage | preferred: `vize_ir_l2_to_l3`                                                                                                                      |
| L3                        | stage | preferred: `vize_ir_l3`<br>compat/code-name: `vize_impeto`                                                                                         |
| L4                        | stage | preferred: `vize_ir_l4`<br>compat/code-name: `vize_stesura`                                                                                        |
| old AST/parser            | old   | legacy: `vize_ast`, `vize_parser`                                                                                                                  |
| Croquis analysis          | old   | legacy: `vize_semantic`, `vize_semantic_project`                                                                                                   |
| raw OXC                   | raw   | raw: `oxc_allocator`, `oxc_ast`, `oxc_ast_visit`, `oxc_codegen`, `oxc_formatter`, `oxc_formatter_core`, `oxc_parser`, `oxc_semantic`, `oxc_syntax` |

## Consumers

- **Compiler** (`compiler`): build command plus atelier compiler crates.
- **Linter** (`linter`): lint command plus Patina rule engine.
- **Typechecker** (`typechecker`): check command plus Canon, excluding dedicated content-mapper files.
- **Typechecker content-mapper** (`typechecker-content-mapper`): content-mapper command plus Canon content-mapper protocol files.
- **Formatter** (`formatter`): fmt command, Glyph formatter crate, and LSP format handler.
- **LSP** (`lsp`): lsp/ide commands plus Maestro editor/server crate.

## Shards

Every row lives in exactly one TSV shard per (consumer, crate). Shards record
file paths and line numbers, so they are not committed: each run writes them
under `artifacts/davinci-ledgers/consumer-migration-surfaces/`, and CI uploads
them in the `davinci-generated-ledgers` artifact. One row per file x class x surface x matched name,
columns `consumer_id`, `consumer`, `class` (`source`, `manifest`,
`test/dev`), `file`, `first_line`, `surface_id`, `surface`,
`surface_group`, `matched_name`, `name_kind`, `sites`. The shard set is
fixed by the consumer scopes (table below), so it only changes when a scope does.

Cross-file aggregates — per-consumer and per-surface totals and the top files
by site count — are deliberately **not committed**: they changed with every PR
and made every open PR conflict. They are pure sums over the shards; print
them with `node .x/support/compat/next/consumer-migration-surfaces.ts --summary`. The staleness check (TS-12)
byte-compares this page and refuses shards committed under
`docs/next/plan/consumer-migration-surfaces/`.

| consumer                   | shard                                                            | scanned roots                                                                                   |
| -------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Compiler                   | `compiler/vize_atelier_core.tsv`                                 | crate `vize_atelier_core` (`Cargo.toml`, `src`, `tests`, `benches`)                             |
| Compiler                   | `compiler/vize_compiler_cli.tsv`                                 | crate `vize_compiler_cli` (`Cargo.toml`, `src`, `tests`, `benches`)                             |
| Compiler                   | `compiler/vize_compiler_jsx.tsv`                                 | crate `vize_compiler_jsx` (`Cargo.toml`, `src`, `tests`, `benches`)                             |
| Compiler                   | `compiler/vize_compiler_sfc.tsv`                                 | crate `vize_compiler_sfc` (`Cargo.toml`, `src`, `tests`, `benches`)                             |
| Compiler                   | `compiler/vize_compiler_ssr.tsv`                                 | crate `vize_compiler_ssr` (`Cargo.toml`, `src`, `tests`, `benches`)                             |
| Compiler                   | `compiler/vize_compiler_vapor.tsv`                               | crate `vize_compiler_vapor` (`Cargo.toml`, `src`, `tests`, `benches`)                           |
| Compiler                   | `compiler/vize_compiler_vdom.tsv`                                | crate `vize_compiler_vdom` (`Cargo.toml`, `src`, `tests`, `benches`)                            |
| Linter                     | `linter/vize_linter.tsv`                                         | crate `vize_linter` (`Cargo.toml`, `src`, `tests`, `benches`)                                   |
| Linter                     | `linter/vize_linter_builtin_rules.tsv`                           | crate `vize_linter_builtin_rules` (`Cargo.toml`, `src`, `tests`, `benches`)                     |
| Linter                     | `linter/vize_linter_cli.tsv`                                     | crate `vize_linter_cli` (`Cargo.toml`, `src`, `tests`, `benches`)                               |
| Linter                     | `linter/vize_linter_rule.tsv`                                    | crate `vize_linter_rule` (`Cargo.toml`, `src`, `tests`, `benches`)                              |
| Typechecker                | `typechecker/vize_typechecker.tsv`                               | crate `vize_typechecker` (`Cargo.toml`, `src`, `tests`, `benches`)                              |
| Typechecker                | `typechecker/vize_typechecker_cli.tsv`                           | crate `vize_typechecker_cli` (`Cargo.toml`, `src`, `tests`, `benches`)                          |
| Typechecker                | `typechecker/vize_typechecker_client.tsv`                        | crate `vize_typechecker_client` (`Cargo.toml`, `src`, `tests`, `benches`)                       |
| Typechecker                | `typechecker/vize_typechecker_config.tsv`                        | crate `vize_typechecker_config` (`Cargo.toml`, `src`, `tests`, `benches`)                       |
| Typechecker                | `typechecker/vize_typechecker_generator.tsv`                     | crate `vize_typechecker_generator` (`Cargo.toml`, `src`, `tests`, `benches`)                    |
| Typechecker                | `typechecker/vize_typechecker_input.tsv`                         | crate `vize_typechecker_input` (`Cargo.toml`, `src`, `tests`, `benches`)                        |
| Typechecker                | `typechecker/vize_typechecker_projector.tsv`                     | crate `vize_typechecker_projector` (`Cargo.toml`, `src`, `tests`, `benches`)                    |
| Typechecker                | `typechecker/vize_typechecker_resolver.tsv`                      | crate `vize_typechecker_resolver` (`Cargo.toml`, `src`, `tests`, `benches`)                     |
| Typechecker                | `typechecker/vize_typechecker_session.tsv`                       | crate `vize_typechecker_session` (`Cargo.toml`, `src`, `tests`, `benches`)                      |
| Typechecker content-mapper | `typechecker-content-mapper/vize_content_mapper_server.tsv`      | crate `vize_content_mapper_server` (`Cargo.toml`, `src`, `tests`, `benches`)                    |
| Typechecker content-mapper | `typechecker-content-mapper/vize_content_mapper_typechecker.tsv` | crate `vize_content_mapper_typechecker` (`Cargo.toml`, `src`, `tests`, `benches`)               |
| Formatter                  | `formatter/vize_formatter.tsv`                                   | crate `vize_formatter` (`Cargo.toml`, `src`, `tests`, `benches`)                                |
| Formatter                  | `formatter/vize_formatter_cli.tsv`                               | crate `vize_formatter_cli` (`Cargo.toml`, `src`, `tests`, `benches`)                            |
| Formatter                  | `formatter/vize_language_server.tsv`                             | `language_tools/server/src/server/format.rs`                                                    |
| LSP                        | `lsp/vize.tsv`                                                   | `cli/vize/src/commands/lsp.rs`<br>`cli/vize/src/commands/ide.rs`<br>`cli/vize/src/commands/ide` |
| LSP                        | `lsp/vize_language_server.tsv`                                   | crate `vize_language_server` (`Cargo.toml`, `src`, `tests`, `benches`)                          |

## Independently mergeable no-rollout slices

1. `test(davinci): pin consumer migration surfaces` - this artifact and its
   drift test. It makes the current dependency shape reviewable without
   changing command routing or defaults.
2. `refactor(compiler): introduce stage-named compiler boundary adapters` -
   add L0/L1/L2 adapter entrypoints inside the atelier crates while continuing
   to feed the existing Relief/Croquis pipeline. Guard with compiler fixture
   parity and keep the `vize build` path unchanged.
3. `refactor(linter): add template analysis facade` - move rule code toward
   a stable analysis contract while the facade is still backed by
   Relief/Croquis. Guard with lint divergence and rule fixture snapshots; no
   default linter backend switch.
4. `refactor(typechecker): add virtual document boundary` - introduce a
   narrow L0/L1 input contract for virtual TS generation and adapt current
   callers into it. Guard with the existing typecheck fixture matrix and
   real-project rows.
5. `test(content-mapper): pin stage-neutral mapping protocol fixtures` -
   expand content-mapper protocol fixtures around spans, virtual extensions,
   package routes, and declaration-map lookups. Keep the external tsgo protocol
   byte-compatible.
6. `refactor(formatter): isolate region formatting plan` - keep Glyph/OXC
   output unchanged, but put region extraction and script formatting behind a
   stage-neutral formatting plan. Guard with idempotence and range-formatting
   fixtures.
7. `refactor(lsp): add current-backend adapter boundary` - route Maestro
   document/virtual-code feature inputs through a backend trait whose first
   implementation delegates to the current Armature/Croquis/Canon stack. Guard
   hover, definition, diagnostics, semantic tokens, and formatting with
   existing LSP e2e tests.
8. `refactor(davinci): align physical layer names with l0/l1/l2` - migrate
   public internal module/crate references toward L0/L1/L2 naming in small
   aliasing steps. Keep code names only as compatibility aliases until all
   consumers have moved.

Rollout remains explicitly out of scope for these slices: none should switch
user-visible defaults, command dispatch, package exports, editor activation, or
protocol behavior.

## Regeneration

```sh
node .x/support/compat/next/consumer-migration-surfaces.ts --write
node .x/support/compat/next/consumer-migration-surfaces.ts --check
node .x/support/compat/next/consumer-migration-surfaces.ts --summary
```
