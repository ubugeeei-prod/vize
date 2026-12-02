# Frontend neutral-use qualification

`crates/vize_atelier_jsx/tests/frontend_neutral_uses.rs` compiles the exact
sources from these immutable independent packet groups through the normal
`compile_jsx_with_imports` entry:

| Group                                | Sources |
| ------------------------------------ | ------: |
| Component values                     |      11 |
| Child probes                         |       7 |
| Scope and array policies             |      11 |
| Retained function/property values    |       3 |
| Resolved assets and runtime Fragment |       8 |
| Original line-break and entity bytes |      20 |

All 60 sources run with maps disabled and enabled: 120 routes. Every route
compares the complete production and development runtime packets for initial
mount, two updates and unmount: 960 phase observations. The original packet
hashes, source bytes, source positions, maps, import diagnostics, warnings and
all existing observed facets remain unchanged. The 20 original-byte cases,
including CR and entity-CR, remain mandatory if candidate behavior diverges.

The test captures actual frontend component output and the additive ordered
runtime import carrier. It verifies recorded import boundaries and every
export/alias against component preambles and the emitted module's import AST.
The suite must actually exercise resolveComponent, Fragment, createVNode and
isVNode imports. Source maps must contain the complete original module source;
enabling maps must preserve code, diagnostics and actual import tables exactly.
No L4 constructor, source-mode inference or alias guessing supplies candidate
output to this test.

Set `VIZE_JSX_FRONTEND_NEUTRAL_USE_CAPTURE` to a hosted artifact directory and
run `cargo test -p vize_atelier_jsx --test frontend_neutral_uses`. The Rust test
writes each raw compiler result before invoking the Node controller. A compiler
panic is retained as a failing route so later routes can still be captured.
Each observer group runs in a fresh process to preserve its original runtime
import diagnostics. Workers persist full reference replays, attempted modules,
expected/actual observations, errors and process logs before the aggregate
verdict. Worker stdout/stderr stream to files without buffer increases or
retries.

`node --test tests/tooling/jsx-frontend-neutral-use-oracle.test.ts` checks the
controller using all 120 exact Babel modules as explicitly labelled
`reference-as-input` controls. Its synthetic import table comes from the actual
Babel import AST, and proves only the controller. Negative controls corrupt
source/map/import metadata and code, checking that early failures retain later
observations. This does not establish candidate frontend compilation, runtime
equivalence or performance before the real Rust integration test executes.
